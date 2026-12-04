import type { BudgetScopeType, HeartbeatRunStatus, RoutineRunStatus } from "@paperclipai/shared";

export const budgetScopeLabel: Record<BudgetScopeType, string> = {
  agent: "员工", project: "项目", company: "组织",
};

const states: Readonly<Record<string, string>> = {
  queued: "排队中", scheduled_retry: "等待重试", running: "执行中", succeeded: "已成功",
  interrupted: "已中断", failed: "已失败", cancelled: "已取消", timed_out: "已超时",
  received: "已接收", coalesced: "已合并", skipped: "已跳过", issue_created: "已创建任务", completed: "已完成",
} satisfies Record<HeartbeatRunStatus | RoutineRunStatus, string>;
export function runStateLabel(status: string) { return Object.hasOwn(states, status) ? states[status] : status; }

export const runSourceLabels: Record<string, string> = {
  timer: "定时触发", assignment: "任务分配", on_demand: "按需触发", automation: "自动触发",
  schedule: "计划触发", manual: "手动触发", api: "API 调用", webhook: "Webhook 回调", heartbeat: "定期检查",
};

export function auditTime(date: Date | string) {
  const timestamp = new Date(date);
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp.getTime()) / 1000));
  if (seconds < 60) return "刚刚";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} 分钟前`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} 小时前`;
  if (seconds < 86400 * 30) return `${Math.floor(seconds / 86400)} 天前`;
  return timestamp.toLocaleDateString("zh-CN");
}
