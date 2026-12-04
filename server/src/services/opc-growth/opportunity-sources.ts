import { isAbsolute, join } from "node:path";
import { readdir } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { JSDOM } from "jsdom";
import { HttpError, notFound } from "../../errors.js";
import { radarRows, radarTool, safeLink, withTrendRadar, type GrowthConfig } from "./providers.js";
import { collectReach, isReachSource, reachSources, type ReachPlan } from "./opportunity-agent-reach.js";

type Channel = "rss" | "web" | "official";
type State = "ready" | "empty" | "unavailable";
export type SourceEvidence = { title: string; url: string; source: string; sourceId: string; channel: Channel; publishedAt: string | null; summary: string; query?: string; region?: string; deadline?: string };
export type SourceChannel = { channel: string; name?: string; status: State; detail: string; count: number };
export type HotspotPlatform = { id: string; name: string; status: State; items: { title: string; url: string; rank: number }[]; snapshotAt?: string | null };
const sy = "https://www.syiptv.com";
const campusUrl = "https://news.huat.edu.cn/xyjj.htm";
const procurementUrl = "https://tend.hbut.edu.cn/cgggfw/index.chtml";
const photoUrl = "https://zg.fotobang.com/";
const wudangUrl = "https://wudangwenlv.com/";
const siteSearchUrl = (term: string) => sy + "/search?" + new URLSearchParams({ scope: "news", k: term });
export const officialFeeds = [
  { id: "shiyan-visual", name: "十堰融媒 · 影像征集", url: siteSearchUrl("摄影") },
  { id: "shiyan-culture", name: "十堰融媒 · 文旅动态", url: siteSearchUrl("文旅") },
  { id: "huat-campus", name: "湖北汽车工业学院 · 校园聚焦", url: campusUrl },
  { id: "hbut-procurement", name: "湖北工业大学 · 影像服务采购", url: procurementUrl },
  { id: "fotobang-hubei", name: "中国摄影报征稿平台 · 湖北", url: photoUrl },
  { id: "wudang-tourism", name: "武当山文旅集团 · 公开征集", url: wudangUrl },
];
export const opportunitySources = [...officialFeeds.map((feed) => ({ ...feed, group: "official" as const })), ...reachSources];
type Collector = { items: SourceEvidence[]; status: SourceChannel };
const clean = (value: unknown, limit = 300) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, limit) : "";
function unique(items: SourceEvidence[]) {
  const byUrl = new Map<string, SourceEvidence>();
  const quality = (item: SourceEvidence) => (item.deadline ? 2000 : 0) + (item.region ? 1000 : 0) + item.summary.length;
  for (const item of items) {
    const key = isReachSource(item.sourceId) ? item.sourceId + "\0" + item.url : item.url;
    const old = byUrl.get(key);
    if (!old || quality(item) > quality(old)) byUrl.set(key, item);
  }
  return Array.from(byUrl.values());
}
const themes = ["摄影", "摄像", "短视频", "影像", "拍摄", "旅拍", "人像", "毕业", "校园", "文旅", "旅游", "武当山", "征集", "招募", "赛事", "音乐", "直播"];
const visual = /摄影|摄像|短视频|影像|拍摄|旅拍|人像|写真|跟拍|拍照|宣传片|摄制|创意视频|影视|图片征集|视频征集|视频作品/;
const clusters = [visual.source, "学生|校园|毕业|高校|大学", "旅游|旅行|文旅|武当山", "参赛|比赛|赛事|大赛", "创作|征集|投稿|征稿", "采购|招标|磋商"];
function relevant(item: SourceEvidence, queries: string[]) {
  const haystack = [item.title, item.summary, item.source].join(" ").toLowerCase();
  return queries.some(query => {
    if (haystack.includes(query.toLowerCase())) return true;
    const words = query.toLowerCase().split(/\s+/).filter((word) => word.length >= 2);
    if (item.sourceId.startsWith("reach-") && words.at(-1) && haystack.includes(words.at(-1)!)) return true;
    return clusters.some(group => {
      const words = group.split("|");
      return words.some(w => query.includes(w)) && words.some(w => haystack.includes(w));
    });
  });
}
function publication(value: unknown) {
  const raw = clean(value, 64);
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const date = new Date(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})?$/.test(raw) ? raw.replace(" ", "T") + "+08:00" : raw);
  return Number.isFinite(date.getTime()) ? date.toISOString() : null;
}
function scoped(items: SourceEvidence[], queries: string[]) {
  return unique(items).flatMap(item => {
    const query = queries.find(q => relevant(item, [q]));
    return query ? [{ ...item, query }] : [];
  }).sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""));
}
function xml(value: string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/[<>&"']/g, ch => (
    { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[ch] ?? ch
  ));
}

// All network destinations are fixed editorial sources. Input can only become an encoded search term.
async function publicDocument(url: string, referer?: string) {
  let response: Response;
  try { response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(8_000), headers: { Accept: "text/html", "User-Agent": "OPC-OpportunityReader/1.0", ...(referer ? { Referer: referer } : {}) } }); }
  catch { throw new HttpError(502, "无法访问官方信息源"); }
  const reader = response.body?.getReader();
  if (!response.ok || !reader || !response.headers.get("content-type")?.includes("text/html")) {
    await reader?.cancel(); throw new HttpError(502, "官方信息源暂时无法读取");
  }
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const next = await reader.read();
    if (next.done) break;
    length += next.value.length;
    if (length > 1_500_000) { await reader.cancel(); throw new HttpError(502, "官方信息源响应过大"); }
    chunks.push(next.value);
  }
  return new JSDOM(Buffer.concat(chunks).toString("utf8"), { url });
}
const cache = new Map<string, { until: number; value: Promise<SourceEvidence[]> }>();
function cached(key: string, fn: () => Promise<SourceEvidence[]>) {
  const old = cache.get(key);
  if (old && old.until > Date.now()) return old.value;
  if (cache.size >= 128) cache.delete(cache.keys().next().value!);
  const value = fn().catch(e => { if (cache.get(key)?.value === value) cache.delete(key); throw e; });
  cache.set(key, { until: Date.now() + 600_000, value });
  return value;
}
function searchLocalMedia(term: string) {
  return cached("media:" + term, async () => {
    const dom = await publicDocument(siteSearchUrl(term));
    try {
      const items: SourceEvidence[] = [];
      for (const row of dom.window.document.querySelectorAll(".item .text")) {
        const anchor = row.querySelector<HTMLAnchorElement>("h3 a[href]");
        if (!anchor) continue;
        const url = new URL(anchor.href);
        const title = clean(anchor.textContent);
        if (!title || url.origin !== sy || !/^\/article\/show\/\d+$/.test(url.pathname)) continue;
        const info = clean(row.querySelector(".info")?.textContent);
        const source = clean(info.split("|")[0], 80);
        // The city site also syndicates national news. Retain locally published reporting.
        if (source && !/十堰|秦楚|武当|张湾|丹江口|茅箭|郧阳|郧西|房县|竹山|竹溪/.test(source)) continue;
        const summary = clean(row.querySelector(".desc")?.textContent, 250);
        items.push({ title, url: url.href, source: source || "十堰融媒", sourceId: visual.test(title+" "+summary) ? "shiyan-visual" : "shiyan-culture",
          channel: "official", publishedAt: publication(info.match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(?::\d{2})?/)?.[0]), summary });
      }
      return unique(items);
    } finally { dom.window.close(); }
  });
}
function campusNews() {
  return cached("huat-campus", async () => {
    const dom = await publicDocument(campusUrl);
    try {
      const items: SourceEvidence[] = [];
      for (const row of dom.window.document.querySelectorAll("tr")) {
        const anchor = row.querySelector<HTMLAnchorElement>(":scope > td > a[href^='info/'][title]");
        if (!anchor) continue;
        const url = new URL(anchor.href);
        if (url.origin !== new URL(campusUrl).origin || !/^\/info\/\d+\/\d+\.htm$/.test(url.pathname)) continue;
        const title = clean(anchor.title || anchor.textContent);
        if (title) items.push({ title, url: url.href, source: "湖北汽车工业学院新闻网", sourceId: "huat-campus",
          channel: "official", publishedAt: publication(row.textContent?.match(/\d{4}-\d{2}-\d{2}/)?.[0]), summary: "" });
      }
      if (!items.length) throw new HttpError(502, "高校新闻栏目未返回可识别的文章");
      return unique(items);
    } finally { dom.window.close(); }
  });
}
// Editorial references keep long-running calls discoverable after they leave an index.
// Only verified publisher pages are read; titles, dates and terms are always parsed live.
const cityReferences = ["340091", "345169", "345793", "346139"].map(id => sy + "/article/show/" + id);
const tourismReference = wudangUrl + "h-nd-598.html";
const hubeiPlaces = /湖北|十堰|武当山|丹江口|武汉|宜昌|恩施|襄阳|荆州|荆门|黄冈|黄石|随州|孝感|鄂州|咸宁|神农架/;
const openCall = /征集|征稿|招募|邀请投稿|报名|创新大赛预告/;
const productionService = /宣传片|形象片|纪录片|短视频|影视制作|视频制作|活动直播|摄制|拍摄服务|摄像服务/;
function approvedArticle(href: string | undefined, index: string, path: RegExp) {
  if (!href) return null;
  try {
    const u = new URL(href, index);
    return u.origin === new URL(index).origin && !u.username && !u.password && !u.search && !u.hash && path.test(u.pathname) ? u.href : null;
  } catch { return null; }
}
function lines(doc: Document, selector: string) {
  return Array.from(doc.querySelectorAll(selector), p => clean(p.textContent, 1200)).filter(Boolean);
}
function excerpts(parts: string[], cues: RegExp[]) {
  return Array.from(new Set(cues.flatMap(cue => {
    for (const p of parts) {
      // Use the actual sentence containing the term, even deep within a long paragraph.
      const hit = p.split(/(?<=[。！？；;])/u).find(sentence => cue.test(sentence));
      if (hit) return [clean(hit, 180)];
    }
    return [];
  }))).join(" ").slice(0, 650);
}
function isoDay(year: string, month: string, day: string) {
  const value = year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
  const parsed = new Date(value + "T00:00:00Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().startsWith(value) ? value : undefined;
}
async function detailBatch(urls: string[], read: (url: string) => Promise<SourceEvidence[]>) {
  const results = await Promise.allSettled([...new Set(urls)].map(read));
  const ok = results.filter(r => r.status === "fulfilled");
  if (results.length && !ok.length) throw new HttpError(502, "未能读取发布方公告正文");
  return unique(ok.flatMap(result => result.value));
}
function cityArticle(url: string) {
  return cached("article:" + url, async () => {
    const dom = await publicDocument(url);
    try {
      const doc = dom.window.document;
      const title = clean(doc.querySelector("h1")?.textContent);
      const parts = lines(doc, ".article_center p");
      if (!title || !parts.length || !openCall.test(title) || !visual.test(title + parts.join(" "))) return [];
      const date = lines(doc, "span.pull-left").find(s => s.startsWith("时间"))?.match(/\d{4}-\d\d-\d\d \d\d:\d\d/)?.[0];
      const body = parts.join(" ");
      const region = /十堰市茅箭区/.test(body) ? "湖北省十堰市茅箭区" :
        /十堰/.test(title) || /反映十堰|十堰市委宣传部主办/.test(body) ? "湖北省十堰市" : undefined;
      // A dated registration phase is a different cutoff from the submission period.
      const registration = body.match(/(\d{1,2})月\d{1,2}日至(?:(\d{1,2})月)?(\d{1,2})日为宣传报名与培训期/);
      const deadline = date && registration ? isoDay(date.slice(0, 4), registration[2] || registration[1]!, registration[3]!) : undefined;
      const summary = excerpts(parts, [/长期开放投稿|常年开放征集|常态化宣传活动|公开征集/, /宣传报名与培训期|不设投稿截止|按月征集|图片征集、视频征集/, /为创作投稿期/, /唯一官方投稿入口|投稿请下载/, /参赛作品要求|航拍作品|短视频时长|摄影、短视频爱好者/]);
      return [{ title, url, sourceId: "shiyan-visual", source: "十堰市融媒体中心", channel: "official",
        publishedAt: publication(date), summary: summary || parts[0]!.slice(0, 220), region, deadline }];
    } finally { dom.window.close(); }
  });
}
function cityCalls() {
  return cached("city-calls", async () => {
    const sets = await Promise.allSettled(["短视频征集", "创意视频"].map(searchLocalMedia));
    const discovered = sets.flatMap(result => result.status === "fulfilled" ? result.value : [])
      .filter(item => openCall.test(item.title) && visual.test(item.title))
      .flatMap(item => approvedArticle(item.url, sy, /^\/article\/show\/\d+$/) ?? []).slice(0, 4);
    return detailBatch([...cityReferences, ...discovered], cityArticle);
  });
}
function procurement() {
  return cached("hbut-procurement", async () => {
    const dom = await publicDocument(procurementUrl);
    try {
      const rows = dom.window.document.querySelectorAll("dl.llist dd a[href]");
      const urls = Array.from(rows).flatMap(a => {
        const title = clean(a.getAttribute("title") || a.textContent);
        const url = approvedArticle(a.getAttribute("href") ?? "", procurementUrl, /^\/cgggfw\/\d+\.chtml$/);
        return url && productionService.test(title) && !/设备|器材|成交|中标|终止|废标|变更/.test(title) ? [url] : [];
      });
      return detailBatch(urls.slice(0, 5), async url => {
        const page = await publicDocument(url, procurementUrl);
        try {
          const doc = page.window.document;
          const title = clean(doc.querySelector(".ctitle h1")?.textContent);
          const parts = lines(doc, ".ccontent p");
          if (!title || !parts.length) return [];
          const due = parts.find(p => /^截止时间[:：]/.test(p))?.match(/(\d{4})年(\d{1,2})月(\d{1,2})日\s*(\d{1,2})[点时](\d{1,2})分/);
          const day = due ? isoDay(due[1]!, due[2]!, due[3]!) : null;
          const deadline = due && day && Number(due[4]) < 24 && Number(due[5]) < 60
            ? day + "T" + due[4]!.padStart(2, "0") + ":" + due[5]!.padStart(2, "0") + ":00+08:00" : undefined;
          const region = parts.some(p => /^地点[:：]武汉市/.test(p)) ? "湖北省武汉市" : undefined;
          return [{ title, url, sourceId: "hbut-procurement", source: "湖北工业大学采购与招标管理办公室", channel: "official",
            publishedAt: publication(doc.querySelector(".ctitle .info")?.textContent?.match(/\d{4}-\d\d-\d\d/)?.[0]),
            summary: excerpts(parts, [/预算金额/, /采购需求/, /策划、拍摄/, /^截止时间/]), deadline, region }];
        } finally { page.window.close(); }
      });
    } finally { dom.window.close(); }
  });
}
function photographyCalls() {
  return cached("fotobang-hubei", async () => {
    const index = await publicDocument(photoUrl);
    try {
      const urls = Array.from(index.window.document.querySelectorAll(".imgbox02")).flatMap(row => {
        const title = clean(row.querySelector(".imgbox02_name")?.textContent);
        const url = approvedArticle(row.querySelector("a[href]")?.getAttribute("href") ?? "", photoUrl, /^\/activity\/[a-zA-Z0-9]+$/);
        return hubeiPlaces.test(title) && url ? [url] : [];
      });
      return detailBatch(urls.slice(0, 6), async url => {
        const page = await publicDocument(url);
        try {
          const doc = page.window.document;
          const title = clean(doc.title.split("—FOTOBANG")[0]);
          const parts = lines(doc, ".detail_notice p");
          if (!title || !parts.length) return [];
          const term = parts.find(p => /投稿须在此期间|截稿时间|征稿截止/.test(p));
          const dates = [...(term ?? "").matchAll(/(\d{4})年(\d{1,2})月(\d{1,2})日/g)];
          const due = dates.at(-1);
          const deadline = due && /至|截[稿止]/.test(term ?? "") ? isoDay(due[1]!, due[2]!, due[3]!) : undefined;
          const region = parts.some(p => /湖北省十堰市境内的武当山/.test(p)) ? "湖北省十堰市武当山" : undefined;
          const summary = excerpts(parts, [/征集反映|征集拍摄/, /投稿须在此期间|截稿时间|征稿截止/, /稿酬各人民币/]);
          return [{ title, url, sourceId: "fotobang-hubei", source: "中国摄影报征稿平台", channel: "official", publishedAt: null, summary, region, deadline }];
        } finally { page.window.close(); }
      });
    } finally { index.window.close(); }
  });
}
function tourismCalls() {
  return cached("wudang-tourism", async () => {
    const index = await publicDocument(wudangUrl);
    try {
      const urls = Array.from(index.window.document.querySelectorAll("a.news_list_item_inner")).flatMap(row => {
        const title = clean(row.querySelector(".news_list_item_title")?.textContent);
        const url = approvedArticle(row.getAttribute("href") ?? "", wudangUrl, /^\/h-nd-\d+\.html$/);
        return openCall.test(title) && url ? [url] : [];
      });
      return detailBatch([tourismReference, ...urls.slice(0, 5)], async url => {
        const page = await publicDocument(url);
        try {
          const doc = page.window.document;
          const title = clean(doc.querySelector("h1.news_detail_title")?.textContent);
          const parts = lines(doc, ".news_detail_content p");
          if (!title || !parts.length || !openCall.test(title + parts.join(" "))) return [];
          const summary = excerpts(parts, [/全国征集|面向.*公开征集/, /影视传媒|参赛对象为/, /另行发布|即日起接受报名/]);
          const region = /武当/.test(title) && parts.some(p => /武当文化|武当山/.test(p)) ? "湖北省十堰市武当山" : undefined;
          return [{ title, url, sourceId: "wudang-tourism", source: "武当山文化旅游发展集团", channel: "official",
            publishedAt: publication(clean(doc.querySelector(".news_detail_info_item")?.textContent)), summary, region }];
        } finally { page.window.close(); }
      });
    } finally { index.window.close(); }
  });
}
function additionalOfficialSources() {
  return [cityCalls(), procurement(), photographyCalls(), tourismCalls()];
}
function feedItems(id: string) {
  if (id === "hbut-procurement") return procurement();
  if (id === "fotobang-hubei") return photographyCalls();
  if (id === "wudang-tourism") return tourismCalls();
  if (id === "huat-campus") return campusNews();
  if (id === "shiyan-culture") return searchLocalMedia("文旅");
  if (id === "shiyan-visual") return Promise.allSettled([cityCalls(), searchLocalMedia("摄影"), searchLocalMedia("短视频征集")]).then(sets => {
    if (sets.every(s => s.status === "rejected")) throw new HttpError(502, "十堰融媒暂时无法读取");
    return unique(sets.flatMap(s => s.status === "fulfilled" ? s.value : []));
  });
  throw notFound("订阅源不存在");
}
export async function readOfficialFeed(id: string) {
  const feed = officialFeeds.find(source => source.id === id);
  if (!feed) throw notFound("订阅源不存在");
  const items = await feedItems(id);
  return '<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>' + xml(feed.name)
    + '</title><link>' + xml(feed.url) + '</link><description>' + xml(feed.name) + '</description>'
    + items.slice(0, 40).map(item => '<item><title>' + xml(item.title) + '</title><link>' + xml(item.url)
      + '</link><guid isPermaLink="true">' + xml(item.url) + '</guid><description>' + xml(archiveSummary(item)) + '</description>'
      + (item.publishedAt ? '<pubDate>' + new Date(item.publishedAt).toUTCString() + '</pubDate>' : '') + '</item>').join("") + '</channel></rss>';
}
function searchTerms(query: string) {
  const terms = clean(query, 100).split(/[\s,，、;；|/]+/).filter(t => t.length >= 2).slice(0, 4);
  return [...new Set([...terms, ...themes.filter(t => query.includes(t))])].slice(0, 5);
}
export async function searchOfficialSources(query: string): Promise<SourceEvidence[]> {
  const terms = searchTerms(query);
  if (!terms.length) return [];
  // Users often specify both a region and a service. A place-name hit alone
  // should not crowd unrelated news into a targeted scheduled search.
  const topics = terms.filter(term => !/^(?:湖北省?|(?:湖北省?)?(?:十堰|武汉|襄阳|宜昌|丹江口)市?|茅箭区?|武当山)$/.test(term));
  const demand = (item: SourceEvidence) => Boolean(item.region && (openCall.test(item.title + item.summary) || item.sourceId === "hbut-procurement"));
  const settled = await Promise.allSettled([...terms.map(searchLocalMedia), campusNews(), ...additionalOfficialSources()]);
  const succeeded = settled.filter(r => r.status === "fulfilled");
  if (!succeeded.length) throw new HttpError(502, "官方信息源暂时无法连接");
  return unique(succeeded.flatMap(r => r.value)).filter(item => relevant(item, topics.length ? topics : terms))
    .sort((a,b) => Number(demand(b)) - Number(demand(a)) || (b.publishedAt || "").localeCompare(a.publishedAt || "")).slice(0, 45);
}
// TrendRadar's native stores keep plain summaries. Carry the publisher's explicit
// geographic scope and closing date through both archive formats.
function archiveSummary(item: SourceEvidence) {
  return [item.region ? "来源地区【" + item.region + "】" : "", item.deadline ? "来源截止【" + item.deadline + "】" : "", item.summary].filter(Boolean).join(" ");
}
function marketEvidence(row: Record<string, unknown>, channel: "rss" | "web"): SourceEvidence | null {
  const url = safePublicLink(row.url);
  const title = clean(row.title);
  if (!title || !url) return null;
  const host = new URL(url).hostname;
  const knownSite = officialFeeds.find(feed => new URL(feed.url).hostname === host);
  const providerSource = clean(row.provider, 100).replace(/^agent-reach:/, "");
  const agentReachSource = channel === "web" && isReachSource(providerSource) ? providerSource : undefined;
  const sourceId = agentReachSource || clean(row.feed_id, 100) || (host === "www.syiptv.com"
    ? (visual.test(title + clean(row.snippet)) ? "shiyan-visual" : "shiyan-culture") : knownSite?.id ?? host);
  const archived = clean(row.summary || row.snippet, 700);
  const region = archived.match(/^来源地区【([^】]{1,30})】/)?.[1];
  const deadline = archived.match(/^(?:来源地区【[^】]{1,30}】\s*)?来源截止【([0-9TZ:+.-]{10,30})】/)?.[1];
  const summary = archived.replace(/^(?:来源地区【[^】]{1,30}】\s*)?(?:来源截止【[0-9TZ:+.-]{10,30}】\s*)?/, "");
  const rawDate = clean(row.published_at, 64);
  // TrendRadar serializes feedparser's UTC published_parsed tuple as a timezone-less ISO string.
  const articleDate = channel === "rss" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d)?$/.test(rawDate) ? rawDate + "Z" : rawDate;
  return { title, url, source: clean(row.feed_name ?? row.site_name, 100) || host,
    sourceId, channel, summary, region, deadline, publishedAt: publication(articleDate) };
}
function channelResult(channel: Channel, items: SourceEvidence[], detail: string, unavailable = false): Collector {
  return { items, status: { channel, count: items.length, status: items.length ? "ready" : unavailable ? "unavailable" : "empty", detail } };
}
async function recentLocalRows(directory: string | null, channel: "rss" | "web") {
  if (!directory) return [];
  const folder = join(directory, "output", channel === "web" ? "search" : "rss");
  const files = await readdir(folder).catch(() => []);
  const latest = files.filter(f => /^\d{4}-\d\d-\d\d\.db$/.test(f)).sort().at(-1);
  if (!latest || Date.now() - Date.parse(latest.slice(0, 10)) > 14 * 86400_000) return [];
  const db = new DatabaseSync(join(folder, latest), { readOnly: true });
  try {
    // The MCP service caches search results for 15 minutes; the scheduler writes
    // through a separate process. Include its latest committed batch immediately.
    return db.prepare(channel === "rss"
      ? `select i.title, i.url, i.summary, i.published_at, i.feed_id, f.name as feed_name from rss_items i
         left join rss_feeds f on f.id = i.feed_id order by i.published_at desc limit 250`
      : `select title, url, summary, snippet, published_at, site_name, provider from search_items
         order by published_at desc limit 250`).all();
  } finally { db.close(); }
}
async function storedMarkets(config: GrowthConfig, queries: string[], statusOnly: boolean): Promise<Collector[]> {
  const channels = ["rss", "web"] as const;
  const unavailable = () => channels.map(c => channelResult(c, [], "TrendRadar 未连接", true));
  if (!config.trendRadar) return unavailable();
  const local = radarDirectory(config.trendRadar.url);
  try {
    return await withTrendRadar(config.trendRadar, 20_000, async (client, signal) => Promise.all(channels.map(async channel => {
      try {
        const args = { days: 14, limit: 250, include_summary: true };
        const name = channel === "rss" ? "get_latest_rss" : "get_latest_web_search";
        const [archive, recent] = await Promise.all([
          radarTool(client, signal, name, args).then(radarRows).catch(e => { if (!local) throw e; return null; }),
          recentLocalRows(local, channel).catch(() => []),
        ]);
        if (!archive && !recent.length) throw new Error("存档无法读取");
        const raw = [...(archive ?? []), ...recent];
        const rows = raw.map(row => marketEvidence(row, channel)).filter((item): item is SourceEvidence => !!item);
        const items = statusOnly ? unique(rows) : scoped(rows, queries);
        const label = channel === "rss" ? "TrendRadar RSS 订阅归档" : "TrendRadar 定时搜索归档";
        let detail = raw.length ? label : label + "暂无记录";
        if (channel === "web") {
          if (raw.some(row => row.provider === "opc-official")) detail += "（公开站内搜索）";
          const info = await radarTool(client, signal, "get_current_config", { section: "web_search" }).catch(() => null);
          const settings = info?.config as { provider?: string; enabled?: boolean; api_key_configured?: boolean } | undefined;
          if (settings?.provider === "deepseek") detail += settings.enabled && settings.api_key_configured ? "。DeepSeek 全网搜索已配置" : "。DeepSeek 全网搜索未启用或未配置";
        }
        return channelResult(channel, items, detail);
      } catch { return channelResult(channel, [], "TrendRadar 渠道无法读取", true); }
    })));
  } catch { return unavailable(); }
}
export async function collectOpportunitySources(config: GrowthConfig, queries: string[], plan: ReachPlan = {}) {
  const terms = [...new Set(queries.map(q => clean(q, 100)).filter(Boolean))].slice(0, 10);
  const expansions = terms.map(searchTerms);
  const selected = [...new Set([...expansions.flatMap(group => group.slice(0, 1)), ...expansions.flat()])].slice(0, 12);
  const [stored, live, reach] = await Promise.all([storedMarkets(config, terms, false), Promise.allSettled([
    ...selected.map(searchLocalMedia), ...(selected.length ? [campusNews(), ...additionalOfficialSources()] : []),
  ]), collectReach(plan)]);
  const success = live.filter(r => r.status === "fulfilled");
  const direct = scoped(success.flatMap(r => r.value), terms);
  const officialDetail = !success.length && selected.length ? "官方信息源暂时无法连接" : "十堰融媒、高校校园与采购公告、中国摄影报征稿平台、武当山文旅集团"
    + (success.length < live.length ? "（部分栏目暂时无法读取）" : "");
  const official = channelResult("official", direct, officialDetail, selected.length > 0 && !success.length);
  const channels = [...stored, official, ...reach];
  return { evidence: channels.flatMap(c => c.items), channels: channels.map(c => c.status) };
}
export async function readOpportunitySourceStatus(config: GrowthConfig) {
  const [stored, live] = await Promise.all([storedMarkets(config, [], true), Promise.allSettled(officialFeeds.map(f => feedItems(f.id)))]);
  const ok = live.filter(r => r.status === "fulfilled");
  return [...stored.map(c => c.status), channelResult("official", unique(ok.flatMap(r => r.value)), "本地融媒、高校、影像征稿与文旅公告", !ok.length).status];
}

function safePublicLink(value: unknown) {
  const href = safeLink(value);
  if (!href) return "";
  const host = new URL(href).hostname.toLowerCase();
  // Links lead to public publishers. Loopback, IP literals and local hostnames have no place in a news list.
  return host.includes(".") && !host.includes(":") && !/^[\d.]+$/.test(host) && !/(^|\.)(localhost|local|internal|test|invalid|lan|home|corp)\.?$/.test(host) ? href : "";
}
function hotspotRows(rows: Record<string, unknown>[]) {
  return rows.flatMap(row => {
    const title = clean(row.title);
    const rank = Number(row.rank ?? (Array.isArray(row.ranks) ? row.ranks[0] : 0));
    return title && Number.isInteger(rank) && rank > 0 ? [{ title, url: safePublicLink(row.url) || safePublicLink(row.mobile_url ?? row.mobileUrl), rank }] : [];
  }).sort((a,b) => a.rank-b.rank).slice(0, 25);
}
function radarDirectory(endpoint: string) {
  const url = new URL(endpoint);
  if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return null;
  const custom = process.env.OPC_TRENDRADAR_DIR;
  if (custom && isAbsolute(custom)) return custom;
  return url.port === "3333" && process.platform === "win32" && process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "ChuangqingOPCTools", "TrendRadar") : null;
}
async function latestSnapshot(base: string, ids: string[]) {
  const folder = join(base, "output", "news");
  const files = (await readdir(folder)).filter(f => /^\d{4}-\d\d-\d\d\.db$/.test(f)).sort().reverse();
  if (!files.length) return null;
  const db = new DatabaseSync(join(folder, files[0]!), { readOnly: true });
  try {
    const state = db.prepare(`select s.status, r.crawl_time, r.created_at from crawl_source_status s
      join crawl_records r on r.id = s.crawl_record_id where s.platform_id = ?
      order by r.crawl_time desc, r.id desc limit 1`);
    const titles = db.prepare(`select title, rank, url, mobile_url from news_items
      where platform_id = ? and last_crawl_time = ? and rank > 0 order by rank, id limit 25`);
    const label = db.prepare("select name from platforms where id = ?");
    const platforms: HotspotPlatform[] = ids.map(id => {
      const last = state.get(id);
      const name = clean(label.get(id)?.name) || id;
      const items = last?.status === "success" ? hotspotRows(titles.all(id, last.crawl_time!)) : [];
      return { id, name, items, status: items.length ? "ready" : last?.status === "success" ? "empty" : "unavailable",
        snapshotAt: publication(last?.created_at) };
    });
    return { platforms, fetchedAt: platforms.map(p => p.snapshotAt ?? "").sort().at(-1) || new Date().toISOString(), mode: "snapshot" as const };
  } finally { db.close(); }
}
export async function readHotspotPlatforms(config: GrowthConfig) {
  if (!config.trendRadar) throw new HttpError(503, "TrendRadar 尚未连接");
  const provider = config.trendRadar;
  try {
    return await withTrendRadar(provider, 30_000, async (client, signal) => {
      const settings = await radarTool(client, signal, "get_current_config", { section: "crawler" });
      const crawler = settings.config as { platforms?: unknown; enable_crawler?: boolean } | undefined;
      if (!Array.isArray(crawler?.platforms)) throw new Error("Platform list unavailable");
      const ids = crawler.enable_crawler === false ? [] : [...new Set(crawler.platforms.filter((id): id is string => typeof id === "string" && /^[\w.-]{1,80}$/.test(id)))].slice(0, 100);
      const directory = radarDirectory(provider.url);
      if (directory) {
        const snapshot = await latestSnapshot(directory, ids).catch(() => null);
        if (snapshot) return snapshot;
      }
      const platforms: HotspotPlatform[] = [];
      for (let i = 0; i < ids.length; i += 4) {
        platforms.push(...await Promise.all(ids.slice(i, i+4).map(async (id): Promise<HotspotPlatform> => {
          try {
            const rows = radarRows(await radarTool(client, signal, "get_latest_news", { platforms: [id], limit: 35, include_url: true }));
            const own = rows.filter(r => r.platform === id || r.platform_id === id);
            const items = hotspotRows(own);
            return { id, name: clean(own[0]?.platform_name) || id, items, status: items.length ? "ready" : "empty", snapshotAt: publication(own[0]?.timestamp) };
          } catch { return { id, name: id, items: [], status: "unavailable" }; }
        })));
      }
      return { platforms, fetchedAt: platforms.map(p => p.snapshotAt ?? "").sort().at(-1) || new Date().toISOString(), mode: "upstream_aggregate" as const };
    });
  } catch { throw new HttpError(502, "无法读取 TrendRadar 平台及采集批次"); }
}


