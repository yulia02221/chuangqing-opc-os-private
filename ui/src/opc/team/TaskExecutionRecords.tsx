import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, ChevronDown, History } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import type { Issue } from "@paperclipai/shared";
import { activityApi, type RunForIssue } from "@/api/activity";
import { agentsApi } from "@/api/agents";
import { heartbeatsApi } from "@/api/heartbeats";
import { issuesApi } from "@/api/issues";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { IssueStatusBadge, StatusBadge } from "@/components/StatusBadge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useCompany } from "@/context/CompanyContext";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { queryKeys } from "@/lib/queryKeys";
import { formatDateTime } from "@/lib/utils";
import { TEAM_WORKBENCH_PATH } from "../team-routes";
import { AgentRunTimeline } from "./AgentRunTimeline";

const pending = (status: string) => ["queued", "running", "scheduled_retry"].includes(status);

function RunRecord({ run, employee, expanded, onSelect, companyId, taskIssueRef }: {
  run: RunForIssue; employee: string; expanded: boolean; onSelect: () => void; companyId: string; taskIssueRef: string;
}) {
  const details = useQuery({
    queryKey: queryKeys.runDetail(run.runId),
    queryFn: () => heartbeatsApi.get(run.runId),
    enabled: expanded,
    refetchInterval: expanded && pending(run.status) ? 5000 : false,
  });
  const detailsView = useQueryView(details);
  const full = detailsView.kind !== "error" && details.data?.id === run.runId && details.data.companyId === companyId && details.data.agentId === run.agentId ? details.data : undefined;
  const error = full?.error || run.error;
  const code = full?.errorCode || run.errorCode;
  const started = full?.startedAt ?? run.startedAt;
  const finished = full?.finishedAt ?? run.finishedAt;
  const status = pending(run.status) && full ? full.status : run.status;
  const panelId = "opc-task-run-" + run.runId;

  return <li className="overflow-hidden rounded-xl border border-border bg-card">
    <button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={onSelect}
      className="flex w-full items-center gap-3 px-3 py-3 text-left hover:bg-accent/40 focus-visible:outline-ring">
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{employee}</span>
        <span className="block text-xs text-muted-foreground">{formatDateTime(started ?? run.createdAt)}</span></span>
      <span className="text-xs text-muted-foreground">本轮运行</span><StatusBadge status={status} /><ChevronDown size={15} className={expanded ? "rotate-180" : ""} aria-hidden />
    </button>
    {expanded && <div className="grid min-w-0 gap-3 border-t border-border px-3 py-3 text-sm" id={panelId}>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">执行编号</dt><dd className="break-all font-mono text-xs">{run.runId}</dd>
        <dt className="text-muted-foreground">创建时间</dt><dd>{formatDateTime(run.createdAt)}</dd>
        {started && <><dt className="text-muted-foreground">开始时间</dt><dd>{formatDateTime(started)}</dd></>}
        {finished && <><dt className="text-muted-foreground">结束时间</dt><dd>{formatDateTime(finished)}</dd></>}
        {run.environment?.name && <><dt className="text-muted-foreground">执行环境</dt><dd className="break-words">{run.environment.name}</dd></>}
        {code && <><dt className="text-muted-foreground">错误代码</dt><dd className="break-all font-mono text-xs">{code}</dd></>}
        {run.failureCause && run.failureCause !== code && <><dt className="text-muted-foreground">失败原因</dt><dd className="break-words">{run.failureCause}</dd></>}
        {full?.exitCode != null && <><dt className="text-muted-foreground">退出码</dt><dd>{full.exitCode}</dd></>}
      </dl>
      {error && <div><strong className="text-xs text-destructive">执行错误</strong><p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words">{error}</p></div>}
      {!details.data && detailsView.kind !== "error" && <p role="status" className="text-xs text-muted-foreground">正在读取执行详情…</p>}
      {details.data && !full && detailsView.kind !== "error" && <p role="alert" className="text-xs text-muted-foreground">无法核对此次执行的详情。</p>}
      {detailsView.kind === "error" && <QueryErrorState error={details.error} action="读取执行详情" onRetry={detailsView.retry} />}
      <AgentRunTimeline
        companyId={companyId}
        run={{ id: run.runId, status, adapterType: run.adapterType, logBytes: full?.logBytes ?? run.logBytes,
          runtimeMode: run.runtimeMode ?? (run.adapterType === "paperclip_runner" ? "native" : "legacy") }}
      />
      <Link className="inline-flex w-fit items-center gap-1 text-sm font-medium text-primary hover:underline"
        state={{ taskIssueRef }}
        to={TEAM_WORKBENCH_PATH + "/activity/agents/" + encodeURIComponent(run.agentId) + "/runs/" + encodeURIComponent(run.runId)}>
        打开完整执行日志<ArrowUpRight size={14} aria-hidden />
      </Link>
    </div>}
  </li>;
}

function HistoryList({ issue }: { issue: Issue }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [limit, setLimit] = useState(15);
  const runs = useQuery({
    queryKey: queryKeys.issues.runs(issue.id),
    queryFn: () => activityApi.runsForIssue(issue.id),
    refetchInterval: q => issue.status === "in_progress" || q.state.data?.some(r => pending(r.status)) ? 5000 : 15000,
  });
  const roster = useQuery({
    queryKey: queryKeys.agents.list(issue.companyId),
    queryFn: () => agentsApi.list(issue.companyId),
    enabled: !!runs.data?.length,
  });
  const runsView = useQueryView(runs);
  const employees = new Map(roster.data?.map(agent => [agent.id, agent.name]));
  const sorted = [...(runs.data ?? [])].sort((a, b) =>
    Date.parse(b.startedAt ?? b.createdAt) - Date.parse(a.startedAt ?? a.createdAt) || b.runId.localeCompare(a.runId));
  return <>
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1"><p className="text-xs text-muted-foreground">{issue.identifier}</p><h3 className="break-words text-base font-semibold">{issue.title}</h3></div>
      <IssueStatusBadge status={issue.status} displayStatus={issue.displayStatus} blockerAttention={issue.blockerAttention} externalConversationState={issue.externalConversationState} />
    </header>
    {runsView.kind === "error" ? <QueryErrorState error={runs.error} action="读取任务执行记录" onRetry={runsView.retry} />
      : !runs.data ? <p role="status" className="text-sm text-muted-foreground">正在读取执行记录…</p>
      : sorted.length ? <>
        <p className="text-xs text-muted-foreground">共 {sorted.length} 次执行</p>
        <ul className="grid gap-2">{sorted.slice(0, limit).map(run =>
          <RunRecord key={run.runId} run={run} companyId={issue.companyId} taskIssueRef={issue.identifier ?? issue.id}
            employee={employees.get(run.agentId) ?? `员工 ${run.agentId.slice(0, 8)}`}
            expanded={expanded === run.runId} onSelect={() => setExpanded(expanded === run.runId ? null : run.runId)} />)}</ul>
        {limit < sorted.length && <Button variant="outline" onClick={() => setLimit(limit + 15)}>查看更多记录</Button>}
      </> : <div className="rounded-xl border border-dashed border-border p-5 text-center"><p className="text-sm font-medium">这项任务还没有执行记录</p>
        <p className="mt-1 text-xs text-muted-foreground">员工开始执行后，可在这里查看进度和结果。</p></div>}
  </>;
}

function TaskHistory({ issueRef }: { issueRef: string }) {
  const { selectedCompanyId } = useCompany();
  const issue = useQuery({ queryKey: queryKeys.issues.detail(issueRef), queryFn: () => issuesApi.get(issueRef), refetchInterval: 15000 });
  const issueView = useQueryView(issue);
  if (issueView.kind === "error") return <QueryErrorState error={issue.error} action="读取任务状态" onRetry={issueView.retry} />;
  if (!issue.data) return <p role="status" className="text-sm text-muted-foreground">正在读取任务…</p>;
  if (issue.data.companyId !== selectedCompanyId) return <p role="alert">当前组织中找不到这项任务。</p>;
  return <HistoryList key={issue.data.id} issue={issue.data} />;
}

export function TaskExecutionRecords({ issueRef }: { issueRef: string }) {
  const [search, setSearch] = useSearchParams();
  const open = search.get("taskRuns") === "1";
  function toggle(next: boolean) {
    const params = new URLSearchParams(search);
    if (next) params.set("taskRuns", "1");
    else params.delete("taskRuns");
    setSearch(params, { replace: true, preventScrollReset: true });
  }
  return <Dialog open={open} onOpenChange={toggle}>
    <DialogTrigger asChild><Button variant="outline" size="sm" className="ml-auto shrink-0"><History size={15} aria-hidden />执行记录</Button></DialogTrigger>
    <DialogContent aria-describedby={undefined} className={"max-h-[82dvh] overflow-y-auto sm:max-w-xl " + ANALYTICS_MASK_CLASS}>
      <DialogHeader><DialogTitle>任务执行记录</DialogTitle></DialogHeader>
      {open && <TaskHistory issueRef={issueRef} />}
    </DialogContent>
  </Dialog>;
}
