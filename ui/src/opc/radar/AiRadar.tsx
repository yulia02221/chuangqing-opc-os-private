import { useState } from "react";
import { Bookmark, Flame, Search } from "lucide-react";
import type { AiPick, AiRadar as AiData } from "@paperclipai/shared/opc-radar";
import { dateTime, Placeholder, Refresh, SourceLink, Status, useRadar } from "./shared";

const origin = "https://aihot.news";
const categories = [
  ["all", "全部"], ["ai-models", "模型"], ["ai-products", "产品"],
  ["industry", "行业"], ["paper", "论文"], ["tip", "教程"], ["opinion", "观点"],
] as const;
const dayTitle = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "long", day: "numeric", weekday: "long",
});

function useSaved(key: string) {
  const [ids, setIds] = useState(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      return new Set<string>(Array.isArray(saved) ? saved.filter((item): item is string => typeof item === "string") : []);
    } catch { return new Set<string>(); }
  });
  function toggle(id: string, present: boolean) {
    const next = new Set(ids);
    if (present) next.add(id);
    else next.delete(id);
    setIds(next);
    try { localStorage.setItem(key, JSON.stringify(Array.from(next).slice(-1000))); } catch { /* Keep the current session usable. */ }
  }
  return [ids, toggle] as const;
}

export function AiRadar() {
  const query = useRadar<AiData>("ai", 5);
  const [category, setCategory] = useState("all");
  const [term, setTerm] = useState("");
  const [unread, setUnread] = useState(false);
  const [savedOnly, setSavedOnly] = useState(false);
  const [visible, setVisible] = useState(20);
  const [read, markRead] = useSaved("opc.radar.ai.read");
  const [saved, bookmark] = useSaved("opc.radar.ai.saved");
  const data = query.data;
  const word = term.trim().toLowerCase();
  const items = (data?.items ?? []).filter((item) => (category === "all" || item.category === category)
    && (!unread || !read.has(item.id))
    && (!savedOnly || saved.has(item.id))
    && (!word || [item.title, item.source, item.summary].some((field) => field.toLowerCase().includes(word))));
  const groups = new Map<string, AiPick[]>();
  for (const item of items.slice(0, visible)) {
    const day = groups.get(item.date);
    if (day) day.push(item);
    else groups.set(item.date, [item]);
  }
  const failure = query.isError || (!!data?.stale && !data.items);

  if (data && !data.officialAvailable) return <section className="radar-panel radar-unavailable">
    <h2>在 AIHOT 查看精选</h2>
    <p>当前部署可前往 AIHOT 官网阅读精选。站内展示需要配置已获授权的内容源。</p>
    <SourceLink url={origin}>浏览 AIHOT 精选</SourceLink>
  </section>;

  return <div className="radar-view radar-ai">
    <div className="radar-ai-filters">
      <div className="radar-segments" role="group" aria-label="精选分类">
        {categories.map(([id, label]) => <button key={id} type="button" aria-pressed={category === id} onClick={() => { setCategory(id); setVisible(20); }}>{label}</button>)}
      </div>
      <label className="radar-search"><Search size={15} aria-hidden="true" />
        <input value={term} onChange={(event) => { setTerm(event.target.value); setVisible(20); }} placeholder="搜索精选" aria-label="搜索精选" />
      </label>
    </div>
    {!!data?.hot?.length && <section className="radar-panel radar-hot" aria-labelledby="radar-hot-heading">
      <header className="radar-panel-header">
        <h2 id="radar-hot-heading"><Flame size={18} aria-hidden="true" />当前热点</h2>
        <SourceLink url={origin + "/hot"}>查看热点榜</SourceLink>
      </header>
      <ol>
        {data.hot.map((item) => <li key={item.id}>
          <span className="radar-rank">{item.rank}</span>
          <SourceLink className="radar-story-link" url={item.url}>{item.title}</SourceLink>
          {item.signalCount !== null && <span className="radar-hot-count">{item.signalCount} 条相关动态</span>}
        </li>)}
      </ol>
    </section>}

    <div className="radar-ai-controls">
      <div className="radar-actions">
        <label className="radar-check"><input type="checkbox" checked={unread} onChange={(event) => { setUnread(event.target.checked); setVisible(20); }} />只看未读</label>
        <label className="radar-check"><input type="checkbox" checked={savedOnly} onChange={(event) => { setSavedOnly(event.target.checked); setVisible(20); }} />只看收藏</label>
      </div>
      <div className="radar-actions">
        <Status updatedAt={data?.updatedAt} delayed={data?.stale || query.isError} />
        <Refresh loading={query.isFetching} onClick={() => void query.refetch()} />
      </div>
    </div>
    {Array.from(groups, ([day, picks]) => <section key={day} className="radar-day" aria-labelledby={"radar-day-" + day}>
      <header><h2 id={"radar-day-" + day}><time dateTime={day}>{dayTitle.format(new Date(day + "T00:00:00+08:00"))}</time></h2>
        <span>{picks.length} 条精选</span></header>
      <ul className="radar-panel radar-picks">
        {picks.map((item) => <li key={item.id}>
          <article>
            <div className="radar-pick-meta">
              <div className="radar-news-meta"><span>{item.source}</span>
                {item.publishedAt && <time dateTime={item.publishedAt}>{dateTime(item.publishedAt)}</time>}
                {item.score !== null && <span className="radar-score" title="AIHOT 编辑评分">{item.score} 分</span>}
              </div>
              <button type="button" className="radar-icon" aria-label={"收藏 " + item.title} title={saved.has(item.id) ? "取消收藏" : "收藏"}
                aria-pressed={saved.has(item.id)} onClick={() => bookmark(item.id, !saved.has(item.id))}><Bookmark size={17} /></button>
            </div>
            <h3 className={read.has(item.id) ? "radar-read" : undefined}>
              <a href={item.aihotUrl} target="_blank" rel="noopener noreferrer" onClick={() => markRead(item.id, true)}>{item.title}</a>
            </h3>
            {item.summary && <p>{item.summary}</p>}
            {item.reason && <p className="radar-reason"><strong>推荐理由</strong>{item.reason}</p>}
            <a className="radar-link" href={item.url} target="_blank" rel="noopener noreferrer" onClick={() => markRead(item.id, true)}>查看原文</a>
          </article>
        </li>)}
      </ul>
    </section>)}
    {!groups.size && <div className="radar-panel">
      <Placeholder loading={query.isPending} error={failure} empty={unread ? "当前筛选下没有未读精选。" : "当前筛选下没有精选内容。"} />
    </div>}
    {items.length > visible && <div className="radar-more">
      <button className="radar-button" type="button" onClick={() => setVisible(visible + 20)}>加载更多</button>
    </div>}
    <footer className="radar-credit"><SourceLink url={origin}>内容来源 AIHOT</SourceLink></footer>
  </div>;
}

