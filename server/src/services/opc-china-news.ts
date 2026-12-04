import { JSDOM } from "jsdom";
import { chinaScoreRules, type ChinaNews } from "@paperclipai/shared/opc-radar";
import { cachedRadarSource } from "./opc-radar-cache.js";
import { upstream } from "./opc-radar-http.js";
import { rankChinaStories, type ChinaFeedItem } from "./opc-china-ranking.js";

type Publisher = {
  id: string;
  name: string;
  host: string;
  url: string;
  path?: RegExp;
  lead?: string;
  format?: "rss" | "cctv";
  dailyEdition?: boolean;
};

const publishers: Publisher[] = [
  { id: "xinhua", name: "新华网", host: "news.cn", url: "https://www.news.cn/politics/", path: /^\/(?:politics|fortune|tech|legal|society)\//, lead: "#detailContent" },
  { id: "people", name: "人民日报", host: "people.com.cn", url: "https://paper.people.com.cn/rmrb/pc/", path: /^\/rmrb\/pc\/content\//, lead: "#ozoom, .article", dailyEdition: true },
  { id: "cctv", name: "央视网", host: "cctv.com", url: "https://news.cctv.com/2019/07/gaiban/cmsdatainterface/page/china_1.jsonp", format: "cctv" },
  { id: "cns", name: "中国新闻网", host: "chinanews.com.cn", url: "https://www.chinanews.com.cn/rss/china.xml", format: "rss" },
  { id: "cnr", name: "央广网", host: "cnr.cn", url: "https://news.cnr.cn/native/gd/", path: /\/native\/gd\//, lead: ".article-content" },
  { id: "gmw", name: "光明网", host: "gmw.cn", url: "https://news.gmw.cn/", lead: ".u-mainText" },
  { id: "ce", name: "中国经济网", host: "ce.cn", url: "http://www.ce.cn/xwzx/gnsz/gdxw/", path: /^\/xwzx\/gnsz\//, lead: "#article, .TRS_Editor" },
  { id: "china", name: "中国网", host: "china.com.cn", url: "http://news.china.com.cn/", lead: "#articleBody, .content" },
  { id: "chinadaily", name: "中国日报网", host: "chinadaily.com.cn", url: "https://cn.chinadaily.com.cn/", path: /^\/a\//, lead: "#Content" },
  { id: "cyol", name: "中青在线", host: "cyol.com", url: "https://news.cyol.com/", path: /^\/gb\/news\/articles\//, lead: "#art_geshi" },
  { id: "workers", name: "中工网", host: "workercn.cn", url: "https://www.workercn.cn/", path: /^\/c\//, lead: "article, .article-content" },
  { id: "paper", name: "澎湃新闻", host: "thepaper.cn", url: "https://www.thepaper.cn/", path: /^\/newsDetail_forward_\d+$/, lead: "[class*='cententWrap']" },
  { id: "bjnews", name: "新京报", host: "bjnews.com.cn", url: "https://www.bjnews.com.cn/", path: /^\/detail\/\d{15,}\.html$/, lead: "#contentStr" },
  { id: "stcn", name: "证券时报", host: "stcn.com", url: "https://www.stcn.com/", path: /^\/article\/detail\//, lead: ".detail-content" },
  { id: "yicai", name: "第一财经", host: "yicai.com", url: "https://www.yicai.com/", path: /^\/news\/\d+\.html$/, lead: ".m-text" },
  { id: "qianlong", name: "千龙网", host: "qianlong.com", url: "https://china.qianlong.com/", lead: "#article_content, .article-content" },
  { id: "dzt", name: "大众网", host: "dzwww.com", url: "https://www.dzwww.com/", path: /^\/xinwen\/guoneixinwen\//, lead: ".news-body" },
  { id: "zjol", name: "浙江在线", host: "zjol.com.cn", url: "https://china.zjol.com.cn/", path: /^\/gnxw\//, lead: ".content, #content" },
  { id: "hubei", name: "荆楚网", host: "cnhubei.com", url: "http://news.cnhubei.com/", path: /^\/content\//, lead: ".article_w" },
  { id: "sznews", name: "深圳新闻网", host: "sznews.com", url: "https://www.sznews.com/news/", path: /^\/news\/content\//, lead: "#article, .article-content" },
];

const pageWindow = new JSDOM("").window;
const parser = new pageWindow.DOMParser();
const shanghaiDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", dateStyle: "short" });
const acceptHtml = "text/html,application/xhtml+xml";
const agent = "Mozilla/5.0 (compatible; OPC-Radar/1.0)";
const zh = /\p{Script=Han}/u;
const tidy = (value: string | null | undefined) => value?.replace(/[\s\u200b-\u200f\ufeff]+/gu, " ").trim() ?? "";
const dateInLink = /(?:\/|\/t)(20\d{2})[-/]?(0[1-9]|1[0-2])[-/]?([0-3]\d)(?:[\/_\-.]|$)/;
const articleLink = /(?:\.(?:s?html?|htm)$|\/newsDetail_forward_\d+$)/i;
const excludedPath = /\/(?:world|international|gj|photo|video|opinion|comments)\//i;
const publishClock = /20\d\d[-/]\d\d[-/]\d\d[T ]+\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|\s*[+-]\d\d:?\d\d)?/;
const boilerplate = /(?:\d{4}中央广播电视总台版权所有|本文版权归|原标题[：:]|相关阅读[：:]|责任编辑[：:]|未经(?:授权|许可)[，,]?请勿转载|扫码观看)/u;
const publisherDescription = /官方网站|专注时政与思想|由人民日报社主管主办|证券市场权威信息披露|^新闻中心|^中国网新闻|^新京报 -|^新京报以文字、图片|^中国经济网是|^国家重点新闻网站|^网站提供/;

function publisherLink(value: string, publisher: Publisher, base = publisher.url) {
  try {
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port
      || !(url.hostname === publisher.host || url.hostname.endsWith("." + publisher.host))) return;
    url.hash = "";
    return url.href;
  } catch { return; }
}

function articleDate(value: string) {
  const clock = value.match(publishClock)?.[0];
  const day = !clock && value.match(/^20\d\d-\d\d-\d\d$/)?.[0];
  const local = (clock || day || "").replace(/\//g, "-").replace(/ +(?=\d\d:)/, "T").replace(/ (?=[+-]\d{2})/, "");
  const normalized = !local ? value : day ? day + "T00:00:00+08:00"
    : /(?:Z|[+-]\d\d:?\d\d)$/.test(local) ? local : local + "+08:00";
  const ms = normalized ? Date.parse(normalized) : Number.NaN;
  return Number.isFinite(ms) ? { publishedAt: new Date(ms).toISOString(), dayOnly: Boolean(day) } : undefined;
}

function excerpt(value: string) {
  const text = tidy(value.replace(/(?:&(?:amp;)?)?#(?:819[4-7]|160|12288);/g, " ")).split(boilerplate)[0]!.trim()
    .replace(/^(?:新华社|中新社|中新网|央视网|央广网|人民财讯|本报)[^，。！？]{0,20}?(?:电|讯)[\s　]*(?:[（(][^()（）]{0,28}[）)])?/u, "");
  if (text.length <= 145) return text;
  const clipped = text.slice(0, 144);
  const end = Math.max(clipped.lastIndexOf("。"), clipped.lastIndexOf("！"), clipped.lastIndexOf("？"));
  return end >= 42 ? clipped.slice(0, end + 1) : clipped + "…";
}

function publisherItem(publisher: Publisher, title: string, href: string, date: string, summary: string): ChinaFeedItem[] {
  if (!href) return [];
  const url = publisherLink(href, publisher);
  const published = articleDate(date);
  const headline = tidy(title).replace(/^\[|\]$/g, "");
  const lead = excerpt(summary);
  return url && published && zh.test(headline) && zh.test(lead) && !publisherDescription.test(lead)
    ? [{ title: headline, url, sourceId: publisher.id, source: publisher.name, ...published, summary: lead }] : [];
}

async function loadStructured(publisher: Publisher) {
  const raw = await upstream(publisher.url, "application/xml,application/javascript,text/plain", agent);
  if (publisher.format === "cctv") {
    const payload = raw.trim().match(/^china\(([\s\S]*)\)\s*;?$/)?.[1];
    const rows = payload && JSON.parse(payload).data?.list;
    if (!Array.isArray(rows)) throw new Error("央视网新闻格式已变更");
    return rows.slice(0, 28).flatMap((item) => publisherItem(publisher, item.title ?? "", item.url ?? "", item.focus_date ?? "", item.brief ?? ""));
  }
  const xml = parser.parseFromString(raw, "text/xml");
  if (xml.documentElement.localName !== "rss") throw new Error("新闻订阅格式已变更");
  return [...xml.querySelectorAll("channel > item")].slice(0, 28).flatMap((item) => {
    const field = (key: string) => item.querySelector(key)?.textContent ?? "";
    const summary = parser.parseFromString(field("description"), "text/html").body.textContent ?? "";
    return publisherItem(publisher, field("title"), field("link"), field("pubDate"), summary);
  });
}

function freshLinkDay(path: string, now: number) {
  const date = path.match(dateInLink);
  if (!date) return true;
  const midnight = Date.parse(`${date[1]}-${date[2]}-${date[3]}T00:00:00+08:00`);
  return now - midnight < (chinaScoreRules.maxAgeHours + 24) * 3_600_000;
}

function articleMeta(doc: Document, ...names: string[]) {
  for (const name of names) {
    const value = doc.querySelector(`meta[name="${name}" i], meta[property="${name}" i], meta[itemprop="${name}" i]`)?.getAttribute("content");
    if (value) return tidy(value);
  }
  return "";
}

async function readArticle(publisher: Publisher, url: string, linkTitle: string) {
  const html = await upstream(url, acceptHtml, agent, (href) => Boolean(publisherLink(href, publisher)));
  const doc = parser.parseFromString(html, "text/html");
  const title = articleMeta(doc, "og:title", "article:headline") || tidy(doc.querySelector("h1")?.textContent) || linkTitle;
  const domainDate = new URL(url).pathname.match(dateInLink);
  const pathDay = domainDate ? domainDate.slice(1).join("-") : "";
  const articleTime = articleMeta(doc, "article:published_time", "bytedance:published_time", "datePublished", "pubtime", "publishdate");
  const previewClock = doc.querySelector("time[datetime]")?.getAttribute("datetime")?.match(publishClock)?.[0]
    || tidy(doc.querySelector(".publish-time, .pubtime, .pub_time, .source-time, .time")?.textContent).match(publishClock)?.[0]
    || tidy(doc.body.textContent).slice(0, 8000).match(publishClock)?.[0]
    || html.slice(0, 65000).match(publishClock)?.[0];
  const date = (articleTime.match(publishClock) ? articleTime : "") || previewClock || articleTime || pathDay;

  const meta = articleMeta(doc, "og:description", "description");
  const lead = publisher.lead && doc.querySelector(publisher.lead);
  const paragraphs = [...(lead || doc).querySelectorAll("p")].map((p) => tidy(p.textContent))
    .filter((p) => p.length >= 26 && /[。！？]/.test(p) && !/^(?:本文|凡注有|版权|温馨提示|点击|图为|记者摄|来源[：:])/.test(p));
  const fromPage = paragraphs.slice(0, 2).join("");
  const genericMeta = publisherDescription.test(meta);
  const summary = !genericMeta && meta !== title && meta.length >= 42 ? meta : fromPage || (genericMeta ? "" : meta);
  return publisherItem(publisher, title, url, date, summary);
}

async function loadChannel(publisher: Publisher, now = Date.now()) {
  const [year, month, day] = shanghaiDay.format(new Date(now)).split("-");
  const channel = publisher.dailyEdition ? `${publisher.url}layout/${year}${month}/${day}/node_01.html` : publisher.url;
  const html = await upstream(channel, acceptHtml, agent, (url) => Boolean(publisherLink(url, publisher)));
  const doc = parser.parseFromString(html, "text/html");
  const links = new Map<string, string>();
  for (const a of doc.querySelectorAll("a[href]")) {
    const href = a.getAttribute("href");
    const url = href && publisherLink(href, publisher, channel);
    if (!url || links.has(url)) continue;
    const path = new URL(url).pathname;
    if (!articleLink.test(path) || excludedPath.test(path) || (publisher.path && !publisher.path.test(path)) || !freshLinkDay(path, now)) continue;
    const title = tidy(a.getAttribute("title") || a.querySelector("h2, h3, h4")?.textContent || a.textContent);
    if (title.length < 9 || !zh.test(title)) continue;
    links.set(url, title.slice(0, 160));
    if (links.size >= 7) break;
  }
  const results = await Promise.allSettled([...links].map(([url, title]) => readArticle(publisher, url, title)));
  return results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
}

export function createChinaNewsRadar(cachePath: (name: string) => string) {
  const loaders = publishers.map((publisher) => cachedRadarSource(cachePath("china-media-" + publisher.id), async () => {
    const result = publisher.format ? await loadStructured(publisher) : await loadChannel(publisher);
    if (!result.length) throw new Error("未读到带发布时间和摘要的报道");
    return result;
  }, 15 * 60_000));

  return async (): Promise<ChinaNews> => {
    const snapshots = await Promise.all(loaders.map((load) => load()));
    return {
      sources: publishers.map(({ id, name }, index) => {
        const { updatedAt, stale } = snapshots[index]!;
        return { id, name, checkedAt: updatedAt, stale };
      }),
      items: rankChinaStories(snapshots.flatMap(({ value }) => value ?? []), Date.now()),
    };
  };
}
