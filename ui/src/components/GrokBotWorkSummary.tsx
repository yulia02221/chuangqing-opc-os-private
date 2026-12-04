import { describeError } from "@/api/errors";
import { useQuery } from "@tanstack/react-query";
import { grokBotApi } from "@/api/grokBot";
import { Link } from "@/lib/router";
/** Reports observed Paperclip activity; this is not a provider availability indicator. */
export function GrokBotWorkSummary({ companyId, agentId }: { companyId: string; agentId: string }) {
  const state = useQuery({ queryKey: ["grok-binding", companyId, agentId], queryFn: ({ signal }) => grokBotApi.connection(companyId, agentId, signal), refetchInterval: 10000 });
  const data = state.data, binding = data?.binding, routine = binding?.routine;
  return <div className="space-y-2 text-sm">
    {state.error && <p role="alert" className="text-destructive">连接状态无法刷新。 {describeError(state.error).body}</p>}
    <p>{data?.recoveryNeeded ? "需要恢复" : binding?.assignment?.status === "offered" ? "等待确认" : binding?.assignment ? "在Grok Bot工作过" : routine?.verified ? "没有活动页剪工作会话" : "连接设置不完整"}</p>
    {data?.currentTask && <Link className="underline" to={`/issues/${data.currentTask.id}`}>{data.currentTask.identifier}: {data.currentTask.title}</Link>}
    <p className="text-muted-foreground">队列任务： {data?.queuedTaskCount ?? "正在检查…"}</p>
    <p className="text-muted-foreground">最后联系人： {routine?.lastContactAt ? new Date(routine.lastContactAt).toLocaleString() : "未遵守"}</p>
    <p className="text-xs text-muted-foreground">显示 Paperclip 报告的活动。 打开 Grok Bot 桌面应用程序来检查 Bot 的全部活动。</p>
  </div>;
}
