import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Db } from "@paperclipai/db";
import { Router, type Request } from "express";
import multer from "multer";
import { z } from "zod";
import { badRequest, forbidden, payloadTooLarge, tooManyRequests } from "../errors.js";
import { logActivity } from "../services/activity-log.js";
import type { MatrixPublisher } from "../services/opc-growth/matrixmedia.js";
import { matrixPlatform } from "../services/opc-growth/matrixmedia-engine.js";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";

const base = "/companies/:companyId/opc/growth/matrixmedia";
const id = (value: unknown) => z.uuid().parse(value);
const submission = z.object({
  id: z.uuid(),
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(5000).default(""),
  tags: z.string().trim().max(300).default(""),
  accounts: z.array(z.uuid()).min(1).max(12),
  publishAt: z.iso.datetime().optional(),
  shortTitle: z.string().trim().max(32).optional(),
  draft: z.boolean().optional(),
  creativeStatement: z.enum(["none", "ai_generated", "fiction", "marketing", "personal_opinion", "repost", "self_made_no_repost"]).optional(),
  confirmed: z.literal(true),
});

export function matrixOwner(req: Request) {
  assertBoard(req);
  const companyId = id(req.params.companyId);
  assertCompanyAccess(req, companyId);
  const actor = getActorInfo(req);
  if (actor.actorType !== "user" || !["session", "cloud_tenant", "local_implicit"].includes(actor.actorSource)) {
    throw forbidden("请登录创擎后连接平台账号。");
  }
  if (actor.actorSource !== "local_implicit" && !req.actor.userId) throw forbidden("缺少用户会话。");
  return { companyId, userId: actor.actorId };
}

export function opcMatrixMediaRoutes(db: Db, publisher: MatrixPublisher) {
  const router = Router();
  const activeUploads = new Set<string>();
  const owner = matrixOwner;
  const audit = (scope: ReturnType<typeof owner>, action: string, entityId: string) =>
    logActivity(db, {
      companyId: scope.companyId, actorType: "user", actorId: scope.userId, action,
      entityType: "opc_growth", entityId,
    }).catch(() => {});

  router.use(base, (req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  router.get(base, async (req, res) => {
    res.json(await publisher.overview(owner(req)));
  });
  router.post(base + "/logins", async (req, res) => {
    const scope = owner(req);
    const input = z.object({ platform: z.string(), label: z.string().trim().min(1).max(40), accountId: z.uuid().optional(), purpose: z.literal("analytics").optional() }).parse(req.body);
    const platform = matrixPlatform(input.platform);
    if (!platform) throw badRequest("未知发布平台。");
    const login = await publisher.beginLogin(scope, platform.id, input.label, input.accountId, input.purpose);
    await audit(scope, "opc.matrixmedia.login_started", scope.companyId);
    res.status(202).json(login);
  });
  router.get(base + "/logins/:id", async (req, res) => {
    res.json(await publisher.loginStatus(owner(req), id(req.params.id)));
  });
  router.delete(base + "/logins/:id", async (req, res) => {
    const scope = owner(req);
    publisher.cancelLogin(scope, id(req.params.id));
    await audit(scope, "opc.matrixmedia.login_cancelled", scope.companyId);
    res.status(204).end();
  });
  router.delete(base + "/accounts/:id", async (req, res) => {
    const scope = owner(req), accountId = id(req.params.id);
    await publisher.removeAccount(scope, accountId);
    await audit(scope, "opc.matrixmedia.account_disconnected", accountId);
    res.status(204).end();
  });
  router.post(base + "/jobs", async (req, res) => {
    const scope = owner(req);
    if (Number(req.headers["content-length"]) > 121 * 1024 * 1024) throw payloadTooLarge("整条作品最多 120 MB。");
    const uploadKey = JSON.stringify(scope);
    if (activeUploads.has(uploadKey) || activeUploads.size >= 12) throw tooManyRequests("素材正在上传，请稍后再试。");
    activeUploads.add(uploadKey);
    let temporary: string | undefined;
    try {
      temporary = await mkdtemp(join(tmpdir(), "opc-publish-"));
      const upload = multer({ dest: temporary, limits: { fileSize: 60 * 1024 * 1024, files: 10, fields: 1, fieldSize: 20_000, parts: 12 } })
        .fields([{ name: "media", maxCount: 9 }, { name: "cover", maxCount: 1 }]);
      await new Promise<void>((resolve, reject) => upload(req, res, (error) => {
        if (error instanceof multer.MulterError) reject(badRequest("请选择一段视频（可附带封面）或最多 9 张图片，单份不超过 60 MB。"));
        else if (error) reject(error);
        else resolve();
      }));
      let input: unknown;
      try { input = JSON.parse(req.body.details); } catch { throw badRequest("发布参数无效。"); }
      const files = req.files as Record<string, Express.Multer.File[]> | undefined;
      const job = await publisher.createJob(scope, submission.parse(input), files?.media ?? [], files?.cover?.[0]);
      await audit(scope, "opc.matrixmedia.publish_queued", job.id);
      res.status(202).json(job);
    } finally {
      activeUploads.delete(uploadKey);
      if (temporary) await rm(temporary, { recursive: true, force: true }).catch(() => {});
    }
  });
  router.post(base + "/jobs/:id/cancel", async (req, res) => {
    const scope = owner(req);
    const job = await publisher.cancelJob(scope, id(req.params.id));
    await audit(scope, "opc.matrixmedia.publish_cancelled", job.id);
    res.json(job);
  });
  return router;
}
