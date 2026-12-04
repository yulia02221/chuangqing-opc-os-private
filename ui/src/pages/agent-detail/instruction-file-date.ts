import type { AgentInstructionsFileSummary } from "@paperclipai/shared";
const dateLabel = new Intl.DateTimeFormat("zh-CN", { dateStyle: "long" });

/** Missing historical metadata must never become an invented creation date. */
export function instructionFileDateLabel(file?: Pick<AgentInstructionsFileSummary, "createdAt" | "updatedAt"> | null) {
  if (file?.updatedAt && Number.isFinite(Date.parse(file.updatedAt))) return `更新于 ${dateLabel.format(new Date(file.updatedAt))}`;
  if (file?.createdAt && Number.isFinite(Date.parse(file.createdAt))) return `创建于 ${dateLabel.format(new Date(file.createdAt))}`;
  return "暂无日期记录";
}
