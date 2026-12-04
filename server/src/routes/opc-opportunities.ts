import { randomUUID, timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { opcOpportunityPreferences, type Db } from "@paperclipai/db";
import {
  opportunityCardSchema, opportunityLegacySchema, opportunityManualSchema, opportunityTopicDraftSchema,
  type OpportunityFeed, type OpportunityTopic,
} from "@paperclipai/shared";
import { z } from "zod";
import { conflict, notFound } from "../errors.js";
import { analyzeOpportunities } from "../services/opc-growth/opportunity-analysis.js";
import {
  addOpportunityBookmarks, getOpportunityPreferences, manualOpportunity, updateOpportunityPreferences,
} from "../services/opc-growth/opportunity-preferences.js";
import {
  collectOpportunitySources, officialFeeds, opportunitySources, readHotspotPlatforms, readOfficialFeed, searchOfficialSources,
} from "../services/opc-growth/opportunity-sources.js";
import { collectReach, isReachSource, reachSources, type ReachPlan } from "../services/opc-growth/opportunity-agent-reach.js";
import { growthConfig } from "../services/opc-growth/providers.js";
import { assertBoard, assertCompanyAccess } from "./authz.js";

const base = "/companies/:companyId/opc/growth";
const workbench = base + "/opportunities";
const collector = "/opc/public";

function companyScope(req: Request) {
  assertBoard(req);
  const id = z.uuid().parse(req.params.companyId);
  assertCompanyAccess(req, id);
  return id;
}

function collectorScope(req: Request) {
  const configuredToken = Buffer.from(process.env.OPC_OPPORTUNITY_COLLECTOR_TOKEN ?? "");
  const suppliedToken = Buffer.from(req.get("X-OPC-Collector") ?? "");
  const remote = req.socket.remoteAddress;
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(remote ?? "") ||
      configuredToken.length < 24 || configuredToken.length !== suppliedToken.length ||
      !timingSafeEqual(configuredToken, suppliedToken)) {
    throw notFound("采集接口不存在。");
  }
}

function topicQueries(topic: OpportunityTopic) {
  return topic.keywords.slice(0, 6).map((word) => [topic.region, word].filter(Boolean).join(" ").slice(0, 96));
}

function blendTopicQueries(topics: OpportunityTopic[]) {
  const groups = topics.map(topicQueries);
  return [...new Set(Array.from({ length: 6 }, (_, index) => groups.flatMap((group) => group[index] ?? [])).flat())].slice(0, 18);
}

function planReach(topics: OpportunityTopic[], rotation: number): ReachPlan {
  const entries = reachSources.flatMap(({ id }, index) => {
    const terms = blendTopicQueries(topics.filter((topic) => !topic.sourceIds?.length || topic.sourceIds.includes(id)));
    return terms.length ? [[id, terms[(index + rotation) % terms.length]!] as const] : [];
  });
  return Object.fromEntries(entries);
}

const statusIsActionable = (status: string) => status === "open" || status === "upcoming";
const canFeature = (sourceId: string, url: string) => !isReachSource(sourceId)
  || (sourceId === "reach-web" && /(?:^|\.)(gov|edu)\.cn$/.test(URL.parse(url)?.hostname ?? ""));
const dayMs = 86_400_000;

export function opcOpportunityRoutes(db: Db) {
  const router = Router();

  router.get(workbench + "/preferences", async (req, res) => {
    res.json(await getOpportunityPreferences(db, companyScope(req)));
  });
  router.get(workbench + "/sources", (req, res) => {
    companyScope(req);
    res.json(opportunitySources);
  });

  router.post(workbench + "/topics", async (req, res) => {
    const companyId = companyScope(req);
    const created = { ...opportunityTopicDraftSchema.parse(req.body), id: randomUUID() };
    const preferences = await updateOpportunityPreferences(db, companyId, (row) => {
      if (row.topics.length >= 18) throw conflict("监测专题达到 18 个，请先移除旧专题。");
      return { ...row, topics: [...row.topics, created] };
    });
    res.status(201).json({ preferences, selectedTopic: created.id });
  });

  router.put(workbench + "/topics/:topicId", async (req, res) => {
    const companyId = companyScope(req);
    const id = z.uuid().parse(req.params.topicId);
    const draft = opportunityTopicDraftSchema.parse(req.body);
    res.json(await updateOpportunityPreferences(db, companyId, (row) => {
      if (!row.topics.some((topic) => topic.id === id)) throw notFound("专题已移除。");
      return { ...row, topics: row.topics.map((topic) => topic.id === id ? { id, ...draft } : topic) };
    }));
  });

  router.delete(workbench + "/topics/:topicId", async (req, res) => {
    const companyId = companyScope(req);
    const id = z.uuid().parse(req.params.topicId);
    res.json(await updateOpportunityPreferences(db, companyId, (row) => ({
      ...row, topics: row.topics.filter((topic) => topic.id !== id),
    })));
  });

  router.get(workbench + "/feed/:topicId", async (req, res) => {
    const companyId = companyScope(req);
    const id = z.union([z.uuid(), z.literal("all")]).parse(req.params.topicId);
    const preferences = await getOpportunityPreferences(db, companyId);
    const topics = id === "all" ? preferences.topics : preferences.topics.filter((item) => item.id === id);
    if (id !== "all" && !topics.length) throw notFound("专题已移除。");
    const cfg = await growthConfig(companyId);
    const queries = id === "all" ? blendTopicQueries(topics) : topics.flatMap(topicQueries);
    const plan = planReach(topics, Math.floor(Date.now() / (120 * 60_000)));
    const { evidence, channels } = await collectOpportunitySources(cfg, queries, plan);
    const now = new Date();
    const cutoff = now.getTime() - 180 * dayMs;
    const historyCutoff = now.getTime() - 365 * dayMs;
    const ranked = topics.flatMap((topic) => analyzeOpportunities(topic, evidence, now, 50))
      .sort((a, b) => Number(a.regionStatus === "outside") - Number(b.regionStatus === "outside") ||
        b.score - a.score || (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
    const byOpportunity = new Map<string, (typeof ranked)[number]>();
    for (const item of ranked) {
      const { id: cardId, title } = item;
      const photographyExhibition = title.normalize("NFKC").match(/第[一二三四五六七八九十百\d]{1,5}届[\p{Script=Han}]{2,26}?摄影展/u)?.[0];
      const key = photographyExhibition ? "exhibition:" + photographyExhibition : cardId;
      const existing = byOpportunity.get(key);
      if (!existing || (!canFeature(existing.sourceId, existing.url) && canFeature(item.sourceId, item.url))) byOpportunity.set(key, item);
    }
    const uniques = [...byOpportunity.values()];
    const cards = uniques.filter((item) => canFeature(item.sourceId, item.url) && item.regionStatus !== "outside" && (
      statusIsActionable(item.status) ||
      Boolean(item.publishedAt && Date.parse(item.publishedAt) >= cutoff && item.status === "notice")
    )).slice(0, 30);
    const featured = new Set(cards.map((item) => item.id));
    const relatedCards = uniques.filter((item) => !featured.has(item.id) && (
      statusIsActionable(item.status) || item.sourceId === "reach-github" || !item.publishedAt || Date.parse(item.publishedAt) >= historyCutoff
    )).slice(0, 45);
    const result: OpportunityFeed = {
      cards, relatedCards, channels, sources: opportunitySources, fetchedAt: now.toISOString(),
      coverage: {
        screenedCount: new Set(evidence.map((item) => item.url.split("#")[0])).size,
        sourceCount: new Set(evidence.flatMap((item) => {
          const origin = URL.parse(item.url)?.hostname;
          return origin ? [origin] : [];
        })).size,
      },
    };
    res.json(result);
  });

  router.put(workbench + "/bookmarks", async (req, res) => {
    const companyId = companyScope(req);
    const card = opportunityCardSchema.parse(req.body);
    res.json(await updateOpportunityPreferences(db, companyId, (row) => ({
      ...row, bookmarks: addOpportunityBookmarks(row.bookmarks, [card]),
    })));
  });

  router.delete(workbench + "/bookmarks/:bookmarkId", async (req, res) => {
    const companyId = companyScope(req);
    const bookmarkId = z.string().min(1).max(256).parse(req.params.bookmarkId);
    res.json(await updateOpportunityPreferences(db, companyId, (row) => ({
      ...row, bookmarks: row.bookmarks.filter((card) => card.id !== bookmarkId),
    })));
  });

  router.post(workbench + "/record", async (req, res) => {
    const companyId = companyScope(req);
    const card = manualOpportunity(opportunityManualSchema.parse(req.body));
    res.status(201).json(await updateOpportunityPreferences(db, companyId, (row) => ({
      ...row, bookmarks: addOpportunityBookmarks(row.bookmarks, [card]),
    })));
  });

  router.post(workbench + "/import", async (req, res) => {
    const companyId = companyScope(req);
    const parsed = z.array(opportunityLegacySchema).max(150).parse(req.body);
    const cards = parsed.map((row) => manualOpportunity({ ...row, summary: "" }, true));
    res.json(await updateOpportunityPreferences(db, companyId, (row) => ({
      ...row, bookmarks: addOpportunityBookmarks(row.bookmarks, cards),
    })));
  });

  router.get(base + "/hotspots", async (req, res) => {
    res.json(await readHotspotPlatforms(await growthConfig(companyScope(req))));
  });

  router.get(collector + "/collector-topics", async (req, res) => {
    collectorScope(req);
    const rows = await db.select({ topics: opcOpportunityPreferences.topics }).from(opcOpportunityPreferences);
    const topics = rows.flatMap((row) => row.topics);
    const plan = planReach(topics, Math.floor(Date.now() / (120 * 60_000)));
    const reach = new Map<string, string[]>();
    for (const [source, query] of Object.entries(plan)) {
      const sources = reach.get(query);
      if (sources) sources.push(source);
      else reach.set(query, [source]);
    }
    const queries = [...new Set([...reach.keys(), ...topics.flatMap(topicQueries)])].slice(0, 24);
    res.json({ queries, reach: Object.fromEntries(reach) });
  });

  router.get(collector + "/feeds/:feed", async (req, res) => {
    collectorScope(req);
    const slug = z.string().regex(/^[a-z0-9-]+\.xml$/).parse(req.params.feed).slice(0, -4);
    if (!officialFeeds.some((feed) => feed.id === slug)) throw notFound("订阅源不存在。");
    res.type("application/rss+xml").send(await readOfficialFeed(slug));
  });

  router.get(collector + "/source-search", async (req, res) => {
    collectorScope(req);
    const query = z.string().trim().min(1).max(96).parse(req.query.q);
    const sources = z.string().max(180).optional().parse(req.query.reach)?.split(",").filter(isReachSource) ?? [];
    if (!sources.length) {
      res.json({ items: await searchOfficialSources(query) });
      return;
    }
    const plan: ReachPlan = Object.fromEntries(sources.map((source) => [source, query]));
    const [official, extra] = await Promise.allSettled([searchOfficialSources(query), collectReach(plan)]);
    const candidates = extra.status === "fulfilled" ? extra.value.flatMap((channel) => channel.items.slice(0, 3)) : [];
    if (official.status === "rejected" && !candidates.length) throw official.reason;
    const publicNotices = official.status === "fulfilled" ? official.value : [];
    res.json({ items: [...publicNotices.slice(0, 8), ...candidates, ...publicNotices.slice(8)] });
  });

  return router;
}
