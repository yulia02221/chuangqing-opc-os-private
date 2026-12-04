import { chinaScoreRules, type ChinaNewsReport, type ChinaStory, type RadarNews } from "@paperclipai/shared/opc-radar";

export type ChinaFeedItem = RadarNews & { sourceId: string; dayOnly?: boolean; summary: string };

const hour = 3_600_000;
const excluded = /^(?:新闻摘要|新闻综述|广告|推广|直播回放|视频集锦|时政微周刊|学习新语|联播快讯|[早晚]报[丨｜：]|[【\[]?(?:早安|晚安)[\]】丨｜：])|赛况|娱乐八卦|版权所有/;
const foreign = /^(?:美联储|美股|巴菲特|国际油价|乌克兰|俄乌|以军|欧盟|法国|德国|英国|印度|印尼|白宫|特朗普|美国|以色列)/;
const chinaConnection = /中国|中方|中美|商务部|外交部|我国|在华|对华|来华|访华|两岸|香港|澳门/;
const themes = [
  {
    category: "民生",
    major: /地震|台风|洪灾|森林火灾|寒潮|人员伤亡|食品召回|公共卫生|医保新规|社保新政|公共安全/,
    related: /生育|医保|养老|医疗|社会保障|就业|教育|学校|高中|民生|贷款利率|供暖|营养|大风降温|气温|冷空气|交通|抢险|救援|防灾|高温|伤亡/,
    reason: "关系到居民生活、公共服务或安全",
  },
  {
    category: "政策",
    major: /中办.{0,5}国办|中央经济工作会议|国务院.{0,5}(?:发布|印发|部署|组建)|审议通过|正式施行|监管新规|反垄断|关税|法案|降准/,
    related: /发布.{0,8}意见|管理办法|改革方案|政策|两岸|国台办|中共中央|座谈会|外交部|国事访问|会谈|茶叙|监管|征求意见|新规/,
    reason: "涉及政策发布、监管变化或重要公共决策",
  },
  {
    category: "经济",
    major: /国资委.{0,8}组建|重大工程|新高|创新高|同比.{0,4}(?:增长|下降)|首次突破|经济运行|外贸增长|进出口|市场准入/,
    related: /并购|消费|补贴|外贸|游客|入境|产业|投资|上市|融资|销售额|国企|A股|人民币|税收|外资|工程|企业|市场份额/,
    reason: "涉及经济数据、产业变化或市场动向",
  },
  {
    category: "科技",
    major: /载人飞船|火箭发射|卫星发射|重大突破|首飞|首次.{0,4}投产|建成.{0,6}基地|高丰度.{0,5}同位素|返回舱/,
    related: /航天|科研|人工智能|大模型|芯片|算力|量子|智能制造|机器人|能源技术|同位素/,
    reason: "涉及科技进展或关键产业技术",
  },
  {
    category: "文化",
    major: /申遗成功|列入.{0,10}(?:非遗|遗产)名录|重大考古|考古新发现/,
    related: /非遗|文化遗产|博物馆|出土|考古|文物|文化交流|文旅/,
    reason: "涉及文化遗产、考古或公共文化活动",
  },
];

function headlineKey(text: string) {
  return text.normalize("NFKC").toLowerCase()
    .replace(/^(?:新华视点|时政新闻眼|热解读|一图读懂|在场|速看|文化观察|观察|快讯|权威发布|最新消息)[|丨｜:：!！\s]+/, "")
    .replace(/国务院办公厅/g, "国办").replace(/中共中央办公厅/g, "中办")
    .replace(/朝鲜劳动党总书记[、，,]?国务委员长|中共中央总书记[、，,]?国家主席|中共中央政治局常委/g, "")
    .replace(/(?:首破|首超|首次超过|首次突破)/g, "突破")
    .replace(/千万/g, "1000万").replace(/(?:人次|名)入境游客/g, "入境游客")
    .replace(/[^\p{L}\p{N}]+/gu, "");
}

function grams(text: string, length: number) {
  const parts = new Set<string>();
  for (let index = 0; index + length <= text.length; index++) parts.add(text.slice(index, index + length));
  return parts;
}

function similarity(left: Set<string>, right: Set<string>) {
  let shared = 0;
  for (const part of left) if (right.has(part)) shared++;
  return { shared, coverage: shared / Math.max(1, Math.min(left.size, right.size)), ratio: shared / Math.max(1, left.size + right.size - shared) };
}

function articleKey(href: string) {
  const url = new URL(href);
  return url.host.replace(/^www\./, "") + url.pathname;
}

function signals(item: ChinaFeedItem, time: number) {
  const title = headlineKey(item.title);
  const summary = headlineKey(item.summary);
  const projectName = item.title.match(/[“"《「]([^”"》」]{2,65})[”"》」]\s*(?:成功申遗|申遗成功)/u)?.[1];
  const heritage = projectName?.split(/—|[:：]|[（(]/u)[0]?.trim()
    ?? title.match(/^([\p{Script=Han}]{2,12})(?:成功申遗|申遗成功)/u)?.[1];
  const action = title.match(/茶叙|会谈|参访|慰问|座谈会|发射|着陆/)?.[0];
  const briefing = title.includes("市场监管总局") && title.includes("反垄断")
    && /新闻发布会|反垄断成绩单/.test(title + summary);
  return { title, summary, time, heritage, action, briefing, key: articleKey(item.url),
    titleParts: grams(title, 3), contextParts: grams(summary.slice(0, 100), 4) };
}

type Signals = ReturnType<typeof signals>;

function sameEvent(a: Signals, b: Signals) {
  if (a.key === b.key || a.title === b.title) return true;
  const interval = Math.abs(a.time - b.time);
  if (interval > 48 * hour) return false;
  if (a.action && b.action && a.action !== b.action) return false;
  if (a.heritage && a.heritage === b.heritage) return true;
  if (a.briefing && b.briefing && interval < 12 * hour) return true;
  const title = similarity(a.titleParts, b.titleParts);
  const summary = similarity(a.contextParts, b.contextParts);
  return (title.shared >= 7 && title.coverage >= .77 && title.ratio >= .45)
    || (summary.shared >= 20 && summary.coverage >= .56 && (title.shared >= 4 || summary.ratio >= .64))
    || (title.shared >= 6 && title.coverage >= .33 && summary.shared >= 9 && summary.coverage >= .19);
}

export function rankChinaStories(items: ChinaFeedItem[], now: number): ChinaStory[] {
  const recent = items.flatMap((item) => {
    if (excluded.test(item.title) || (foreign.test(item.title) && !chinaConnection.test(item.title))) return [];
    const time = Date.parse(item.publishedAt);
    const age = (now - time) / hour;
    if (!Number.isFinite(age) || age < -.25 || age > chinaScoreRules.maxAgeHours) return [];

    const info = signals(item, time);
    if (info.summary.length < 24 || info.summary === info.title) return [];
    const majorTheme = themes.find(({ major }) => major.test(item.title));
    const theme = majorTheme ?? themes.find(({ related }) => related.test(item.title))
      ?? themes.find(({ major }) => major.test(item.summary));
    if (!theme) return [];

    const impact = majorTheme ? chinaScoreRules.maxImpact : 36;
    const recency = chinaScoreRules.maxRecency - Math.floor(Math.max(0, age) / 3);
    const specific = /\d+(?:[.,]\d+)?\s*(?:[%％]|亿元|万(?:人|元|件|吨|亩|架)|万人次|年内|个省|人次|公里)/.test(item.summary);
    const substantial = info.summary.length >= 60;
    const detail = (substantial ? 16 : 11) + (specific ? 4 : 0);
    const score = impact + recency + detail;
    const context = specific ? "摘要含可核对的数据" : substantial ? "摘要交代事件背景" : "附媒体来源摘要";
    const freshness = !item.dayOnly && age < 12 ? "近 12 小时发布" : !item.dayOnly && age < 24 ? "近 24 小时发布" : "";
    const reason = [theme.reason, freshness, context].filter(Boolean).join(" · ");
    return [{ story: { ...item, category: theme.category, score, reason }, info }];
  });

  recent.sort((a, b) => b.story.score - a.story.score || b.info.time - a.info.time || a.story.url.localeCompare(b.story.url));
  const groups: (ChinaStory & { variants: Signals[] })[] = [];
  for (const { story, info } of recent) {
    const report: ChinaNewsReport = { sourceId: story.sourceId, source: story.source, url: story.url };
    const duplicate = groups.find((group) => group.variants.some((variant) => sameEvent(info, variant)));
    if (duplicate) {
      duplicate.variants.push(info);
      if (!duplicate.reports.some((other) => other.sourceId === report.sourceId)) duplicate.reports.push(report);
    } else if (story.score >= chinaScoreRules.threshold) {
      groups.push({ ...story, rank: groups.length + 1, reports: [report], variants: [info] });
    }
  }
  return groups.map(({ variants: _variants, ...story }) => story);
}
