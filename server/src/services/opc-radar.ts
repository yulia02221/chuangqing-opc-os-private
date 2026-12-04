import { createHash } from "node:crypto";
import { join } from "node:path";
import { JSDOM } from "jsdom";
import { resolvePaperclipInstanceRoot } from "../home-paths.js";
import { cachedRadarSource } from "./opc-radar-cache.js";
import { createChinaNewsRadar } from "./opc-china-news.js";
import { upstream } from "./opc-radar-http.js";
import type { AiHotTopic, AiPick, AiRadar, TrendingPeriod, TrendingRepo } from "@paperclipai/shared/opc-radar";

const minute = 60_000;
const officialAi = "https://aihot.news";
const cachePath = (name: string) => join(resolvePaperclipInstanceRoot(), "opc-radar", name + ".json");
const time = (value: unknown) => {
  const ms = typeof value === "string" ? Date.parse(value) : Number.NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString() : "";
};
const clean = (value: unknown, max = 500) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
const records = (value: unknown): Record<string, any>[] => Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : [];

function webLink(value: unknown) {
  try {
    const url = new URL(clean(value, 4_000));
    if ((url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password) return url.href;
  } catch { /* Ignore invalid links from the source. */ }
  return "";
}

export const chinaRadar = createChinaNewsRadar(cachePath);

const shanghai = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });

async function aihotJson(origin: string, path: string) {
  const raw = await upstream(origin + path, "application/json", "OPC-Radar/1.0");
  const result = JSON.parse(raw);
  if (!Array.isArray(result?.items)) throw new Error("Unexpected AIHOT format");
  return records(result.items);
}

async function loadPicks(origin: string): Promise<AiPick[]> {
  const rows = await aihotJson(origin, "/api/v1/items?mode=selected&window=7d&limit=100");
  return rows.flatMap((entry) => {
    const aihotUrl = webLink(entry.links?.aihot);
    const id = clean(entry.id, 160);
    const title = clean(entry.title);
    const publishedAt = time(entry.publishedAt);
    const timelineAt = time(entry.discoveredAt) || publishedAt;
    if (!id || !title || !aihotUrl || !timelineAt) return [];
    return [{
      id, title, aihotUrl, publishedAt, date: shanghai.format(new Date(timelineAt)),
      url: webLink(entry.links?.original) || aihotUrl,
      source: clean(entry.source?.name, 160) || "AIHOT",
      category: clean(entry.category, 80),
      summary: clean(entry.summary, 2_000),
      reason: clean(entry.reason, 1_000),
      score: count(entry.score),
    }];
  });
}

async function loadHotTopics(origin: string): Promise<AiHotTopic[]> {
  const rows = await aihotJson(origin, "/api/v1/hot-topics");
  return rows.slice(0, 5).flatMap((entry, index) => {
    const title = clean(entry.title);
    const url = webLink(entry.links?.story) || webLink(entry.links?.aihot);
    const id = clean(entry.storyPublicId || entry.id, 160);
    return id && title && url ? [{
      id, title, url, rank: count(entry.rank) ?? index + 1, signalCount: count(entry.signalCount),
    }] : [];
  });
}

function makeAiSource(origin: string) {
  const namespace = "ai-" + createHash("sha256").update(origin).digest("hex").slice(0, 24);
  const picks = cachedRadarSource(cachePath(namespace + "-picks"), () => loadPicks(origin), 5 * minute);
  const hot = cachedRadarSource(cachePath(namespace + "-hot"), () => loadHotTopics(origin), 5 * minute);
  return async (): Promise<AiRadar> => {
    const [feed, topics] = await Promise.all([picks(), hot()]);
    return {
      items: feed.value, hot: topics.value,
      updatedAt: feed.updatedAt ?? topics.updatedAt,
      stale: feed.stale || topics.stale,
      officialAvailable: true,
    };
  };
}

function configuredAiOrigin() {
  try {
    const url = new URL(process.env.OPC_RADAR_AIHOT_URL ?? "");
    if (url.protocol === "https:" && !url.username && !url.password) return url.origin;
  } catch { /* The default public feed is reserved for local or internal use. */ }
}

const aiOrigin = configuredAiOrigin();
const localAi = makeAiSource(officialAi);
const configuredAi = aiOrigin === officialAi ? localAi : aiOrigin ? makeAiSource(aiOrigin) : undefined;

export async function aiRadar(local: boolean): Promise<AiRadar> {
  const source = configuredAi ?? (local ? localAi : undefined);
  return source ? source() : { officialAvailable: false, updatedAt: null, stale: false };
}

async function loadTrending(period: TrendingPeriod): Promise<TrendingRepo[]> {
  // GitHub's own rolling trending rankings, with the same extraction approach as github-trending-api.
  const raw = await upstream("https://github.com/trending?since=" + period, "text/html", "Mozilla/5.0 (compatible; OPC-Radar/1.0)");
  const dom = new JSDOM(raw);
  try {
    const rows = Array.from(dom.window.document.querySelectorAll("article.Box-row"));
    const repos = rows.flatMap((row) => {
      const path = row.querySelector("h2 a")?.getAttribute("href")?.trim();
      if (!path || !/^\/[\w.-]+\/[\w.-]+$/.test(path)) return [];
      const stars = row.querySelector('a[href$="/stargazers"]');
      const forks = row.querySelector('a[href$="/forks"]');
      const periodStars = Array.from(row.querySelectorAll("span")).map((span) => clean(span.textContent))
        .find((label) => /^[\d,]+\s+stars?\s+(today|this week|this month)$/i.test(label))?.match(/^[\d,]+/)?.[0] ?? "";
      return [{
        name: path.slice(1), url: "https://github.com" + path, description: clean(row.querySelector("p")?.textContent),
        language: clean(row.querySelector('[itemprop="programmingLanguage"]')?.textContent, 80),
        stars: clean(stars?.textContent, 40), forks: clean(forks?.textContent, 40), periodStars,
      }];
    });
    if (!repos.length) throw new Error("Unexpected GitHub Trending format");
    return repos;
  } finally { dom.window.close(); }
}

const rankings = {
  daily: cachedRadarSource(cachePath("github-daily"), () => loadTrending("daily"), 10 * minute),
  weekly: cachedRadarSource(cachePath("github-weekly"), () => loadTrending("weekly"), 10 * minute),
  monthly: cachedRadarSource(cachePath("github-monthly"), () => loadTrending("monthly"), 10 * minute),
};

export async function githubRadar(period: TrendingPeriod) {
  const data = await rankings[period]();
  return { items: data.value ?? [], updatedAt: data.updatedAt, stale: data.stale };
}

