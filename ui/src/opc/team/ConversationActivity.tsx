import { useMemo, type ReactNode } from "react";
import { Check, ChevronRight, CircleAlert, Clock3, Globe, LoaderCircle, Search } from "lucide-react";
import type { TranscriptEntry } from "@/adapters";
import type { RunForIssue } from "@/api/activity";
import type { OpcChatReply } from "@paperclipai/shared";
import { TaskChatReasoningSummary } from "@/components/task-chat/TaskChatReasoningSummary";
import { latestReasoningHeadline } from "@/components/task-chat/reasoning-summary";
import { toolActivityPresentation, type ToolFamily, type ToolIcon } from "@/components/task-chat/tool-taxonomy";
import { useLiveRunTranscripts } from "@/components/transcript/useLiveRunTranscripts";
import { useNativeRunTranscripts } from "@/components/transcript/useNativeRunTranscripts";

export function isActiveChatRun(run: RunForIssue) {
  return run.status === "running" || run.status === "queued";
}

export function useConversationTranscripts(companyId: string, runs: readonly RunForIssue[]) {
  const sources = useMemo(() => runs.map(r => ({
    id: r.runId, status: r.status, createdAt: r.createdAt,
    adapterType: r.adapterType,
    runtimeMode: r.runtimeMode ?? (r.adapterType === "paperclip_runner" ? "native" as const : undefined),
    logBytes: r.logBytes,
  })), [runs]);
  const nativeRuns = useMemo(() => sources.filter(r => r.runtimeMode === "native"), [sources]);
  const logRuns = useMemo(() => sources.filter(r => r.runtimeMode !== "native"), [sources]);
  const native = useNativeRunTranscripts(nativeRuns, { companyId });
  const logs = useLiveRunTranscripts({ runs: logRuns, companyId, logReadLimitBytes: 192000, maxBytesPerRun: 300000 });
  return useMemo(
    () => new Map([...logs.transcriptByRun, ...native.transcriptByRun]),
    [logs.transcriptByRun, native.transcriptByRun],
  );
}

const toolLabels: Record<ToolFamily, string> = {
  terminal: "运行命令", grep: "搜索文件", search: "查找资料", read: "读取资料",
  edit: "更新文件", web: "查询网页", plan: "更新计划", question: "请求补充信息",
  agent: "协作处理", safety: "检查权限", image: "处理图片", wait: "等待结果",
  mcp: "调用连接的工具", other: "调用工具",
};
const runLabels: Record<string, string> = {
  queued: "等待执行", running: "正在处理", succeeded: "本轮运行结束",
  failed: "执行失败", timed_out: "执行超时", interrupted: "执行中断", cancelled: "已取消",
};
type Step = { id: string; label: string; icon: ToolIcon; state: "running" | "done" | "failed" };

export function activityDetails(entries: readonly TranscriptEntry[]) {
  const steps = new Map<string, Step>();
  const summaries = new Map<string, string>();
  let lastHeadline: string | null = null;
  for (const entry of entries) {
    if (entry.kind === "tool_call") {
      const id = entry.toolUseId ?? `${entry.ts}:${entry.name}`;
      const tool = toolActivityPresentation({ name: entry.name, operation: entry.detail?.operation });
      if (!steps.has(id)) steps.set(id, { id, label: toolLabels[tool.family], icon: tool.icon, state: "running" });
    } else if (entry.kind === "tool_result" && !entry.delta) {
      const prior = steps.get(entry.toolUseId);
      if (!prior && !entry.toolName) continue;
      const state = entry.isError ? "failed" : "done";
      if (prior) {
        steps.set(prior.id, { ...prior, state });
      } else {
        const tool = toolActivityPresentation({ name: entry.toolName });
        steps.set(entry.toolUseId, { id: entry.toolUseId, label: toolLabels[tool.family], icon: tool.icon, state });
      }
    } else if (entry.kind === "thinking" && entry.channel !== "detail") {
      // Collect user-facing thinking: "summary" (Codex/ACPX reasoning), plus
      // untagged/"unknown" entries from older runs and some adapters. Only
      // "detail" is excluded — provider raw chain-of-thought is intentionally
      // not shown. Requiring exactly "summary" used to drop everything else.
      if (!entry.text) continue; // skip lifecycle-only (started/completed) entries
      // Extract per-entry: delta chunks concatenate without separators, so a
      // single combined string would merge adjacent headlines into one.
      const entryHeadline = latestReasoningHeadline(entry.text);
      if (entryHeadline) lastHeadline = entryHeadline;
      const id = entry.itemId ?? (entry.delta ? "summary" : entry.ts);
      const previous = summaries.get(id) ?? "";
      summaries.set(id, (entry.delta ? previous + entry.text : entry.text || previous).slice(0, 3000));
    }
  }
  const summary = [...summaries.values()].join("\n\n").trim().slice(0, 3000);
  // Surface the newest provider-authored reasoning headline so the collapsed
  // activity title shows live progress even when the model streams few tokens
  // (e.g. gpt-6-luna). Raw "detail" reasoning is never collected above.
  return { steps: [...steps.values()], summary, headline: lastHeadline };
}

function progressDuration(run: RunForIssue) {
  if (!run.startedAt || !run.finishedAt) return null;
  const seconds = Math.round((Date.parse(run.finishedAt) - Date.parse(run.startedAt)) / 1000);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return seconds < 1 ? "不到 1 秒" : `${seconds} 秒`;
  return `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`;
}

function ActivityDisclosure({ active, heading, children }: { active: boolean; heading: ReactNode; children: ReactNode }) {
  return <details className="tm-activity" open={active}>
    <summary className="tm-activity-label">{heading}<ChevronRight className="tm-activity-chevron" size={13} aria-hidden /></summary>
    {children}
  </details>;
}

export function ChatReplyActivity({ reply, name }: { reply: OpcChatReply; name: string }) {
  const active = reply.status === "pending" || reply.status === "running";
  const search = reply.search;
  const steps = reply.execution?.steps ?? [];
  const tools = { read: "读取附件", calculate: "核算数据", search: "查询公开资料", create: "生成交付文件" };
  const current = steps.findLast(step => step.status === "running");
  const status = search ? {
    searching: search.kind === "news" ? "正在查新闻" : "正在搜索网页",
    done: `找到 ${search.count} 条结果`, empty: "未找到匹配结果", unavailable: "搜索来源暂不可用",
  }[search.status] : current ? tools[current.tool]
    : { pending: "等待回复", running: "正在处理", answered: reply.execution?.outputs.length ? "已交付" : "已回复", failed: "回复中断" }[reply.status];
  const Icon = reply.status === "pending" ? Clock3 : active ? LoaderCircle : search?.status === "unavailable" || reply.status === "failed" ? CircleAlert : Check;
  return <ActivityDisclosure active={active} heading={<>
    <Icon size={14} className={active && reply.status !== "pending" ? "tm-spin" : undefined} aria-hidden />
    <span>AI 执行过程 · {name} · {status}</span>
  </>}>
    <ol className="tm-activity-steps" aria-label={name + "的执行步骤"}>
      <li><Check size={13} aria-hidden /><span>收到消息</span><small>完成</small></li>
      {reply.execution?.inputs.length ? <li><Check size={13} aria-hidden /><span>{reply.execution.inputs.map(file => file.name).join("、")}</span><small>附件</small></li> : null}
      {search ? <>
        <li><Globe size={13} aria-hidden /><span>{search.kind === "news" ? "读取公开新闻" : "搜索公开网页"}{search.sources.length ? ` · ${search.sources.join("、")}` : ""}</span>
          <small data-failed={search.status === "unavailable" || undefined}>{search.status === "searching" ? "进行中" : search.status === "unavailable" ? "未连通" : "完成"}</small></li>
        {search.status === "done" || search.status === "empty" ? <li><Search size={13} aria-hidden /><span>核对并整理可打开的来源链接</span><small>{search.count} 条</small></li> : null}
      </> : steps.length ? steps.map((step, index) => {
        const StepIcon = step.status === "done" ? Check : step.status === "failed" ? CircleAlert : LoaderCircle;
        return <li key={index}><StepIcon size={13} aria-hidden /><span>{tools[step.tool]}</span>
          <small data-failed={step.status === "failed" || undefined}>{step.status === "done" ? "完成" : step.status === "failed" ? "失败" : "进行中"}</small></li>;
      }) : <li><Icon size={13} aria-hidden /><span>回复消息</span><small>{reply.status === "answered" ? "完成" : status}</small></li>}
    </ol>
  </ActivityDisclosure>;
}

export function ConversationActivity({ run, entries }: { run: RunForIssue; entries: readonly TranscriptEntry[] }) {
  const { steps, summary, headline } = useMemo(() => activityDetails(entries), [entries]);
  const detached = run.status === "running" && run.errorCode === "process_detached";
  const active = isActiveChatRun(run) && !detached;
  const current = active ? steps.findLast(step => step.state === "running") : undefined;
  const status = detached ? "执行中断" : runLabels[run.status] ?? "已结束";
  // Prefer the live reasoning headline over a generic step label while running.
  const progress = active ? (headline ?? (current ? "正在" + current.label : undefined)) : undefined;
  const label = `执行过程 · ${progress ?? status}`;
  const Icon = run.status === "queued" ? Clock3 : active ? LoaderCircle : run.status === "succeeded" ? Check : CircleAlert;
  const duration = progressDuration(run);
  const heading = <><Icon className={active && run.status === "running" ? "tm-spin" : undefined} size={14} aria-hidden />
    <span>{label}</span>{duration ? <time>{duration}</time> : null}</>;
  return <ActivityDisclosure active={active || detached} heading={heading}>
    {detached ? <p className="tm-activity-summary">员工的执行连接已断开。可以在任务详情里停止这次运行后重试。</p> : null}
    {summary ? <div className="tm-activity-summary"><span>思考摘要</span><TaskChatReasoningSummary text={summary} streaming={active} /></div> : null}
    {steps.length ? <ol className="tm-activity-steps" aria-label="工具执行步骤">
      {steps.slice(-12).map(step => {
        const StepIcon = step.icon;
        return <li key={step.id}><StepIcon width={13} height={13} aria-hidden />
          <span>{step.label}</span>
          <small data-failed={step.state === "failed" || undefined}>{step.state === "done" ? "完成" : step.state === "failed" ? "失败" : active ? "进行中" : "已结束"}</small>
        </li>;
      })}
    </ol> : !summary && !detached ? <p className="tm-activity-summary">{active ? "等待第一条执行记录。" : "本次运行提供了状态和用时记录。"}</p> : null}
  </ActivityDisclosure>;
}
