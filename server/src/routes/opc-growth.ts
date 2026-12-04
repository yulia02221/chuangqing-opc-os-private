import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Router, raw, type Request } from "express";
import type { Db } from "@paperclipai/db";
import multer from "multer";
import { z } from "zod";
import { HttpError, badRequest, unprocessable } from "../errors.js";
import { logActivity } from "../services/activity-log.js";
import {
  findLeads,
  scheduleDomestic,
} from "../services/opc-growth/local-tools.js";
import {
  configured,
  decodeJob,
  getComfyMedia,
  getComfyResult,
  growthConfig,
  json,
  readChatwoot,
  readTrends,
  readTwenty,
  refreshTrends,
  submitComfy,
} from "../services/opc-growth/providers.js";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";
import { opcOpportunityRoutes } from "./opc-opportunities.js";
import { opcMaitianRoutes } from "./opc-maitian.js";
import type { MatrixPublisher } from "../services/opc-growth/matrixmedia.js";

const publishInput = z.object({
  channels: z.array(z.string().min(1).max(200)).min(1).max(15),
  date: z.iso.datetime(),
  content: z.string().trim().min(1).max(5000),
  confirmed: z.literal(true),
  media: z
    .array(
      z.object({ id: z.string().min(1).max(300), path: z.url().max(1500) }),
    )
    .max(10)
    .default([]),
});
const channelSchema = z.array(
  z.object({
    id: z.string(),
    name: z.string(),
    identifier: z.string(),
    disabled: z.boolean().optional(),
  }),
);
const uploadTypes = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
};
const appBase = "/companies/:companyId/opc/growth";

export function opcGrowthRoutes(db: Db, publisher?: MatrixPublisher) {
  const router = Router();
  router.use(opcOpportunityRoutes(db));
  router.use(opcMaitianRoutes(db, publisher));
  const trendRefreshes = new Map<string, Promise<void>>();
  function scope(req: Request) {
    assertBoard(req);
    const id = z.uuid().parse(req.params.companyId);
    assertCompanyAccess(req, id);
    return id;
  }
  function audit(req: Request, companyId: string, action: string) {
    const { actorType, actorId } = getActorInfo(req);
    return logActivity(db, {
      companyId,
      actorType,
      actorId,
      entityType: "opc_growth",
      entityId: companyId,
      action,
    });
  }

  router.get(appBase + "/connections", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    res.json({
      trendRadar: !!cfg.trendRadar,
      openOutreach: !!cfg.openOutreach,
      domestic:
        cfg.sau?.accounts.map(({ id, name, platform }) => ({
          id,
          name,
          identifier: platform,
        })) ?? [],
      postiz: !!cfg.postiz,
      postizDashboard: cfg.postiz?.dashboardUrl,
      chatwoot: !!cfg.chatwoot,
      twenty: !!cfg.twenty,
      infiniteCanvasUrl: cfg.infiniteCanvas?.url,
      workflows:
        cfg.comfy?.workflows.map(({ id, name, kind, referenceImage }) => ({
          id,
          name,
          kind,
          needsImage: !!referenceImage,
        })) ?? [],
    });
  });
  router.post(appBase + "/discover", async (req, res) => {
    const companyId = scope(req);
    const cfg = await growthConfig(companyId);
    const { count } = z
      .object({ count: z.number().int().min(1).max(10) })
      .parse(req.body);
    const csv = await findLeads(
      companyId,
      configured(cfg.openOutreach, "OpenOutreach"),
      count,
    );
    await audit(req, companyId, "opc.growth.leads.discovered").catch(() => {});
    res.json({ csv });
  });

  router.get(appBase + "/trends", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    const keyword = z
      .string()
      .trim()
      .max(160)
      .default("")
      .parse(req.query.keyword);
    res.json(
      await readTrends(configured(cfg.trendRadar, "TrendRadar"), keyword),
    );
  });
  router.post(appBase + "/trends/refresh", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    const provider = configured(cfg.trendRadar, "TrendRadar");
    let refresh = trendRefreshes.get(provider.url);
    if (!refresh) {
      refresh = refreshTrends(provider).finally(() => trendRefreshes.delete(provider.url));
      trendRefreshes.set(provider.url, refresh);
    }
    await refresh;
    res.json({ refreshed: true });
  });
  router.get(appBase + "/inbox", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    res.json(await readChatwoot(configured(cfg.chatwoot, "Chatwoot")));
  });
  router.get(appBase + "/pipeline", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    res.json(await readTwenty(configured(cfg.twenty, "Twenty")));
  });

  router.get(appBase + "/channels", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    const provider = configured(cfg.postiz, "Postiz");
    const channels = channelSchema.safeParse(
      await json(provider.apiUrl, "/integrations", {
        headers: { Authorization: provider.token },
      }),
    );
    if (!channels.success)
      throw new HttpError(502, "Postiz 渠道格式无法识别。");
    res.json(channels.data.filter((channel) => channel.disabled !== true));
  });
  router.get(appBase + "/traffic", async (req, res) => {
    const cfg = await growthConfig(scope(req));
    const provider = configured(cfg.postiz, "Postiz");
    const query = z
      .object({
        channel: z.string().regex(/^[a-zA-Z0-9_-]{1,200}$/),
        days: z.enum(["7", "30", "90"]).default("30"),
      })
      .parse(req.query);
    const data = z
      .array(
        z.object({
          label: z.string(),
          data: z.array(
            z.object({
              total: z.union([z.string(), z.number()]).transform(String),
              date: z.string(),
            }),
          ),
          percentageChange: z.number().optional(),
        }),
      )
      .safeParse(
        await json(
          provider.apiUrl,
          "/analytics/" + query.channel + "?date=" + query.days,
          { headers: { Authorization: provider.token } },
        ),
      );
    if (!data.success)
      throw new HttpError(502, "Postiz 流量数据格式无法识别。");
    res.json(data.data.slice(0, 30));
  });
  router.post(appBase + "/schedule", async (req, res) => {
    const companyId = scope(req);
    const cfg = await growthConfig(companyId);
    const provider = configured(cfg.postiz, "Postiz");
    const input = publishInput.parse(req.body);
    if (Date.parse(input.date) <= Date.now())
      throw unprocessable("请选择未来的发布时间。");
    const channels = channelSchema.safeParse(
      await json(provider.apiUrl, "/integrations", {
        headers: { Authorization: provider.token },
      }),
    );
    if (!channels.success)
      throw new HttpError(502, "Postiz 渠道格式无法识别。");
    const selected = [...new Set(input.channels)].map((id) =>
      channels.data.find((channel) => channel.id === id && !channel.disabled),
    );
    if (selected.some((channel) => !channel))
      throw badRequest("部分发布渠道已断开，请重新选择。");
    const result = await json<unknown>(provider.apiUrl, "/posts", {
      method: "POST",
      headers: {
        Authorization: provider.token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        type: "schedule",
        date: input.date,
        shortLink: false,
        tags: [],
        posts: selected.map((channel) => ({
          integration: { id: channel!.id },
          value: [{ content: input.content, image: input.media }],
          settings: {
            ...provider.settings?.[channel!.identifier],
            __type: channel!.identifier,
          },
        })),
      }),
    });
    // Postiz already accepted the schedule at this point. Avoid a duplicate submission
    // if only the local activity log is temporarily unavailable.
    await audit(req, companyId, "opc.growth.post.scheduled").catch(() => {});
    res.status(201).json({ result });
  });
  router.post(
    appBase + "/upload",
    (req, _res, next) => {
      scope(req);
      next();
    },
    raw({ type: "application/octet-stream", limit: "60mb" }),
    async (req, res) => {
      const companyId = scope(req);
      const cfg = await growthConfig(companyId);
      const provider = configured(cfg.postiz, "Postiz");
      const type = String(req.header("x-opc-media-type") ?? "");
      const ext = Object.hasOwn(uploadTypes, type)
        ? uploadTypes[type as keyof typeof uploadTypes]
        : null;
      if (!ext || !Buffer.isBuffer(req.body) || req.body.length === 0)
        throw badRequest("请选择受支持的图片或视频文件。");
      const form = new FormData();
      form.set(
        "file",
        new Blob([new Uint8Array(req.body)], { type }),
        "media." + ext,
      );
      const media = z
        .object({ id: z.string(), path: z.url() })
        .safeParse(
          await json(provider.apiUrl, "/upload", {
            method: "POST",
            headers: { Authorization: provider.token },
            body: form,
          }),
        );
      if (!media.success)
        throw new HttpError(502, "Postiz 未返回有效素材地址。");
      await audit(req, companyId, "opc.growth.post.media_uploaded").catch(
        () => {},
      );
      res.status(201).json(media.data);
    },
  );
  const domesticUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 60 * 1024 * 1024,
      files: 1,
      fields: 5,
      fieldSize: 10_000,
    },
  }).single("file");
  router.post(
    appBase + "/domestic/schedule",
    (req, res, next) => {
      scope(req);
      domesticUpload(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError)
          return next(badRequest("素材文件或排期参数超出限制。"));
        next(error);
      });
    },
    async (req, res) => {
      const companyId = scope(req);
      const cfg = await growthConfig(companyId);
      const input = z
        .object({
          channel: z.string().min(1).max(100),
          date: z.iso.datetime(),
          title: z.string().trim().min(1).max(100),
          content: z.string().trim().max(5000),
          confirmed: z.literal("true"),
        })
        .parse(req.body);
      if (!req.file?.size) throw badRequest("国内发布需要附上一份图片或视频。");
      await scheduleDomestic(
        companyId,
        configured(cfg.sau, "social-auto-upload"),
        input.channel,
        input.date,
        input.title,
        input.content,
        req.file,
      );
      await audit(req, companyId, "opc.growth.domestic.scheduled").catch(
        () => {},
      );
      res.status(201).json({ scheduled: true });
    },
  );

  const referenceUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 12 * 1024 * 1024,
      files: 1,
      fields: 2,
      fieldSize: 16_000,
    },
  }).single("reference");
  router.post(
    appBase + "/generate",
    (req, res, next) => {
      scope(req);
      if (!req.is("multipart/form-data")) return next();
      referenceUpload(req, res, (error: unknown) => {
        if (error instanceof multer.MulterError)
          return next(badRequest("参考图或提示词超出大小限制。"));
        next(error);
      });
    },
    async (req, res) => {
      const companyId = scope(req);
      const cfg = await growthConfig(companyId);
      const input = z
        .object({
          model: z.string().max(64),
          prompt: z.string().trim().min(1).max(4000),
        })
        .parse(req.body);
      const reference = req.file?.size
        ? new Blob([new Uint8Array(req.file.buffer)], {
            type: req.file.mimetype,
          })
        : undefined;
      const result = await submitComfy(
        configured(cfg.comfy, "ComfyUI"),
        companyId,
        input.model,
        input.prompt,
        reference,
      );
      await audit(req, companyId, "opc.growth.comfy.queued").catch(() => {});
      res.status(202).json(result);
    },
  );
  router.get(appBase + "/generation/:job", async (req, res) => {
    const companyId = scope(req);
    const job = decodeJob(String(req.params.job), companyId);
    const cfg = await growthConfig(companyId);
    const result = await getComfyResult(configured(cfg.comfy, "ComfyUI"), job);
    res.json({
      state: result.state,
      assets: result.assets.map((asset, index) => ({
        name: asset.filename,
        mediaType: asset.mediaType,
        url:
          "/api/companies/" +
          companyId +
          "/opc/growth/generation/" +
          req.params.job +
          "/media/" +
          index,
      })),
    });
  });
  router.get(appBase + "/generation/:job/media/:index", async (req, res) => {
    const companyId = scope(req);
    const job = decodeJob(String(req.params.job), companyId);
    const index = z.coerce
      .number()
      .int()
      .min(0)
      .max(19)
      .parse(req.params.index);
    const cfg = await growthConfig(companyId);
    const { upstreamMedia, mediaType } = await getComfyMedia(
      configured(cfg.comfy, "ComfyUI"),
      job,
      index,
      req.header("range"),
    );
    if (!upstreamMedia.body)
      throw new HttpError(502, "ComfyUI 未返回生成素材。");
    res.status(upstreamMedia.status);
    res.set({
      "Content-Type": mediaType,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=300",
    });
    for (const header of ["content-range", "accept-ranges", "content-length"]) {
      const value = upstreamMedia.headers.get(header);
      if (value) res.set(header, value);
    }
    await pipeline(
      Readable.fromWeb(
        upstreamMedia.body as Parameters<typeof Readable.fromWeb>[0],
      ),
      res,
    );
  });

  return router;
}
