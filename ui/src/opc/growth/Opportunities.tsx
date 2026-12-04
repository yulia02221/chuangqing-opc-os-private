import { useId, useRef, useState, type FormEvent } from "react";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  Clock3,
  ExternalLink,
  BookOpen,
  Compass,
  Layers3,
  MapPin,
  Plus,
  Rss,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Trash2,
} from "lucide-react";
import { Link } from "react-router-dom";
import { IssueStatusBadge } from "@/components/StatusBadge";
import { Action, Field, Modal, Problem } from "../Forms";
import { errorText } from "../model";
import { opportunityUrl, useOpportunities, useOpportunityResearch } from "./opportunity-data";
import "./opportunities.css";

type Workspace = ReturnType<typeof useOpportunities>;
type Card = Workspace["cards"][number];
type Topic = Workspace["topics"][number];
type TopicDraft = Parameters<Workspace["createTopic"]>[0];
type Panel = "list" | "detail";
type FeedView = "curated" | "related" | "saved";
type Dialog =
  | { type: "create" | "record" }
  | { type: "edit" | "delete"; topic: Topic };
const kinds: Record<string, string> = {
  procurement: "采购需求",
  official_notice: "活动与公告",
  industry_trend: "行业动态",
  manual: "手动记录",
};
const followupStates: Record<string, string> = {
  open: "响应期内",
  expired: "已截止",
  result: "结果已公布",
  upcoming: "后续有安排",
  notice: "公告或待核验",
  trend: "行业观察",
  withdrawn: "暂停或终止",
};
const channels: Record<string, string> = {
  rss: "订阅源",
  web: "网页搜索",
  official: "官方来源",
};
const states: Record<string, string> = {
  ok: "可用",
  success: "可用",
  ready: "可用",
  available: "可用",
  error: "读取失败",
  failed: "读取失败",
  unavailable: "暂不可用",
  stale: "上次结果",
  empty: "暂无结果",
  disabled: "未启用",
  unconfigured: "未配置",
};
const excerptNames: Record<string, string> = {
  title: "标题",
  summary: "摘要",
  region: "地区",
  deadline: "截止时间",
  publishedAt: "发布日期",
};
const dayFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "short",
  day: "numeric",
});
const timeFormat = new Intl.DateTimeFormat("zh-CN", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const words = (s: string) => [
  ...new Set(
    s
      .split(/[，,、;；\n]+/)
      .map((v) => v.trim())
      .filter(Boolean),
  ),
];
export function opportunityDate(
  value: string | null | undefined,
  showTime = false,
) {
  if (!value) return "";
  const plainDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (plainDate) return `${plainDate[1]}年${Number(plainDate[2])}月${Number(plainDate[3])}日`;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return (showTime ? timeFormat : dayFormat).format(date);
}

function TopicForm({
  existing,
  sources,
  busy,
  error,
  save,
}: {
  existing?: Topic;
  sources: NonNullable<Workspace["sources"]>;
  busy: boolean;
  error: string;
  save: (draft: TopicDraft) => void;
}) {
  const [name, setName] = useState(existing?.name ?? "");
  const [region, setRegion] = useState(existing?.region ?? "");
  const [keywords, setKeywords] = useState(existing?.keywords.join("，") ?? "");
  const [excluded, setExcluded] = useState(
    existing?.excludeKeywords.join("，") ?? "",
  );
  const [sourceIds, setSourceIds] = useState(existing?.sourceIds ?? []);
  const [invalid, setInvalid] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || !words(keywords).length) {
      setInvalid("请填写专题名称和至少一个关注关键词。");
      return;
    }
    if (
      [words(keywords), words(excluded)].some(
        (list) => list.length > 20 || list.some((word) => word.length > 48),
      )
    ) {
      setInvalid("关注关键词和排除关键词各可填写 20 个，每个词最多 48 字。");
      return;
    }
    save({
      name: name.trim(),
      region: region.trim(),
      keywords: words(keywords),
      excludeKeywords: words(excluded),
      sourceIds,
    });
  }
  return (
    <form onSubmit={submit} className="opp-form">
      <Field label="专题名称">
        <input
          maxLength={80}
          required
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例如，校园影像服务"
        />
      </Field>
      <Field label="关注地区">
        <input
          maxLength={50}
          value={region}
          onChange={(e) => setRegion(e.target.value)}
          placeholder="例如，南京"
        />
      </Field>
      <Field label="关注关键词">
        <input
          required
          value={keywords}
          onChange={(e) => setKeywords(e.target.value)}
          placeholder="例如，校园摄影，毕业照"
        />
      </Field>
      <Field label="排除关键词">
        <input
          value={excluded}
          onChange={(e) => setExcluded(e.target.value)}
          placeholder="多个词用逗号分隔"
        />
      </Field>
      {!!sources.length && (
        <fieldset className="opp-options">
          <legend>指定来源（不勾选时使用全部）</legend>
          {["official", "agent-reach"].map((group) => {
            const entries = sources.filter((source) => (source.group ?? "official") === group);
            if (!entries.length) return null;
            return (
              <div className="opp-source-group" key={group}>
                <strong>{group === "official" ? "官方公告与订阅" : "公开检索 · Agent Reach"}</strong>
                <div>
                  {entries.map((source) => (
                    <label key={source.id}>
                      <input
                        type="checkbox"
                        checked={sourceIds.includes(source.id)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setSourceIds((old) => checked ? [...old, source.id] : old.filter((id) => id !== source.id));
                        }}
                      />
                      {source.name}
                    </label>
                  ))}
                </div>
              </div>
            );
          })}
        </fieldset>
      )}
      <Problem text={invalid || error} />
      <Action type="submit" busy={busy}>
        保存专题
      </Action>
    </form>
  );
}

function RecordForm({
  busy,
  error,
  submit,
}: {
  busy: boolean;
  error: string;
  submit: (value: Parameters<Workspace["recordOpportunity"]>[0]) => void;
}) {
  const [invalid, setInvalid] = useState("");
  return (
    <form
      className="opp-form"
      onSubmit={(e) => {
        e.preventDefault();
        const values = new FormData(e.currentTarget);
        const title = String(values.get("title") ?? "").trim(),
          url = String(values.get("url") ?? "").trim(),
          summary = String(values.get("summary") ?? "").trim();
        if (!title || (url && !opportunityUrl(url))) {
          setInvalid("请填写商机标题，并检查原文地址。");
          return;
        }
        submit({ title, url, summary });
      }}
    >
      <Field label="商机标题">
        <input
          autoFocus
          name="title"
          maxLength={400}
          required
          placeholder="这条线索涉及什么机会？"
        />
      </Field>
      <Field label="原文地址">
        <input name="url" type="url" maxLength={2048} placeholder="https://" />
      </Field>
      <Field label="记录摘要">
        <textarea
          rows={3}
          name="summary"
          maxLength={1200}
          placeholder="记下需求、时间或需要核实的事项"
        />
      </Field>
      <Problem text={invalid || error} />
      <Action busy={busy} type="submit">
        保存记录
      </Action>
    </form>
  );
}

function OpportunityDetail({
  companyId,
  projectId,
  card,
  saved,
  toggle,
  busy,
  agents,
}: {
  companyId: string;
  projectId?: string;
  card: Card;
  saved: boolean;
  toggle: () => void;
  busy: boolean;
  agents: Workspace["agents"];
}) {
  const [choice, setChoice] = useState("");
  const [showBrief, setShowBrief] = useState(false);
  const research = useOpportunityResearch(companyId, projectId, card);
  const task = research.task.data;
  const assignee = agents.find((agent) => agent.id === task?.assigneeAgentId);
  const researchPanel = useRef<HTMLElement>(null);
  const researchHeading = useRef<HTMLHeadingElement>(null);
  const researchId = useId();
  const agent = agents.some((a) => a.id === choice)
    ? choice
    : ((agents.find((a) => /研究|调研/.test(a.name)) ?? agents[0])?.id ?? "");
  const url = opportunityUrl(card.url);
  const evidence = card.evidence.filter((e) => e.quote?.trim());
  const kind = kinds[card.kind] || "商机线索";
  function openResearch() {
    const heading = researchHeading.current;
    heading?.focus({ preventScroll: true });
    researchPanel.current?.scrollIntoView({
      block: "start",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  }
  return (
    <div className="opp-reader">
      <article className="opp-article">
        <div className="opp-detail-meta">
          <span className="opp-kind" data-kind={card.kind}>
            {kind}
          </span>
          {card.statusLabel && (
            <span className="opp-status" data-state={card.status}>
              {card.statusLabel}
            </span>
          )}
          {card.regionStatus === "outside" && (
            <span className="opp-status">
              <MapPin size={11} />
              异地参考
            </span>
          )}
          <button
            type="button"
            className="opp-star"
            aria-label={saved ? "取消收藏" : "收藏商机"}
            aria-pressed={saved}
            title={saved ? "取消收藏" : "收藏商机"}
            onClick={toggle}
            disabled={busy}
          >
            <Bookmark size={18} fill={saved ? "currentColor" : "none"} />
          </button>
        </div>
        <h3 tabIndex={-1}>{card.title}</h3>
        <p className="opp-byline">
          {card.source && (
            <span className="opp-source-name">
              <BookOpen size={14} aria-hidden />
              {card.source}
            </span>
          )}
          {opportunityDate(card.publishedAt) && (
            <time dateTime={card.publishedAt ?? undefined}>
              {opportunityDate(card.publishedAt)}
            </time>
          )}
          <span className="opp-detail-actions">
            {url && (
              <a href={url} target="_blank" rel="noopener noreferrer">
                查看原文 <ExternalLink size={13} aria-hidden />
              </a>
            )}
            <button type="button" className="opp-inline" aria-controls={researchId} onClick={openResearch}>
              调研跟进 <ChevronDown size={13} aria-hidden />
            </button>
          </span>
        </p>
        {card.deadline && (
          <div className="opp-deadline">
            <Clock3 size={14} />
            截止时间{" "}
            <strong>
              {opportunityDate(card.deadline, true) || card.deadline}
            </strong>
          </div>
        )}
        {card.summary && <p className="opp-summary">{card.summary}</p>}
        {card.recommendedUse && (
          <section className="opp-next">
            <span className="opp-next-symbol" aria-hidden>
              <Compass size={20} />
            </span>
            <div>
              <h4>如何利用这条商机</h4>
              <p>{card.recommendedUse}</p>
            </div>
          </section>
        )}
        {(card.reasons.length > 0 || card.matchedKeywords.length > 0) && (
          <section className="opp-detail-section">
            <h4>入选依据</h4>
            {!!card.matchedKeywords.length && (
              <div className="opp-keywords">
                {card.matchedKeywords.map((word) => (
                  <span key={word}>{word}</span>
                ))}
              </div>
            )}
            {!!card.reasons.length && (
              <ul className="opp-reasons">
                {card.reasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            )}
          </section>
        )}
        {!!evidence.length && (
          <section className="opp-detail-section">
            <h4>原文依据</h4>
            {evidence.map((line, i) => (
              <blockquote key={i}>
                <span>{excerptNames[line.field] || "原文"}</span>
                {line.quote}
              </blockquote>
            ))}
          </section>
        )}
        <section className="opp-dispatch" ref={researchPanel} id={researchId} aria-labelledby={researchId + "-title"}>
          <div className="opp-dispatch-heading">
            <h4 id={researchId + "-title"} ref={researchHeading} tabIndex={-1}>调研跟进</h4>
            {card.researchPrompt && (
              <button
                type="button"
                className="opp-inline"
                aria-expanded={showBrief}
                onClick={() => setShowBrief((v) => !v)}
              >
                {showBrief ? "收起调研提纲" : "查看调研提纲"}
                <ChevronDown size={13} />
              </button>
            )}
          </div>
          {showBrief && card.researchPrompt && (
            <p className="opp-brief">{card.researchPrompt}</p>
          )}
          {research.task.isError ? (
            <div className="opp-research-status">
              <p className="opp-muted" role="status">暂时无法读取调研进度。</p>
              <button className="opp-inline" type="button" onClick={() => void research.task.refetch()}>重试读取</button>
            </div>
          ) : task ? (
            <>
              <div className="opp-research-status">
                <div className="opp-task-state" aria-live="polite">
                  <strong>{task.identifier || "调研任务"}</strong>
                  {assignee && <span>{assignee.name}</span>}
                  <IssueStatusBadge status={task.status} />
                </div>
                <Link
                  className="opp-task-link"
                  to={"/workbench/team/issues/" + encodeURIComponent(task.identifier || task.id)}
                >
                  查看任务与成果 <ArrowUpRight size={14} aria-hidden />
                </Link>
              </div>
              {task.status === "blocked" && <p className="opp-muted">打开任务可查看卡住的原因和员工已提交的内容。</p>}
            </>
          ) : research.task.isPending ? (
            <p className="opp-muted" role="status">正在读取调研记录…</p>
          ) : agents.length ? (
            <div className="opp-task-controls">
              <label>
                负责员工
                <select value={agent} onChange={(e) => setChoice(e.target.value)}>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
              <Action
                busy={research.dispatch.isPending}
                disabled={busy || !agent}
                onClick={() => research.dispatch.mutate(agent)}
              >
                <Send size={14} />
                派调研任务
              </Action>
            </div>
          ) : (
            <p className="opp-muted">暂无可指派的员工。</p>
          )}
          {research.dispatch.isError && <Problem text={errorText(research.dispatch.error)} />}
        </section>
      </article>
    </div>
  );
}

export function Opportunities({
  id,
  notify,
  projectId,
}: {
  id: string;
  notify: (message: string) => void;
  projectId?: string;
}) {
  const w = useOpportunities(id, notify);
  const [view, setView] = useState<FeedView>("curated");
  const savedView = view === "saved";
  const [panel, setPanel] = useState<Panel>("list");
  const [query, setQuery] = useState(""),
    [sort, setSort] = useState("match"),
    [active, setActive] = useState(""),
    [filter, setFilter] = useState("all");
  const [dialog, setDialog] = useState<Dialog | null>(null),
    [error, setError] = useState(""),
    [working, setWorking] = useState(false);
  const lock = useRef(false);
  const paneGrid = useRef<HTMLDivElement>(null);
  const stream = useRef<HTMLDivElement>(null);
  const topic = w.topics.find((t) => t.id === w.selectedTopic);
  const cards = savedView
    ? w.bookmarks
    : view === "related"
      ? w.relatedCards
      : w.cards;
  const availableKinds = [...new Set(cards.map((c) => c.kind))];
  const availableStatuses = [...new Set(cards.map((c) => c.status))];
  const term = query.trim().toLocaleLowerCase();
  const shown = cards.filter(
    (c) =>
      (filter === "all" ||
        "kind:" + c.kind === filter ||
        "status:" + c.status === filter) &&
      (!term ||
        [c.title, c.summary, c.source, ...c.matchedKeywords]
          .join(" ")
          .toLocaleLowerCase()
          .includes(term)),
  );
  if (sort === "date")
    shown.sort(
      (a, b) =>
        (Date.parse(b.publishedAt ?? "") || 0) -
        (Date.parse(a.publishedAt ?? "") || 0),
    );
  const detail = shown.find((c) => c.id === active) ?? shown[0];
  const busy = w.busy || working;
  const coverage = [
    w.screenedCount != null ? `${w.screenedCount.toLocaleString("zh-CN")} 条资料` : "",
    w.sourceCount != null ? `${w.sourceCount} 个来源` : "",
  ].filter(Boolean).join(" · ");
  function showPanel(next: Panel) {
    setPanel(next);
    const mobileControl = paneGrid.current?.querySelector(".opp-mobile-bar");
    if (!mobileControl || getComputedStyle(mobileControl).display === "none")
      return;
    requestAnimationFrame(() => {
      const target = paneGrid.current?.querySelector<HTMLElement>(
        next === "detail" ? ".opp-article h3" : ".opp-feed-title h3",
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    });
  }
  function choose(topicId: string) {
    w.setSelectedTopic(topicId);
    changeFeed("curated");
    setError("");
  }
  function changeFeed(next: FeedView) {
    setView(next);
    setQuery("");
    setFilter("all");
    setActive("");
    stream.current?.scrollTo({ top: 0 });
    showPanel("list");
  }
  function openDialog(next: Dialog) {
    setError("");
    setDialog(next);
  }
  async function perform(fn: () => Promise<unknown>, close = false) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setError("");
    try {
      await fn();
      if (close) setDialog(null);
    } catch (e) {
      setError(errorText(e));
    } finally {
      lock.current = false;
      setWorking(false);
    }
  }
  const addTopic = () => openDialog({ type: "create" });
  return (
    <section
      className="opp opp-editorial"
      data-mobile-panel={panel}
      aria-label="商机线索"
    >
      <header className="opp-header">
        <div className="opp-topic-controls" role="group" aria-label="专题筛选与管理">
          <label className="opp-topic-select">
            <span>订阅专题</span>
            <select
              aria-label="订阅专题"
              value={savedView ? "" : w.selectedTopic}
              disabled={!w.topics.length}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="" hidden>选择专题</option>
              <option value="all">全部专题</option>
              {w.topics.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <ChevronDown size={14} aria-hidden />
          </label>
          <button
            type="button"
            className="opp-icon"
            onClick={addTopic}
            title="新建专题"
            aria-label="新建专题"
          >
            <Plus size={16} />
          </button>
          {!savedView && topic && (
            <button
              type="button"
              className="opp-icon"
              onClick={() => openDialog({ type: "edit", topic })}
              title="编辑专题"
              aria-label="编辑专题"
            >
              <Settings2 size={16} />
            </button>
          )}
        </div>
        <button
          type="button"
          className="opp-saved"
          aria-pressed={savedView}
          onClick={() => changeFeed(savedView ? "curated" : "saved")}
        >
          <Bookmark size={15} aria-hidden />
          <span>我的收藏</span>
          <b>{w.bookmarks.length}</b>
        </button>
        <div className="opp-head-actions">
          <Action
            variant="outline"
            onClick={() => openDialog({ type: "record" })}
          >
            <Plus size={15} />
            记录商机
          </Action>
        </div>
      </header>
      {w.preferencesError && (
        <p role="alert" className="opp-warning">
          {String(w.preferencesError)}
        </p>
      )}
      {!dialog && error && <Problem text={error} />}
      <div className="opp-grid" ref={paneGrid}>
        <section className="opp-feed" aria-label="商机线索">
          <div className="opp-feed-title">
            <h3 tabIndex={-1}>
              {savedView ? "已收藏的线索" : view === "related" ? "更多匹配线索" : "线索列表"}
            </h3>
            {!savedView && (
              <div className="opp-refresh-note">
                {topic?.region && <span><MapPin size={12} aria-hidden />{topic.region}</span>}
                <span>{view === "related" ? "异地与历史参考" : "近 180 天"}</span>
                {w.fetchedAt && <span>更新于 {opportunityDate(w.fetchedAt, true)}</span>}
              </div>
            )}
          </div>
          {view === "related" && (
            <button
              type="button"
              className="opp-related-back"
              onClick={() => changeFeed("curated")}
            >
              <ArrowLeft size={13} />
              返回精选
            </button>
          )}
          <div className="opp-filter-row">
            <label className="opp-search">
              <Search size={15} />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索当前线索"
                aria-label="搜索当前线索"
              />
            </label>
            <button
              className="opp-icon"
              type="button"
              title="刷新线索"
              aria-label="刷新线索"
              disabled={w.refreshing}
              onClick={() =>
                void perform(async () => {
                  await w.refresh();
                })
              }
            >
              <RefreshCw size={15} className={w.refreshing ? "opc-spin" : ""} />
            </button>
          </div>
          <div className="opp-list-tools">
            <span>
              {w.loading && !shown.length
                ? "正在读取"
                : `${shown.length} 条线索`}
            </span>
            {!!availableKinds.length && (
              <select
                aria-label="筛选线索类别或状态"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">全部线索</option>
                <optgroup label="线索类别">
                  {availableKinds.map((k) => (
                    <option key={k} value={"kind:" + k}>
                      {kinds[k] || "其他线索"}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="跟进状态">
                  {availableStatuses.map((s) => (
                    <option key={s} value={"status:" + s}>
                      {followupStates[s] ||
                        cards.find((c) => c.status === s)?.statusLabel ||
                        "其他状态"}
                    </option>
                  ))}
                </optgroup>
              </select>
            )}
            <label>
              <ArrowDownWideNarrow size={13} />
              <select
                aria-label="线索排序"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="match">相关优先</option>
                <option value="date">最新优先</option>
              </select>
            </label>
          </div>
          {!savedView && w.error && (
            <p className="opp-warning" role="alert">
              {w.error}
            </p>
          )}
          <div className="opp-stream" ref={stream}>
            {shown.length > 0 && <div className="opp-results" key={w.selectedTopic + ":" + view}>
              {shown.map((c) => (
                <button
                  type="button"
                  className="opp-item"
                  key={c.id}
                  aria-pressed={detail?.id === c.id}
                  onClick={() => {
                    setActive(c.id);
                    showPanel("detail");
                    setError("");
                  }}
                >
                  <span className="opp-item-meta">
                    <span className="opp-item-type" data-kind={c.kind}>
                      {kinds[c.kind] || "商机线索"}
                    </span>
                    {c.statusLabel && (
                      <small className="opp-item-state">{c.statusLabel}</small>
                    )}
                    {w.isBookmarked(c) && (
                      <Bookmark
                        size={12}
                        fill="currentColor"
                        aria-label="已收藏"
                      />
                    )}
                  </span>
                  <strong>{c.title}</strong>
                  {c.summary && <span className="opp-preview">{c.summary}</span>}
                  <span className="opp-item-foot">
                    <span>{c.source}</span>
                    {opportunityDate(c.publishedAt) && (
                      <time>{opportunityDate(c.publishedAt)}</time>
                    )}
                    <ArrowUpRight
                      size={13}
                      className="opp-item-arrow"
                      aria-hidden
                    />
                  </span>
                </button>
              ))}
            </div>}
          </div>
          {!shown.length && (
            <div className="opp-empty" role="status">
              <Search size={23} />
              <h4>
                {w.loading
                  ? "正在读取线索…"
                  : query || filter !== "all"
                    ? "没有匹配的线索"
                    : savedView
                      ? "还没有收藏"
                      : w.error || w.preferencesError
                        ? "暂时无法读取线索"
                        : view === "related"
                          ? "暂无更多匹配线索"
                          : "暂无符合专题的线索"}
              </h4>
              {query || filter !== "all" ? (
                <button
                  className="opp-inline"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  清除筛选
                </button>
              ) : (
                view === "curated" &&
                !w.loading &&
                (w.error || w.preferencesError ? (
                  <button
                    className="opp-inline"
                    onClick={() =>
                      void perform(async () => {
                        await w.refresh();
                      })
                    }
                  >
                    重新读取
                  </button>
                ) : (
                  <button
                    className="opp-inline"
                    onClick={
                      topic
                        ? () => openDialog({ type: "edit", topic })
                        : addTopic
                    }
                  >
                    {topic ? "调整专题条件" : "新建专题"}
                  </button>
                ))
              )}
            </div>
          )}
          {view === "curated" && !query && filter === "all" &&
            (!!w.relatedCards.length || w.screenedCount != null) && (
              <button type="button" className="opp-related-link" onClick={() => changeFeed("related")}>
                <span>
                  <strong>更多匹配线索</strong>
                  <small>异地、历史及其他匹配资料</small>
                </span>
                <span>
                  {w.relatedCards.length}
                  <ArrowUpRight size={14} />
                </span>
              </button>
            )}
          {!savedView && !!w.channels.length && (
            <details className="opp-source-state">
              <summary>
                <Rss size={14} aria-hidden />
                <span>来源状态</span>
                {coverage && <small>{coverage}</small>}
                <ChevronDown size={13} />
              </summary>
              {w.channels.map((ch) => (
                <div key={ch.channel}>
                  <span>
                    <b>{ch.name || channels[ch.channel] || ch.channel}</b> ·{" "}
                    {states[ch.status] || ch.status} · {ch.count} 条
                  </span>
                  {ch.detail && <small>{ch.detail}</small>}
                </div>
              ))}
            </details>
          )}
          {!savedView && !w.channels.length && coverage && <p className="opp-source-state">{coverage}</p>}
        </section>
        <section className="opp-detail" aria-label="商机详情">
          <div className="opp-mobile-bar">
            <button className="opp-inline" onClick={() => showPanel("list")}>
              <ArrowLeft size={15} />
              返回线索
            </button>
          </div>
          {detail ? (
            <OpportunityDetail
              key={detail.id}
              companyId={id}
              projectId={projectId}
              card={detail}
              agents={w.agents}
              busy={!!busy}
              saved={w.isBookmarked(detail)}
              toggle={() => void perform(() => w.toggleBookmark(detail))}
            />
          ) : (
            <div className="opp-empty opp-detail-empty">
              <Layers3 size={26} />
              <h4>商机详情</h4>
              <p>选择一条线索，查看原文、入选依据和跟进建议。</p>
            </div>
          )}
        </section>
      </div>
      {dialog && (
        <Modal
          title={
            dialog.type === "create"
              ? "新建专题"
              : dialog.type === "edit"
                ? "编辑专题"
                : dialog.type === "delete"
                  ? "删除专题？"
                  : "记录商机"
          }
          onClose={() => {
            if (!busy) {
              setDialog(null);
              setError("");
            }
          }}
        >
          {(dialog.type === "create" || dialog.type === "edit") && (
            <>
              <TopicForm
                key={dialog.type === "edit" ? dialog.topic.id : "create"}
                existing={dialog.type === "edit" ? dialog.topic : undefined}
                sources={w.sources ?? []}
                error={error}
                busy={!!busy}
                save={(draft) =>
                  void perform(async () => {
                    if (dialog.type === "edit")
                      await w.updateTopic(dialog.topic.id, draft);
                    else await w.createTopic(draft);
                    setView("curated");
                    showPanel("list");
                  }, true)
                }
              />
              {dialog.type === "edit" && (
                <button
                  type="button"
                  className="opp-inline opp-danger"
                  disabled={!!busy}
                  onClick={() =>
                    openDialog({ type: "delete", topic: dialog.topic })
                  }
                >
                  <Trash2 size={14} />
                  删除此专题
                </button>
              )}
            </>
          )}
          {dialog.type === "delete" && (
            <div className="opp-form">
              <p>确定删除“{dialog.topic.name}”？</p>
              <Problem text={error} />
              <div className="opp-head-actions">
                <Action
                  variant="outline"
                  disabled={!!busy}
                  onClick={() => setDialog(null)}
                >
                  取消
                </Action>
                <Action
                  variant="destructive"
                  busy={!!busy}
                  onClick={() =>
                    void perform(() => w.removeTopic(dialog.topic.id), true)
                  }
                >
                  删除专题
                </Action>
              </div>
            </div>
          )}
          {dialog.type === "record" && (
            <RecordForm
              busy={!!busy}
              error={error}
              submit={(value) =>
                void perform(async () => {
                  await w.recordOpportunity(value);
                  changeFeed("saved");
                }, true)
              }
            />
          )}
        </Modal>
      )}
    </section>
  );
}
