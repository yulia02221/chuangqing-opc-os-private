import { JSDOM } from "jsdom";
import type { OpcChatSearchProgress, opcChatLookup } from "@paperclipai/shared";

type Lookup = NonNullable<ReturnType<typeof opcChatLookup>>;
type Item = { title: string; url: string; source: string; publishedAt: number | null };
type Feed = { name: string; url: URL };

const newsRoot = "https://www.chinanews.com.cn/rss/";
const sections = [
  { matches: /国际|全球|世界|海外/, path: "world.xml" },
  { matches: /财经|经济|金融|股市|消费/, path: "finance.xml" },
  { matches: /时政|国内/, path: "china.xml" },
  { matches: /社会|民生/, path: "society.xml" },
  { matches: /体育|赛事/, path: "sports.xml" },
  { matches: /文娱|文化|娱乐/, path: "culture.xml" },
  { matches: /教育/, path: "edu.xml" },
  { matches: /健康|医疗/, path: "jk.xml" },
];

function feedsFor(lookup: Lookup): Feed[] {
  if (lookup.kind === "web") {
    const url = new URL("https://cn.bing.com/search");
    url.search = new URLSearchParams({ q: lookup.query, format: "rss" }).toString();
    return [{ name: "必应网页搜索", url }];
  }
  const section = sections.find(candidate => candidate.matches.test(lookup.query));
  if (section) return [{ name: "中国新闻网", url: new URL(section.path, newsRoot) }];
  return ["importnews.xml", "scroll-news.xml"].map(path => ({ name: "中国新闻网", url: new URL(path, newsRoot) }));
}

function publicUrl(value: string, kind: Lookup["kind"]) {
  try {
    const url = new URL(value.trim());
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || !/^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname)) return null;
    if (kind === "news" && !/^(?:[a-z\d-]+\.)?chinanews\.com\.cn$/i.test(url.hostname)) return null;
    if (/\.(?:local|internal|invalid|test|localhost)$/i.test(url.hostname)) return null;
    url.hash = "";
    return url.href;
  } catch { return null; }
}

async function readFeed(feed: Feed, kind: Lookup["kind"], fetcher: typeof fetch) {
  const response = await fetcher(feed.url, { signal: AbortSignal.timeout(6500), redirect: "error" });
  if (!response.ok) throw new Error("News source returned an HTTP error");
  const reader = response.body?.getReader();
  if (!reader) throw new Error("News source returned an empty response");
  const decoder = new TextDecoder();
  let xml = "", bytes = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      bytes += chunk.value.byteLength;
      if (bytes > 600_000) throw new Error("News source response exceeded limit");
      xml += decoder.decode(chunk.value, { stream: true });
    }
    xml += decoder.decode();
  } finally {
    await reader.cancel().catch(() => {});
  }
  const dom = new JSDOM(xml, { contentType: "text/xml" });
  try {
    if (dom.window.document.documentElement.localName !== "rss") throw new Error("Unexpected source format");
    return [...dom.window.document.querySelectorAll("channel > item")].slice(0, 100).flatMap(item => {
      const title = item.querySelector(":scope > title")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 230);
      const url = publicUrl(item.querySelector(":scope > link")?.textContent ?? "", kind);
      if (!title || !url) return [];
      const publishedAt = Date.parse(item.querySelector(":scope > pubDate")?.textContent ?? "");
      return [{ title, url, source: kind === "news" ? feed.name : new URL(url).hostname,
        publishedAt: Number.isFinite(publishedAt) ? publishedAt : null,
        description: item.querySelector(":scope > description")?.textContent?.slice(0, 1000) ?? "" }];
    });
  } finally { dom.window.close(); }
}

const escapeTitle = (value: string) => value.replace(/[\\`*_\[\]<>]/g, "\\$&");
const dateLabel = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function renderAnswer(lookup: Lookup, progress: OpcChatSearchProgress, items: Item[]) {
  if (progress.status === "unavailable") return "这次没能连上搜索来源。你可以展开这条消息下的「AI 执行过程」查看状态，再试一次。";
  if (!items.length) return lookup.kind === "news"
    ? `查过中国新闻网的公开新闻后，近 ${lookup.days} 天内没有找到${lookup.query ? `与「${escapeTitle(lookup.query)}」匹配的` : "带可核实发布时间的"}条目。可以试试更短的关键词。`
    : "网页搜索没有返回可用结果。可以换一个更具体的关键词再试。";
  const heading = lookup.kind === "news"
    ? `我查了中国新闻网的公开报道，以下是近 ${lookup.days} 天${lookup.query ? `与「${escapeTitle(lookup.query)}」相关` : "的近期要闻"}：`
    : `我查了「${escapeTitle(lookup.query)}」，找到这些网页：`;
  return [heading, ...items.map((item, index) => {
    const timestamp = lookup.kind === "news" && item.publishedAt !== null ? ` · ${dateLabel.format(item.publishedAt)}` : "";
    const url = item.url.replace(/[()]/g, character => character === "(" ? "%28" : "%29");
    return `${index + 1}. [${escapeTitle(item.title)}](${url}) · ${item.source}${timestamp}`;
  })].join("\n\n");
}

export async function lookupChatSources(lookup: Lookup, fetcher = fetch) {
  const feeds = feedsFor(lookup);
  const settled = await Promise.allSettled(feeds.map(feed => readFeed(feed, lookup.kind, fetcher)));
  const available = settled.some(outcome => outcome.status === "fulfilled");
  const now = Date.now();
  const relevant = lookup.query.toLowerCase();
  const useCategory = sections.some(section => (lookup.query.match(section.matches)?.[0] ?? "") === lookup.query);
  const pool = settled.flatMap(outcome => outcome.status === "fulfilled" ? outcome.value : []).filter(item => {
    if (lookup.kind === "web") return true;
    if (item.publishedAt === null || item.publishedAt > now + 3_600_000 || now - item.publishedAt > lookup.days * 86_400_000) return false;
    return !relevant || useCategory || `${item.title} ${item.description}`.toLowerCase().includes(relevant);
  });
  if (lookup.kind === "news" && relevant) pool.sort((a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
  const items = [...new Map(pool.map(item => [item.url, item])).values()].slice(0, 5);
  const search: OpcChatSearchProgress = { kind: lookup.kind, status: !available ? "unavailable" : items.length ? "done" : "empty",
    sources: [...new Set(feeds.map(feed => feed.name))], count: items.length };
  return { search, body: renderAnswer(lookup, search, items) };
}
