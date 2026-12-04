
import { execFile } from "node:child_process";
import { constants } from "node:fs";
import { access, mkdir } from "node:fs/promises";
import { delimiter, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { resolvePaperclipInstanceRoot } from "../../home-paths.js";
import { childEnvironment } from "./local-tools.js";
import type { SourceEvidence } from "./opportunity-sources.js";

const execute = promisify(execFile);
const ttl = 25 * 60_000;

const definitions = [
  { id: "reach-web", name: "全网公开网页", url: "https://exa.ai/", channel: "web", backend: "exa", scope: "" },
  { id: "reach-bilibili", name: "B 站", url: "https://www.bilibili.com/", channel: "web", backend: "exa", scope: "bilibili.com/video" },
  { id: "reach-xiaohongshu", name: "小红书", url: "https://www.xiaohongshu.com/", channel: "web", backend: "exa", scope: "xiaohongshu.com/explore" },
  { id: "reach-youtube", name: "YouTube", url: "https://www.youtube.com/", channel: "web", backend: "exa", scope: "youtube.com/watch" },
  { id: "reach-reddit", name: "Reddit", url: "https://www.reddit.com/", channel: "reddit", backend: "public-web", scope: "reddit.com/r/" },
  { id: "reach-v2ex", name: "V2EX", url: "https://www.v2ex.com/", channel: "web", backend: "exa", scope: "v2ex.com/t" },
  { id: "reach-github", name: "GitHub", url: "https://github.com/", channel: "github", backend: "github-api", scope: "github.com/" },
] as const;

type Definition = (typeof definitions)[number];
export type ReachSource = Definition["id"];
export type ReachPlan = Partial<Record<ReachSource, string>>;
export const reachSources = definitions.map(({ id, name, url }) => ({ id, name, url, group: "agent-reach" as const }));
export const isReachSource = (id: string): id is ReachSource => definitions.some((entry) => entry.id === id);

type Result = { items: SourceEvidence[]; status: "ready" | "empty" | "unavailable"; detail: string };
const cache = new Map<string, { result: Result; expiresAt: number }>();
const active = new Map<string, Promise<Result>>();
const paused = new Map<string, { result: Result; until: number }>();
let slots = 0;
const queue: (() => void)[] = [];
const empty = (detail: string, status: Result["status"] = "unavailable"): Result => ({ items: [], status, detail });

async function reserve() {
  if (slots >= 4) {
    if (queue.length >= 16) return false;
    await new Promise<void>((resolve) => queue.push(resolve));
  } else slots++;
  return true;
}

function release() {
  const next = queue.shift();
  if (next) next();
  else slots--;
}

export async function reachExecutable() {
  const configured = process.env.OPC_AGENT_REACH_BIN || process.env.AGENT_REACH_BIN;
  const program = process.platform === "win32" ? "agent-reach.exe" : "agent-reach";
  const local = process.platform === "win32" && process.env.USERPROFILE ? join(process.env.USERPROFILE, ".local", "bin", program) : "";
  const paths = (process.env.PATH ?? "").split(delimiter).map((entry) => entry.trim().replace(/^"|"$/g, "")).filter(isAbsolute);
  const candidates = configured && isAbsolute(configured) ? [configured] : [local, ...paths.map((path) => join(path, program))].filter(Boolean);
  const found = await Promise.all(candidates.map(async (path) => await access(path, constants.X_OK).then(() => path, () => "")));
  return found.find(Boolean);
}

function anonymousEnvironment(profile: string) {
  const env = childEnvironment();
  // Only the subprocess uses this service profile. Installed personal cookies, tokens and gh configuration are outside it.
  for (const key of Object.keys(env)) {
    if (["home", "userprofile", "appdata", "localappdata"].includes(key.toLowerCase())) delete env[key];
  }
  if (process.platform === "win32") {
    return { ...env, USERPROFILE: profile, APPDATA: profile, LOCALAPPDATA: profile };
  }
  return { ...env, HOME: profile, XDG_CONFIG_HOME: profile };
}

function indexedLink(raw: unknown, definition: Definition) {
  if (typeof raw !== "string" || raw.length > 2048) return null;
  const url = URL.parse(raw);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || !/[a-z]/i.test(host) || /(^|\.)(localhost|local|lan|internal|test|invalid|corp|home|onion)\.?$/.test(host)) return null;
  const [base, ...path] = definition.scope.split("/");
  if (base && host !== base && !host.endsWith("." + base)) return null;
  const prefix = path.join("/");
  if (prefix && !url.pathname.startsWith("/" + prefix)) return null;
  if (definition.id === "reach-bilibili" && !/^\/video\/(?:BV[0-9a-z]+|av\d+)/i.test(url.pathname)) return null;
  if (definition.id === "reach-xiaohongshu" && !/^\/explore\/[0-9a-z]+/i.test(url.pathname)) return null;
  if (definition.id === "reach-youtube" && (url.pathname !== "/watch" || !url.searchParams.has("v"))) return null;
  if (definition.id === "reach-reddit" && !/\/comments\/[a-z0-9]+(?:\/|$)/i.test(url.pathname)) return null;
  if (definition.id === "reach-v2ex" && !/^\/t\/\d+(?:\/|$)/.test(url.pathname)) return null;
  if (definition.id === "reach-github" && (host !== "github.com" || !/^\/[a-z0-9_.-]+\/[a-z0-9_.-]+\/?$/i.test(url.pathname))) return null;
  for (const name of [...url.searchParams.keys()]) {
    if (/^(?:utm_|spm|fbclid$|gclid$|xsec_token$|xsec_source$)/i.test(name)) url.searchParams.delete(name);
  }
  url.hash = "";
  return url;
}

function parseOutput(raw: string, definition: Definition, query: string): Result & { error?: string; retry?: number } {
  const record = raw.trim().split(/\r?\n/).reverse().flatMap((line) => {
    try {
      const value = JSON.parse(line);
      return value?.schema_version === 1 && typeof value.ok === "boolean" ? [value] : [];
    } catch { return []; }
  })[0] as { ok: boolean; backend?: string; items?: unknown[]; error?: { code?: string; retry_after_seconds?: number } } | undefined;
  const style = definition.backend === "github-api" ? "公开仓库搜索" : "公开网页索引";
  if (!record) return empty("Agent Reach 响应无法读取");
  if (!record.ok) {
    const error = record.error?.code;
    const reasons: Record<string, string> = {
      TIMEOUT: "本次搜索超时", RATE_LIMITED: "来源限流，后续将自动重试", PLATFORM_BLOCKED: "平台要求验证，已暂停搜索",
      NEED_LOGIN: "公开路径无法访问，平台要求登录", NEED_SETUP: "搜索组件暂不可用", UPSTREAM_BROKEN: "当前公开索引无法返回结果",
      NOT_FOUND: "暂无匹配条目", BUSY: "搜索服务暂忙",
    };
    return { ...empty(reasons[error ?? ""] ?? "Agent Reach 本次未能读取来源", error === "NOT_FOUND" ? "empty" : "unavailable"),
      error, retry: record.error?.retry_after_seconds };
  }
  if (record.backend !== definition.backend) return empty("公开搜索来源无法验证");
  const result = new Map<string, SourceEvidence>();
  const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
  for (const value of (Array.isArray(record.items) ? record.items : []).slice(0, 16)) {
    if (!value || typeof value !== "object") continue;
    const row = value as Record<string, unknown>;
    const url = indexedLink(row.url, definition);
    const title = text(row.title, 350);
    if (!url || !title) continue;
    const repo = row.raw as { private?: boolean; visibility?: string } | null | undefined;
    if (definition.id === "reach-github" && (repo?.private === true || (repo?.visibility && repo.visibility !== "public"))) continue;
    const date = text(row.published_at, 44);
    const parsed = /^\d{4}-\d{2}-\d{2}(?:$|T)/.test(date) ? Date.parse(date) : NaN;
    const publishedAt = Number.isFinite(parsed) ? (date.length === 10 ? date : new Date(parsed).toISOString()) : null;
    const source = definition.id === "reach-web" ? url.hostname : definition.name;
    result.set(url.href, { title, url: url.href, publishedAt, source, sourceId: definition.id, channel: "web", summary: text(row.text, 1200), query });
  }
  const items = [...result.values()];
  return { items, status: items.length ? "ready" : "empty", detail: style };
}

async function lookup(program: string, definition: Definition, requested: string): Promise<Result> {
  const query = requested.normalize("NFKC").replace(/[^\p{L}\p{N}\p{M}]+/gu, " ").trim().slice(0, 96);
  if (!query) return empty("暂无有效检索词", "empty");
  const key = definition.id + "\0" + query;
  const prior = cache.get(key);
  if (prior && prior.expiresAt > Date.now()) return prior.result;
  const pending = active.get(key);
  if (pending) return pending;
  const backend = definition.backend === "github-api" ? "github-api" : "exa";
  const cooldown = paused.get(backend);
  if (cooldown && cooldown.until > Date.now()) return cooldown.result;

  const job = (async () => {
    if (!await reserve()) return empty("搜索服务暂忙");
    try {
      const updatedCooldown = paused.get(backend);
      if (updatedCooldown && updatedCooldown.until > Date.now()) return updatedCooldown.result;
      const profile = join(resolvePaperclipInstanceRoot(), "opportunity-reach-profile");
      await mkdir(profile, { recursive: true, mode: 0o700 });
      const argument = definition.backend === "github-api" ? query + " is:public"
        : definition.backend === "exa" && definition.scope ? "site:" + definition.scope + " " + query : query;
      let output = "";
      try {
        ({ stdout: output } = await execute(program, [definition.channel, "search", argument, "--backend", definition.backend, "--limit", "8", "--timeout", "12"],
          { cwd: profile, env: anonymousEnvironment(profile), timeout: 15_000, maxBuffer: 1_000_000, windowsHide: true }));
      } catch (error) {
        const failure = error as { stdout?: string; killed?: boolean };
        output = failure.stdout ?? "";
        if (!output) return empty(failure.killed ? "本次搜索超时" : "Agent Reach 暂未就绪");
      }
      const result = parseOutput(output, definition, query);
      if (result.error === "RATE_LIMITED" || result.error === "PLATFORM_BLOCKED") {
        const retry = result.retry && Number.isFinite(result.retry) ? Math.max(60, result.retry) * 1000 : 60 * 60_000;
        paused.set(backend, { result, until: Date.now() + retry });
      }
      if (cache.size >= 240) cache.delete(cache.keys().next().value!);
      cache.set(key, { result, expiresAt: Date.now() + (result.status === "unavailable" ? 5 * 60_000 : ttl) });
      return result;
    } finally {
      release();
    }
  })().catch(() => empty("公开搜索当前无法运行")).finally(() => active.delete(key));
  active.set(key, job);
  return job;
}

export async function collectReach(plan: ReachPlan) {
  const selected = definitions.filter((entry) => plan[entry.id]);
  if (!selected.length) return [];
  const program = await reachExecutable();
  return Promise.all(selected.map(async (entry) => {
    const result = program ? await lookup(program, entry, plan[entry.id]!) : empty("本机未安装 Agent Reach");
    return { items: result.items, status: { channel: entry.id, name: entry.name, status: result.status, count: result.items.length, detail: result.detail } };
  }));
}
