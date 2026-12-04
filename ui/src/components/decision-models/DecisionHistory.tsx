import { useQuery } from "@tanstack/react-query";
import type { DecisionHistoryEntry } from "@paperclipai/shared";
import { decisionModelsApi } from "@/api/decision-models";
import { Link } from "@/lib/router";
import { formatDateTime, formatTokens, formatDetailedCents } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";

export function DecisionHistoryTable({ entries, fastResponse = false, fastResponsesEnabled = true }: { entries: (DecisionHistoryEntry & { publicationStatus?: string; connectionName?: string | null })[]; fastResponse?: boolean; fastResponsesEnabled?: boolean }) {
  if (!entries.length) return <p className="text-sm text-muted-foreground">{fastResponse ? "此期间没有快速回复。" : "此期间没有决策请求。"} <Link to={fastResponse && !fastResponsesEnabled ? "/company/settings/instance/experimental" : "/company/settings/connections"} className="underline underline-offset-4">{fastResponse ? fastResponsesEnabled ? "配置快速回复" : "启用实验性快速回复" : "配置决策模型"}</Link> 后即可运行测试。</p>;
  return <div className="space-y-3">
    <p className="text-xs text-muted-foreground">近期请求。输入内容不会保留。</p>
    <div className="overflow-x-auto"><table className="w-full text-sm" aria-label={fastResponse ? "快速回复" : "决策请求"}>
      <thead><tr className="border-b border-border text-muted-foreground">{["时间 / 功能", "负责人", "任务", ...(fastResponse ? ["连接"] : []), "模型", "状态", "耗时", "输入 / 输出词元", "成本"].map(label => <th key={label} className="px-3 py-2 text-left font-medium">{label}</th>)}</tr></thead>
      <tbody>{entries.map(row => <tr key={row.id} className="border-b border-border last:border-0">
        <td className="px-3 py-3"><div className="whitespace-nowrap">{formatDateTime(row.startedAt)}</div><div className="text-xs text-muted-foreground">{row.feature === "settings.test" ? "配置测试" : row.feature}</div></td>
        <td className="px-3 py-3">{row.actorType === "system" ? "系统服务" : row.userName ?? (row.responsibleUserId === "local-board" ? "董事会" : "已离开的用户")}</td>
        <td className="px-3 py-3">{row.issueId ? <Link className="underline underline-offset-4" to={`/issues/${row.issueIdentifier ?? row.issueId}`}>{row.issueIdentifier ?? "查看任务"}</Link> : "—"}</td>
        {fastResponse && <td className={`px-3 py-3 ${ANALYTICS_MASK_CLASS}`}>{row.connectionName ?? (row.connectionId ? "已移除的连接" : "—")}</td>}
        <td className="px-3 py-3 font-mono text-xs">{row.model}</td>
        <td className="px-3 py-3"><div>{row.status === "succeeded" ? "成功" : row.status === "running" ? "运行中" : row.status === "unknown" ? "待确认" : row.status === "skipped" ? "已跳过" : row.status === "pending" ? "待批准" : "失败"}</div>{row.publicationStatus && <div className="text-xs text-muted-foreground">{row.publicationStatus}</div>}{row.errorCode && <div className="text-xs text-muted-foreground">{row.errorCode.replaceAll("_", " ")}</div>}</td>
        <td className="px-3 py-3 font-mono">{row.durationMs === null ? "—" : `${(row.durationMs / 1000).toFixed(1)}s`}</td>
        <td className="whitespace-nowrap px-3 py-3 font-mono">{row.inputTokens === null ? "—" : formatTokens(row.inputTokens)} / {row.outputTokens === null ? "—" : formatTokens(row.outputTokens)}</td>
        <td className="px-3 py-3 font-mono"><div>{row.costCents === null ? "未知" : formatDetailedCents(row.costCents)}</div>{row.costStatus !== "unpriced" && row.costStatus && <span className="text-xs text-muted-foreground">{row.costStatus === "estimated" ? "估算" : "已报告"}</span>}</td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}
export function DecisionHistory({ companyId, from, to }: { companyId: string; from?: string | null; to?: string | null }) {
  const query = useQuery({ queryKey: ["decision-history", companyId, from, to], queryFn: () => decisionModelsApi.history(companyId, from, to), refetchInterval: q => q.state.data?.some(row => row.status === "running") ? 5000 : false });
  if (query.isPending) return <p className="text-sm text-muted-foreground">正在加载决策请求…</p>;
  if (query.error) return <div role="alert" className="space-y-2"><p className="text-sm text-destructive">无法加载决策请求。</p><Button variant="outline" onClick={() => void query.refetch()}>重试</Button></div>;
  return <DecisionHistoryTable entries={query.data ?? []} />;
}
