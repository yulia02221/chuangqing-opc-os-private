import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, CircleDot, Wrench, CheckCircle2, XCircle } from "lucide-react";
import type { TranscriptEntry } from "@/adapters";
import { RunTranscriptView, type TranscriptMode } from "@/components/transcript/RunTranscriptView";
import { useLiveRunTranscripts, type RunTranscriptSource } from "@/components/transcript/useLiveRunTranscripts";
import { useNativeRunTranscripts } from "@/components/transcript/useNativeRunTranscripts";
import { activityDetails } from "./ConversationActivity";

const LOG_PAGE_BYTES = 512_000;
const EMPTY: TranscriptEntry[] = [];

export function AgentRunTimeline({ run, companyId }: { run: RunTranscriptSource; companyId: string }) {
  const [open, setOpen] = useState(true);
  const [mode, setMode] = useState<TranscriptMode>("nice");
  const nativeRun = run.runtimeMode === "native";
  const sources = useMemo(() => [run], [run]);
  const native = useNativeRunTranscripts(nativeRun ? sources : [], { companyId, enabled: open });
  const nativeEntries = native.transcriptByRun.get(run.id);
  const needsLog = !nativeRun || native.errorsByRun.has(run.id) ||
    (native.hydratedRunIds.has(run.id) && !nativeEntries?.length);
  const logs = useLiveRunTranscripts({
    runs: needsLog ? sources : [], companyId, enabled: open && needsLog, logReadLimitBytes: LOG_PAGE_BYTES,
  });
  const logEntries = logs.transcriptByRun.get(run.id);
  const useLogs = needsLog && Boolean(logEntries?.length || !nativeEntries?.length);
  const entries = (useLogs ? logEntries : nativeEntries) ?? EMPTY;
  const { steps } = useMemo(() => activityDetails(entries), [entries]);
  const active = run.status === "running";
  const waiting = run.status === "queued" || run.status === "scheduled_retry";
  const error = (needsLog && logs.errorsByRun.has(run.id)) || (nativeRun && native.errorsByRun.has(run.id) && !logEntries?.length);
  const loading = native.isInitialHydrating || (needsLog && logs.isInitialHydrating);
  const recentOnly = useLogs && logs.truncatedRunIds.has(run.id);
  const completed = steps.filter(step => step.state === "done").length;
  const failed = steps.filter(step => step.state === "failed").length;

  return <section className="opc-agent-timeline" aria-label="数字员工执行过程">
    <button type="button" className="opc-agent-timeline-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
      <span className="opc-agent-timeline-title"><CircleDot size={14} />执行过程</span>
      {steps.length > 0 && <span className="opc-agent-stats" aria-label="当前记录中的工具调用">
        <span className="opc-agent-stat"><Wrench size={12} /><strong>{steps.length}</strong> 次工具调用</span>
        {completed > 0 && <span className="opc-agent-stat opc-agent-stat--ok"><CheckCircle2 size={12} />{completed} 次成功</span>}
        {failed > 0 && <span className="opc-agent-stat opc-agent-stat--err"><XCircle size={12} />{failed} 次失败</span>}
      </span>}
    </button>
    {open && <div className="opc-agent-timeline-body">
      <div className="opc-agent-timeline-bar">
        <span className="opc-agent-timeline-hint">{waiting ? "等待执行" : recentOnly ? "最近的执行记录 · 较早步骤可在完整日志中查看" : active ? "实时执行记录" : "执行记录"}</span>
        {entries.length > 0 && <div className="opc-agent-timeline-modes">
          <button type="button" aria-pressed={mode === "nice"} className={mode === "nice" ? "is-active" : ""} onClick={() => setMode("nice")}>过程视图</button>
          <button type="button" aria-pressed={mode === "raw"} className={mode === "raw" ? "is-active" : ""} onClick={() => setMode("raw")}>原始日志</button>
        </div>}
      </div>
      {error && <p className="opc-note" role="alert">执行记录读取中断。 <button type="button" className="underline" onClick={() => { if (nativeRun) native.retry(); if (needsLog) logs.retry(); }}>重新读取</button></p>}
      {entries.length > 0 ? <RunTranscriptView entries={entries} mode={mode} streaming={active} collapseStdout
        emptyMessage="暂无执行过程" className="opc-agent-transcript" /> :
        !error && <p className="opc-note" role="status">{waiting ? "员工开始执行后，操作会显示在这里。" : loading ? "正在读取执行过程…" : "本次运行尚无可显示的执行记录。"}</p>}
    </div>}
  </section>;
}
