import { describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { radarRows } from "../services/opc-growth/providers.js";
import { collectOpportunitySources, officialFeeds, readHotspotPlatforms, readOfficialFeed, searchOfficialSources } from "../services/opc-growth/opportunity-sources.js";

const { radar } = vi.hoisted(() => ({ radar: vi.fn() }));
vi.mock("../services/opc-growth/providers.js", async importActual => ({
  ...(await importActual<typeof import("../services/opc-growth/providers.js")>()),
  radarTool: radar,
  withTrendRadar: async (_config: unknown, _timeout: number, fn: (client: unknown, signal: AbortSignal) => unknown) => fn({}, new AbortController().signal),
}));
const cfg = { trendRadar: { url: "http://127.0.0.1:3333/mcp" } };
describe("OPC published evidence", () => {
  it("recognizes the native zero-hit envelope and preserves actual provider errors", () => {
    expect(radarRows({ success: true, results: [], total: 0 })).toEqual([]);
    expect(radarRows({ success: false, error: { code: "DATA_NOT_FOUND" } })).toEqual([]);
    expect(() => radarRows({ success: false, error: { code: "INTERNAL_ERROR" } })).toThrow();
    expect(() => radarRows({ success: true, data: {} })).toThrow();
  });
  it("uses only fixed official search origins, retains source dates and escapes valid RSS", async () => {
    const responses: string[] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      responses.push(input);
      expect(init.redirect).toBe("error");
      const html = input.startsWith("https://www.syiptv.com/") ? `<div class="item"><div class="text"><h3><a href="/article/show/123">摄影 &amp; 短视频</a></h3><p class="desc">公开征集</p><p class="info">十堰融媒|2026-11-13 16:00:00|100阅读</p></div></div>
        <div class="item"><div class="text"><h3><a href="http://127.0.0.1/private">摄影假条目</a></h3></div></div>`
        : '<table><tr><td><a href="info/1012/17.htm" title="校园摄影展">校园摄影展</a></td><td>2026-10-12</td></tr></table>';
      return new Response(html, { headers: { "content-type": "text/html" } });
    });
    try {
      await expect(readOfficialFeed("http://127.0.0.1")).rejects.toThrow("订阅源不存在");
      const results = await searchOfficialSources("摄影");
      expect(results).toHaveLength(2);
      expect(results[0]).toMatchObject({ url: "https://www.syiptv.com/article/show/123", publishedAt: "2026-11-13T08:00:00.000Z" });
      expect(await readOfficialFeed("shiyan-visual")).toContain("摄影 &amp; 短视频");
      await searchOfficialSources("http://127.0.0.1/private");
      const officialHosts = new Set(officialFeeds.map((feed) => new URL(feed.url).hostname));
      expect(responses.every(u => officialHosts.has(new URL(u).hostname))).toBe(true);
      expect((await collectOpportunitySources({}, ["量子芯片验收专用词"])).evidence).toEqual([]);
    } finally { vi.unstubAllGlobals(); }
  });
  it("reads exact latest platform ranks, excludes dropped titles and returns honest short or failed lists", async () => {
    const dir = await mkdtemp(join(tmpdir(), "opc-radar-ranks-"));
    const folder = join(dir, "output", "news"); await mkdir(folder, { recursive: true });
    const db = new DatabaseSync(join(folder, "2026-11-27.db"));
    db.exec(`
      create table crawl_source_status(platform_id text, status text, crawl_record_id integer);
      create table crawl_records(id integer, crawl_time text, created_at text);
      create table platforms(id text, name text);
      create table news_items(id integer primary key, platform_id text, title text, rank integer, url text, mobile_url text, last_crawl_time text);
      insert into platforms values('p','现有平台'),('short','短榜'),('fail','失败源');
      insert into crawl_records values(1,'08-00','2026-11-27 08:00:00'),(2,'09-00','2026-11-27 09:00:00');
      insert into crawl_source_status values('p','success',1),('p','success',2),('short','success',2),('fail','failed',2);
      insert into news_items values(1,'p','掉榜稿件',1,'https://example.org/old','','08-00'),(2,'short','单篇',1,'javascript:alert(1)','','09-00');
    `);
    const insert = db.prepare("insert into news_items values(?, 'p', ?, ?, ?, '', '09-00')");
    for(let n=1;n<=19;n++) insert.run(n+2, "新闻"+n,n,"https://example.org/"+n);
    db.close();
    vi.stubEnv("OPC_TRENDRADAR_DIR", dir);
    radar.mockResolvedValue({ config: { platforms: ["p", "short", "fail"] } });
    try {
      const result = await readHotspotPlatforms(cfg);
      expect(result.mode).toBe("snapshot");
      expect(result.platforms[0]?.items.map(item=>item.rank)).toEqual(Array.from({length:19},(_,i)=>i+1));
      expect(result.platforms[1]).toMatchObject({ status: "ready", items: [{ title:"单篇", url:"" }] });
      expect(result.platforms[2]).toMatchObject({ status:"unavailable",items:[] });
    } finally { vi.unstubAllEnvs(); await rm(dir, { recursive:true,force:true }); }
  });
  it("preserves UTC publication time from the native RSS parser and filters unrelated stored search evidence", async () => {
    radar.mockImplementation(async (_client, _signal, name) => name === "get_latest_rss" ? {
      data: [{ title: "摄影征集", url: "https://www.syiptv.com/article/show/123", published_at: "2026-11-13T08:02:34" }],
    } : name === "get_latest_web_search" ? { data: [{ title: "其他话题", url: "https://www.syiptv.com/article/show/17" }] }
      : { config: { provider: "deepseek", enabled: false, api_key_configured: false } });
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    try {
      const result = await collectOpportunitySources({ trendRadar: { url: "https://radar.example.org/mcp" } }, ["摄影"]);
      expect(result.evidence.filter(e=>e.channel==="rss")).toMatchObject([{ query: "摄影", publishedAt: "2026-11-13T08:02:34.000Z" }]);
      expect(result.evidence.filter(e=>e.channel==="web")).toEqual([]);
      expect(result.channels.find(c=>c.channel==="web")?.detail).toContain("DeepSeek 全网搜索未启用");
    } finally { vi.unstubAllGlobals(); }
  });
  it("retains Agent Reach provenance in scheduled search archives even when another feed indexes the same link", async () => {
    const url = "https://www.bilibili.com/video/BV123";
    radar.mockImplementation(async (_client, _signal, name) => name === "get_latest_web_search" ? {
      data: [
        { title: "校园摄影作品", url, provider: "agent-reach:reach-bilibili", site_name: "B 站" },
        { title: "校园摄影作品", url, provider: "deepseek", site_name: "B 站" },
      ],
    } : { data: [] });
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    try {
      const result = await collectOpportunitySources({ trendRadar: { url: "https://radar.example.org/mcp" } }, ["十堰 校园摄影"]);
      expect(result.evidence).toContainEqual(expect.objectContaining({ sourceId: "reach-bilibili", url, publishedAt: null }));
    } finally { vi.unstubAllGlobals(); }
  });
});
