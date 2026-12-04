import { formatActivityEntityLabel, formatActivityVerb } from "@/lib/activity-format";
import { displayStatus } from "@/opc/model";
import type { AuditActionRecord } from "@/api/audit";

const verbs: Record<string, string> = {
  "opc team created": "创建了团队", "opc team updated": "更新了团队画布",
  "opc team message sent": "发送了群消息", "opc team task assigned": "在群聊中派发了任务",
  "announcement dismissed": "关闭了公告", "opc customer deleted": "删除了客户",
  "opc customer followup": "更新了客户跟进记录", "opc customer created": "创建了客户",
  "opc draft saved": "保存了草稿", "opc review requested": "提交了审核请求",
  "accepted the request on": "接受了请求",
  "added a label to": "添加了标签",
  "added credentials to": "添加了凭据",
  "answered the request on": "答复了请求",
  "approved": "批准了",
  "archived": "归档了",
  "asked for a decision on": "请求决策",
  "asked to delete stored content from": "申请删除已保存的内容",
  "attached a file to": "添加了附件",
  "attached file to": "添加了附件",
  "cancelled a handoff for": "取消了交接",
  "cancelled a queued comment on": "取消了待发评论",
  "cancelled heartbeat for": "取消了定期执行",
  "cancelled sign-in for": "取消了登录",
  "cancelled the request on": "取消了请求",
  "changed agent installs for": "调整了员工安装范围",
  "changed human access for": "调整了成员访问权限",
  "changed status on": "调整了状态",
  "checked out": "签出了",
  "cleared error on": "清除了错误",
  "cleared monitor on": "清除了监控",
  "commented on": "发表了评论",
  "completed": "完成了",
  "confirmed Google access ended for": "确认已撤销 Google 访问权限",
  "connected": "建立了连接",
  "connected credentials for": "关联了凭据",
  "continued from saved work on": "从已保存的进度继续执行",
  "continued from the last save on": "从上次保存的进度继续",
  "created": "创建了",
  "created API key for": "创建了 API 密钥",
  "created document for": "创建了文档",
  "created monitor recovery for": "创建了监控恢复任务",
  "created organization": "创建了",
  "deferred the request on": "推迟处理请求",
  "delegated credentials for": "委托了凭据",
  "deleted": "删除了",
  "deleted a comment on": "删除了评论",
  "deleted connected app content from": "删除了应用关联内容",
  "deleted document from": "删除了文档",
  "deleted stored content from": "删除了已保存内容",
  "delivered a handoff for": "交付了交接记录",
  "discarded a queued comment on": "丢弃了待发评论",
  "edited a queued comment on": "修改了待发评论",
  "escalated missing next step on": "上报了缺少后续步骤的问题",
  "escalated monitor for": "上报了监控问题",
  "escalated the recovery action on": "上报了恢复操作",
  "exhausted monitor on": "已用尽监控重试次数",
  "expired the request on": "将请求标记为过期",
  "exported the agent audit log for": "导出了员工审计日志",
  "extended agent access for": "扩展了员工访问权限",
  "failed to connect credentials for": "未能关联凭据",
  "finished credential access for": "完成了凭据授权",
  "finished setup for": "完成了配置",
  "flagged missing next step on": "标出了缺少的后续步骤",
  "handed off": "完成了交接",
  "invoked heartbeat for": "发起了定期执行",
  "is still working to save the previous run's files on": "正在保存上次执行生成的文件",
  "linked a child to": "关联了子项",
  "linked a task to": "关联了任务",
  "locked document on": "锁定了文档",
  "marked unread": "标记为未读",
  "opened a recovery action on": "发起了恢复操作",
  "partly deleted connected app content from": "部分删除了应用关联内容",
  "paused": "暂停了",
  "queued monitor recovery for": "已将监控恢复加入队列",
  "reactivated": "重新启用了",
  "read": "已读",
  "reconnected": "重新建立了连接",
  "recorded a review verdict on": "记录了审阅结论",
  "recorded cost for": "记录了费用",
  "recorded next step chosen on": "记录了后续步骤",
  "recovered saved work for": "恢复了已保存的工作",
  "refreshed actions for": "刷新了可执行操作",
  "refused recovery-on-recovery for": "拒绝了嵌套恢复操作",
  "rejected": "驳回了",
  "rejected the request on": "拒绝了请求",
  "released": "释放了",
  "removed": "移除了",
  "removed a label from": "移除了标签",
  "removed attachment from": "移除了附件",
  "reordered queued comments on": "调整了待发评论顺序",
  "reported cost for": "上报了费用",
  "requested a handoff for": "发起了交接申请",
  "requested approval": "发起了审批",
  "requested workspace recovery for": "请求恢复工作区",
  "reset session for": "重置了会话",
  "resolved the recovery action on": "处理了恢复操作",
  "resumed": "恢复了",
  "retried a handoff for": "重新尝试交接",
  "revoked credential delegation for": "撤销了凭据委托",
  "revoked credentials from": "撤销了凭据",
  "scheduled monitor on": "安排了监控",
  "skipped monitor for": "跳过了监控",
  "skipped the request on": "跳过了请求",
  "started deleting stored content from": "开始删除已保存内容",
  "stopped trying to end Google access for": "停止尝试撤销 Google 授权",
  "submitted verdicts on": "提交了判定结果",
  "system-folded stale run on": "收拢了过期的执行记录",
  "terminated": "终止了",
  "triggered monitor for": "触发了监控",
  "unlinked a task from": "取消了任务关联",
  "unlocked document on": "解锁了文档",
  "updated": "更新了",
  "updated a document on": "更新了文档",
  "updated accepted-plan decomposition on": "更新了已接受计划的任务拆分",
  "updated budget for": "更新了预算",
  "updated details on": "更新了详细信息",
  "updated document on": "更新了文档",
  "updated organization": "更新了",
  "withdrew the request on": "撤回了请求",
  "opened an app session for": "启动了应用会话",
  "was blocked from opening an app session for": "启动应用会话时被拦截",
  "discovered app actions for": "发现了应用操作",
  "approved the review on": "通过了审阅",
  "requested changes on the review on": "要求修改",
  "sent the review back to work on": "退回了审阅",
  "approved the request on": "批准了请求",
  "accepted the task suggestions on": "采纳了任务建议",
  "accepted the answers on": "采纳了回答",
  "declined the task suggestions on": "拒绝了任务建议",
  "declined the questions on": "拒绝了问题",
  "updated blockers on": "调整了阻塞项",
  "updated reviewers on": "调整了审阅人",
  "updated approvers on": "调整了审批人",
  "environment lease acquired": "获得了租约",
  "environment lease released": "释放了租约",
};

const entityLabels: Record<string, string> = {
  company: "组织", agent: "员工", goal: "目标", project: "项目", routine: "例行任务",
  heartbeat_run: "执行记录", approval: "审批", tool_connection: "连接", tool_application: "应用",
  opc_business: "企业经营", opc_team: "协作团队", issue_recovery_action: "任务恢复操作", ownership_record: "负责人记录",
  user_preference: "用户偏好", announcement: "公告", opc_customer: "客户",
  cost_event: "费用记录", environment_lease: "环境租约", issue: "任务", case: "事项",
};

export function auditEntity(record: AuditActionRecord) {
  if (record.entityType === "tool_application" && typeof record.details?.name === "string" && record.details.name.trim()) {
    return record.details.name;
  }
  if (formatActivityEntityLabel(record.entityType, record.details) === "the Google Workspace connection") {
    return "Google Workspace 连接";
  }
  return entityLabels[record.entityType] ?? record.entityType;
}

export function auditVerb(record: Pick<AuditActionRecord, "action" | "details">, options: Parameters<typeof formatActivityVerb>[2]) {
  const rendered = formatActivityVerb(record.action, record.details, options);
  if (verbs[rendered]) return verbs[rendered];
  if (record.action === "issue.updated" && record.details) {
    const details = record.details;
    const previous = typeof details._previous === "object" && details._previous !== null
      ? details._previous as Record<string, unknown> : {};
    if (typeof details.status === "string") {
      const next = displayStatus(details.status === "in_review" && details.externalConversationState === "waiting" ? "idle" : details.status);
      return typeof previous.status === "string" ? `将状态由“${displayStatus(previous.status)}”改为“${next}”` : `将状态改为“${next}”`;
    }
    if (typeof details.priority === "string") {
      const labels: Record<string, string> = { critical: "紧急", high: "高", medium: "中", low: "低" };
      const next = labels[details.priority] ?? details.priority;
      return typeof previous.priority === "string" ? `将优先级由“${labels[previous.priority] ?? previous.priority}”改为“${next}”` : `将优先级改为“${next}”`;
    }
  }
  // Persisted tool and participant names can appear inside the formatted description.
  // Match only the surrounding UI text. Leave original names and unknown events intact.
  const templates: [RegExp, string][] = [
    [/^tested (.+) on$/, "测试了 $1"], [/^used (.+) on$/, "使用了 $1"],
    [/^started a test of (.+) on$/, "开始测试 $1"], [/^was allowed to use (.+) on$/, "获准使用 $1"],
    [/^was blocked from using (.+) on$/, "使用 $1 时被拦截"], [/^asked to use (.+) on$/, "申请使用 $1"],
    [/^could not test (.+) on$/, "未能测试 $1"], [/^could not use (.+) on$/, "未能使用 $1"],
    [/^could not finish testing (.+) on$/, "未能完成对 $1 的测试"], [/^could not finish using (.+) on$/, "未能完成对 $1 的调用"],
    [/^added (reviewer|approver|blocker) (.+) to$/, "新增 $2"], [/^removed (reviewer|approver|blocker) (.+) from$/, "移除 $2"],
    [/^added (\d+) reviewers to$/, "新增 $1 位审阅人"], [/^added (\d+) approvers to$/, "新增 $1 位审批人"],
    [/^added (\d+) blockers to$/, "新增 $1 个阻塞项"], [/^removed (\d+) reviewers from$/, "移除 $1 位审阅人"],
    [/^removed (\d+) approvers from$/, "移除 $1 位审批人"], [/^removed (\d+) blockers from$/, "移除 $1 个阻塞项"],
  ];
  for (const [pattern, label] of templates) {
    if (pattern.test(rendered)) return rendered.replace(pattern, label);
  }
  return record.action;
}
