import { and, desc, eq, inArray, isNotNull, isNull, notInArray, or, sql } from "drizzle-orm";
import { assets, chatTaskHandoffs, documents, issueAttachments, issueComments, issueDocuments, issues, opcTeamMessages, type Db } from "@paperclipai/db";
import { SYSTEM_ISSUE_DOCUMENT_KEYS, type opcChatFileRequest } from "@paperclipai/shared";
import type { Request } from "express";
import { issueReadSqlCondition } from "./authorization.js";

type FileRequest = NonNullable<ReturnType<typeof opcChatFileRequest>>;
type Conversation = { teamId: string } | { issueId: string; agentId: string; sessionGeneration: number };

const formats = {
  word: { label: "Word 文档", types: ["application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"] },
  pdf: { label: "PDF", types: ["application/pdf"] },
  excel: { label: "Excel 文件", types: ["application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"] },
  slides: { label: "演示文稿", types: ["application/vnd.ms-powerpoint", "application/vnd.openxmlformats-officedocument.presentationml.presentation"] },
};

// Group output must satisfy the same visibility boundary as a linked task card.
export const opcGroupTaskVisibility = sql`issues.visibility = 'open'
  and issues.privacy_root_issue_id is null and issues.conversation_agent_id is null and issues.hidden_at is null
  and not exists (select 1 from projects p where p.id = issues.project_id and p.visibility = 'private')`;

const linkLabel = (value: string) => value.replace(/[\r\n\t]/g, " ").slice(0, 180).replace(/[\[\]\\*_<>`]/g, "\\$&");

export async function replyWithOpcChatFiles(db: Db, input: {
  companyId: string; actor: Request["actor"]; conversation: Conversation; request: FileRequest; chatFileLinks?: readonly string[];
}) {
  const { companyId, actor, conversation, request } = input;
  const scope = "teamId" in conversation
    ? and(opcGroupTaskVisibility, sql`exists (
      select 1 from ${opcTeamMessages}
      where ${opcTeamMessages.companyId} = ${companyId} and ${opcTeamMessages.teamId} = ${conversation.teamId}
        and ${opcTeamMessages.kind} = 'task' and ${opcTeamMessages.issueId} = ${issues.id}
    )`)
    : sql`exists (
      select 1 from ${chatTaskHandoffs}
      where ${chatTaskHandoffs.companyId} = ${companyId} and ${chatTaskHandoffs.conversationId} = ${conversation.issueId}
        and ${chatTaskHandoffs.agentId} = ${conversation.agentId} and ${chatTaskHandoffs.taskId} = ${issues.id}
        and ${chatTaskHandoffs.sessionGeneration} = ${conversation.sessionGeneration}
    )`;
  const format = request.format && formats[request.format];
  const readableTasks = and(scope, await issueReadSqlCondition(db, actor), eq(issues.companyId, companyId), isNull(issues.hiddenAt),
    request.taskIdentifier ? sql`upper(${issues.identifier}) = ${request.taskIdentifier}` : undefined);
  const matching = await db.select({
    id: issueAttachments.id, name: assets.originalFilename, identifier: issues.identifier, output: assets.createdByAgentId,
  }).from(issueAttachments)
    .innerJoin(issues, and(eq(issues.id, issueAttachments.issueId), eq(issues.companyId, companyId), isNull(issues.hiddenAt)))
    .innerJoin(assets, and(eq(assets.id, issueAttachments.assetId), eq(assets.companyId, companyId)))
    .leftJoin(issueComments, and(eq(issueComments.id, issueAttachments.issueCommentId), eq(issueComments.issueId, issues.id),
      eq(issueComments.companyId, companyId), isNull(issueComments.deletedAt)))
    .where(and(eq(issueAttachments.companyId, companyId), readableTasks,
      or(isNull(issueAttachments.issueCommentId), isNotNull(issueComments.id)),
      format ? inArray(assets.contentType, format.types) : undefined,
      request.outputOnly ? isNotNull(assets.createdByAgentId) : undefined))
    .orderBy(desc(sql`${assets.createdByAgentId} is not null`), desc(issueAttachments.createdAt), desc(issueAttachments.id))
    .limit(5);
  const taskDocs = format ? [] : await db.select({
    key: issueDocuments.key, title: documents.title, issueId: issues.id, identifier: issues.identifier,
  }).from(issueDocuments)
    .innerJoin(issues, eq(issues.id, issueDocuments.issueId))
    .innerJoin(documents, and(eq(documents.id, issueDocuments.documentId), eq(documents.companyId, companyId)))
    .where(and(eq(issueDocuments.companyId, companyId), readableTasks, notInArray(issueDocuments.key, [...SYSTEM_ISSUE_DOCUMENT_KEYS]),
      request.outputOnly ? or(isNotNull(documents.createdByAgentId), isNotNull(documents.updatedByAgentId)) : undefined))
    .orderBy(desc(documents.updatedAt), desc(documents.id)).limit(5);
  const chatFiles = input.chatFileLinks ?? [];
  if (!matching.length && !taskDocs.length && !chatFiles.length) {
    const audience = request.taskIdentifier ? `当前会话里任务 ${request.taskIdentifier} ` : "当前会话里";
    const type = format ? format.label : request.outputOnly ? "成果" : "附件或成果";
    return `${audience}还没有可下载的${format ? " " : ""}${type}。任务交回文件后，也可以展开对应任务卡的「附件与成果」。`;
  }
  const heading = format ? `找到以下可下载的 ${format.label}。` : "找到这些附件与成果。";
  const fileLinks = matching.map(file => {
    const name = linkLabel(file.name || (file.output ? "成果" : "附件"));
    const tag = file.identifier ? ` · ${linkLabel(file.identifier)}` : "";
    return `- [下载 ${name}](/api/attachments/${file.id}/content?download=1) · ${file.output ? "成果" : "附件"}${tag}`;
  });
  const documentLinks = taskDocs.map(doc => {
    const task = encodeURIComponent(doc.identifier || doc.issueId);
    return `- [查看 ${linkLabel(doc.title || doc.key)}](/workbench/team/issues/${task}#document-${encodeURIComponent(doc.key)})`;
  });
  return [heading, "", ...chatFiles, ...fileLinks, ...documentLinks].join("\n");
}
