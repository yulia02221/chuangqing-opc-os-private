
import { maitianOverviewSchema, opcMaitianMaxBytes } from "@paperclipai/shared";
import { Router, type Request } from "express";
import type { Db } from "@paperclipai/db";
import { z } from "zod";
import { HttpError, notFound } from "../errors.js";
import { growthConfig, upstream } from "../services/opc-growth/providers.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";
import { matrixOwner } from "./opc-matrixmedia.js";
import type { MatrixPublisher } from "../services/opc-growth/matrixmedia.js";
import { logActivity } from "../services/activity-log.js";

const base = "/companies/:companyId/opc/growth/maitian";

async function connection(req: Request) {
  assertBoard(req);
  const companyId = z.uuid().parse(req.params.companyId);
  assertCompanyAccess(req, companyId);
  return (await growthConfig(companyId)).maitian;
}

async function boundedBody(response: Response, max: number) {
  const stream = response.body;
  if (!stream) throw new HttpError(502, "麦田返回了空响应。");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    size += chunk.length;
    if (size > max) throw new HttpError(502, "麦田返回的数据超过大小限制。");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

const headersFor = (key?: string) => key ? { Cookie: "mt_key=" + key } : undefined;

export function opcMaitianRoutes(db?: Db, publisher?: MatrixPublisher) {
  const router = Router();
  router.get(base, async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    const collection = publisher ? await publisher.analysis(matrixOwner(req)) : undefined;
    if (collection?.overview) {
      const { overview, ...info } = collection;
      res.json({ overview, source: "direct", collection: info });
      return;
    }
    const config = await connection(req);
    if (!config) {
      res.json({ overview: null, source: null, collection });
      return;
    }
    const upstreamResponse = await upstream(config.url, "/api/overview", { headers: headersFor(config.key) });
    const bytes = await boundedBody(upstreamResponse, opcMaitianMaxBytes);
    const parsed = (() => {
      try { return maitianOverviewSchema.safeParse(JSON.parse(bytes.toString("utf8"))); }
      catch { return undefined; }
    })();
    if (!parsed?.success) throw new HttpError(502, "麦田返回的数据格式不符合大屏接口。");
    res.json({ overview: parsed.data, source: "maitian", collection });
  });
  router.post(base + "/collect", async (req, res) => {
    const scope = matrixOwner(req);
    if (!publisher || !db) throw new HttpError(503, "平台采集服务暂未就绪。");
    const { action } = z.object({ action: z.enum(["collect", "pause"]) }).parse(req.body);
    await publisher.requestAnalysis(scope, action);
    await logActivity(db, {
      companyId: scope.companyId, actorId: scope.userId, actorType: "user",
      action: "opc.growth.analytics." + action, entityType: "opc_growth", entityId: scope.companyId,
    }).catch(() => {});
    res.set("Cache-Control", "private, no-store").status(202).json({ accepted: true });
  });
  router.get(base + "/cover", async (req, res) => {
    const config = await connection(req);
    if (!config) throw notFound("尚未接入麦田封面。");
    const { id, k } = z.object({ id: z.string().min(1).max(200), k: z.string().regex(/^[\w-]{1,30}$/) }).parse(req.query);
    const query = new URLSearchParams({ id, k, w: "720" });
    const cover = await upstream(config.url, "/cover?" + query, { headers: headersFor(config.key) });
    const type = cover.headers.get("content-type")?.split(";")[0];
    if (!type || !["image/png", "image/jpeg", "image/webp", "image/svg+xml"].includes(type)) {
      await cover.body?.cancel();
      throw notFound("封面不可用。");
    }
    const bytes = await boundedBody(cover, 5 * 1024 * 1024);
    res.type(type).set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" }).send(bytes);
  });
  return router;
}
