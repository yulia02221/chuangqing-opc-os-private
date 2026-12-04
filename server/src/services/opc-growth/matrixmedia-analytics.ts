
import { createHash } from "node:crypto";
import type { MaitianOverview } from "@paperclipai/shared";
import type { z } from "zod";
import type { analysisWork, MatrixAnalyticsResult, MatrixPlatform } from "./matrixmedia-engine.js";

const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
const dayAt = (value: number) => calendar.format(value);
export const analyticsDay = 86_400_000;
type Work = z.output<typeof analysisWork>;
type Metrics = Pick<Work, "views" | "likes" | "comments" | "favorites" | "shares">;
type SavedWork = Work & {
  latest: string;
  daily: Record<string, Metrics>;
  samples: { ts: string; views: number }[];
};
export type AccountAnalytics = {
  attemptedAt: number;
  status: MatrixAnalyticsResult["status"];
  updatedAt?: number;
  followers: Record<string, number>;
  works: SavedWork[];
};
export const analyticsPlatforms: MatrixPlatform[] = ["douyin", "kuaishou", "xiaohongshu", "tencent", "bilibili"];

export function mergeAnalytics(old: AccountAnalytics | null, result: MatrixAnalyticsResult, now: number): AccountAnalytics {
  const status: AccountAnalytics = { followers: {}, works: [], ...old, attemptedAt: now, status: result.status };
  if (result.status !== "ok") return status;
  const day = dayAt(now), cutoff = dayAt(now - 89 * analyticsDay);
  const followers = { ...status.followers };
  for (const row of result.history) {
    if (row.day < day && followers[row.day] == null) followers[row.day] = row.total;
  }
  if (result.total != null) followers[day] = result.total;
  const works = new Map(status.works.map((work) => [work.id, work]));
  for (const work of result.works) {
    const previous = works.get(work.id);
    const { views, likes, comments, favorites, shares } = work;
    const daily = { ...previous?.daily, [day]: { views, likes, comments, favorites, shares } };
    const samples = (previous?.samples ?? []).filter((row) => Date.parse(row.ts) >= now - 89 * analyticsDay);
    const ts = new Date(now).toISOString();
    if (views != null) {
      if (samples.length && now - Date.parse(samples.at(-1)!.ts) < 15 * 60_000) samples[samples.length - 1] = { ts, views };
      else samples.push({ ts, views });
    }
    works.set(work.id, {
      ...work, url: work.url || previous?.url || "", publishedAt: work.publishedAt || previous?.publishedAt || "",
      latest: day, daily: Object.fromEntries(Object.entries(daily).filter(([key]) => key >= cutoff)), samples: samples.slice(-180),
    });
  }
  return {
    attemptedAt: now, updatedAt: now, status: result.status,
    followers: Object.fromEntries(Object.entries(followers).filter(([key]) => key >= cutoff && key <= day)),
    works: [...works.values()].filter((work) => work.latest >= cutoff).sort((a, b) => b.latest.localeCompare(a.latest)).slice(0, 90),
  };
}

type Account = { id: string; label: string; platform: MatrixPlatform; data: AccountAnalytics | null };
const dashboardPlatform = (platform: MatrixPlatform) =>
  platform === "tencent" ? "channels" : platform === "xiaohongshu" ? "xhs" : platform;

export function analyticsOverview(accounts: Account[], now: number): MaitianOverview | null {
  if (!accounts.some((account) => account.data?.updatedAt)) return null;
  const overview: MaitianOverview = {
    now: new Date(now).toISOString(), episodes: [], followers: [], metrics: [], samples: [],
    siteOn: false, siteName: "", siteSalesOnly: false,
    health: { metricsDay: dayAt(now), platforms: [] },
  };
  const totals = new Map<string, (typeof overview.followers)[number]>();
  const contributors = new Map<string, number>();
  const accountCounts = new Map<string, number>();
  const platforms = new Set<string>();
  for (const account of accounts) {
    const data = account.data;
    if (!data?.updatedAt) continue;
    const platform = dashboardPlatform(account.platform);
    platforms.add(platform);
    if (Object.keys(data.followers).length) accountCounts.set(platform, (accountCounts.get(platform) ?? 0) + 1);
    for (const [day, total] of Object.entries(data.followers)) {
      const key = platform + ":" + day;
      const current = totals.get(key);
      totals.set(key, { platform, day, total: (current?.total ?? 0) + total });
      contributors.set(key, (contributors.get(key) ?? 0) + 1);
    }
    for (const work of data.works) {
      const id = createHash("sha256").update(account.id).update("\0").update(work.id).digest("hex").slice(0, 32);
      const metric = work.daily[work.latest];
      overview.episodes.push({
        id, name: work.title, nick: work.title, publishAt: work.publishedAt, schedule: "",
        createdAt: "", covers: [],
        tasks: [{ platform, state: "published", stateCn: "已发布", url: work.url, m: metric && { day: work.latest, ...metric } }],
      });
      for (const [day, row] of Object.entries(work.daily)) overview.metrics.push({ day, episode_id: id, platform, ...row });
      for (const row of work.samples) overview.samples.push({ episode_id: id, platform, ...row });
    }
  }
  overview.followers = [...totals].filter(([key, row]) => contributors.get(key) === accountCounts.get(row.platform)).map(([, row]) => row);
  overview.health!.platforms = [...platforms].map((id) => ({ id }));
  return overview;
}
