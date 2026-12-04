
// Data contract adapted from mdldm-maitian's /api/overview (MIT).
import { z } from "zod";

const label = z.string().max(500).nullish().transform((value) => value ?? "");
const id = z.string().min(1).max(200);
const count = z.number().nonnegative().max(Number.MAX_SAFE_INTEGER).nullish().transform((value) => value ?? null);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const metric = z.object({ day, views: count, likes: count, comments: count, favorites: count, shares: count });
const task = z.object({ platform: id, state: label, stateCn: label,
  url: z.string().max(2048).nullish().transform((value) => value ?? ""), m: metric.nullish() });
const episode = z.object({
  id, name: label, nick: label, episode: z.number().nullish(), publishAt: label, schedule: label, createdAt: label,
  covers: z.array(z.string().regex(/^[\w-]{1,30}$/)).max(20).default([]), tasks: z.array(task).max(40).default([]),
});
const salesPeriod = z.object({ orders: count, revenue: count, refund: count, net: z.number().nullish() });
export const maitianOverviewSchema = z.object({
  now: z.string().refine((value) => Number.isFinite(Date.parse(value))),
  episodes: z.array(episode).max(5000),
  metrics: z.array(metric.extend({ episode_id: id, platform: id })).max(200000),
  followers: z.array(z.object({ day, platform: id, total: count })).max(3000),
  samples: z.array(z.object({ ts: label, episode_id: id, platform: id, views: count })).max(200000),
  health: z.object({
    metricsDay: label, platforms: z.array(z.object({ id, disabled: z.boolean().optional() })).max(40).default([]),
  }).optional(),
  siteOn: z.boolean().default(false),
  siteSalesOnly: z.boolean().default(false),
  siteName: label,
  site: z.object({
    days: z.array(z.object({ day, reg: count, vip: count, orders: count, revenue: count })).max(5000).default([]),
    channels: z.array(z.object({ source: label, label, reg: count, vip: count })).max(1000).default([]),
    sales: z.object({
      periods: z.object({ today: salesPeriod.optional(), week: salesPeriod.optional(), month: salesPeriod.optional() }).optional(),
      syncedAt: z.union([z.string(), z.literal(false)]).nullish(),
      trend: z.array(z.object({ day, revenue: count })).max(100).default([]),
      recentOrders: z.array(z.object({ id, title: label, amount: count, time: label, status: label })).max(100).default([]),
    }).optional(),
  }).optional(),
});
export type MaitianOverview = z.output<typeof maitianOverviewSchema>;
export const opcMaitianMaxBytes = 24 * 1024 * 1024;
