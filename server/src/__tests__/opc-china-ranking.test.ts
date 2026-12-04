import { describe, expect, it } from "vitest";
import { rankChinaStories, type ChinaFeedItem } from "../services/opc-china-ranking.js";

const now = Date.parse("2026-12-02T10:00:00Z");
const story = (sourceId: string, title: string, summary: string): ChinaFeedItem => ({
  sourceId, title, summary, source: sourceId, url: `https://${sourceId}.example.cn/article/1`,
  publishedAt: "2026-12-02T09:00:00Z",
});

describe("China news ranking", () => {
  it("combines coverage of one event across rewritten titles and preserves original links", () => {
    const items = [
      story("a", "文化观察：“中餐”申遗成功，一日三餐何以成为文明现场？", "中国申报的中餐项目在福建厦门举行的联合国教科文组织会议上列入非物质文化遗产代表作名录。"),
      story("b", "“中餐”申遗成功 让世界看见一餐一饭里的中国文化", "日常饮食是人们延续传统的一种方式，多地民众分享各自家乡的风味与食俗。"),
      story("c", "“中餐——中国人关于食物烹饪及享用的知识和实践”申遗成功", "烹饪技艺和饮食习俗带着家庭与地域记忆，这次大会讨论并表决了多个候选项目。"),
      story("d", "“木版年画”申遗成功", "当地将建立新的传统工艺研习基地，邀请活跃的传承人共同开设木版年画公益课程。"),
    ];
    const ranked = rankChinaStories(items, now);
    expect(ranked).toHaveLength(2);
    const meal = ranked.find((x) => x.title.includes("中餐"))!;
    expect(meal.reports.map((x) => x.url).sort()).toEqual(items.slice(0, 3).map((x) => x.url));
    expect(ranked.map(({ rank }) => rank)).toEqual([1, 2]);
  });

  it("matches转载稿 by content and distinguishes different events with a similar title", () => {
    const summary = "食品召回管理办法自十二月施行，细化召回分级和相应时限，并按食品安全风险区分召回范围和处理方式。";
    const items = [
      story("a", "新版食品召回管理办法正式施行", summary),
      story("b", "食品召回制度今起调整，涉及召回时间和处理流程", summary),
      { ...story("c", "河北发布食品召回管理细则并征求意见", "河北省市场监管部门征求食品销售企业的意见，计划在本地试点电子台账与流通记录的对接。"), publishedAt: "2026-12-02T05:00:00Z" },
      story("d", "美国总统就航空管制发声明", "美国政府今日宣布加强国内空域管理，来自多个州的机场将根据新规定实施通航检查。"),
      { ...story("e", "公共卫生应急条例正式施行", summary), publishedAt: "2026-11-12T09:00:00Z" },
    ];
    const ranked = rankChinaStories(items, now);
    expect(ranked).toHaveLength(2);
    expect(ranked[0]!.reports).toHaveLength(2);
    expect(ranked[0]!.score).toBeGreaterThan(ranked[1]!.score);
  });

  it("keeps separate appointments apart even when the reports have the same people", () => {
    const context = "正在对华进行国事访问的朝鲜劳动党总书记、国务委员长金正恩近日前往北京出席相关活动，双方表示将深化交流合作。";
    const items = [
      story("a", "蔡奇陪同朝鲜劳动党总书记、国务委员长金正恩参访中共中央党校", context),
      story("b", "习近平同朝鲜劳动党总书记、国务委员长金正恩会谈", context + "双方在人民大会堂举行会谈。"),
    ];
    expect(rankChinaStories(items, now)).toHaveLength(2);
  });
});
