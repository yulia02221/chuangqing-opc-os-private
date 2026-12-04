import { Router, type Request } from "express";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import type { Db } from "@paperclipai/db";
import { opcDirectMessageSchema, opcDirectTaskSchema, opcTeamCreateSchema, opcTeamUpdateSchema, opcTeamMessageSchema } from "@paperclipai/shared";
import { unprocessable } from "../errors.js";
import { validate } from "../middleware/validate.js";
import { opcTeamsService } from "../services/opc-teams.js";
import { opcChatService } from "../services/opc-chat.js";
import type { IssueAssignmentWakeupDeps } from "../services/issue-assignment-wakeup.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";
import type { StorageService } from "../storage/types.js";
import { readOpcTaskUpload } from "./opc-task-files.js";
import { docxPreviewHtml, isWordDocument } from "../services/opc-docx-preview.js";

const pageQuery = z.object({ before: z.uuid().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) });
function id(value: unknown) {
  if (!z.uuid().safeParse(value).success) throw unprocessable("无效的标识符");
  return value as string;
}
function scope(req: Request) {
  assertBoard(req);
  const companyId = id(req.params.companyId);
  assertCompanyAccess(req, companyId);
  return companyId;
}
export function opcTeamRoutes(db: Db, options: {
  heartbeat?: () => IssueAssignmentWakeupDeps;
  chat?: ReturnType<typeof opcChatService>;
  storage?: StorageService;
} = {}) {
  const router = Router();
  const base = "/companies/:companyId/opc/teams";
  const service = opcTeamsService(db, options.heartbeat, options.storage);
  const chat = options.chat ?? opcChatService(db, undefined, undefined, options.storage);
  router.post(base + "/direct/:agentId/messages", async (req, res) => {
    const companyId = scope(req);
    const { input, files } = await readOpcTaskUpload(req, res);
    const { messageId, replyIds, replay } = await chat.directSend(companyId, id(req.params.agentId), req.actor, opcDirectMessageSchema.parse(input), files);
    chat.launch(companyId, req.actor, replyIds);
    res.status(replay ? 200 : 201).json({ messageId });
  });
  router.get(base + "/direct/:agentId/replies/:conversationId", async (req, res) => {
    res.json(await chat.directReplies(scope(req), id(req.params.agentId), id(req.params.conversationId), req.actor));
  });
  router.post(base + "/replies/:replyId/retry", async (req, res) => {
    await chat.retry(scope(req), req.actor, id(req.params.replyId));
    res.status(202).json({ accepted: true });
  });
  router.get(base + "/replies/:replyId/files/:fileId", async (req, res) => {
    const result = await chat.download(scope(req), req.actor, id(req.params.replyId), id(req.params.fileId));
    const fileId = id(req.params.fileId);
    const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
    const wantsPreview = req.query.preview === "1" || req.query.preview === "true";
    const inlineable = /^(?:image\/|video\/|audio\/|text\/|application\/pdf|application\/json)/.test(result.file.contentType);
    const name = result.file.name;
    const wordDocument = isWordDocument(result.file.contentType, name);
    if (wantsPreview && (wordDocument || /^(?:text\/html|image\/svg\+xml)(?:;|$)/i.test(result.file.contentType))) {
      res.setHeader("Content-Security-Policy", "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'");
    }
    const disposition = (value: "inline" | "attachment") =>
      `${value}; filename*=UTF-8''${encodeURIComponent(name).replace(/['()*]/g, character => "%" + character.charCodeAt(0).toString(16).toUpperCase())}`;
    if (wantsPreview && wordDocument) {
      // 浏览器无法原生渲染 docx：转换为 HTML 后内联返回，转换失败回退为下载。
      const pieces: Buffer[] = [];
      for await (const chunk of result.stream) pieces.push(Buffer.from(chunk as Uint8Array));
      const bytes = Buffer.concat(pieces);
      const html = docxPreviewHtml(fileId, bytes.length, bytes);
      if (html) {
        res.type("html").set({ ...headers, "Content-Disposition": disposition("inline") });
        res.send(html);
        return;
      }
      res.attachment(name).type(result.file.contentType).set(headers);
      res.end(bytes);
      return;
    }
    res.set({ ...headers, "Content-Type": result.file.contentType, "Content-Disposition": disposition(wantsPreview && inlineable ? "inline" : "attachment") });
    await pipeline(result.stream, res);
  });
  router.post(base + "/direct/:agentId/tasks", async (req, res) => {
    const companyId = scope(req);
    const agentId = id(req.params.agentId);
    const { input, files } = await readOpcTaskUpload(req, res);
    const { receipt, replay } = await service.directTask(companyId, agentId, req.actor, opcDirectTaskSchema.parse(input), files);
    res.status(replay ? 200 : 201).json(receipt);
  });
  router.get(base, async (req, res) => { res.json(await service.list(scope(req))); });
  router.post(base, validate(opcTeamCreateSchema), async (req, res) => {
    const { team, replay } = await service.create(scope(req), req.actor, req.body);
    res.status(replay ? 200 : 201).json(team);
  });
  router.patch(base + "/:teamId", validate(opcTeamUpdateSchema), async (req, res) => {
    res.json(await service.update(scope(req), id(req.params.teamId), req.actor, req.body));
  });
  router.get(base + "/:teamId/messages", async (req, res) => {
    const companyId = scope(req);
    const query = pageQuery.safeParse(req.query);
    if (!query.success) throw unprocessable("无效的分页参数");
    res.json(await service.messages(companyId, id(req.params.teamId), req.actor, query.data.before, query.data.limit));
  });
  router.post(base + "/:teamId/messages", async (req, res) => {
    const companyId = scope(req);
    const teamId = id(req.params.teamId);
    const { input, files } = await readOpcTaskUpload(req, res);
    const { message, replay, replyIds } = await service.send(companyId, teamId, req.actor, opcTeamMessageSchema.parse(input), files);
    if (replyIds.length) chat.launch(companyId, req.actor, replyIds);
    res.status(replay ? 200 : 201).json(message);
  });
  return router;
}

