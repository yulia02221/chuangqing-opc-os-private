import type { AgentRole } from "@paperclipai/shared";

export const agentRoleNames = {
  ceo: "总负责人", cto: "技术负责人", cmo: "营销负责人", cfo: "财务负责人",
  security: "安全专员", engineer: "工程师", designer: "设计师", pm: "产品经理",
  qa: "质量审核员", devops: "运维工程师", researcher: "研究员", general: "通用员工",
} satisfies Record<AgentRole, string>;

export const statusNames: Record<string, string> = {
  todo: "待执行",
  backlog: "待安排",
  blocked: "已阻塞",
  done: "已完成",
  cancelled: "已取消",
  in_progress: "执行中",
  in_review: "审核中",
  idle: "空闲",
  running: "运行中",
  active: "已启用",
  paused: "已暂停",
  error: "异常",
  pending: "待审批",
  approved: "已批准",
  new: "待联系",
  contacted: "沟通中",
  quoted: "已报价",
  won: "已成交",
  lost: "未成交",
  confirmed: "已确认",
  delivering: "交付中",
  completed: "已完成",
  operating: "已经开始经营",
  idea: "已有创业想法",
  explore: "正在探索方向",
  queued: "排队中", scheduled_retry: "等待重试", succeeded: "已成功", failed: "已失败",
  interrupted: "已中断", timed_out: "已超时", rejected: "已驳回", planned: "计划中",
  archived: "已归档", draft: "草稿", open: "待处理", closed: "已关闭", monitoring: "监控中",
  in_queue: "排队中", pending_approval: "待审批", terminated: "已停用", ready: "就绪",
  complete: "已完成", on_hold: "已搁置", pending_board_approval: "待管理者审批",
};
export const displayStatus = (status: string) => Object.hasOwn(statusNames, status) ? statusNames[status] : status;
