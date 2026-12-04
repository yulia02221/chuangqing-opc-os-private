import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type SyntheticEvent } from "react";
import { queryOptions, useInfiniteQuery, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowDown, ArrowLeft, ArrowUpRight, ChevronRight, ClipboardList, FileText,
  LayoutGrid, LoaderCircle, MessageCircle, MessagesSquare, Plus, Search, Settings2, ShieldCheck, UserRound, UsersRound, X,
} from "lucide-react";
import type { Agent, IssueComment, OpcChatReply } from "@paperclipai/shared";
import { characterStateForAgent, OPC_TASK_FILE_COUNT, opcChatMentions } from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { authApi } from "@/api/auth";
import { agentChatsApi } from "@/api/agentChats";
import { issuesApi } from "@/api/issues";
import { activityApi, type RunForIssue } from "@/api/activity";
import { agentDisplayAdapterType, getAdapterLabel } from "@/adapters/adapter-display-registry";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { AgentAvatar } from "@/components/AgentAvatar";
import { AgentCharacter } from "@/components/AgentCharacter";
import { typeLabel as approvalTypeLabels } from "@/components/ApprovalPayload";
import { MarkdownBody } from "@/components/MarkdownBody";
import { BoundPromptInput } from "@/components/chat/BoundPromptInput";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useCompanyLiveEvent, useHasCompanyLiveConnection } from "@/context/LiveUpdatesProvider";
import { useCompany } from "@/context/CompanyContext";
import { agentRoleNames, displayStatus } from "@/lib/board-labels";
import { queryKeys } from "@/lib/queryKeys";
import { createUuid } from "@/lib/uuid";
import { LEGACY_WITHHELD_RUN_COMMENT, presentationDecisionCommentId } from "@/lib/run-answer-visibility";
import type { TranscriptEntry } from "@/adapters";
import { teamApi, teamKeys, type Team, type TeamMessage, type TeamSend } from "./api";
import { activeTeamMention, teamMessageIntent } from "./message-intent";
import { ChatMessageBody } from "./ChatArtifacts";
import { TaskFileVersions } from "./TaskFileVersions";
import { TaskDeliveryReview, type ChatDelivery } from "./TaskDeliveryReview";
import { ChatReplyActivity, ConversationActivity, isActiveChatRun, useConversationTranscripts } from "./ConversationActivity";
import { TEAM_WORKBENCH_PATH as root, teamTaskHref } from "../team-routes";
import "./messenger.css";

const AgentChat = lazy(() => import("@/pages/AgentChat").then(({ AgentChat }) => ({ default: AgentChat })));
const ApprovalDetail = lazy(() => import("@/pages/ApprovalDetail").then(({ ApprovalDetail }) => ({ default: ApprovalDetail })));

type Contact = { id: string; name: string; kind: "group"; team: Team } | { id: string; name: string; kind: "agent"; agent: Agent };
type Roster = ReadonlyMap<string, Agent>;
type Item = {
  id: string; body: string; at: string; author: string; agentId?: string | null; mine: boolean;
  task?: Pick<TeamMessage, "issueId" | "issueIdentifier" | "issueTitle" | "issueStatus" | "assigneeAgentId" | "body">; system?: boolean;
  approval?: TeamMessage;
  activity?: { run: RunForIssue; entries: readonly TranscriptEntry[] };
  legacyTaskReply?: boolean;
  replies?: OpcChatReply[];
};
type Filter = "all" | "group" | "agent";
const dateFmt = new Intl.DateTimeFormat("zh-CN", { year: "numeric", month: "long", day: "numeric" });
const dayFmt = new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" });
const timeFmt = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const noEntries: readonly TranscriptEntry[] = [];
const chatRunsKey = (company: string, userId: string, issueId: string | undefined) => ["opc", company, "chat-runs", userId, issueId] as const;
const chatRepliesKey = (company: string, userId: string, issueId: string | undefined) => ["opc", company, "chat-replies", userId, issueId] as const;
const pendingReply = (reply: OpcChatReply) => reply.status === "pending" || reply.status === "running";
const eligible = (a: Agent | undefined): a is Agent => !!a && !["paused", "terminated", "pending_approval"].includes(a.status);
const errorText = (e: unknown) => e instanceof Error ? e.message : "请求失败，请稍后重试。";
const agentTitle = (a: Agent) => a.title || agentRoleNames[a.role] || "团队员工";
function dateHeading(value: Date) {
  const today = new Date();
  if (value.toDateString() === today.toDateString()) return "今天";
  today.setDate(today.getDate() - 1);
  if (value.toDateString() === today.toDateString()) return "昨天";
  return value.getFullYear() === new Date().getFullYear() ? dayFmt.format(value) : dateFmt.format(value);
}

function Face({ contact, roster, small = false }: { contact: Contact; roster: Roster; small?: boolean }) {
  if (contact.kind === "agent") return <span className="tm-person-face">{small
    ? <AgentCharacter agent={contact.agent} size={32} state={characterStateForAgent(contact.agent.status)} trackingScope="page" />
    : <AgentAvatar agent={contact.agent} size={40} />}
  </span>;
  const portraits = contact.team.members.map(m => roster.get(m.agentId)).filter((a): a is Agent => !!a).slice(0, 4);
  return <span aria-hidden className="tm-team-face" data-count={portraits.length}>
    {portraits.length ? portraits.map(a => <AgentAvatar key={a.id} agent={a} size={32} />) : <UsersRound size={21} />}
  </span>;
}

function ListNotice({ error, retry }: { error: unknown; retry: () => void }) {
  return <div className="tm-warning" role="alert"><span>{errorText(error)}</span><button type="button" onClick={retry}>重试</button></div>;
}

function ContactList({ contacts, selected, roster, recent, pick, loading, error, retry }: {
  contacts: Contact[]; selected?: Contact; roster: Roster; recent: ReadonlyMap<string, number>;
  pick: (c: Contact) => void; loading: boolean; error: unknown; retry: () => void;
}) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const text = search.trim().toLocaleLowerCase();
  const matches = contacts.filter(c => (filter === "all" || c.kind === filter) && (
    !text || c.name.toLocaleLowerCase().includes(text) || (c.kind === "agent" ? agentTitle(c.agent) : c.team.members.map(m => roster.get(m.agentId)?.name ?? "").join(" ")).toLocaleLowerCase().includes(text)
  ));
  const sections = [
    { label: "团队群", entries: matches.filter(c => c.kind === "group") },
    { label: "最近私聊", entries: matches.filter(c => c.kind === "agent" && recent.has(c.id)).sort((a, b) => recent.get(a.id)! - recent.get(b.id)!) },
    { label: "员工", entries: matches.filter(c => c.kind === "agent" && !recent.has(c.id)) },
  ];
  return <aside className="tm-list" aria-label="会话列表">
    <div className="tm-list-top"><div className="tm-list-title"><span className="tm-brand-bubble"><MessagesSquare size={19} /></span><h2>消息</h2></div>
      <Link className="tm-icon-button" to={root + "/canvas/new"} aria-label="新建团队群" title="新建团队群"><Plus size={18} /></Link>
    </div>
    <label className="tm-search"><Search size={15} /><input type="search" aria-label="搜索团队或员工" placeholder="搜索团队或员工" value={search} onChange={e => setSearch(e.target.value)} /></label>
    <div className="tm-filters" role="group" aria-label="筛选会话">{([["all", "全部"], ["group", "团队群"], ["agent", "员工"]] as const).map(([k, label]) =>
      <button type="button" aria-pressed={filter === k} key={k} onClick={() => setFilter(k)}>{label}</button>
    )}</div>
    <div className="tm-contacts">{error ? <ListNotice error={error} retry={retry} /> : null}
      {loading && !contacts.length ? <p className="tm-list-note" role="status">正在加载联系人…</p> : null}
      {sections.map(({ label, entries }) => entries.length ? (
        <section className="tm-contact-section" key={label}><h3>{label} <span>{entries.length}</span></h3>
          {entries.map(c => <button type="button" key={c.id} onClick={() => pick(c)} className="tm-contact" aria-current={selected?.id === c.id && selected.kind === c.kind ? "true" : undefined}>
            <Face contact={c} roster={roster} /><span className="tm-contact-copy"><strong>{c.name}</strong><small>{c.kind === "group" ? c.team.members.length + " 位成员" : agentTitle(c.agent)}</small></span>
            {c.kind === "agent" && c.agent.status === "running" ? <i className="tm-status-dot" title="运行中" /> : null}
          </button>)}
        </section>
      ) : null)}
      {!loading && !error && !matches.length ? <div className="tm-search-empty"><Search size={24} /><p>{text ? "没有找到匹配的会话" : filter === "group" ? "还没有团队群" : "暂无可用联系人"}</p>{text ? <button type="button" onClick={() => setSearch("")}>清除搜索</button> : filter !== "agent" ? <Link to={root + "/canvas/new"}>创建团队</Link> : null}</div> : null}
    </div>
  </aside>;
}

function TaskCard({ task: m, roster }: { task: NonNullable<Item["task"]>; roster: Roster }) {
  const [open, setOpen] = useState(false);
  const [delivery, setDelivery] = useState<ChatDelivery | null>(null);
  const issueId = m.issueId ?? "";
  const files = useQuery({
    queryKey: queryKeys.issues.attachments(issueId), queryFn: () => issuesApi.listAttachments(issueId),
    enabled: open && !!issueId,
  });
  const documents = useQuery({
    queryKey: [...queryKeys.issues.documents(issueId), "chat-artifacts"], queryFn: () => issuesApi.listDocuments(issueId),
    enabled: open && !!issueId,
  });
  const loading = files.isPending || documents.isPending;
  return <div>
    <Link className="tm-task-card" to={teamTaskHref(m.issueIdentifier || m.issueId || "")}>
      <span className="tm-task-eyebrow"><ClipboardList size={15} />团队任务 <span>{m.issueStatus ? displayStatus(m.issueStatus) : "已派发"}</span></span>
      <strong>{m.issueTitle || m.body}</strong>
      {m.body && m.body !== m.issueTitle ? <p>{m.body}</p> : null}
      <span className="tm-task-footer"><span>{m.issueIdentifier || "查看任务"}{m.assigneeAgentId && roster.get(m.assigneeAgentId) ? " · " + roster.get(m.assigneeAgentId)!.name : ""}</span><ArrowUpRight size={14} /></span>
    </Link>
    {issueId && <details className="tm-task-files" onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>附件与成果</summary>
      {open && loading ? <p role="status">正在加载附件与成果…</p> : null}
      {open && files.error ? <button type="button" onClick={() => void files.refetch()}>重试加载文件</button> : null}
      {open && documents.error ? <button type="button" onClick={() => void documents.refetch()}>重试加载文档</button> : null}
      {open && !loading && !files.error && !documents.error && !files.data?.length && !documents.data?.length ? <p>暂无附件或文档</p> : null}
      {open && !!documents.data?.length && <ul>{documents.data.map(doc => <li key={doc.key}>
          <button type="button" className="tm-document-preview" onClick={() => setDelivery({ kind: "document", document: doc })}>
            <FileText size={14} aria-hidden="true" /><span>{doc.title || doc.key}</span><small>查看文档</small>
          </button>
      </li>)}</ul>}
      {open && !!files.data?.length && <TaskFileVersions files={files.data} onReviewFile={file => setDelivery({ kind: "file", file })} />}
    </details>}
    {delivery && <Dialog open onOpenChange={value => { if (!value) setDelivery(null); }}>
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>{delivery.kind === "file" ? delivery.file.originalFilename || "成果文件" : delivery.document.title || delivery.document.key}</DialogTitle></DialogHeader>
        {delivery.kind === "document" && <MarkdownBody>{delivery.document.body}</MarkdownBody>}
        <TaskDeliveryReview issueId={issueId} issueRef={m.issueIdentifier || issueId} delivery={delivery} />
      </DialogContent>
    </Dialog>}
  </div>;
}

function ApprovalCard({ message }: { message: TeamMessage }) {
  const [open, setOpen] = useState(false);
  const client = useQueryClient();
  const approval = message.approval;
  const issueId = message.issueId;
  if (!approval || !issueId) return null;
  const pending = approval.status === "pending";
  const needsDecision = pending || approval.status === "revision_requested";
  const status = approval.status === "revision_requested" ? "待修改" : displayStatus(approval.status);
  return <div className="tm-task-card tm-approval-card" data-pending={pending || undefined}>
    <div className="tm-task-eyebrow"><ShieldCheck size={15} />{approvalTypeLabels[approval.type] ?? "任务审批"}<span>{status}</span></div>
    <Link className="tm-approval-task" to={teamTaskHref(message.issueIdentifier || issueId)}>
      <small>{message.issueIdentifier || "关联任务"}</small><strong>{message.issueTitle || "查看关联任务"}</strong>
    </Link>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="tm-task-footer w-full text-left">
          {needsDecision ? "查看并处理审批" : "查看审批记录"}<ChevronRight size={14} aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader><DialogTitle>任务审批</DialogTitle></DialogHeader>
        {open && <Suspense fallback={<p role="status">正在读取审批…</p>}>
          <ApprovalDetail embeddedApprovalId={message.id} onDecision={() => {
            if (message.teamId) void client.invalidateQueries({ queryKey: teamKeys.messages(message.companyId, message.teamId) });
            void client.invalidateQueries({ queryKey: queryKeys.issues.approvals(issueId) });
          }} />
        </Suspense>}
      </DialogContent>
    </Dialog>
  </div>;
}

function ReplyState({ reply, name, retry }: { reply: OpcChatReply; name: string; retry?: (id: string) => Promise<void> }) {
  const mutation = useMutation({ mutationFn: () => retry?.(reply.id) ?? Promise.resolve() });
  const reason = {
    connection: "模型连接不可用", budget: "已达到预算限制", timeout: "执行超时",
    delivery: "未能保存交付文件", provider: "模型暂未完成回复", interrupted: "执行已中断",
  }[reply.failure ?? ""] ?? "暂未回复";
  return <div className="tm-reply-state" role="status">
    {pendingReply(reply) || mutation.isPending ? <><LoaderCircle size={13} className="tm-spin" aria-hidden /><span>{name}{reply.status === "running" ? "正在处理…" : "等待处理…"}</span></> :
      <><span>{name} · {reason}</span>
        {reply.failure === "connection" && <Link to={`/workbench/team/agents/${encodeURIComponent(reply.agentId)}/configuration`}>检查员工模型</Link>}
        {retry ? <button type="button" onClick={() => mutation.mutate()}>重试回复</button> : null}</>}
    {mutation.error ? <span>{errorText(mutation.error)}</span> : null}
  </div>;
}

function Feed({ items, contact, roster, loading, errors, hasMore, fetchingMore, loadMore, retry, retryReply }: {
  items: Item[]; contact: Contact; roster: Roster; loading: boolean; errors: unknown; hasMore: boolean; fetchingMore: boolean;
  loadMore: () => void; retry: () => void; retryReply: (id: string) => Promise<void>;
}) {
  const viewport = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const last = useRef<string | undefined>(undefined);
  const [unseen, setUnseen] = useState(false);
  const tail = items.at(-1);
  const previousTop = useRef<{ id: string; offset: number } | null>(null);
  useEffect(() => {
    const box = viewport.current;
    if (!box || !tail) return;
    if (previousTop.current && !fetchingMore) {
      const { id, offset } = previousTop.current;
      const el = Array.from(box.querySelectorAll<HTMLElement>("[data-message-id]")).find(n => n.dataset.messageId === id);
      if (el) box.scrollTop += el.getBoundingClientRect().top - offset;
      previousTop.current = null;
    }
    if (last.current === tail.id) return;
    if (atEnd.current || tail.mine) { box.scrollTop = box.scrollHeight; setUnseen(false); } else setUnseen(true);
    last.current = tail.id;
  }, [tail, fetchingMore]);
  function earlier() {
    const box = viewport.current;
    const first = box?.querySelector<HTMLElement>("[data-message-id]");
    if (first?.dataset.messageId) previousTop.current = { id: first.dataset.messageId, offset: first.getBoundingClientRect().top };
    loadMore();
  }
  return <div className="tm-feed-wrap"><div ref={viewport} className="tm-feed" role="log" aria-label={contact.name + "的聊天记录"} aria-live="polite" onScroll={e => {
    const box = e.currentTarget; atEnd.current = box.scrollHeight - box.clientHeight - box.scrollTop < 90;
    if (atEnd.current) setUnseen(false);
  }}>
    {hasMore ? <button type="button" className="tm-older" disabled={fetchingMore} onClick={earlier}>{fetchingMore ? "正在加载…" : "查看更早消息"}</button> : null}
    {errors ? <ListNotice error={errors} retry={retry} /> : null}
    {loading && !items.length ? <div className="tm-feed-empty"><LoaderCircle className="tm-spin" size={22} /><p>正在加载消息…</p></div> : null}
    {!loading && !errors && !items.length ? <div className="tm-feed-empty"><div className="tm-empty-symbol"><MessageCircle size={30} strokeWidth={1.5} /></div><strong>开始对话</strong><p>{contact.kind === "group" ? "给团队发第一条消息，或派发一项任务。" : "给" + contact.name + "发第一条消息。"}</p></div> : null}
    {items.map((m, i) => {
      const time = new Date(m.at), day = i === 0 || new Date(items[i - 1]!.at).toDateString() !== time.toDateString();
      const person = m.agentId ? roster.get(m.agentId) : undefined;
      return <div className="tm-record" key={m.id} data-message-id={m.id}>{day && !Number.isNaN(time.getTime()) ? <div className="tm-date"><span>{dateHeading(time)}</span></div> : null}
        {m.system ? <div className="tm-system">{m.body}</div> : <article className="tm-message" data-mine={m.mine || undefined}>
          <div className="tm-message-face">{m.approval ? <ShieldCheck size={18} /> : person ? <AgentAvatar agent={person} size={32} /> : <UserRound size={18} />}</div>
          <div className="tm-message-main"><div className="tm-byline"><span>{m.mine ? "我" : m.author}</span>{!Number.isNaN(time.getTime()) ? <time dateTime={time.toISOString()}>{timeFmt.format(time)}</time> : null}</div>
            {m.activity ? <ConversationActivity {...m.activity} /> : m.approval ? <ApprovalCard message={m.approval} /> : m.task?.issueId ? <TaskCard task={m.task} roster={roster} />
              : m.legacyTaskReply ? <details className="tm-legacy-reply"><summary>旧版任务回复</summary><div className="tm-bubble"><MarkdownBody>{m.body}</MarkdownBody></div></details>
              : <div className="tm-bubble">{m.agentId ? <ChatMessageBody body={m.body} /> : m.body}</div>}</div>
        </article>}
        {m.replies?.map(reply => {
          const name = roster.get(reply.agentId)?.name ?? "员工";
          return <div className="tm-reply-activity" key={reply.id}>
            <ChatReplyActivity reply={reply} name={name} />
            {reply.status === "failed" ? <ReplyState reply={reply} name={name} retry={m.mine ? retryReply : undefined} /> : null}
          </div>;
        })}
      </div>;
    })}
  </div>{unseen ? <button className="tm-new" type="button" onClick={() => { if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight; setUnseen(false); }}><ArrowDown size={14} />查看新消息</button> : null}</div>;
}

type Outgoing = { kind: "text" | "task"; body: string; title: string; memberId: string; requestId: string; draft?: string; fileKeys?: string[] };
type Submission = Outgoing & { files: File[] };
const fileTypes = "image/*,audio/*,video/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.md,.json,.zip";

function readPending(storageKey: string): Outgoing | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || "null") as Outgoing | null;
    return value && ["task", "text"].includes(value.kind)
      && [value.title, value.body, value.memberId, value.requestId].every(v => typeof v === "string") ? value : null;
  } catch { return null; }
}

function pendingDraft(pending: Outgoing | null) {
  if (!pending) return "";
  if (typeof pending.draft === "string") return pending.draft;
  return pending.kind === "task" ? [pending.title, pending.body].filter(Boolean).join("\n") : pending.body;
}

function Composer({ contact, members, send, storageKey }: { contact: Contact; storageKey: string; members: Agent[]; send: (post: Submission) => Promise<void> }) {
  const [pending, setPending] = useState(() => readPending(storageKey));
  const [body, setBody] = useState(() => pendingDraft(pending));
  const [validation, setValidation] = useState("");
  const [attachmentCount, setAttachmentCount] = useState(0);
  const onAttachmentsChange = useCallback((files: File[]) => setAttachmentCount(files.length), []);
  const [mention, setMention] = useState<ReturnType<typeof activeTeamMention>>(null);
  const [highlighted, setHighlighted] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const editorHost = useRef<HTMLDivElement>(null);
  const mentionList = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const group = contact.kind === "group";
  const mutation = useMutation({ mutationFn: send });
  const options = mention
    ? members.filter((agent) => agent.name.toLocaleLowerCase().includes(mention.query.toLocaleLowerCase()))
    : [];
  const active = options[Math.min(highlighted, options.length - 1)];
  useEffect(() => {
    const menu = mentionList.current;
    const selected = menu?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!menu || !selected) return;
    if (selected.offsetTop < menu.scrollTop) menu.scrollTop = selected.offsetTop;
    const bottom = selected.offsetTop + selected.offsetHeight;
    if (bottom > menu.scrollTop + menu.clientHeight) menu.scrollTop = bottom - menu.clientHeight;
  }, [active?.id]);

  function updateMention(value: string, editor: HTMLTextAreaElement) {
    if (!group) return;
    const next = editor.selectionStart === editor.selectionEnd
      ? activeTeamMention(value, editor.selectionStart) : null;
    if (next?.start !== mention?.start || next?.query !== mention?.query) setHighlighted(0);
    setMention(next);
  }

  function updateDraft(value: string) {
    setBody(value);
    if (validation) setValidation("");
    const editor = editorHost.current?.querySelector("textarea");
    if (editor) updateMention(value, editor);
  }

  function updateSelection(event: SyntheticEvent) {
    const editor = event.target;
    if (editor instanceof HTMLTextAreaElement && editor.value === body) updateMention(body, editor);
  }

  function pickMention(agent: Agent) {
    if (!mention) return;
    const editor = editorHost.current?.querySelector("textarea");
    const value = editor?.value ?? body;
    const inserted = "@" + agent.name + " ";
    setBody(value.slice(0, mention.start) + inserted + value.slice(mention.end));
    setPicked(agent.id);
    setMention(null);
    const caret = mention.start + inserted.length;
    requestAnimationFrame(() => {
      editor?.focus();
      editor?.setSelectionRange(caret, caret);
    });
  }

  function handleMentionKey(event: KeyboardEvent<HTMLDivElement>) {
    if (!mention || !(event.target instanceof HTMLTextAreaElement)
      || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    switch (event.key) {
      case "Escape":
        event.stopPropagation();
        setMention(null);
        return;
      case "ArrowUp":
      case "ArrowDown":
        if (!active) return;
        setHighlighted((index) => (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length);
        break;
      case "Enter":
        if (event.shiftKey || !active) return;
        pickMention(active);
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  function submit(message: string, files: File[]) {
    const draft = message.trim();
    if ((!draft && !files.length) || busy.current) return false;
    if (draft.length > 12000) {
      setValidation("消息最多 12000 个字符。");
      return false;
    }
    const fileKeys = files.map(file => JSON.stringify([file.name, file.size, file.lastModified, file.type]));
    const sameDraft = !!pending && draft === pendingDraft(pending).trim();
    if (sameDraft && pending.fileKeys?.length && !fileKeys.length) {
      setValidation("请重新选择上次的附件后再重试。");
      return false;
    }
    let outgoing: Outgoing;
    if (sameDraft && JSON.stringify(pending.fileKeys ?? []) === JSON.stringify(fileKeys)) {
      if (!members.some(({ id }) => id === pending.memberId)) {
        setValidation("原收件员工当前无法接收消息，请编辑内容后重试。");
        return false;
      }
      outgoing = pending;
    } else {
      const intent = teamMessageIntent(draft, members, group, picked, !!files.length);
      if ("error" in intent) {
        setValidation(intent.error);
        return false;
      }
      outgoing = { ...intent, draft, requestId: createUuid(), ...(fileKeys.length ? { fileKeys } : {}) };
    }
    busy.current = true;
    setMention(null);
    setValidation("");
    setPending(outgoing);
    try { sessionStorage.setItem(storageKey, JSON.stringify(outgoing)); } catch { /* In-memory retries remain available. */ }
    return mutation.mutateAsync({ ...outgoing, files }).then(() => {
      try { sessionStorage.removeItem(storageKey); } catch { /* Storage may be disabled. */ }
      setBody("");
      setPicked(null);
      setPending(null);
      return true;
    }, () => false).finally(() => { busy.current = false; });
  }

  return (
    <div className="tm-compose" role="form" aria-label="撰写消息" aria-busy={mutation.isPending}>
      {pending && !mutation.isPending && !mutation.error && !validation ? <p className="tm-pending-note">{pending.fileKeys?.length ? "请重新选择上次的附件，继续发送。" : "上次发送结果待确认，再次发送会核对原请求。"}</p> : null}
      {attachmentCount ? <p className="tm-pending-note" role="status">{mutation.isPending ? "正在上传并发送…" : "文件将随消息发送"}</p> : null}
      {validation || mutation.error ? <p className="tm-compose-error" role="alert">{validation || errorText(mutation.error)}</p> : null}
      {members.length ? (
        <div className="tm-original-input" ref={editorHost}
          onSelectCapture={updateSelection} onKeyDownCapture={handleMentionKey}
          onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setMention(null); }}>
          {mention && (options.length ? (
            <div className="tm-mentions" ref={mentionList} role="listbox" aria-label="提及群成员">
              {options.map((agent) => (
                <button type="button" role="option" aria-selected={agent.id === active?.id} key={agent.id}
                  onPointerDown={(event) => event.preventDefault()} onClick={() => pickMention(agent)}>
                  <AgentAvatar agent={agent} size={24} />
                  <span>{agent.name}</span>
                </button>
              ))}
            </div>
          ) : <div className="tm-mentions tm-mentions-empty" role="status">没有匹配的群成员</div>)}
          <BoundPromptInput
            className="mx-auto"
            placeholder={group ? "输入消息，@ 员工…" : "输入消息…"}
            value={body}
            onChange={updateDraft}
            onSubmit={(message, { attachments }) => submit(message, attachments)}
            disabled={mutation.isPending}
            maxAttachments={OPC_TASK_FILE_COUNT}
            attachmentAccept={fileTypes}
            onAttachmentError={setValidation}
            onAttachmentsChange={onAttachmentsChange}
          />
        </div>
      ) : <p className="tm-pending-note">{group ? "团队中暂无可接收消息的员工" : "该员工当前无法接收消息"}</p>}
    </div>
  );
}


function activityItem(run: RunForIssue, author: string, entries: readonly TranscriptEntry[]): Item {
  return {
    id: "activity:" + run.runId, at: run.startedAt ?? run.createdAt, author, agentId: run.agentId,
    mine: false, body: "", activity: { run, entries },
  };
}

function GroupConversation({ contact, company, userId, roster }: { contact: Extract<Contact, { kind: "group" }>; company: string; userId: string; roster: Roster }) {
  const client = useQueryClient();
  const connected = useHasCompanyLiveConnection(company);
  const key = [...teamKeys.messages(company, contact.id), userId] as const;
  const feed = useInfiniteQuery({
    queryKey: key, initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => teamApi.messages(company, contact.id, pageParam),
    getNextPageParam: page => page.hasMore ? page.messages[0]?.id : undefined,
    refetchInterval: query => query.state.data?.pages[0]?.messages.some(message => message.replies?.some(pendingReply)) ? 2500 : false,
  });
  const recentRequests = useMemo(() => (feed.data?.pages[0]?.messages ?? [])
    .filter(m => m.issueId && m.recipientAgentId && m.authorUserId && m.kind === "text").slice(-6),
  [feed.data]);
  const progress = useQueries({
    queries: recentRequests.map(m => queryOptions({
      queryKey: chatRunsKey(company, userId, m.issueId!),
      queryFn: () => activityApi.recentRunsForIssue(m.issueId!),
      refetchInterval: (query) => !connected && query.state.data?.some(isActiveChatRun) ? 5000 : false,
    })),
    combine: results => results.flatMap((result, index) => {
      const request = recentRequests[index]!;
      const run = result.data?.find(r => r.agentId === request.recipientAgentId);
      return run ? [run] : [];
    }),
  });
  const transcripts = useConversationTranscripts(company, progress);
  useEffect(() => {
    if (connected) void client.invalidateQueries({ queryKey: chatRunsKey(company, userId, undefined).slice(0, -1) });
  }, [connected, client, company, userId]);
  useCompanyLiveEvent(event => {
    if (event.companyId !== company) return;
    const payload = event.payload;
    if (event.type === "heartbeat.run.queued" || event.type === "heartbeat.run.status") {
      for (const request of recentRequests) {
        if (request.issueId === payload.issueId || (!payload.issueId && request.recipientAgentId === payload.agentId)) {
          void client.invalidateQueries({ queryKey: chatRunsKey(company, userId, request.issueId!) });
        }
      }
    }
    if (event.type !== "activity.logged") return;
    const info = payload.details && typeof payload.details === "object" ? payload.details as Record<string, unknown> : {};
    const issueId = info.issueId ?? payload.issueId ?? payload.entityId;
    const teamId = info.teamId ?? payload.teamId ?? payload.entityId;
    const action = String(payload.action);
    const approvalsChanged = ["approval.created", "approval.revision_requested", "approval.resubmitted", "approval.approved",
      "approval.rejected", "approval.cancelled", "issue.approval_linked", "issue.approval_unlinked"].includes(action);
    const linked = new Set([issueId, ...(Array.isArray(info.issueIds) ? info.issueIds : []),
      ...(Array.isArray(info.linkedIssueIds) ? info.linkedIssueIds : [])].filter(id => typeof id === "string"));
    const matches = feed.data?.pages.some(page => page.messages.some(m =>
      (m.issueId && linked.has(m.issueId)) || (approvalsChanged && m.kind === "approval" && m.id === (info.approvalId ?? payload.entityId))));
    // An old task may receive a new approval before its messages have been paged in.
    if (((action.startsWith("opc.team.") || action === "opc.chat.reply_updated") && teamId === contact.id) || matches || (approvalsChanged && feed.hasNextPage)) {
      void client.invalidateQueries({ queryKey: key });
    }
  });
  const items: Item[] = useMemo(() => {
    const messages = new Map<string, TeamMessage>();
    for (const page of [...(feed.data?.pages ?? [])].reverse()) for (const message of page.messages) messages.set(message.id, message);
    const rows: Item[] = [...messages.values()].map(m => ({ id: m.id, at: m.createdAt, author: m.authorName, agentId: m.authorAgentId, mine: !m.authorAgentId && m.authorUserId === userId,
      body: m.body, task: m.kind === "task" ? m : undefined, approval: m.kind === "approval" ? m : undefined,
      replies: m.replies, legacyTaskReply: m.legacyTaskReply }));
    for (const run of progress) {
      rows.push(activityItem(run, roster.get(run.agentId)?.name ?? "团队员工", transcripts.get(run.runId) ?? noEntries));
    }
    return rows.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }, [feed.data, userId, progress, roster, transcripts]);
  const members = contact.team.members.map(m => roster.get(m.agentId)).filter(eligible);
  async function send(post: Submission) {
    const mentioned = opcChatMentions(post.body, members, post.memberId).ids;
    const data: TeamSend = post.kind === "task" ? { kind: "task", requestId: post.requestId, title: post.title, body: post.body, assigneeAgentId: post.memberId }
      : { kind: "text", requestId: post.requestId, body: post.body, ...(mentioned.length || post.files.length ? { recipientAgentId: post.memberId } : {}) };
    await teamApi.send(company, contact.id, data, ...(post.files.length ? [post.files] : []));
    await client.invalidateQueries({ queryKey: key });
    if (post.kind === "task") void client.invalidateQueries({ queryKey: queryKeys.issues.list(company) });
  }
  return <><Feed contact={contact} roster={roster} items={items} loading={feed.isPending} errors={feed.error} retry={() => void feed.refetch()} hasMore={feed.hasNextPage} fetchingMore={feed.isFetchingNextPage} loadMore={() => void feed.fetchNextPage()}
    retryReply={async id => { await teamApi.retryReply(company, id); await feed.refetch(); }} />
    <Composer storageKey={["opc-messenger", company, userId, contact.kind, contact.id].join(":")} contact={contact} members={members} send={send} /></>;
}

function publicReply(entries: readonly TranscriptEntry[], native: boolean): string | null {
  const messages = entries.filter((e): e is Extract<TranscriptEntry, { kind: "assistant" }> => e.kind === "assistant");
  const final = messages.filter(e => e.channel === "final");
  if (final.length) {
    const item = final.at(-1)!;
    if (!item.delta) return item.text.trim() || null;
    const same = item.itemId ? final.filter(e => e.itemId === item.itemId) : final;
    return same.reduce((text, piece) => piece.delta ? text + piece.text : piece.text, "").trim() || null;
  }
  // Legacy adapters record completed assistant text without a channel.
  if (!native) return messages.filter(e => e.channel == null && !e.delta).at(-1)?.text.trim() || null;
  return null;
}

function DirectConversation({ contact, company, userId, roster }: { contact: Extract<Contact, { kind: "agent" }>; company: string; userId: string; roster: Roster }) {
  const client = useQueryClient();
  const connected = useHasCompanyLiveConnection(company);
  const chatKey = queryKeys.agentChats.detail(company, userId, contact.id);
  const chat = useQuery({ queryKey: chatKey, queryFn: () => agentChatsApi.get(company, contact.id) });
  const issue = chat.data?.id;
  const commentsKey = ["opc", company, "direct-messages", userId, contact.id, issue] as const;
  const comments = useInfiniteQuery({
    queryKey: commentsKey, initialPageParam: undefined as string | undefined, enabled: !!issue,
    queryFn: ({ pageParam, signal }) => issuesApi.listComments(issue!, { order: "desc", after: pageParam, limit: 50 }, { signal }),
    getNextPageParam: page => page.length === 50 ? page.at(-1)?.id : undefined,
  });
  const replyKey = chatRepliesKey(company, userId, issue);
  const replies = useQuery({
    queryKey: replyKey, enabled: !!issue, queryFn: () => teamApi.directReplies(company, contact.id, issue!),
    refetchInterval: query => query.state.data?.some(pendingReply) ? 2500 : false,
  });
  const replyByMessage = useMemo(() => new Map((replies.data ?? []).map(reply => [reply.messageId, [reply]])), [replies.data]);
  const runKey = chatRunsKey(company, userId, issue);
  const runs = useQuery({
    queryKey: runKey, queryFn: () => activityApi.runsForIssue(issue!), enabled: !!issue,
    refetchInterval: (query) => !connected && query.state.data?.some(isActiveChatRun) ? 5000 : false,
  });
  useEffect(() => {
    if (!connected) return;
    void client.invalidateQueries({ queryKey: queryKeys.agentChats.detail(company, userId, contact.id) });
    if (issue) {
      void client.invalidateQueries({ queryKey: ["opc", company, "direct-messages", userId, contact.id, issue] });
      void client.invalidateQueries({ queryKey: chatRunsKey(company, userId, issue) });
      void client.invalidateQueries({ queryKey: chatRepliesKey(company, userId, issue) });
    }
  }, [connected, client, company, userId, contact.id, issue]);
  useCompanyLiveEvent(event => {
    if (event.companyId !== company) return;
    const payload = event.payload;
    const info = payload.details && typeof payload.details === "object" ? payload.details as Record<string, unknown> : {};
    const relatedIssue = payload.issueId ?? info.issueId ?? payload.entityId;
    if (event.type === "activity.logged") {
      if (payload.action === "issue.conversation_opened" && info.agentId === contact.id) {
        void client.invalidateQueries({ queryKey: chatKey });
      }
      if (issue && issue === relatedIssue) {
        void client.invalidateQueries({ queryKey: commentsKey });
        if (payload.action === "opc.chat.reply_updated") void client.invalidateQueries({ queryKey: replyKey });
        else void client.invalidateQueries({ queryKey: runKey });
      }
    }
    if ((event.type === "heartbeat.run.status" || event.type === "heartbeat.run.queued") && issue &&
        (payload.issueId ? payload.issueId === issue : payload.agentId === contact.id)) {
      void client.invalidateQueries({ queryKey: runKey });
      void client.invalidateQueries({ queryKey: commentsKey });
    }
  });
  const active = Boolean(runs.data?.some(isActiveChatRun) || replies.data?.some(pendingReply));
  const wasActive = useRef(false);
  useEffect(() => {
    if (wasActive.current && !active && issue) {
      void client.invalidateQueries({ queryKey: ["opc", company, "direct-messages", userId, contact.id, issue] });
    }
    wasActive.current = active;
  }, [active, issue, client, company, userId, contact.id]);
  const [runLimit, setRunLimit] = useState(8);
  const list = useMemo(() => [...new Map((comments.data?.pages.flat() ?? []).filter(c => !c.deletedAt && c.body && c.body !== LEGACY_WITHHELD_RUN_COMMENT).map(c => [c.id, c])).values()], [comments.data]);
  const recorded = useMemo(() => new Set((comments.data?.pages.flat() ?? [])
    .filter(c => (c.authorType === "agent" && c.origin !== "fast_response") || c.body === LEGACY_WITHHELD_RUN_COMMENT)
    .flatMap(c => [c.createdByRunId, c.derivedCreatedByRunId]).filter(Boolean)), [comments.data]);
  const agentRuns = useMemo(() => (runs.data ?? []).filter(r => r.agentId === contact.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)), [runs.data, contact.id]);
  const history = useMemo(() => agentRuns.filter(r =>
    r.status === "succeeded" && !recorded.has(r.runId) && presentationDecisionCommentId(r.resultJson) === undefined),
  [agentRuns, recorded]);
  const visibleHistory = useMemo(() => history.slice(0, runLimit), [history, runLimit]);
  const progress = useMemo(() => [...agentRuns.filter(isActiveChatRun), ...agentRuns.filter(run => !isActiveChatRun(run)).slice(0, 4)], [agentRuns]);
  const sources = useMemo(() => [...new Map([...visibleHistory, ...progress].map(r => [r.runId, r])).values()], [visibleHistory, progress]);
  const transcripts = useConversationTranscripts(company, sources);
  const items: Item[] = list.map((c: IssueComment) => {
    const agentId = c.authorAgentId || c.derivedAuthorAgentId;
    const link = c.metadata?.sections.flatMap(section => section.rows).find(row => row.type === "issue_link" && row.label === "已派发的任务");
    const [taskTitle, ...taskDetails] = c.body.split("\n");
    const task = link?.type === "issue_link" && link.issueId ? { issueId: link.issueId, issueIdentifier: link.identifier ?? null, issueTitle: link.title || taskTitle.replace(/^已派发任务：/, ""), issueStatus: null, assigneeAgentId: contact.id, body: taskDetails.join("\n") } : undefined;
    return { id: c.id, at: String(c.createdAt), task, author: agentId ? roster.get(agentId)?.name ?? contact.name : "管理者", agentId,
      mine: c.authorType === "user" && (!c.authorUserId || c.authorUserId === userId), body: c.body, system: c.authorType === "system",
      replies: replyByMessage.get(c.id) };
  });
  for (const run of progress) {
    items.push(activityItem(run, contact.name, transcripts.get(run.runId) ?? noEntries));
  }
  for (const r of visibleHistory) {
    const isNative = r.runtimeMode === "native" || r.adapterType === "paperclip_runner";
    const entries = transcripts.get(r.runId);
    const reply = entries && publicReply(entries, isNative);
    if (reply) items.push({ id: "run:" + r.runId, at: String(r.finishedAt ?? r.createdAt), author: contact.name, body: reply, agentId: contact.id, mine: false });
  }
  items.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  async function send(post: Submission) {
    const target = chat.data ?? await agentChatsApi.ensure(company, contact.id);
    client.setQueryData(chatKey, target);
    if (post.kind === "task") {
      await teamApi.directTask(company, contact.id, { conversationId: target.id, requestId: post.requestId, title: post.title, body: post.body },
        ...(post.files.length ? [post.files] : []));
      void client.invalidateQueries({ queryKey: queryKeys.issues.list(company) });
    } else {
      await teamApi.directMessage(company, contact.id, { conversationId: target.id, requestId: post.requestId, body: post.body },
        ...(post.files.length ? [post.files] : []));
    }
    await Promise.all([
      client.invalidateQueries({ queryKey: ["opc", company, "direct-messages", userId, contact.id] }),
      client.invalidateQueries({ queryKey: chatRunsKey(company, userId, target.id) }),
      client.invalidateQueries({ queryKey: chatRepliesKey(company, userId, target.id) }),
      client.invalidateQueries({ queryKey: queryKeys.agentChats.list(company, userId) }),
    ]);
  }
  return <><Feed contact={contact} roster={roster} items={items} loading={chat.isPending || (!!issue && comments.isPending)} errors={chat.error || comments.error || runs.error || replies.error}
    retry={() => { void chat.refetch(); if (issue) { void comments.refetch(); void runs.refetch(); void replies.refetch(); } }} hasMore={comments.hasNextPage || history.length > runLimit}
    retryReply={async id => { await teamApi.retryReply(company, id); await replies.refetch(); }}
    fetchingMore={comments.isFetchingNextPage} loadMore={() => { setRunLimit(n => n + 8); if (comments.hasNextPage) void comments.fetchNextPage(); }} />
    <Composer storageKey={["opc-messenger", company, userId, contact.kind, contact.id].join(":")} contact={contact} members={eligible(contact.agent) ? [contact.agent] : []} send={send} /></>;
}

function Messenger({ company, prefix }: { company: string; prefix: string }) {
  const [params, setParams] = useSearchParams();
  const client = useQueryClient();
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const userId = session.data?.user?.id ?? session.data?.session?.userId ?? "local-board";
  const teams = useQuery({ queryKey: teamKeys.list(company), queryFn: () => teamApi.list(company) });
  const agents = useQuery({ queryKey: queryKeys.agents.list(company), queryFn: () => agentsApi.list(company) });
  const savedChats = useQuery({
    queryKey: queryKeys.agentChats.list(company, userId), queryFn: () => agentChatsApi.list(company),
    enabled: session.isSuccess,
  });
  useCompanyLiveEvent(event => {
    if (event.companyId !== company || event.type !== "activity.logged") return;
    const action = event.payload.action;
    if (action === "opc.team.created" || action === "opc.team.updated") void teams.refetch();
    if (action === "issue.conversation_opened") void client.invalidateQueries({ queryKey: queryKeys.agentChats.list(company, userId) });
  });
  const recent = useMemo(() => {
    const chats = [...(savedChats.data ?? [])].sort((a, b) =>
      Date.parse(String(b.lastExternalCommentAt ?? b.updatedAt ?? b.createdAt)) -
      Date.parse(String(a.lastExternalCommentAt ?? a.updatedAt ?? a.createdAt)));
    return new Map(chats.flatMap((chat, index) => chat.conversationAgentId ? [[chat.conversationAgentId, index] as const] : []));
  }, [savedChats.data]);
  const roster = useMemo(() => new Map((agents.data ?? []).map(a => [a.id, a])), [agents.data]);
  const contacts = useMemo<Contact[]>(() => [
    ...(teams.data ?? []).map(team => ({ kind: "group" as const, id: team.id, name: team.name, team })),
    ...(agents.data ?? []).filter(a => a.status !== "terminated" || recent.has(a.id)).map(agent => ({ kind: "agent" as const, id: agent.id, name: agent.name, agent })),
  ], [teams.data, agents.data, recent]);
  const hasTarget = params.has("group") || params.has("agent");
  const selected = hasTarget ? contacts.find(c => c.id === params.get(c.kind)) : contacts[0];
  function select(c?: Contact) { setParams(current => { const next = new URLSearchParams(current); next.delete("group"); next.delete("agent"); if (c) next.set(c.kind, c.id); return next; }); }
  const directAgent = selected?.kind === "agent" ? selected.agent : undefined;
  const adapter = directAgent ? agentDisplayAdapterType(directAgent) : undefined;
  const openCodeChat = adapter === "opencode_local";
  const [showMembers, setShowMembers] = useState(false);
  useEffect(() => { setShowMembers(false); }, [selected?.id]);
  const loading = teams.isPending || agents.isPending || session.isPending;
  const error = teams.error || agents.error || session.error || savedChats.error;
  return <section className="tm" aria-label="团队消息工作台" data-mobile-pane={hasTarget ? "chat" : "list"}>
    <ContactList contacts={contacts} selected={selected} roster={roster} recent={recent} pick={c => select(c)} loading={loading} error={error} retry={() => { void teams.refetch(); void agents.refetch(); void session.refetch(); if (session.isSuccess) void savedChats.refetch(); }} />
    <div className="tm-chat">{selected ? <>
      <header className="tm-chat-head"><button type="button" className="tm-icon-button tm-mobile-back" aria-label="返回会话列表" onClick={() => select()}><ArrowLeft size={18} /></button>
        <Face contact={selected} roster={roster} small/><div className="tm-head-name"><h2>{selected.name}</h2><p>{selected.kind === "group" ? "团队群 · " + selected.team.members.length + " 位成员" : [agentTitle(selected.agent), adapter ? getAdapterLabel(adapter) : "",
          typeof selected.agent.adapterConfig?.model === "string" ? selected.agent.adapterConfig.model : "",
          displayStatus(selected.agent.status)].filter(Boolean).join(" · ")}</p></div>
        <div className="tm-head-actions">{selected.kind === "group" ? <>
          <button type="button" className="tm-head-action" aria-expanded={showMembers} onClick={() => setShowMembers(!showMembers)} title="群成员"><UsersRound size={15} /><span>群成员</span></button>
          <Link to={root + "/canvas/" + selected.id} className="tm-head-action" title="团队画布"><LayoutGrid size={15} /><span>团队画布</span></Link>
        </> : <>
          <Link to={root + "/agents/" + encodeURIComponent(selected.id) + "/runtime"} className="tm-head-action" title="配置模型与运行时"><Settings2 size={16} /><span>模型与运行时</span></Link>
          {!openCodeChat && <Link to={"/" + encodeURIComponent(prefix) + "/chats/" + selected.id} className="tm-head-action" title="打开完整会话记录"><ArrowUpRight size={16} /><span>完整记录</span></Link>}
        </>}</div>
      </header>
      {selected.kind === "group" && showMembers ? <div className="tm-members"><div className="tm-members-title"><strong>群成员</strong><button className="tm-icon-button" type="button" aria-label="收起群成员" onClick={() => setShowMembers(false)}><X size={14} /></button></div>
        <p>本组织有工作台访问权限的用户可查看此群。</p>{selected.team.description ? <p>{selected.team.description}</p> : null}<ul>{selected.team.members.map(m => { const a = roster.get(m.agentId); return <li key={m.agentId}>{a ? <AgentAvatar agent={a} size={24} /> : <UserRound size={16} />}<span>{a?.name || "不可用的员工"}</span>{m.role ? <small>{m.role}</small> : null}</li>; })}</ul></div> : null}
      {session.isSuccess ? selected.kind === "group" ? <GroupConversation key={userId + ":" + selected.id} contact={selected} company={company} userId={userId} roster={roster} /> : openCodeChat ? (
        <div className="tm-runtime-chat">
          <RouteErrorBoundary>
            <Suspense fallback={<div className="tm-feed-empty" role="status">正在加载 Agent 对话…</div>}>
              <AgentChat key={userId + ":" + selected.id} embeddedAgentRef={selected.id} />
            </Suspense>
          </RouteErrorBoundary>
        </div>
      ) : <DirectConversation key={userId + ":" + selected.id} contact={selected} company={company} userId={userId} roster={roster} /> : <div className="tm-feed-empty" role="status">正在读取会话身份…</div>}
    </> : <div className="tm-feed-empty"><MessagesSquare size={32} strokeWidth={1.4} /><strong>{loading ? "正在加载会话…" : hasTarget ? "找不到此会话" : "选择一个会话"}</strong>{!loading && (hasTarget ? <button type="button" onClick={() => select()}>返回会话列表</button> : <Link to={root + "/canvas/new"}>创建团队群</Link>)}</div>}</div>
  </section>;
}

export function TeamMessenger() {
  const { selectedCompany } = useCompany();
  return selectedCompany ? <Messenger key={selectedCompany.id} company={selectedCompany.id} prefix={selectedCompany.issuePrefix} /> : <p>请选择公司以查看团队消息。</p>;
}
