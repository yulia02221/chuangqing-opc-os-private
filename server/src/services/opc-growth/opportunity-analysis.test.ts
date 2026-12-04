import { expect, it } from "vitest";
import { analyzeOpportunities, photographyOpportunityTopic, type OpportunitySignal } from "./opportunity-analysis.js";

const asOf = "2026-11-29T10:00:00+08:00";
const topic = { ...photographyOpportunityTopic, region: "湖北省十堰市" };
const signal = (title: string, summary: string, id = "p", rest: Partial<OpportunitySignal> = {}): OpportunitySignal => ({
  title, summary, url: "https://example.test/announcements/" + id, source: "示例机构", sourceId: "local", channel: "official",
  publishedAt: "2026-11-28", ...rest,
});
const one = (item: OpportunitySignal) => analyzeOpportunities(topic, [item], asOf)[0]!;

it("uses actual wording and locality rather than search terms to qualify a signal", () => {
  const match = signal("毕业生合影服务采购公告", "十堰市：需提供毕业季服务。");
  const others = [signal("学校运动会通知", "公布活动日程", "2", { query: "毕业照" }),
    signal("医学影像与校园摄影交流", "院内活动", "3"), signal("校园摄影新活动", "", "4", { sourceId: "not-chosen" })];
  const result = analyzeOpportunities({ ...topic, sourceIds: ["local"] }, [match, ...others], asOf);
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({ title: match.title, summary: match.summary, status: "notice", regionMatch: true, deadline: null });
  expect(result[0]!.matchedKeywords).toContain("毕业生合影");
  expect(result[0]!.evidence.every((e) => e.url === match.url && String(match[e.field]).includes(e.quote))).toBe(true);
  expect(one(signal("毕业照服务采购", "湖北省武汉市")).regionMatch).toBe(false);
  expect(one(signal("毕业照服务采购", "文章另举十堰地区案例。", "outside", { region: "湖北省武汉市" })))
    .toMatchObject({ region: "湖北省武汉市", regionMatch: false, regionStatus: "outside" });
  expect(one(signal("影像大赛征集通知", "作品请以校园为主题")).matchedKeywords).toContain("影像大赛");
  const adjacent = one(signal("关于举行毕业典礼的通知", "将于2026年12月6日举行", "campus", { source: "示例学院" }));
  expect(adjacent.status).toBe("upcoming");
  expect(adjacent.matchedKeywords).toEqual([]);
  expect(adjacent.reasons.join(" ")).toContain("原文未表明正在采购摄影服务");
});

it("keeps future notices, procurement intent, results, cancellations and reported trends out of open bids", () => {
  expect(one(signal("校园摄影周活动通知", "将于2026年12月12日举办。")).status).toBe("upcoming");
  expect(one(signal("毕业照服务采购意向", "报名截止：2026年12月12日")).status).toBe("notice");
  expect(one(signal("毕业照摄影服务中标结果公告", "原文含投标截止时间：2026-12-12")).status).toBe("result");
  expect(one(signal("毕业照摄影采购终止公告", "投标截止时间：2026-12-12")).status).toBe("withdrawn");
  expect(one(signal("摄影采购市场趋势报告", "文中提及未来行业活动")).status).toBe("trend");
  expect(one(signal("摄影作品征集公告", "报名自2026年12月1日开始，报名截止时间：2026年12月8日。")).status).toBe("upcoming");
  expect(one(signal("校园摄影采购公告", "发布日期：2026年12月1日，计划三个月交付。")).deadline).toBeNull();
});

it("only marks a response window active when its date, time and current state support that claim", () => {
  const title = "毕业照服务采购公告";
  const open = one(signal(title, "投标截止时间：2026年11月29日14时30分。"));
  expect(open).toMatchObject({ status: "open", deadline: "2026-11-29T06:30:00.000Z" });
  expect(one(signal(title, "投标截止时间：2026年11月29日09时30分")).status).toBe("expired");
  expect(one(signal(title, "投标截止时间：2026年11月29日")).statusLabel).toContain("时刻待核");
  expect(one(signal(title, "报名截止时间：2026-11-31")).status).toBe("notice");
  expect(one(signal(title, "采购文件获取时间：2026-12-12 10:00")).status).toBe("notice");
  expect(one(signal(title, "投标截止时间：2026-12-12；投标截止时间：2026-12-15")).deadline).toBeNull();
  expect(one(signal(title, "", "p", { deadline: "2026-12-01" })).deadline).toBe("2026-12-01");
});

it("deduplicates syndicated editions, keeps document IDs, later stages and recurring procurements distinct, and sorts deterministically", () => {
  const a = signal("某学院毕业生集体照服务采购公告", "本地摄影服务", "1", { url: "https://example.test/view?id=15&utm_source=mail" });
  const tagged = { ...a, url: "https://example.test/view?utm_medium=feed&id=15#top" };
  const mirror = { ...a, url: "https://mirror.test/p/15", source: "转载", channel: "web" as const };
  const award = { ...a, title: "某学院毕业生集体照服务成交结果公告", url: "https://example.test/view?id=16" };
  const past = { ...a, url: "https://example.test/view?id=14", publishedAt: "2025-11-22" };
  const badUrl = { ...a, url: "javascript:alert(1)" };
  const future = { ...a, url: "https://example.test/view?id=17", publishedAt: "2026-12-01" };
  const items = [a, tagged, mirror, award, past, badUrl, future];
  const cards = analyzeOpportunities(topic, items, asOf);
  expect(cards).toHaveLength(3);
  expect(cards.map((card) => card.id)).toEqual(analyzeOpportunities(topic, [...items].reverse(), asOf).map((card) => card.id));
  expect(cards[0]?.source).toBe("示例机构");
  expect(analyzeOpportunities(topic, items, asOf, 0)).toEqual([]);
  expect(() => analyzeOpportunities(topic, items, "无效日期")).toThrow();
});
