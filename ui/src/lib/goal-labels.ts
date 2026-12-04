const goalLabels: Record<string, string> = {
  company: "组织",
  team: "团队",
  agent: "员工",
  task: "任务",
  planned: "计划中",
  active: "进行中",
  achieved: "已达成",
  cancelled: "已取消",
};

export function goalLabel(value: string): string {
  return goalLabels[value] ?? value;
}
