import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Db } from "@paperclipai/db";
import { Router, type Request } from "express";
import { z } from "zod";
import { badRequest, HttpError } from "../errors.js";
import { resolvePaperclipInstanceRoot } from "../home-paths.js";
import { logger } from "../middleware/logger.js";
import { logActivity } from "../services/activity-log.js";
import { assertBoard, assertCompanyAccess, getActorInfo } from "./authz.js";

const callback = "/opc/business-feishu/callback";
const base = "/companies/:companyId/opc/business/chat";
const feishu = "https://open.feishu.cn/open-apis";
const scopes = [
  "im:chat:readonly",
  "im:message:readonly",
  "im:message.group_msg:get_as_user",
  "offline_access",
].join(" ");
const credentialsSchema = z.object({
  access: z.string().min(1),
  refresh: z.string().optional(),
  expires: z.number(),
});
type Credentials = z.infer<typeof credentialsSchema>;
type Authorization = { companyId: string; actorId: string; expires: number; verifier: string };
type FeishuResponse = {
  code?: number;
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  data?: { items?: unknown[]; has_more?: boolean; page_token?: string };
};

export function opcBusinessChatRoutes(db: Db) {
  const router = Router();
  const appId = process.env.FEISHU_APP_ID?.trim();
  const secret = process.env.FEISHU_APP_SECRET?.trim();
  const redirect = process.env.FEISHU_REDIRECT?.trim() ||
    `http://127.0.0.1:${process.env.PORT || 3188}/api${callback}`;
  const pending = new Map<string, Authorization>();
  const refreshes = new Map<string, Promise<Credentials>>();
  const directory = path.join(resolvePaperclipInstanceRoot(), "opc-business", "feishu");

  function scope(req: Request) {
    assertBoard(req);
    const companyId = z.uuid().parse(req.params.companyId);
    assertCompanyAccess(req, companyId);
    return { companyId, actorId: getActorInfo(req).actorId };
  }

  function tokenFile(companyId: string, actorId: string) {
    const key = createHash("sha256").update(JSON.stringify([companyId, actorId])).digest("hex");
    return path.join(directory, key + ".token");
  }

  function encryptionKey() {
    return createHash("sha256").update("opc-business-feishu\0").update(appId ?? "").update("\0").update(secret ?? "").digest();
  }

  async function readCredentials(file: string) {
    if (!appId || !secret) return null;
    try {
      const bytes = await readFile(file);
      const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return credentialsSchema.parse(JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") logger.warn({ err: error }, "Feishu authorization requires renewal");
      return null;
    }
  }

  async function saveCredentials(file: string, credentials: Credentials) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(credentials)), cipher.final()]);
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const temporary = file + "." + randomBytes(8).toString("hex");
    try {
      await writeFile(temporary, Buffer.concat([nonce, cipher.getAuthTag(), encrypted]), { mode: 0o600, flag: "wx" });
      await rename(temporary, file);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async function request(endpoint: string, options: RequestInit) {
    const response = await fetch(feishu + endpoint, {
      ...options,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json() as FeishuResponse;
    if (!response.ok || result.code) throw new HttpError(502, "飞书请求失败，请检查授权与应用权限。");
    return result;
  }

  async function exchange(body: Record<string, string>, refresh?: string): Promise<Credentials> {
    if (!appId || !secret) throw badRequest("服务端尚未配置飞书应用。");
    const result = await request("/authen/v2/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, client_id: appId, client_secret: secret }),
    });
    return credentialsSchema.parse({
      access: result.access_token,
      refresh: result.refresh_token || refresh,
      expires: Date.now() + (result.expires_in ?? 7200) * 1000,
    });
  }

  async function accessToken(file: string) {
    const saved = await readCredentials(file);
    if (!saved) throw new HttpError(401, "请先点「飞书扫码授权」。");
    if (saved.expires > Date.now() + 60_000) return saved.access;
    const refresh = saved.refresh;
    if (!refresh) throw new HttpError(401, "授权已过期，请重新扫码。");
    let work = refreshes.get(file);
    if (!work) {
      work = exchange({ grant_type: "refresh_token", refresh_token: refresh }, refresh)
        .then(async (credentials) => { await saveCredentials(file, credentials); return credentials; })
        .finally(() => refreshes.delete(file));
      refreshes.set(file, work);
    }
    return (await work).access;
  }

  async function groups(token: string, cursor?: string) {
    const query = new URLSearchParams({ page_size: "100" });
    if (cursor) query.set("page_token", cursor);
    const result = await request("/im/v1/chats?" + query, { headers: { authorization: "Bearer " + token } });
    const itemSchema = z.object({ name: z.string().min(1), chat_id: z.string().min(1) });
    const chats = (result.data?.items ?? []).flatMap((item) => {
      const row = itemSchema.safeParse(item);
      return row.success ? [{ id: row.data.chat_id, name: row.data.name }] : [];
    });
    return { chats, nextCursor: result.data?.has_more ? result.data.page_token ?? "" : "" };
  }

  async function history(token: string, chatId: string, days = 90) {
    const headers = { authorization: "Bearer " + token };
    const end = Math.floor(Date.now() / 1000);
    let nextPage = "";
    const messages = [];
    for (let page = 0; page < 8; page += 1) {
      const params = new URLSearchParams({
        container_id_type: "chat",
        container_id: chatId,
        start_time: String(end - days * 86_400),
        end_time: String(end),
        page_size: "50",
        sort_type: "ByTimeDesc",
      });
      if (nextPage) params.set("page_token", nextPage);
      const result = await request("/im/v1/messages?" + params, { headers });
      messages.push(...(result.data?.items ?? []));
      nextPage = result.data?.has_more ? result.data.page_token ?? "" : "";
      if (!nextPage) break;
    }
    return messages.reverse().map(formatMessage).filter(Boolean).join("\n").slice(-60_000);
  }

  router.get(base + "/status", async (req, res) => {
    const { companyId, actorId } = scope(req);
    const stored = await readCredentials(tokenFile(companyId, actorId));
    res.set("Cache-Control", "no-store").json({
      bridge: true,
      feishu: { configured: Boolean(appId && secret), authorized: Boolean(stored && (stored.refresh || stored.expires > Date.now())) },
      chatlog: false,
    });
  });

  router.get(base + "/feishu/login", (req, res) => {
    const authorization = scope(req);
    if (!appId || !secret) throw badRequest("服务端尚未配置飞书应用。");
    for (const [key, state] of pending) {
      if (state.expires <= Date.now() || (state.companyId === authorization.companyId && state.actorId === authorization.actorId)) pending.delete(key);
    }
    if (pending.size >= 256) throw new HttpError(429, "授权请求较多，请稍后再试。");
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    pending.set(state, { ...authorization, verifier, expires: Date.now() + 10 * 60_000 });
    const url = new URL("https://accounts.feishu.cn/open-apis/authen/v1/authorize");
    url.search = new URLSearchParams({
      client_id: appId, redirect_uri: redirect, response_type: "code", scope: scopes, state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: "S256",
    }).toString();
    res.set("Cache-Control", "no-store").json({ url: url.href });
  });

  router.get(callback, async (req, res) => {
    assertBoard(req);
    const state = z.string().max(100).parse(req.query.state);
    const authorization = pending.get(state);
    const { actorId, actorType } = getActorInfo(req);
    if (!authorization || authorization.expires <= Date.now() || authorization.actorId !== actorId) {
      throw badRequest("授权请求无效或已过期，请回到工作台重新发起。");
    }
    assertCompanyAccess(req, authorization.companyId);
    pending.delete(state);
    const code = z.string().min(1).max(2048).parse(req.query.code);
    const credentials = await exchange({ grant_type: "authorization_code", code, redirect_uri: redirect, code_verifier: authorization.verifier });
    await saveCredentials(tokenFile(authorization.companyId, actorId), credentials);
    await logActivity(db, {
      companyId: authorization.companyId,
      actorType,
      actorId,
      entityType: "opc_business",
      entityId: authorization.companyId,
      action: "opc.business.feishu_authorized",
    });
    res.set("Cache-Control", "no-store").type("text/plain").send("飞书授权成功。请关闭本页并返回经营管理。");
  });

  router.get(base + "/feishu/chats", async (req, res) => {
    const { companyId, actorId } = scope(req);
    const cursor = z.string().max(1000).optional().parse(req.query.cursor);
    const token = await accessToken(tokenFile(companyId, actorId));
    res.set("Cache-Control", "no-store").json(await groups(token, cursor));
  });

  router.get(base + "/feishu/chats/:chatId/messages", async (req, res) => {
    const { companyId, actorId } = scope(req);
    const chatId = z.string().regex(/^oc_[A-Za-z0-9_-]{1,160}$/).parse(req.params.chatId);
    const days = z.enum(["7", "30", "90"]).default("30").parse(req.query.days);
    const token = await accessToken(tokenFile(companyId, actorId));
    res.set("Cache-Control", "no-store").json({ text: await history(token, chatId, Number(days)) });
  });

  router.get(base + "/chats", async (req, res) => {
    const { companyId, actorId } = scope(req);
    const name = z.string().trim().min(1).max(200).parse(req.query.name);
    const token = await accessToken(tokenFile(companyId, actorId));
    const { chats } = await groups(token);
    const matches = chats.filter((chat) => chat.name.includes(name) || name.includes(chat.name)).slice(0, 3);
    const output = [];
    for (const chat of matches) {
      const text = await history(token, chat.id);
      if (text) output.push({ src: "飞书", name: chat.name, text });
    }
    res.set("Cache-Control", "no-store").json(output);
  });
  return router;
}

function formatMessage(value: unknown) {
  const row = z.object({
    create_time: z.string().optional(),
    msg_type: z.string().optional(),
    body: z.object({ content: z.string() }).optional(),
    sender: z.object({ id: z.string().optional() }).optional(),
  }).safeParse(value);
  if (!row.success || !row.data.body) return "";
  const message = row.data;
  let body = row.data.body.content;
  try {
    const parts = JSON.parse(body);
    body = parts.text || (message.msg_type === "post" ? (parts.title ?? "") + " " + JSON.stringify(parts.content ?? "") : "[" + message.msg_type + "]");
  } catch { /* Text may already be plain content. */ }
  const timestamp = new Date(Number(message.create_time)).toLocaleString("zh-CN", { hour12: false });
  return `[${timestamp}] ${message.sender?.id ?? ""}: ${String(body).replace(/\s+/g, " ").trim()}`;
}
