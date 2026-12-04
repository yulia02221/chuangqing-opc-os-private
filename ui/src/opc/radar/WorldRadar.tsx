import { useState } from "react";
import { ArrowUpRight, ChevronDown, Globe2, Rss } from "lucide-react";
import { chinaScoreRules, type ChinaNews, type ChinaNewsSource, type ChinaStory } from "@paperclipai/shared/opc-radar";
import { worldMonitorSourceUrl, worldMonitorUrl } from "../growth/world-monitor";
import { dateTime, Placeholder, Refresh, SourceLink, Status, useRadar } from "./shared";
import "./world-radar.css";

const pageSize = 8;
const categories = ["政策", "经济", "科技", "民生", "文化"];
const newsDay = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "numeric", day: "numeric" });
const earthImageCredit = "https://science.nasa.gov/image-detail/amf-gsfc_20171208_archive_e001587/";

function StoryCard({ story, sourceId }: { story: ChinaStory; sourceId: string }) {
  const current = story.reports.find((report) => report.sourceId === sourceId) ?? story;
  const related = story.reports.filter((report) => report.sourceId !== current.sourceId);
  return <li className="radar-panel world-story" value={story.rank} data-rank={story.rank}>
    <div className="world-story-rank" aria-label={`第 ${story.rank} 名`}>
      {String(story.rank).padStart(2, "0")}
    </div>
    <article className="world-story-copy">
      <div className="world-story-top">
        <div className="world-story-meta">
          <span className="world-story-category">{story.category}</span>
          <span>{story.source}</span>
          <time dateTime={story.publishedAt}>{story.dayOnly ? newsDay.format(new Date(story.publishedAt)) : dateTime(story.publishedAt)}</time>
        </div>
        <span className="world-story-score" aria-label={`编辑评分 ${story.score} 分`}>
          <strong>{story.score}</strong><span>分</span>
        </span>
      </div>
      <h3><a href={story.url} target="_blank" rel="noopener noreferrer">{story.title}</a></h3>
      <p className="world-story-summary">{story.summary}</p>
      <div className="world-story-reason">
        <strong>入选理由</strong>
        <span>{story.reason}</span>
      </div>
      <div className="world-story-links">
        <SourceLink url={current.url}>{current.sourceId === story.sourceId ? "查看原文" : "查看" + current.source + "报道"}</SourceLink>
        {related.length > 0 && <details className="world-related-reports">
          <summary>另有 {related.length} 家媒体报道 <ChevronDown size={13} aria-hidden="true" /></summary>
          <ul>
            {related.map((report) => <li key={report.sourceId}><SourceLink url={report.url}>{report.source}</SourceLink></li>)}
          </ul>
        </details>}
      </div>
    </article>
  </li>;
}

function Coverage({ sources }: { sources: ChinaNewsSource[] }) {
  if (!sources.length) return null;
  const available = sources.filter(({ checkedAt, stale }) => checkedAt && !stale).length;
  return <div className="world-coverage">
    <span className="world-coverage-label"><Rss size={14} aria-hidden="true" /><strong>{available} / {sources.length}</strong> 个来源可用</span>
    <ul className="world-coverage-signals" aria-label="媒体来源状态">
      {sources.map((source) => {
        const state = source.stale ? "延迟" : source.checkedAt ? "可用" : "未读取";
        return <li key={source.id} data-state={state} title={source.name + " · " + state}>
          <span className="sr-only">{source.name}，{state}</span>
        </li>;
      })}
    </ul>
  </div>;
}

export function WorldRadar() {
  const query = useRadar<ChinaNews>("china", 15);
  const [category, setCategory] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [visible, setVisible] = useState(pageSize);
  const sources = query.data?.sources ?? [];
  const selected = sources.find((source) => source.id === sourceId);
  const active = selected ? [selected] : sources;
  const updatedAt = active.flatMap((source) => source.checkedAt ?? []).sort().at(-1);
  const articles = (query.data?.items ?? []).filter((story) =>
    (!category || story.category === category) && (!sourceId || story.reports.some((report) => report.sourceId === sourceId)));
  const feed = articles.slice(0, visible);
  const failed = query.isError || (active.length > 0 && active.every((source) => source.stale));

  return <div className="radar-view radar-world">
    <div className="world-toolbar">
      <div className="radar-segments world-regions" role="group" aria-label="按新闻主题筛选">
        {["", ...categories].map((value) => (
          <button key={value} type="button" aria-pressed={category === value} onClick={() => {
            setCategory(value);
            setVisible(pageSize);
          }}>{value || "全部"}</button>
        ))}
      </div>
      <label className="radar-select world-source-select">
        <span className="sr-only">新闻来源</span>
        <select aria-label="新闻来源" value={selected?.id ?? ""} disabled={!sources.length}
          onChange={(event) => { setSourceId(event.target.value); setVisible(pageSize); }}>
          <option value="">全部媒体</option>
          {sources.map((source) => <option key={source.id} value={source.id}>
            {source.name}{source.checkedAt ? source.stale ? " · 更新延迟" : "" : " · 暂不可用"}
          </option>)}
        </select>
        <ChevronDown size={15} aria-hidden="true" />
      </label>
    </div>

    <div className="world-layout">
      <section className="world-feed" aria-labelledby="radar-world-feed-title">
        <header className="world-feed-header">
          <div className="world-feed-heading">
            <h2 id="radar-world-feed-title">国内新闻榜</h2>
            {query.data && <span>{articles.length} 条入选</span>}
          </div>
          <div className="radar-actions">
            <Status updatedAt={updatedAt} delayed={failed} />
            <Refresh loading={query.isFetching} onClick={() => void query.refetch()} />
          </div>
        </header>
        {feed.length > 0 ? <ol className="world-story-list" aria-label="按编辑评分排列的新闻">
          {feed.map((story) => <StoryCard story={story} sourceId={sourceId} key={story.url} />)}
        </ol> : <div className="radar-panel">
          <Placeholder loading={query.isPending} error={failed} empty="当前筛选下暂无入选报道。" />
        </div>}
        {articles.length > visible && <div className="radar-more world-feed-more">
          <button className="radar-button" type="button" onClick={() => setVisible((count) => count + pageSize)}>查看更多入选报道</button>
        </div>}
      </section>
      <aside className="world-map-side" aria-label="全球态势地图与新闻来源">
        <a href={worldMonitorUrl} target="_blank" rel="noopener noreferrer" className="world-map" aria-label="打开全球态势地图">
          <img src="/opc-radar/black-marble-americas.jpg" alt="" width={1280} height={1280} />
          <div className="world-map-copy">
            <Globe2 size={21} aria-hidden="true" />
            <strong>全球态势地图</strong>
            <span>打开地图 <ArrowUpRight size={15} aria-hidden="true" /></span>
          </div>
        </a>
        <Coverage sources={sources} />
        <details className="world-scoring">
          <summary>评分说明 <ChevronDown size={15} aria-hidden="true" /></summary>
          <p>满分 100 分。来源摘要提供背景、比例或规模等信息时，会获得更高的完整度评分。</p>
          <dl>
            <div><dt>公共影响</dt><dd>{chinaScoreRules.maxImpact} 分</dd></div>
            <div><dt>新闻时效</dt><dd>{chinaScoreRules.maxRecency} 分</dd></div>
            <div><dt>信息完整度</dt><dd>{chinaScoreRules.maxDetail} 分</dd></div>
          </dl>
          <p>近 {chinaScoreRules.maxAgeHours} 小时内达到 {chinaScoreRules.threshold} 分的报道入选。同一事件合并展示，同分时以发布时间排序。</p>
        </details>
      </aside>
    </div>

    <footer className="radar-credit world-credit">
      <span>标题与摘要来自各媒体的公开报道。</span>
      <SourceLink url={worldMonitorSourceUrl}>全球态势地图项目</SourceLink>
      <SourceLink url={earthImageCredit}>地球影像 · NASA 地球观测站</SourceLink>
    </footer>
  </div>;
}

