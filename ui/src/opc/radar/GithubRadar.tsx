import { useState } from "react";
import { GitFork, Star } from "lucide-react";
import { GithubIcon } from "@/components/icons/github-icon";
import { trendingPeriods, type TrendingPeriod, type TrendingRadar } from "@paperclipai/shared/opc-radar";
import { Placeholder, Refresh, SourceLink, Status, useRadar } from "./shared";

const labels = { daily: "日榜", weekly: "周榜", monthly: "月榜" };
const newStars = { daily: "今日新增", weekly: "本周新增", monthly: "本月新增" };

export function GithubRadar() {
  const [period, setPeriod] = useState<TrendingPeriod>("daily");
  const query = useRadar<TrendingRadar>("github?period=" + period);
  const data = query.data;
  const items = data?.items ?? [];
  return <div className="radar-view">
    <section className="radar-panel" aria-labelledby="radar-github-title">
      <header className="radar-panel-header">
        <div><h2 id="radar-github-title"><GithubIcon size={19} aria-hidden="true" />趋势仓库</h2>
          <p>每 10 分钟检查一次官方榜单更新</p></div>
        <div className="radar-actions">
          <Refresh loading={query.isFetching} onClick={() => void query.refetch()} />
          <SourceLink className="radar-button" url={"https://github.com/trending?since=" + period}>查看官方榜单</SourceLink>
        </div>
      </header>
      <div className="radar-filter-row">
        <div className="radar-segments" role="group" aria-label="榜单周期">
          {trendingPeriods.map((key) => <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{labels[key]}</button>)}
        </div>
        <Status updatedAt={data?.updatedAt} delayed={data?.stale || query.isError} />
      </div>
      {items.length ? <ol className="radar-repos">
        {items.map((repo, index) => <li key={repo.name}>
          <span className="radar-rank">{index + 1}</span>
          <div className="radar-repo-info">
            <h3><SourceLink className="radar-story-link" url={repo.url}>{repo.name}</SourceLink></h3>
            {repo.description && <p>{repo.description}</p>}
            <div className="radar-news-meta">
              {repo.language && <span className="radar-language">{repo.language}</span>}
              {repo.stars && <span title="累计星标"><Star size={13} aria-hidden="true" />{repo.stars}</span>}
              {repo.forks && <span title="分支数"><GitFork size={13} aria-hidden="true" />{repo.forks}</span>}
            </div>
          </div>
          {repo.periodStars && <span className="radar-new-stars"><strong>+{repo.periodStars}</strong><span>{newStars[period]}星标</span></span>}
        </li>)}
      </ol> : <Placeholder loading={query.isPending} error={query.isError || !!data?.stale} empty="此周期暂无上榜仓库。" />}
    </section>
  </div>;
}

