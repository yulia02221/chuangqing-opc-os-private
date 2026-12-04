
import { useEffect, useId, useMemo, useState, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, ArrowUpRight, BarChart3, CalendarClock, ChevronLeft, ChevronRight, CircleDollarSign, Film,
  Layers3, LineChart, Pause, Play, Plus, RefreshCw, Settings2, UsersRound } from "lucide-react";
import type { MaitianOverview } from "@paperclipai/shared";
import { api } from "@/api/client";
import { Action, Modal, Problem } from "../Forms";
import { errorText, opcPath } from "../model";
import { Empty, Panel, Status } from "./parts";
import { availablePlatforms, compareDays, comparableDelta, cumulative, DAY, dayAt, episodeTime,
  externalLink, fmt, followersFor, interaction, latestMetrics, observedSum, percent, platformNames, ratio, signed, type Episode } from "./maitian-model";
import "./maitian.css";
import { AccountLogin } from "./MatrixPublishing";
import { matrixMediaApi, type PublishAccount, type PublishPlatform } from "./matrixmedia-api";

const colors = ["var(--opc-link)", "var(--agent-1b)", "var(--agent-7a)", "var(--agent-4b)", "var(--agent-8b)", "var(--agent-5a)"];
const stamp = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Shanghai" });
const cash = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY", maximumFractionDigits: 2 });
const amount = (n: number | null | undefined) => n == null ? "—" : cash.format(n);
type Source = "direct" | "maitian";
type Point = { x: number; y: number | null };
type Line = { name: string; points: Point[]; color: string; baseline?: number[]; dashed?: boolean };
const nameOf = (id: string) => platformNames[id] ?? id;
const labelOf = (episode: Episode) => episode.name || episode.nick || episode.id;
const styleColor = (color: string) => ({ "--maitian-series": color }) as CSSProperties;

function Chart({ lines, labels, unit, spark = false }: { lines: Line[]; labels: string[]; unit: string; spark?: boolean }) {
  const [probe, setProbe] = useState<number>();
  const axis = useId();
  const groups = lines.filter((line) => line.points.some((point) => point.y != null));
  if (!groups.length) return <p className="maitian-chart-empty">暂无可绘制的数据</p>;
  const maximum = groups.reduce((max, series) => series.points.reduce((top, point) => Math.max(top, point.y ?? 0), max), 1);
  const latestX = groups.reduce((max, series) => Math.max(max, series.points.at(-1)?.x ?? 0), 1);
  const step = Math.pow(10, Math.floor(Math.log10(maximum)));
  const scale = Math.ceil(maximum / step / 2) * step * 2;
  const left = spark ? 2 : 52, right = spark ? 2 : 11, top = 7, bottom = 8;
  const width = spark ? 140 : 600, height = spark ? 42 : 172;
  const px = (x: number) => left + x / latestX * (width - left - right);
  const py = (y: number) => height - bottom - y / scale * (height - top - bottom);
  const marks = groups.map((series) => {
    const runs: Point[][] = [];
    for (const point of series.points) {
      if (point.y == null) {
        if (runs.at(-1)?.length) runs.push([]);
      } else {
        if (!runs.length) runs.push([]);
        runs.at(-1)!.push(point);
      }
    }
    return { ...series, runs: runs.filter((run) => run.length) };
  });
  const selected = probe == null ? [] : marks.map((line) => {
    const point = line.points.reduce<Point | undefined>((nearest, next) => !nearest || Math.abs(next.x - probe) < Math.abs(nearest.x - probe) ? next : nearest, undefined);
    return { ...line, point };
  });
  return <div className={"maitian-chart" + (spark ? " is-spark" : "")}>
    <svg viewBox={["0", "0", width, height].join(" ")} role="img" aria-labelledby={axis}
      onPointerLeave={() => setProbe(undefined)} onPointerMove={spark ? undefined : (event) => {
        const area = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - area.left) / area.width * width;
        setProbe(Math.max(0, Math.min(latestX, (x - left) / (width - left - right) * latestX)));
      }}>
      <title id={axis}>{unit} · {groups.map((line) => line.name).join("、")}</title>
      {!spark && [0, 1, 2, 3, 4].map((index) => {
        const y = py(scale * index / 4);
        return <g key={index}><line className="maitian-gridline" x1={left} x2={width - right} y1={y} y2={y} />
          <text x={left - 5} y={y + 3} textAnchor="end">{fmt(scale * index / 4)}</text></g>;
      })}
      {marks.map((series) => <g key={series.name} style={styleColor(series.color)}>
        {series.runs.map((run, index) => {
          const shape = run.map((point) => px(point.x) + "," + py(point.y!)).join(" ");
          const base = series.baseline;
          return <g key={index}>
            {base && <polygon className="maitian-area" points={shape + " " + [...run].reverse().map((point) => px(point.x) + "," + py(base[point.x] ?? 0)).join(" ")} />}
            {run.length > 1 ? <polyline className="maitian-line" points={shape} strokeDasharray={series.dashed ? "4 4" : undefined} />
              : <circle className="maitian-dot" cx={px(run[0]!.x)} cy={py(run[0]!.y!)} r={3} />}
          </g>;
        })}
      </g>)}
      {probe != null && <line className="maitian-probe" x1={px(probe)} x2={px(probe)} y1={top} y2={height - bottom} />}
    </svg>
    {!spark && <div className="maitian-chart-labels">{labels.map((label, index) => <span key={index}>{label}</span>)}</div>}
    {!spark && <div className="maitian-chart-legend">{marks.map((line) => {
      const point = (probe == null ? [...line.points].reverse().find((entry) => entry.y != null) : selected.find((entry) => entry.name === line.name)?.point);
      const value = point?.y == null ? null : point.y - (line.baseline?.[point.x] ?? 0);
      return <span key={line.name} style={styleColor(line.color)}><i />{line.name} <b>{fmt(value)}</b></span>;
    })}</div>}
  </div>;
}

function KPI({ label, value, delta }: { label: string; value: string; delta?: string | null }) {
  return <div className="maitian-kpi"><span>{label}</span><strong>{value}</strong>{delta && <small>{delta}</small>}</div>;
}

function Sales({ overview }: { overview: MaitianOverview }) {
  if (!overview.siteOn) return null;
  const { site } = overview;
  const sales = site?.sales;
  if (overview.siteSalesOnly && sales) {
    const periods = [["今日", sales.periods?.today], ["近 7 天", sales.periods?.week], ["近 30 天", sales.periods?.month]] as const;
    return <Panel title={overview.siteName || "销售数据"} icon={CircleDollarSign} action={sales.syncedAt ? <small className="growth-muted">更新于 {sales.syncedAt}</small> : undefined}>
      <div className="maitian-sale-periods">{periods.map(([label, row]) => <section key={label}><h3>{label}</h3><dl>
        <div><dt>支付金额</dt><dd>{amount(row?.revenue)}</dd></div>
        <div><dt>支付订单</dt><dd>{fmt(row?.orders)}</dd></div>
        <div><dt>退款金额</dt><dd>{amount(row?.refund)}</dd></div>
        <div><dt>支付净额</dt><dd>{amount(row?.net)}</dd></div>
      </dl></section>)}</div>
      <div className="maitian-sales"><section><h3>近 30 天支付金额</h3>
        <Chart lines={[{ name: "支付金额", color: colors[0]!, points: sales.trend.map((row, x) => ({ x, y: row.revenue })) }]}
          labels={[sales.trend[0]?.day.slice(5) ?? "", sales.trend.at(-1)?.day.slice(5) ?? ""]} unit="人民币 元" /></section>
        <section><h3>订单动态</h3><ul className="maitian-orders">{sales.recentOrders.slice(0, 5).map((order) => <li key={order.id}>
          <span>{order.title || order.id}<small>{order.time} {order.status}</small></span><b>{amount(order.amount)}</b></li>)}</ul>
          {!sales.recentOrders.length && <p className="growth-muted">暂无订单数据</p>}</section></div>
    </Panel>;
  }
  if (overview.siteSalesOnly) return <Panel title={overview.siteName || "销售数据"} icon={CircleDollarSign}><p className="growth-muted">暂无同步记录</p></Panel>;
  const anchor = Date.parse(overview.now);
  const days = (site?.days ?? []).filter((row) => row.day >= dayAt(anchor - 6 * DAY) && row.day <= dayAt(anchor));
  return <Panel title={(overview.siteName || "自有站点") + " · 近 7 天"} icon={CircleDollarSign}>
    <div className="maitian-kpis is-four">
      <KPI label="新注册" value={fmt(observedSum(days.map((row) => row.reg)))} />
      <KPI label="新会员" value={fmt(observedSum(days.map((row) => row.vip)))} />
      <KPI label="订单" value={fmt(observedSum(days.map((row) => row.orders)))} />
      <KPI label="收入" value={amount(observedSum(days.map((row) => row.revenue)))} />
    </div>
  </Panel>;
}

function Dashboard({ overview, source, base }: { overview: MaitianOverview; source: Source; base: string }) {
  const [active, setActive] = useState("");
  const [period, setPeriod] = useState(30);
  const [rotate, setRotate] = useState(false);
  const [filter, setFilter] = useState("");
  const platforms = useMemo(() => availablePlatforms(overview), [overview]);
  const seriesColors = new Map(platforms.map((platform, index) => [platform, colors[index % colors.length]!]));
  const episodes = useMemo(() => overview.episodes
    .filter((episode) => source !== "direct" || !filter || episode.tasks.some((task) => task.platform === filter))
    .sort((a, b) => (episodeTime(b) || 0) - (episodeTime(a) || 0)), [overview, source, filter]);
  const anchor = Date.parse(overview.now);
  const current = episodes.find((episode) => episode.id === active) ?? episodes.find((episode) => episodeTime(episode) <= anchor) ?? episodes[0];
  const previous = current && episodes.find((episode) => episode.id !== current.id && episodeTime(episode) < episodeTime(current)
    && (source !== "direct" || episode.tasks[0]?.platform === current.tasks[0]?.platform));
  const targetPlatforms = filter && platforms.includes(filter) ? [filter] : platforms;
  const currentMetrics = useMemo(() => latestMetrics(overview, current, filter && platforms.includes(filter) ? [filter] : platforms), [overview, current, platforms, filter]);
  const previousMetrics = useMemo(() => latestMetrics(overview, previous, filter && platforms.includes(filter) ? [filter] : platforms), [overview, previous, platforms, filter]);
  const fans = useMemo(() => followersFor(overview, platforms, period), [overview, platforms, period]);
  const views = observedSum([...currentMetrics.values()].map((value) => value.views));
  const interactions = observedSum([...currentMetrics.values()].map(interaction));
  const days = current ? compareDays(overview, current, targetPlatforms) : [];
  const viewDelta = comparableDelta(days, (row) => row.views);
  const interactionDelta = comparableDelta(days, interaction);
  const dayMaximum = Math.max(1, ...days.map(({ rows }) => observedSum(rows.map((row) => row.views)) ?? 0));
  const currentCurve = cumulative(overview, current, targetPlatforms);
  const previousCurve = cumulative(overview, previous, targetPlatforms);
  const age = current ? (anchor - episodeTime(current)) / 3600_000 : NaN;
  const ageEnd = Math.min(age, currentCurve.at(-1)?.x ?? NaN, previousCurve.at(-1)?.x ?? NaN);
  const atAge = (line: Point[]) => line.filter((point) => point.x <= ageEnd).at(-1)?.y ?? null;
  const sameAgeCurrent = atAge(currentCurve), sameAgePrevious = atAge(previousCurve);
  const cover = current?.covers.find((key) => key === "3x4") ?? current?.covers[0];
  const totalFans = observedSum(fans.map((row) => row.last));
  const mostViews = [...currentMetrics].filter(([, row]) => row.views != null).sort((a, b) => b[1].views! - a[1].views!)[0];
  const mostInteraction = [...currentMetrics].map(([platform, row]) => ({ platform, rate: row.views && row.views >= 200 ? ratio(interaction(row), row.views) : null }))
    .filter((row) => row.rate != null).sort((a, b) => b.rate! - a.rate!)[0];
  const favorites = [...currentMetrics].map(([platform, row]) => ({ platform, rate: row.views && row.views >= 200 ? ratio(row.favorites, row.views) : null }))
    .filter((row) => row.rate != null).sort((a, b) => b.rate! - a.rate!)[0];
  const mostGrowth = fans.map((row) => ({ platform: row.platform, gain: row.net(7) }))
    .filter((row) => row.gain != null && row.gain > 0).sort((a, b) => b.gain! - a.gain!)[0];
  const publishDay = current?.publishAt ? episodeTime(current) : NaN;
  const growthOn = (time: number, row: (typeof fans)[number]) => {
    const start = row.exact.get(dayAt(time - DAY)), end = row.exact.get(dayAt(time));
    return start == null || end == null ? null : end - start;
  };
  const publishDayFans = Number.isFinite(publishDay) ? fans.filter((row) => growthOn(publishDay, row) != null) : [];
  const beforePublish = Array.from({ length: 7 }, (_, index) => {
    const values = publishDayFans.map((row) => growthOn(publishDay - (index + 1) * DAY, row));
    return values.every((value) => value != null) ? observedSum(values) : null;
  }).filter((value) => value != null);
  const publishDayGain = observedSum(publishDayFans.map((row) => growthOn(publishDay, row)));
  const priorAverage = beforePublish.length ? observedSum(beforePublish)! / beforePublish.length : null;
  const memberSources = (overview.siteOn && !overview.siteSalesOnly ? overview.site?.channels ?? [] : [])
    .filter((entry) => (entry.reg ?? 0) >= 50 && entry.vip != null)
    .map((entry) => ({ ...entry, rate: ratio(entry.vip, entry.reg) ?? 0 })).sort((a,b) => b.rate - a.rate);
  const insights = [
    mostViews && views ? { type: "播放", title: nameOf(mostViews[0]) + "贡献 " + percent(ratio(mostViews[1].views, views)) + " 的播放", detail: fmt(mostViews[1].views) + " 次，占当前所选平台可用数据。" } : null,
    mostInteraction ? { type: "互动", title: nameOf(mostInteraction.platform) + "互动率最高", detail: percent(mostInteraction.rate) + "，在累计播放达 200 次的渠道中对比。" } : null,
    favorites ? { type: "收藏", title: nameOf(favorites.platform) + "收藏率 " + percent(favorites.rate), detail: "按每个平台的收藏与播放计算。" } : null,
    mostGrowth ? { type: "涨粉", title: nameOf(mostGrowth.platform) + "近 7 天增粉最多", detail: signed(mostGrowth.gain) + "，按有同期采样的平台比较。" } : null,
    publishDayGain != null && priorAverage != null ? { type: "发布日", title: "发布当天净增 " + signed(publishDayGain),
      detail: "同一组平台在发布前 7 天有 " + beforePublish.length + " 个完整采样日，日均 " + signed(priorAverage) + "。" } : null,
    memberSources.length >= 2 ? { type: "站点", title: (memberSources[0]!.label || memberSources[0]!.source) + "的注册转会员比例最高",
      detail: percent(memberSources[0]!.rate) + "，在已记录至少 50 次注册的渠道中比较。" } : null,
  ].filter((entry) => entry != null);
  const stack = Array<number>(period).fill(0);
  const fanLines: Line[] = fans.filter((row) => row.last != null).map((row) => {
    const baseline = [...stack];
    const points = row.series.map(({ x, y }) => ({ x, y: y == null ? null : (stack[x] += y) }));
    return { name: nameOf(row.platform), points, baseline, color: seriesColors.get(row.platform)! };
  });
  const range = fans[0]?.days ?? [];
  const currentIndex = current ? episodes.indexOf(current) : -1;
  useEffect(() => {
    if (!rotate || episodes.length < 2) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setActive(episodes[(currentIndex + 1) % episodes.length]!.id);
    }, 10_000);
    return () => window.clearInterval(timer);
  }, [rotate, episodes, currentIndex]);

  return <>
    <div className="maitian-main">
      <Panel title="作品表现" icon={Film} action={episodes.length > 1 && <div className="maitian-rotation">
        <button type="button" className="growth-icon-button" aria-label="上一期" onClick={() => setActive(episodes[(currentIndex - 1 + episodes.length) % episodes.length]!.id)}><ChevronLeft size={17} /></button>
        <button type="button" className="growth-icon-button" aria-label="下一期" onClick={() => setActive(episodes[(currentIndex + 1) % episodes.length]!.id)}><ChevronRight size={17} /></button>
        <button type="button" className="growth-icon-button" aria-label={rotate ? "暂停轮播" : "开始轮播"} onClick={() => setRotate(!rotate)}>{rotate ? <Pause size={16} /> : <Play size={16} />}</button>
      </div>} className="maitian-feature">
        {current ? <>
          <div className="maitian-episode">
            {cover && source === "maitian" && <img className="maitian-cover" key={current.id}
              src={base + "/cover?" + new URLSearchParams({ id: current.id, k: cover })} alt="作品封面"
              onError={(event) => { event.currentTarget.hidden = true; }} />}
            <div><h3>{labelOf(current)}</h3>
              <p>{current.episode != null && <span>第 {current.episode} 期</span>}
                {Number.isFinite(age) && <span>{age < 0 ? "计划发布 " : current.publishAt ? "发布于 " : ""}{stamp.format(episodeTime(current))}</span>}</p>
            </div>
          </div>
          <div className="maitian-selectors">
            <label>作品<select aria-label="作品" value={current.id} onChange={(event) => setActive(event.target.value)}>{episodes.map((entry) => <option key={entry.id} value={entry.id}>{labelOf(entry)}</option>)}</select></label>
            <label>平台<select aria-label="平台" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="">全部平台</option>{platforms.map((platform) => <option key={platform} value={platform}>{nameOf(platform)}</option>)}</select></label>
          </div>
          <div className="maitian-kpis">
            <KPI label="累计播放" value={fmt(views)} delta={viewDelta == null ? null : "近 3 天 " + signed(viewDelta)} />
            <KPI label="互动总量" value={fmt(interactions)} delta={interactionDelta == null ? null : "近 3 天 " + signed(interactionDelta)} />
            <KPI label="互动率" value={percent(ratio(interactions, views))} />
          </div>
          <div className="maitian-published">{current.tasks.filter((task) => targetPlatforms.includes(task.platform)).map((task) => {
            const href = externalLink(task.url);
            return <span key={task.platform} style={styleColor(seriesColors.get(task.platform)!)}>
              <i />{href ? <a href={href} target="_blank" rel="noopener noreferrer">{nameOf(task.platform)}<ArrowUpRight size={12} /></a> : nameOf(task.platform)}
              <small>{task.stateCn || task.state}</small></span>;
          })}</div>
          {views != null && views > 0 && <div className="maitian-composition" aria-label="播放量平台构成">
            {[...currentMetrics].filter(([, row]) => row.views).map(([platform, row]) => <span key={platform}
              style={{ ...styleColor(seriesColors.get(platform)!), flexGrow: row.views! }} title={nameOf(platform) + " " + percent(ratio(row.views, views))} />)}
          </div>}
          <div className="maitian-days" aria-label="每天累计播放">{days.map(({ day, before, rows }) => {
            const value = observedSum(rows.map((row) => row.views));
            return <div key={day}>
              <small>{day.slice(5)} 累计播放</small><strong>{value == null ? (before ? "发布前" : "缺数据") : fmt(value)}</strong>
              <div className="maitian-day-track" aria-hidden="true"><div style={{ width: (value ?? 0) / dayMaximum * 100 + "%" }}>
                {rows.map((row) => row.views ? <span key={row.platform} title={nameOf(row.platform) + " " + fmt(row.views)}
                  style={{ ...styleColor(seriesColors.get(row.platform)!), flexGrow: row.views }} /> : null)}
              </div></div>
            </div>;
          })}</div>
        </> : <Empty icon={Film} title="当前范围暂无作品记录" />}
        {!current && filter && <button type="button" className="growth-link" onClick={() => setFilter("")}>查看全部平台</button>}
      </Panel>
      <Panel title="粉丝走势" icon={UsersRound} className="maitian-fans" action={<label className="maitian-period">
        <select aria-label="粉丝趋势周期" value={period} onChange={(event) => setPeriod(Number(event.target.value))}>
          <option value={7}>近 7 天</option><option value={14}>近 14 天</option><option value={30}>近 30 天</option>
        </select></label>}>
        <div className="maitian-fan-total"><small>已采集平台粉丝合计</small><strong>{fmt(totalFans)}</strong></div>
        <div className="maitian-kpis maitian-fan-deltas">
          {[1, 7, 30].map((days) => <KPI key={days} label={days === 1 ? "今日净增" : "近 " + days + " 天"} value={signed(observedSum(fans.map((row) => row.net(days))))} />)}
        </div>
        <Chart lines={fanLines} labels={range.length ? [range[0]!.slice(5), range[Math.floor(range.length / 2)]!.slice(5), range.at(-1)!.slice(5)] : []} unit="粉丝数，按平台堆叠" />
      </Panel>
    </div>

    <div className="maitian-main">
      <Panel title="发布后累计播放" icon={LineChart} action={previous ? <Status>上期同龄对比</Status> : undefined}>
        {currentCurve.length >= 4 ? <Chart unit="累计播放量" lines={[
          { name: "本期", color: colors[0]!, points: currentCurve },
          { name: "上期", color: "var(--muted-foreground)", dashed: true, points: previousCurve },
        ]} labels={["发布时", "发布后 " + Math.ceil(Math.max(currentCurve.at(-1)?.x ?? 0, previousCurve.at(-1)?.x ?? 0)) + " 小时"]} />
          : <Empty icon={LineChart} title={currentCurve.length ? "已记录 " + currentCurve.length + " 个采样点" : "暂无发布后采样"} detail="至少 4 个时间点后显示累计曲线。" />}
        {sameAgeCurrent != null && sameAgePrevious != null && <p className="maitian-age">
          <CalendarClock size={15} />发布后 {fmt(ageEnd)} 小时 · 本期 {fmt(sameAgeCurrent)}，上期 {fmt(sameAgePrevious)}
        </p>}
      </Panel>
      <Panel title="数据分析" icon={Activity}>
        {insights.length ? <ul className="maitian-insights">{insights.map((entry) => <li key={entry.type}>
          <Status>{entry.type}</Status><div><strong>{entry.title}</strong><small>{entry.detail}</small></div>
        </li>)}</ul> : <Empty icon={Activity} title="数据积累后生成分析" />}
      </Panel>
    </div>

    <Panel title="平台明细" icon={Layers3}>
      {platforms.length ? <div className="maitian-platforms">{platforms.map((platform) => {
        const row = fans.find((entry) => entry.platform === platform);
        const metric = currentMetrics.get(platform);
        const prior = previousMetrics.get(platform);
        const color = seriesColors.get(platform)!;
        return <article key={platform} className="maitian-platform" style={styleColor(color)}>
          <h3><i />{nameOf(platform)}</h3>
          <div className="maitian-platform-number"><span>粉丝</span><b>{fmt(row?.last)}</b></div>
          <small>近 7 天 {signed(row?.net(7))}</small>
          {row?.last != null && <Chart labels={[]} unit="粉丝趋势" spark lines={[{ name: nameOf(platform), points: row.series, color }]} />}
          <dl><div><dt>本期播放</dt><dd>{fmt(metric?.views)}</dd></div>
            <div><dt>上期播放</dt><dd>{fmt(prior?.views)}</dd></div>
            <div><dt>本期互动率</dt><dd>{percent(metric ? ratio(interaction(metric), metric.views) : null)}</dd></div></dl>
        </article>;
      })}</div> : <Empty icon={Layers3} title="暂无平台指标" />}
    </Panel>
    <Sales overview={overview} />
  </>;
}

type CollectionAccount = PublishAccount & {
  status: "waiting" | "ok" | "needs_login" | "restricted" | "no_metrics" | "unavailable" | "failed";
  updatedAt?: number;
  followers: number;
  works: number;
};
type GrowthResponse = {
  overview: MaitianOverview | null;
  source: Source | null;
  collection?: {
    available: boolean;
    running: boolean;
    automatic: boolean;
    nextAt?: number;
    platforms: PublishPlatform[];
    accounts: CollectionAccount[];
  };
};
const accountStatus: Record<CollectionAccount["status"], string> = {
  waiting: "待首次采集",
  ok: "已读取",
  needs_login: "需要重新登录",
  restricted: "平台要求验证",
  no_metrics: "未读到统计",
  unavailable: "采集暂不可用",
  failed: "采集失败",
};

export default function MaitianAnalysis({ id }: { id: string }) {
  const base = opcPath(id) + "/growth/maitian";
  const [settings, setSettings] = useState(false);
  const [login, setLogin] = useState<{ platform: PublishPlatform; account?: PublishAccount }>();
  const [disconnect, setDisconnect] = useState<PublishAccount>();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const live = useQuery({
    queryKey: ["opc", id, "maitian"],
    queryFn: () => api.get<GrowthResponse>(base),
    retry: false,
    refetchInterval: (query) => query.state.data?.collection?.running ? 2500 : 60_000,
  });
  const { overview, source, collection } = live.data ?? {};
  const ready = collection?.accounts.some((account) => account.connected);
  const busy = submitting || collection?.running;
  const labels = collection?.platforms.map((platform) => platform.name).join("、");
  const missing = collection?.accounts.some((account) => !["waiting", "ok"].includes(account.status));

  async function change(action: "collect" | "pause") {
    if (submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await api.post(base + "/collect", { action });
      await live.refetch();
    } catch (err) {
      setError(errorText(err));
    } finally { setSubmitting(false); }
  }

  async function disconnectAccount() {
    if (!disconnect || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      await matrixMediaApi.removeAccount(id, disconnect.id);
      setDisconnect(undefined);
      await live.refetch();
    } catch (err) { setError(errorText(err)); }
    finally { setSubmitting(false); }
  }

  return <div className="maitian-analysis">
    <div className="maitian-controls">
      {collection?.running && <Status active>正在读取平台数据</Status>}
      <button className="matrix-secondary" type="button" onClick={() => { setSettings(true); void live.refetch(); }}>
        <Settings2 size={15} />平台账号
      </button>
      {source === "maitian" && !ready
        ? <button className="matrix-secondary" type="button" disabled={live.isFetching} onClick={() => void live.refetch()}><RefreshCw size={15} />刷新数据</button>
        : <button className="matrix-secondary" type="button" disabled={!collection?.available || !ready || busy} onClick={() => void change("collect")}>
          <RefreshCw size={15} />{busy ? "采集中…" : "立即采集"}
        </button>}
    </div>
    <Problem text={error || (live.isError ? errorText(live.error) : "")} />
    {overview && source ? <Dashboard key={source} overview={overview} source={source} base={"/api" + base} />
      : <Panel title="平台数据" icon={BarChart3}>
        <Empty icon={BarChart3} title={live.isPending ? "正在检查平台账号…" : busy ? "正在读取创作者后台…" : missing ? "尚未读到平台数据" : ready ? "等待首次采集" : "连接平台账号后查看数据"}
          detail={ready ? busy ? "可以继续使用工作台，数据读取后会自动显示。" : missing ? "请在「平台账号」查看各账号的读取结果。" : "点击「立即采集」读取粉丝和近期作品数据，并开启每日自动更新。"
            : labels ? "支持 " + labels + "。可复用「全网发布」已连接的账号。" : undefined} />
      </Panel>}
    {settings && !login && !disconnect && <Modal title="平台账号" description="登录自己的创作者账号后，可读取粉丝和近期作品数据。首次采集后每天自动更新。" onClose={() => setSettings(false)}>
      <div className="matrix-settings">
        {collection?.platforms.map((platform) => {
          const linked = collection.accounts.filter((account) => account.platform === platform.id);
          return <section className="matrix-platform" key={platform.id}>
            <header>
              <div><strong>{platform.name}</strong><small>{linked.length ? linked.length + " 个账号" : "未连接"}</small></div>
              <button type="button" className="growth-link" disabled={!collection.available || busy} onClick={() => setLogin({ platform })}><Plus size={14} />扫码连接</button>
            </header>
            {linked.map((account) => <div className="matrix-account maitian-account" key={account.id}>
              <span>{account.label}</span>
              <Status active={account.status === "ok"}>{accountStatus[account.status]}</Status>
              {account.updatedAt && <small>最近读取 {stamp.format(account.updatedAt)}</small>}
              {account.status === "needs_login" && <button type="button" className="growth-link" disabled={busy} onClick={() => setLogin({ platform, account })}>重新登录</button>}
              {platform.id === "bilibili" && <button type="button" className="growth-link" disabled={busy} onClick={() => setDisconnect(account)}>断开</button>}
            </div>)}
          </section>;
        })}
        {collection?.automatic && <div className="matrix-settings-health">
          <small>{collection.nextAt ? "下次自动采集约 " + stamp.format(collection.nextAt) : "已开启每日自动采集"}</small>
          <button type="button" className="growth-link" disabled={busy} onClick={() => void change("pause")}>暂停自动采集</button>
        </div>}
        {!collection?.available && <p className="growth-muted">平台采集服务暂未就绪。</p>}
        <Problem text={error} />
      </div>
    </Modal>}
    {login && <AccountLogin id={id} {...login} purpose="analytics" onClose={() => setLogin(undefined)} onConnected={() => {
      setLogin(undefined);
      void live.refetch();
    }} />}
    {disconnect && <Modal title="断开 B 站账号" description={"断开「" + disconnect.label + "」后，已采集的该账号数据将从大屏移除。"}
      onClose={() => { if (!submitting) setDisconnect(undefined); }}>
      <Problem text={error} />
      <Action busy={submitting} onClick={() => void disconnectAccount()}>确认断开</Action>
    </Modal>}
  </div>;
}
