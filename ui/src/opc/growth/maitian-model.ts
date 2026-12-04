
// Analytics adapted from the Maitian board's metrics, snapshots and follower series (MIT).
import type { MaitianOverview } from "@paperclipai/shared";

export const platformNames: Record<string, string> = {
  bilibili: "B站", douyin: "抖音", xhs: "小红书", channels: "视频号", kuaishou: "快手",
  wechat: "公众号", youtube: "YouTube", x: "X", instagram: "Instagram", threads: "Threads", zsz: "知识站",
};
export type Episode = MaitianOverview["episodes"][number];
export type Metric = NonNullable<Episode["tasks"][number]["m"]>;
export const DAY = 86_400_000;
const chinaDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" });
export const dayAt = (time: number) => chinaDate.format(time);
export const fmt = (n: number | null | undefined) => n == null ? "—" : Math.round(n).toLocaleString("zh-CN");
export const signed = (n: number | null | undefined) => n == null ? "—" : (n > 0 ? "+" : "") + fmt(n);
export const percent = (n: number | null | undefined) => n == null ? "—" : (n * 100).toFixed(1) + "%";
export function observedSum(values: (number | null | undefined)[]) {
  const observed = values.filter((value): value is number => value != null);
  return observed.length ? observed.reduce((sum, value) => sum + value, 0) : null;
}
export function ratio(numerator: number | null, denominator: number | null) {
  return numerator != null && denominator ? numerator / denominator : null;
}
export function externalLink(raw: string) {
  try {
    const value = new URL(raw);
    if (["https:", "http:"].includes(value.protocol) && !value.username && !value.password) return value.href;
  } catch { /* An empty or invalid publication URL has no link. */ }
  return undefined;
}
export function episodeTime(episode: Episode) {
  const raw = episode.publishAt || episode.schedule || episode.createdAt;
  return parseTime(raw);
}
function parseTime(raw: string) {
  const value = raw.replace(" ", "T");
  return Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(value) ? value : value + "+08:00");
}
export const interaction = (value?: Metric | null) => value ? observedSum([value.likes, value.comments, value.favorites, value.shares]) : null;

export function availablePlatforms(overview: MaitianOverview) {
  const enabled = overview.health?.platforms ?? [];
  const ids = new Set<string>(enabled.map((platform) => platform.id));
  overview.followers.forEach((row) => ids.add(row.platform));
  overview.metrics.forEach((row) => ids.add(row.platform));
  overview.samples.forEach((row) => ids.add(row.platform));
  overview.episodes.forEach((entry) => entry.tasks.forEach((task) => ids.add(task.platform)));
  const off = new Set(enabled.filter((platform) => platform.disabled).map((platform) => platform.id));
  return [...Object.keys(platformNames), ...[...ids].filter((platform) => !(platform in platformNames))]
    .filter((platform) => ids.has(platform) && !off.has(platform) && (platform !== "zsz" || (overview.siteOn && !overview.siteSalesOnly)));
}
export function latestMetrics(overview: MaitianOverview, selected: Episode | undefined, platforms: string[]) {
  const latest = new Map<string, Metric>();
  for (const row of overview.metrics) {
    if (row.episode_id !== selected?.id || !platforms.includes(row.platform)) continue;
    if (!latest.has(row.platform) || latest.get(row.platform)!.day <= row.day) latest.set(row.platform, row);
  }
  for (const task of selected?.tasks ?? []) {
    const row = task.m;
    if (row && platforms.includes(task.platform) && (!latest.has(task.platform) || latest.get(task.platform)!.day <= row.day)) latest.set(task.platform, row);
  }
  return latest;
}
export function compareDays(overview: MaitianOverview, chapter: Episode, platforms: string[]) {
  const time = Date.parse(overview.now);
  return [2, 1, 0].map((offset) => {
    const day = dayAt(time - offset * DAY);
    const rows = overview.metrics.filter((row) => row.episode_id === chapter.id && row.day === day && platforms.includes(row.platform));
    const before = Number.isFinite(episodeTime(chapter)) && day < dayAt(episodeTime(chapter));
    return { day, rows, before };
  });
}
export function comparableDelta(rows: ReturnType<typeof compareDays>, get: (row: Metric) => number | null) {
  const snapshots = rows.filter((snapshot) => snapshot.rows.some((row) => get(row) != null));
  if (snapshots.length < 2) return null;
  const [first, last] = [snapshots[0]!, snapshots.at(-1)!];
  const earlier = new Map(first.rows.map((row) => [row.platform, get(row)]));
  return observedSum(last.rows.map((row) => {
    const base = earlier.get(row.platform), next = get(row);
    return base == null || next == null ? null : next - base;
  }));
}
export function cumulative(overview: MaitianOverview, episode: Episode | undefined, platforms: string[]) {
  if (!episode) return [];
  const start = episodeTime(episode);
  if (!Number.isFinite(start)) return [];
  const snapshots = new Map<number, { platform: string; views: number }[]>();
  for (const row of overview.samples) {
    if (row.episode_id !== episode.id || row.views == null || !platforms.includes(row.platform)) continue;
    const time = Date.parse(/[zZ]$|[+-]\d\d:?\d\d$/.test(row.ts) ? row.ts : row.ts.replace(" ", "T") + "Z");
    if (!Number.isFinite(time) || time < start) continue;
    const point = { platform: row.platform, views: row.views };
    const samples = snapshots.get(time);
    if (samples) samples.push(point);
    else snapshots.set(time, [point]);
  }
  const current = new Map<string, number>();
  return [...snapshots.keys()].sort((a, b) => a - b).map((time) => {
    snapshots.get(time)!.forEach((row) => current.set(row.platform, row.views));
    return { x: (time - start) / 3600_000, y: observedSum([...current.values()])! };
  });
}
export function followersFor(overview: MaitianOverview, platforms: string[], period: number) {
  const now = Date.parse(overview.now);
  const days = Array.from({ length: period }, (_, index) => dayAt(now - (period - index - 1) * DAY));
  const today = days.at(-1)!;
  return platforms.filter((platform) => platform !== "zsz").map((platform) => {
    const rows = overview.followers.filter((row) => row.platform === platform && row.day <= today && row.total != null).sort((a, b) => a.day.localeCompare(b.day));
    const exact = new Map(rows.map((row) => [row.day, row.total!]));
    const last = rows.at(-1)?.total ?? null;
    const net = (n: number) => {
      const base = exact.get(dayAt(now - n * DAY)), current = exact.get(today);
      return base != null && current != null ? current - base : null;
    };
    let next = 0;
    let lastSeen: number | null = null;
    const series = days.map((day, x) => {
      while (next < rows.length && rows[next]!.day <= day) lastSeen = rows[next++]!.total;
      return { x, y: lastSeen };
    });
    return { platform, last, net, exact, series, days };
  });
}
