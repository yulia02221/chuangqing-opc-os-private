import { createHash } from "node:crypto";
import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { afterTransactionCommit, agents, authUsers, issues, issueComments, opcChatReplies, opcTeamMessages, opcTeams, type Db } from "@paperclipai/db";
import {
  opcTeamCreateSchema, opcTeamUpdateSchema, opcTeamMessageSchema, isOpcCollectiveChat, opcChatMentions,
  type OpcTeam, type OpcTeamMessage, type OpcTeamMessageInput, type OpcTeamMessagesPage,
  type OpcTeamUpdate, type OpcTeamWrite, type OpcDirectTaskInput, type OpcDirectTaskReceipt,
  type OpcChatWorkRecord,
} from "@paperclipai/shared";
import type { Request } from "express";
import type { StorageService } from "../storage/types.js";
import { conflict, forbidden, notFound, unprocessable } from "../errors.js";
import { accessService } from "./access.js";
import { logActivity, publishActivity, type ActivityPublication, type LogActivityInput } from "./activity-log.js";
import { approvalReadSqlCondition, authorizationDeniedDetails, issueReadSqlCondition } from "./authorization.js";
import { queueIssueAssignmentWakeup, type IssueAssignmentWakeupDeps } from "./issue-assignment-wakeup.js";
import { issueService } from "./issues.js";
import { presentOpcChatReply } from "./opc-chat.js";
import { opcGroupTaskVisibility } from "./opc-chat-files.js";
import { fileFingerprint, fileNames, withOpcTaskFiles, type OpcTaskFile } from "./opc-task-files.js";
import { completedChatAnswer, newChatExecution, storeChatFiles } from "./opc-chat-execution.js";

type Actor = Request["actor"];
type TeamRow = typeof opcTeams.$inferSelect;
const scope = (companyId: string, id: string) => and(eq(opcTeams.companyId, companyId), eq(opcTeams.id, id));
const requestHash = (data: unknown) => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const operatorId = (actor: Actor) => actor.userId ?? "local-board";
const presentTeam = (row: TeamRow): OpcTeam => ({
  id: row.id, companyId: row.companyId, name: row.name, description: row.description,
  members: row.members, center: row.center, viewport: row.viewport,
  createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
});

async function teamRow(store: Db, companyId: string, id: string, lock = false) {
  const query = store.select().from(opcTeams).where(scope(companyId, id)).limit(1);
  const [row] = await (lock ? query.for("update") : query);
  if (!row) throw notFound("团队不存在");
  return row;
}
async function members(store: Db, companyId: string, ids: string[]) {
  return store.select({ id: agents.id, name: agents.name, status: agents.status }).from(agents)
    .where(and(eq(agents.companyId, companyId), inArray(agents.id, ids))).orderBy(asc(agents.id)).for("share");
}
async function validateRoster(store: Db, companyId: string, roster: TeamRow["members"]) {
  const rows = await members(store, companyId, roster.map((m) => m.agentId));
  if (rows.length !== roster.length || rows.some((row) => ["terminated", "pending_approval"].includes(row.status))) {
    throw unprocessable("请选择本组织内已获准工作的员工");
  }
}
async function recordActivity(store: Db, input: LogActivityInput) {
  const publications: ActivityPublication[] = [];
  await logActivity(store, input, publications);
  afterTransactionCommit(() => publications.forEach(publishActivity));
}
async function audit(store: Db, companyId: string, actor: Actor, action: string, entityId: string, issueId?: string) {
  await recordActivity(store, {
    companyId, actorId: operatorId(actor), actorType: "user", entityId, entityType: "opc_team", action, issueId, details: { teamId: entityId, issueId },
  });
}
function checkReplay(previousHash: string, hash: string) {
  if (previousHash !== hash) throw conflict("该请求编号已用于其他内容");
}

// Only comments written by the designated employee on this exact, group-created work item
// can enter the chat. A private task, a personal chat or a deleted comment never appears.
async function feed(store: Db, actor: Actor, companyId: string, teamId: string, selection: { id?: string; before?: string; limit: number; readableApprovals?: SQL<boolean> }) {
  const visible = await issueReadSqlCondition(store, actor);
  const conditions: SQL[] = [];
  if (selection.id) conditions.push(sql`f.id = ${selection.id}::uuid`);
  if (selection.before) conditions.push(sql`(f.at, f.id) < (select at, id from feed where id = ${selection.before}::uuid)`);
  const result = await store.execute(sql`
    with scoped as (
      select * from opc_team_messages where company_id = ${companyId}::uuid and team_id = ${teamId}::uuid
    ), visible_issues as (
      select issues.id, identifier, title, status, origin_kind from issues
      join scoped s on s.issue_id = issues.id
      where issues.company_id = ${companyId}::uuid and ${opcGroupTaskVisibility}
        and ${visible}
    ), feed as (
      select m.id, m.team_id as "teamId", m.company_id as "companyId", m.kind, m.body,
        m.author_user_id as "authorUserId", null::uuid as "authorAgentId", m.author_name as "authorName",
        m.created_at as at, m.request_id as "requestId", i.id as "issueId", i.identifier as "issueIdentifier",
        i.title as "issueTitle", i.status as "issueStatus",
        case when m.kind = 'task' then m.recipient_agent_id end as "assigneeAgentId",
        case when m.kind = 'text' then m.recipient_agent_id end as "recipientAgentId", m.reply_to_id as "replyToId",
        null::jsonb as approval, false as "legacyTaskReply", null::jsonb as work
      from scoped m left join visible_issues i on i.id = m.issue_id
      union all
      select c.id, m.team_id, m.company_id, 'text', c.body, null, a.id, a.name, c.created_at,
        null, null, null, null, null, null, null, m.id, null, i.origin_kind = 'opc_team_chat', null
      from scoped m join visible_issues i on i.id = m.issue_id
      join issue_comments c on c.issue_id = i.id and c.company_id = m.company_id
        and c.author_agent_id = m.recipient_agent_id and c.deleted_at is null
      join agents a on a.id = c.author_agent_id and a.company_id = m.company_id
      union all
      select r.id, m.team_id, m.company_id, 'text', r.body, null, a.id, a.name, r.finished_at,
        null, null, null, null, null, null, null, m.id, null, false, r.search_progress
      from scoped m join opc_chat_replies r on r.group_message_id = m.id and r.company_id = m.company_id
        and r.status = 'answered' and r.body is not null
      join agents a on a.id = r.agent_id and a.company_id = m.company_id
      ${selection.readableApprovals ? sql`
        union all
        select approvals.id, ${teamId}::uuid, approvals.company_id, 'approval', '', null, null, '审批',
          greatest(approvals.updated_at, linked.created_at), null, linked.id, linked.identifier, linked.title,
          linked.status, null, null, null, jsonb_build_object('type', approvals.type, 'status', approvals.status), false, null
        from (
          select distinct on (ia.approval_id) ia.approval_id, ia.created_at, i.id, i.identifier, i.title, i.status
          from visible_issues i join issue_approvals ia on ia.issue_id = i.id and ia.company_id = ${companyId}::uuid
          order by ia.approval_id, ia.created_at, i.id
        ) linked
        join approvals on approvals.id = linked.approval_id and approvals.company_id = ${companyId}::uuid
        where ${selection.readableApprovals}
      ` : sql``}
    )
    select f.* from feed f ${conditions.length ? sql`where ${sql.join(conditions, sql` and `)}` : sql``}
    order by f.at desc, f.id desc limit ${selection.limit}
  `);
  const records = result.map((record) => {
    const { at, work, ...fields } = record;
    const execution = work as OpcChatWorkRecord | null;
    if (execution?.kind === "execution" && execution.outputs.length) {
      fields.body = completedChatAnswer(companyId, fields.id as string, fields.body as string, execution.outputs);
    }
    return { ...fields, createdAt: new Date(at as Date | string).toISOString() } as OpcTeamMessage;
  });
  const parents = records.filter(record => record.authorUserId && record.kind === "text" && !record.issueId);
  if (!parents.length) return records;
  const rows = await store.select().from(opcChatReplies).where(and(eq(opcChatReplies.companyId, companyId),
    inArray(opcChatReplies.groupMessageId, parents.map(record => record.id)))).orderBy(asc(opcChatReplies.createdAt), asc(opcChatReplies.id));
  const byParent = new Map<string, NonNullable<OpcTeamMessage["replies"]>>();
  for (const reply of rows) {
    const id = reply.groupMessageId!;
    const replies = byParent.get(id) ?? [];
    replies.push(presentOpcChatReply(reply));
    byParent.set(id, replies);
  }
  for (const parent of parents) {
    parent.replies = byParent.get(parent.id);
    if ((parent.replies?.length ?? 0) > 1) parent.recipientAgentId = null;
  }
  return records;
}

export function opcTeamsService(db: Db, heartbeat: () => IssueAssignmentWakeupDeps = () => ({
  wakeup: async (agentId, options) => (await import("./heartbeat.js")).heartbeatService(db).wakeup(agentId, options),
}), storage?: StorageService) {
  const transaction = <T>(fn: (store: Db) => Promise<T>) => db.transaction((tx) => fn(tx as unknown as Db));
  function wake(companyId: string, userId: string, issue: { id: string; assigneeAgentId: string | null; status: string }, wakeCommentId?: string | null) {
    afterTransactionCommit(() => { void queueIssueAssignmentWakeup({ heartbeat: heartbeat(), issue,
      reason: "issue_assigned", mutation: "create", contextSource: "opc.team", requestedByActorType: "user",
      requestedByActorId: userId, responsibleUserId: userId, requestedByActorCompanyId: companyId, wakeCommentId }); });
  }
  async function canAssign(store: Db, companyId: string, agentId: string, actor: Actor) {
    const assignment = { projectId: null, assigneeAgentId: agentId, assigneeUserId: null, parentIssueId: null };
    const decision = await accessService(store).decide({ actor, action: "tasks:assign",
      resource: { type: "issue", companyId, ...assignment }, scope: assignment });
    if (!decision.allowed) throw forbidden(decision.explanation, authorizationDeniedDetails(decision));
  }
  return {
    directTask(companyId: string, agentId: string, actor: Actor, data: OpcDirectTaskInput, files: readonly OpcTaskFile[] = []) {
      const userId = operatorId(actor);
      const hash = requestHash([agentId, data.conversationId, data.title, data.body, ...(files.length ? [fileFingerprint(files)] : [])]);
      const requestKey = "opc-direct:" + data.requestId;
      return withOpcTaskFiles(db, storage, companyId, files, async (store, attach) => {
        await store.execute(sql`select pg_advisory_xact_lock(hashtextextended(${companyId + ":" + userId + ":" + requestKey}, 0))`);
        const [chat] = await store.select().from(issues).where(and(eq(issues.companyId, companyId), eq(issues.id, data.conversationId),
          eq(issues.conversationAgentId, agentId), eq(issues.conversationUserId, userId), await issueReadSqlCondition(store, actor))).for("update");
        if (!chat || chat.hiddenAt) throw notFound("私聊不存在");
        const access = await accessService(store).decide({ actor, action: "issue:comment", resource: {
          type: "issue", companyId, issueId: chat.id, projectId: chat.projectId, status: chat.status,
          assigneeAgentId: chat.assigneeAgentId, assigneeUserId: chat.assigneeUserId,
        } });
        if (!access.allowed) throw forbidden(access.explanation, authorizationDeniedDetails(access));
        const [old] = await store.select().from(issues).where(and(eq(issues.companyId, companyId), eq(issues.originId, data.requestId),
          eq(issues.originKind, "opc_direct_task"), eq(issues.createdByUserId, userId))).limit(1);
        const receipt = (issue: typeof issues.$inferSelect, commentId: string): OpcDirectTaskReceipt => ({
          issueId: issue.id, issueIdentifier: issue.identifier, issueTitle: issue.title, issueStatus: issue.status, assigneeAgentId: issue.assigneeAgentId, commentId,
        });
        if (old) {
          checkReplay(old.originFingerprint ?? "", hash);
          const readable = await accessService(store).decide({ actor, action: "issue:read", resource: { type: "issue", companyId, issueId: old.id } });
          if (!readable.allowed || old.hiddenAt) throw notFound("任务不存在");
          const [comment] = await store.select().from(issueComments).where(and(eq(issueComments.issueId, chat.id),
            eq(issueComments.companyId, companyId), eq(issueComments.authorUserId, userId), eq(issueComments.clientRequestId, requestKey)));
          if (!comment || comment.deletedAt) throw conflict("任务已派发，原私聊记录已移除");
          return { receipt: receipt(old, comment.id), replay: true };
        }
        const [agent] = await members(store, companyId, [agentId]);
        if (!agent || ["paused", "pending_approval", "terminated"].includes(agent.status)) throw unprocessable("员工目前无法接收任务");
        await canAssign(store, companyId, agentId, actor);
        const svc = issueService(store);
        const task = await svc.create(companyId, { title: data.title, description: data.body, visibility: "private",
          createdByUserId: userId, responsibleUserId: userId, assigneeAgentId: agentId, status: "todo", allowDuplicate: true,
          originKind: "opc_direct_task", originId: data.requestId, originFingerprint: hash,
          ...(files.length ? { workspaceSelection: { kind: "task_directory" }, workspaceSelectionSource: "channel", workspaceSelectionActor: actor } : {}),
          conversationHandoff: { conversationId: chat.id, sessionGeneration: chat.conversationSessionGeneration },
        });
        const wakeCommentId = await attach(task.id, userId, data.body || data.title);
        const comment = await svc.addComment(chat.id, ["已派发任务：" + data.title, fileNames(files)].filter(Boolean).join("\n"), { userId }, {
          clientRequestId: requestKey, metadata: { version: 1, sections: [{ rows: [{ type: "issue_link", issueId: task.id, identifier: task.identifier, label: "已派发的任务" }] }] },
        }, store);
        await recordActivity(store, { companyId, actorType: "user", actorId: userId, action: "issue.created", entityType: "issue", entityId: task.id, issueId: task.id });
        await recordActivity(store, { companyId, actorType: "user", actorId: userId, action: "issue.comment_added", entityType: "issue", entityId: chat.id,
          issueId: chat.id, details: { commentId: comment.id, conversationUserId: userId } });
        wake(companyId, userId, task, wakeCommentId);
        return { receipt: receipt(task, comment.id), replay: false };
      });
    },
    async list(companyId: string) {
      const rows = await db.select().from(opcTeams).where(eq(opcTeams.companyId, companyId)).orderBy(asc(opcTeams.createdAt), asc(opcTeams.id));
      return rows.map(presentTeam);
    },
    create(companyId: string, actor: Actor, input: OpcTeamWrite) {
      const { requestId, ...fields } = opcTeamCreateSchema.parse(input);
      const userId = operatorId(actor);
      const hash = requestHash(fields);
      return transaction(async (store) => {
        // Concurrent retries synchronize before validating the roster, even if a previous
        // successful request was followed by a roster edit or an employee's departure.
        await store.execute(sql`select pg_advisory_xact_lock(hashtextextended(${companyId + ":" + userId + ":" + requestId}, 0))`);
        const [prior] = await store.select().from(opcTeams).where(and(eq(opcTeams.companyId, companyId), eq(opcTeams.creatorId, userId), eq(opcTeams.requestId, requestId)));
        if (prior) { checkReplay(prior.requestHash, hash); return { team: presentTeam(prior), replay: true }; }
        await validateRoster(store, companyId, fields.members);
        const [row] = await store.insert(opcTeams).values({ ...fields, companyId, creatorId: userId, requestId, requestHash: hash }).returning();
        await audit(store, companyId, actor, "opc.team.created", row!.id);
        return { team: presentTeam(row!), replay: false };
      });
    },
    update(companyId: string, teamId: string, actor: Actor, input: OpcTeamUpdate) {
      const { expectedUpdatedAt, ...fields } = opcTeamUpdateSchema.parse(input);
      return transaction(async (store) => {
        const row = await teamRow(store, companyId, teamId, true);
        if (row.updatedAt.getTime() !== new Date(expectedUpdatedAt).getTime()) throw conflict("团队已被更新，请刷新后重试");
        await validateRoster(store, companyId, fields.members);
        const [saved] = await store.update(opcTeams).set({ ...fields, updatedAt: new Date(Math.max(Date.now(), row.updatedAt.getTime() + 1)) })
          .where(scope(companyId, teamId)).returning();
        await audit(store, companyId, actor, "opc.team.updated", teamId);
        return presentTeam(saved!);
      });
    },
    async messages(companyId: string, teamId: string, actor: Actor, before: string | undefined, limit: number): Promise<OpcTeamMessagesPage> {
      await teamRow(db, companyId, teamId);
      const access = await accessService(db).decide({ actor, action: "company_scope:read", resource: { type: "company", companyId } });
      const readableApprovals = access.allowed ? await approvalReadSqlCondition(db, actor) : undefined;
      if (before && !(await feed(db, actor, companyId, teamId, { id: before, limit: 1, readableApprovals })).length) throw notFound("消息不存在");
      const rows = await feed(db, actor, companyId, teamId, { before, limit: limit + 1, readableApprovals });
      return { messages: rows.slice(0, limit).reverse(), hasMore: rows.length > limit };
    },
    send(companyId: string, teamId: string, actor: Actor, input: OpcTeamMessageInput, files: readonly OpcTaskFile[] = []) {
      const data = opcTeamMessageSchema.parse(input);
      const hash = requestHash(files.length ? [data, fileFingerprint(files)] : data);
      const userId = operatorId(actor);
      return withOpcTaskFiles(db, storage, companyId, files, async (store, attach, put) => {
        const team = await teamRow(store, companyId, teamId, true);
        const [prior] = await store.select().from(opcTeamMessages).where(and(eq(opcTeamMessages.teamId, teamId),
          eq(opcTeamMessages.companyId, companyId), eq(opcTeamMessages.authorUserId, userId), eq(opcTeamMessages.requestId, data.requestId)));
        if (prior) {
          checkReplay(prior.requestHash, hash);
          const jobs = await store.select({ id: opcChatReplies.id }).from(opcChatReplies).where(and(
            eq(opcChatReplies.companyId, companyId), eq(opcChatReplies.groupMessageId, prior.id), eq(opcChatReplies.status, "pending")));
          return { message: (await feed(store, actor, companyId, teamId, { id: prior.id, limit: 1 }))[0]!, replyIds: jobs.map(job => job.id), replay: true };
        }
        const rows = await members(store, companyId, team.members.map((m) => m.agentId));
        const available = rows.filter((row) => !["terminated", "pending_approval", "paused"].includes(row.status));
        const replyId = data.kind === "text" ? data.replyToId : undefined;
        const replied = replyId ? (await feed(store, actor, companyId, teamId, { id: replyId, limit: 1 }))[0] : undefined;
        if (replyId && !replied) throw notFound("引用的消息不在此群聊中");
        const [user] = await store.select({ name: authUsers.name }).from(authUsers).where(eq(authUsers.id, userId)).limit(1);
        const authorName = user?.name || (userId === "local-board" ? "创始人" : "团队成员");
        if (data.kind === "text") {
          const mentions = opcChatMentions(data.body, rows, data.recipientAgentId);
          if (mentions.unmatchedLeading) throw unprocessable("未找到提到的群成员");
          const broadcast = mentions.all || (!mentions.ids.length && isOpcCollectiveChat(data.body));
          const lastSpeaker = !broadcast && !mentions.ids.length && !data.recipientAgentId && !replied
            ? (await feed(store, actor, companyId, teamId, { limit: 12 }))
              .find(m => m.authorAgentId && !m.legacyTaskReply && available.some(agent => agent.id === m.authorAgentId))?.authorAgentId
            : null;
          const recipients = broadcast ? team.members.filter(m => available.some(agent => agent.id === m.agentId)).map(m => m.agentId)
            : mentions.ids.length ? mentions.ids
            : [data.recipientAgentId ?? replied?.authorAgentId ?? replied?.recipientAgentId ??
              lastSpeaker ??
              team.members.find(m => available.some(agent => agent.id === m.agentId))?.agentId];
          if (!recipients.length || recipients.some(id => !available.some(agent => agent.id === id))) {
            throw unprocessable("提到的员工当前无法回复，请检查群成员状态");
          }
          const ids = recipients as string[];
          if (files.length && ids.length !== 1) throw unprocessable("请选择一位员工处理附件。");
          // The existing group send permission also applies to model-backed replies.
          for (const id of ids) await canAssign(store, companyId, id, actor);
          const [saved] = await store.insert(opcTeamMessages).values({
            companyId, teamId, requestId: data.requestId, requestHash: hash, kind: "text", body: data.body,
            authorUserId: userId, authorName, recipientAgentId: ids[0]!, replyToId: data.replyToId,
          }).returning({ id: opcTeamMessages.id });
          const execution = files.length ? newChatExecution(await storeChatFiles(put, saved!.id, files)) : null;
          const jobs = await store.insert(opcChatReplies).values(ids.map(agentId => ({ companyId, agentId, groupMessageId: saved!.id, search: execution })))
            .returning({ id: opcChatReplies.id });
          await audit(store, companyId, actor, "opc.team.message_sent", teamId);
          return { message: (await feed(store, actor, companyId, teamId, { id: saved!.id, limit: 1 }))[0]!,
            replyIds: jobs.map(job => job.id), replay: false };
        }
        const selected = available.find((row) => row.id === data.assigneeAgentId);
        if (!selected) throw unprocessable("请选择团队中可接收工作的员工");
        await canAssign(store, companyId, selected.id, actor);
        const title = data.title ?? data.body.split("\n")[0]!.slice(0, 160);
        const teamContext = [
          "团队：" + team.name, team.description && "团队职能：" + team.description,
          "成员分工：\n" + team.members.map((member) => (rows.find((a) => a.id === member.agentId)?.name ?? "已移除员工") + "：" + (member.role || "未设置")).join("\n"),
          "你在此工作项下发表的公开评论会同步至团队群聊。",
        ].filter(Boolean).join("\n");
        const issue = await issueService(store).create(companyId, {
          title, description: [data.body || title, teamContext].join("\n\n"), assigneeAgentId: selected.id, createdByUserId: userId, responsibleUserId: userId,
          originKind: "opc_team_task", originId: team.id,
          ...(files.length ? { workspaceSelection: { kind: "task_directory" }, workspaceSelectionSource: "channel", workspaceSelectionActor: actor } : {}),
          priority: "medium", status: "todo", allowDuplicate: true,
        });
        const wakeCommentId = await attach(issue.id, userId, data.body || title);
        const [saved] = await store.insert(opcTeamMessages).values({
          companyId, teamId, requestId: data.requestId, requestHash: hash, kind: data.kind,
          body: [data.body, fileNames(files)].filter(Boolean).join("\n\n"),
          authorUserId: userId, authorName,
          recipientAgentId: selected.id, issueId: issue.id,
        }).returning({ id: opcTeamMessages.id });
        await recordActivity(store, { companyId, actorId: userId, actorType: "user", action: "issue.created",
          entityType: "issue", entityId: issue.id, issueId: issue.id, details: { identifier: issue.identifier, teamId } });
        await audit(store, companyId, actor, "opc.team.task_assigned", teamId, issue.id);
        wake(companyId, userId, issue, wakeCommentId);
        return { message: (await feed(store, actor, companyId, teamId, { id: saved!.id, limit: 1 }))[0]!, replyIds: [], replay: false };
      });
    },
  };
}

