import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { opcOpportunityPreferences, opcVentures, projects, type Db } from "@paperclipai/db";
import type { OpportunityCard, OpportunityManual, OpportunityPreferences, OpportunityTopic } from "@paperclipai/shared";
import { conflict } from "../../errors.js";

async function initialTopics(db: Db, companyId: string): Promise<OpportunityTopic[]> {
  const [venture] = await db.select({ name: projects.name })
    .from(opcVentures)
    .innerJoin(projects, eq(projects.id, opcVentures.projectId))
    .where(eq(opcVentures.companyId, companyId));
  if (!venture || !/拍摄|摄[影像]|影像/.test(venture.name)) return [];

  const region = venture.name === "校园摄影与预约服务" ? "十堰" : "";
  return [
    { name: "校园活动跟拍", keywords: ["活动跟拍", "摄影摄像", "校园摄影", "会议直播", "视频拍摄"] },
    { name: "毕业季团体照", keywords: ["毕业照", "毕业合影", "团体照", "毕业典礼", "学位授予"] },
    { name: "企业宣传影像", keywords: ["短视频征集", "宣传片", "视频制作", "摄制", "摄影摄像"] },
  ].map((topic) => ({
    id: randomUUID(), ...topic, region,
    excludeKeywords: ["摄影器材采购", "相机参数"],
  }));
}

export async function getOpportunityPreferences(db: Db, companyId: string): Promise<OpportunityPreferences> {
  const table = opcOpportunityPreferences;
  const read = async () => {
    const [row] = await db.select({ topics: table.topics, bookmarks: table.bookmarks })
      .from(table).where(eq(table.companyId, companyId));
    return row;
  };
  const existing = await read();
  if (existing) return existing;
  await db.insert(table).values({ companyId, topics: await initialTopics(db, companyId) }).onConflictDoNothing();
  const row = await read();
  if (!row) throw conflict("工作区已变化，请重新打开商机发现。");
  return row;
}

export async function updateOpportunityPreferences(
  db: Db,
  companyId: string,
  update: (preferences: OpportunityPreferences) => OpportunityPreferences,
) {
  await getOpportunityPreferences(db, companyId);
  return db.transaction(async (tx) => {
    const table = opcOpportunityPreferences;
    const [row] = await tx.select({ topics: table.topics, bookmarks: table.bookmarks })
      .from(table).where(eq(table.companyId, companyId)).for("update");
    if (!row) throw conflict("工作区已变化，请重新打开商机发现。");
    const next = update(row);
    await tx.update(table).set(next).where(eq(table.companyId, companyId));
    return next;
  });
}

export function manualOpportunity(input: OpportunityManual & { source?: string }, imported = false): OpportunityCard {
  const url = input.url;
  const identity = url ? url.split("#")[0] : input.title.normalize("NFKC").toLowerCase();
  return {
    id: createHash("sha256").update(identity).digest("hex"), title: input.title, url,
    source: input.source || "手动记录", sourceId: "manual", publishedAt: null,
    summary: input.summary, kind: "manual", status: "notice",
    statusLabel: imported ? "历史收藏" : "待验证",
    score: 0, matchedKeywords: [], regionMatch: false,
    reasons: ["工作区手动保存，需求和时效待核对。"],
    evidence: [], deadline: null,
    recommendedUse: "先核对原文和需求方，再判断服务范围、地区及可跟进的时间。",
    researchPrompt: "核对原始来源、需求主体、地区和当前状态，评估与我们服务的匹配程度，给出可执行的下一步。",
  };
}

export function addOpportunityBookmarks(saved: OpportunityCard[], entries: OpportunityCard[], allowPartial = false) {
  const seen = new Set(saved.map((card) => card.url ? card.url.split("#")[0] : card.id));
  const added = entries.filter((card) => {
    const key = card.url ? card.url.split("#")[0] : card.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!allowPartial && saved.length + added.length > 200) {
    throw conflict("已关注商机达到 200 条，请先移除不再跟进的记录。");
  }
  return [...added.slice(0, Math.max(0, 200 - saved.length)), ...saved];
}
