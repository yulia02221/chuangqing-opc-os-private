import { z } from "zod";

const words = z.array(z.string().trim().min(1).max(48)).max(20);
export const opportunityTopicDraftSchema = z.object({
  name: z.string().trim().min(1).max(80),
  region: z.string().trim().max(50).default(""),
  keywords: words.min(1),
  excludeKeywords: words.default([]),
  sourceIds: z.array(z.string().trim().min(1).max(140)).max(16).optional(),
});
export const opportunityTopicSchema = opportunityTopicDraftSchema.extend({ id: z.uuid() });
export const opportunityLinkSchema = z.url().max(2048).refine((url) => {
  const parsed = URL.parse(url);
  return Boolean(parsed && ["http:", "https:"].includes(parsed.protocol) && !parsed.username && !parsed.password);
});
export const opportunityCardSchema = z.object({
  id: z.string().min(1).max(256),
  title: z.string().trim().min(1).max(400),
  url: z.union([opportunityLinkSchema, z.literal("")]),
  source: z.string().max(200),
  sourceId: z.string().max(160),
  publishedAt: z.string().max(40).nullable(),
  summary: z.string().max(3000),
  kind: z.string().max(32),
  status: z.string().max(32),
  statusLabel: z.string().max(48),
  score: z.number().finite(),
  matchedKeywords: z.array(z.string().max(80)).max(35),
  regionMatch: z.boolean(),
  region: z.string().max(160).optional(),
  regionStatus: z.enum(["matched", "outside", "unknown"]).optional(),
  reasons: z.array(z.string().max(400)).max(12),
  evidence: z.array(z.object({ field: z.string().max(48), quote: z.string().max(1200), url: opportunityLinkSchema.optional() })).max(12),
  recommendedUse: z.string().max(1000),
  researchPrompt: z.string().max(2000),
  deadline: z.string().max(40).nullable(),
});
export const opportunityManualSchema = z.object({
  title: z.string().trim().min(1).max(400),
  url: z.union([opportunityLinkSchema, z.literal("")]).default(""),
  summary: z.string().trim().max(1200).default(""),
});
export const opportunityLegacySchema = z.object({
  title: z.string().trim().min(1).max(400),
  url: z.union([opportunityLinkSchema, z.literal("")]).default(""),
  source: z.string().trim().max(150).optional(),
});
export type OpportunityTopic = z.infer<typeof opportunityTopicSchema>;
export type OpportunityTopicDraft = z.infer<typeof opportunityTopicDraftSchema>;
export type OpportunityCard = z.infer<typeof opportunityCardSchema>;
export type OpportunityManual = z.infer<typeof opportunityManualSchema>;
export type OpportunityPreferences = { topics: OpportunityTopic[]; bookmarks: OpportunityCard[] };
export type OpportunityChannel = { channel: string; name?: string; status: string; detail: string; count: number };
export type OpportunitySource = { id: string; name: string; url: string; group?: "official" | "agent-reach" };
export type OpportunityFeed = {
  cards: OpportunityCard[];
  relatedCards?: OpportunityCard[];
  coverage?: { screenedCount: number; sourceCount: number };
  channels: OpportunityChannel[];
  sources: OpportunitySource[];
  fetchedAt: string;
};
export type HotspotPlatform = {
  id: string;
  name: string;
  status: string;
  snapshotAt?: string | null;
  items: { title: string; url: string; rank: number }[];
};
export type HotspotFeed = { platforms: HotspotPlatform[]; fetchedAt: string; mode?: "snapshot" | "upstream_aggregate" };
