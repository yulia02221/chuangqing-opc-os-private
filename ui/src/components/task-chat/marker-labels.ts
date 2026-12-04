const markerLabels: Record<string, string> = {
  "Waiting to resume": "等待恢复",
  "Runtime missing": "缺少运行环境",
  "Model unavailable": "模型不可用",
  "Swarm did not start": "协作任务未启动",
  "Swarm did not finish": "协作任务未完成",
  "Approval required": "需要审批",
  "Usage limit reached": "已达用量上限",
  "Disk full": "磁盘空间不足",
  "Run cancelled": "运行已取消",
  "Run interrupted": "运行已中断",
  "Run timed out": "运行超时",
  "Run failed": "运行失败",
  "Starting branch unavailable": "初始分支不可用",
  "Workspace restore failed": "工作区恢复失败",
  "AI connection needed": "需要连接 AI 服务",
  "Stopped": "已停止",
  "Couldn't start": "未能启动",
  "Run completed": "运行已完成"
};

export function markerLabel(value: string): string {
  return markerLabels[value] ?? value;
}
