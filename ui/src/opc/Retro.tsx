import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Bot,
  Circle,
  CircleAlert,
  CircleCheck,
  ClipboardList,
  Download,
  Flag,
  Lightbulb,
  Minus,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { issuesApi } from "@/api/issues";
import { ApiError } from "@/api/client";
import { Action, Field, Problem } from "./Forms";
import { TaskRows } from "./Studio";
import { TaskOutput } from "./TaskOutput";
import {
  errorText,
  money,
  ventureApi,
  type Business,
  type Venture,
} from "./model";
import "./retro.css";
import {
  buildRetroReport,
  emptyRetroState,
  loadPastActions,
  loadRetroState,
  metricDelta,
  metricDirection,
  periodMetrics,
  periodRange,
  pipelineLabel,
  retroSummary,
  saveRetroState,
  type PeriodPreset,
  type RetroAction,
  type RetroNote,
  type RetroState,
} from "./retro-data";

const presets: { id: PeriodPreset; label: string }[] = [
  { id: "thisMonth", label: "本月" },
  { id: "lastMonth", label: "上月" },
  { id: "last30", label: "近 30 天" },
  { id: "custom", label: "自定义" },
];

const localToday = () => {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};

function downloadMarkdown(file: string, body: string) {
  const href = URL.createObjectURL(new Blob([body], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = href;
  a.download = file;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

const kptColumns = [
  {
    id: "keep" as const,
    title: "Keep · 做得好",
    hint: "本期值得继续保持的做法，例如某个稳定的收入分类。",
    icon: CircleCheck,
  },
  {
    id: "problem" as const,
    title: "Problem · 问题",
    hint: "数据或执行中暴露的问题，尽量写上可能的原因。",
    icon: CircleAlert,
  },
  {
    id: "tryList" as const,
    title: "Try · 下轮尝试",
    hint: "针对问题想到的下一步实验或改法。",
    icon: Lightbulb,
  },
];

export function RetroPage({
  id,
  venture,
  business,
  reload,
  native,
  notify,
}: {
  id: string;
  venture: Venture;
  business: Business;
  reload: () => Promise<unknown>;
  native: (s: string) => string;
  notify: (s: string) => void;
}) {
  const [preset, setPreset] = useState<PeriodPreset>("thisMonth");
  const [custom, setCustom] = useState({ start: localToday(), end: localToday() });
  const [state, setState] = useState<RetroState>(emptyRetroState());
  const [note, setNote] = useState<Record<string, string>>({});
  const [actionDraft, setActionDraft] = useState({ text: "", due: "" });
  const [aiBrief, setAiBrief] = useState("");
  const [busy, setBusy] = useState(false);
  const [savingDoc, setSavingDoc] = useState(false);
  const [err, setErr] = useState("");
  const [created, setCreated] = useState("");

  const range = useMemo(
    () => periodRange(preset, new Date(), custom),
    [preset, custom.start, custom.end],
  );
  const current = useMemo(
    () => periodMetrics(business, range.start, range.end),
    [business, range.start, range.end],
  );
  const previous = useMemo(
    () => periodMetrics(business, range.prevStart, range.prevEnd),
    [business, range.prevStart, range.prevEnd],
  );
  const [pastTick, setPastTick] = useState(0);
  const pastActions = useMemo(
    () => loadPastActions(id, range.start),
    [id, range.start, pastTick],
  );

  useEffect(() => {
    setState(loadRetroState(id, range.start, range.end));
    setErr("");
  }, [id, range.start, range.end]);

  const stage = venture.stages?.find((s) => s.key === "retrospective");
  const stageReady = !!stage?.issueId;
  const aiAllowed =
    !venture.stages || venture.stages.slice(0, 6).every((s) => !!s.acceptedAt);
  const retroTasks =
    venture.tasks?.filter((t) => t.title.includes("复盘") || t.title.includes("经营")) ?? [];
  const report = buildRetroReport({ range, current, previous, state });
  const reportKey = "review-" + range.start + "~" + range.end;

  function update(next: RetroState) {
    setState(next);
    saveRetroState(id, range.start, range.end, next);
  }
  function addNote(column: "keep" | "problem" | "tryList") {
    const text = (note[column] ?? "").trim();
    if (!text) return;
    const list = state[column] as RetroNote[];
    update({ ...state, [column]: [...list, { id: crypto.randomUUID(), text }] });
    setNote({ ...note, [column]: "" });
  }
  function removeNote(column: keyof RetroState, noteId: string) {
    update({ ...state, [column]: (state[column] as RetroNote[]).filter((x) => x.id !== noteId) });
  }
  function toggleAction(actionId: string) {
    update({
      ...state,
      actions: state.actions.map((a) => (a.id === actionId ? { ...a, done: !a.done } : a)),
    });
  }
  function removeAction(actionId: string) {
    update({ ...state, actions: state.actions.filter((a) => a.id !== actionId) });
  }
  async function savePastAction(key: string, actionId: string) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<RetroState>;
      parsed.actions = (parsed.actions ?? []).map((a) =>
        a.id === actionId ? { ...a, done: true } : a,
      );
      localStorage.setItem(key, JSON.stringify(parsed));
      notify("遗留行动项已标记完成");
      setPastTick((n) => n + 1);
    } catch {
      setErr("无法更新历史行动项");
    }
  }

  async function addTaskFor(action: RetroAction) {
    setErr("");
    setBusy(true);
    try {
      const issue = await issuesApi.create(id, {
        title: action.text.slice(0, 120),
        description:
          "来自经营复盘（" +
          range.start +
          " ~ " +
          range.end +
          "）的行动项。\n\n" +
          (action.due ? "建议完成时间：" + action.due + "\n\n" : "") +
          "本期指标摘要：" +
          retroSummary(range, current, previous),
        projectId: venture.projectId,
        priority: "medium",
        status: "todo",
        idempotencyKey: crypto.randomUUID(),
      });
      update({
        ...state,
        actions: state.actions.map((a) =>
          a.id === action.id ? { ...a, issueId: issue.id, identifier: issue.identifier ?? undefined } : a,
        ),
      });
      notify("行动项已转为任务" + (issue.identifier ? " " + issue.identifier : ""));
      await reload();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function saveReport() {
    if (!stage?.issueId) return;
    setSavingDoc(true);
    setErr("");
    try {
      let base: string | null = null;
      try {
        const doc = await issuesApi.getDocument(stage.issueId, reportKey);
        base = doc.latestRevisionId ?? null;
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 404)) throw e;
      }
      await issuesApi.upsertDocument(stage.issueId, reportKey, {
        title: "经营复盘报告 · " + range.label,
        format: "markdown",
        body: report,
        baseRevisionId: base,
        changeSummary: "在经营复盘页保存本期复盘报告",
      });
      notify("复盘报告已保存到复盘任务文档");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setSavingDoc(false);
    }
  }

  async function makeAiTask(e: FormEvent) {
    e.preventDefault();
    const brief = aiBrief.trim();
    if (!brief) return;
    setErr("");
    setBusy(true);
    try {
      const result = await ventureApi.task(id, "retrospective", brief);
      setCreated(result.issueId ?? result.id ?? "");
      notify("AI 复盘任务已创建，请在任务详情查看执行状态。");
    } catch (ex) {
      setErr(errorText(ex));
    } finally {
      setBusy(false);
    }
  }

  const kpi: [
    string,
    string,
    string,
    keyof typeof metricDirection,
    number,
  ][] = [
    ["收入", money(current.income), money(previous.income), "income", current.income],
    ["支出", money(current.expense), money(previous.expense), "expense", current.expense],
    ["净现金流", money(current.net), money(previous.net), "net", current.net],
    [
      "新增订单",
      current.ordersCreated + " 笔 / " + money(current.orderAmount),
      previous.ordersCreated + " 笔 / " + money(previous.orderAmount),
      "ordersCreated",
      current.ordersCreated,
    ],
    [
      "期内应收余额",
      money(current.orderReceivable),
      money(previous.orderReceivable),
      "orderReceivable",
      current.orderReceivable,
    ],
    [
      "活跃客户",
      current.activeCustomers + " 家",
      previous.activeCustomers + " 家",
      "activeCustomers",
      current.activeCustomers,
    ],
  ];

  return (
    <>
      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <RefreshCw />
            复盘周期
          </h2>
          <span className="opc-tag">{range.start} ~ {range.end}</span>
        </div>
        <div className="opc-retro-period opc-padded">
          <div className="opc-filters" role="tablist" aria-label="复盘周期选择">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                className={"opc-chip" + (preset === p.id ? " active" : "")}
                aria-pressed={preset === p.id}
                onClick={() => setPreset(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="opc-form-grid">
              <Field label="开始日期">
                <input
                  type="date"
                  value={custom.start}
                  max={custom.end}
                  onChange={(e) => setCustom({ ...custom, start: e.target.value })}
                />
              </Field>
              <Field label="结束日期">
                <input
                  type="date"
                  value={custom.end}
                  min={custom.start}
                  onChange={(e) => setCustom({ ...custom, end: e.target.value })}
                />
              </Field>
            </div>
          )}
          <p className="opc-footnote">
            <TrendingUp />
            所有指标由账本流水与订单自动汇总，并与 {range.prevLabel} 自动对比；无需手工填写。
          </p>
        </div>
      </section>

      <section className="opc-retro-metrics" aria-label="本期指标对比">
        {kpi.map(([name, value, prevValue, key]) => {
          const d = metricDelta(key, current, previous);
          const better =
            d.abs === 0
              ? null
              : (d.abs > 0) === (metricDirection[key] === "up");
          return (
            <div className="opc-retro-kpi" key={name}>
              <span>{name}</span>
              <b>{value}</b>
              <small>上期 {prevValue}</small>
              <em className={d.abs === 0 ? "flat" : better ? "good" : "bad"}>
                {d.abs === 0 ? (
                  <Minus size={12} />
                ) : d.abs > 0 ? (
                  "↑"
                ) : (
                  "↓"
                )}
                {d.pct === null ? "新增" : Math.abs(d.pct).toFixed(0) + "%"}
              </em>
            </div>
          );
        })}
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <ClipboardList />
            本期经营事实
          </h2>
          <span className="opc-tag">
            {current.incomeCount + current.expenseCount} 笔流水 · {current.ordersCreated} 笔订单
          </span>
        </div>
        <div className="opc-retro-facts">
          <div>
            <h3>支出分类 Top</h3>
            {current.expenseTop.length ? (
              current.expenseTop.map((x) => (
                <p key={x.category}>
                  <b>{x.category}</b>
                  {money(x.amountCents)}（{x.count} 笔）
                </p>
              ))
            ) : (
              <p className="opc-muted">本期无支出记录</p>
            )}
            <h3>收入分类 Top</h3>
            {current.incomeTop.length ? (
              current.incomeTop.map((x) => (
                <p key={x.category}>
                  <b>{x.category}</b>
                  {money(x.amountCents)}（{x.count} 笔）
                </p>
              ))
            ) : (
              <p className="opc-muted">本期无收入记录</p>
            )}
          </div>
          <div>
            <h3>期内订单状态</h3>
            {current.pipeline.length ? (
              current.pipeline.map((x) => (
                <p key={x.status}>
                  <b>{pipelineLabel(x.status)}</b>
                  {x.count} 笔 / {money(x.amountCents)}
                </p>
              ))
            ) : (
              <p className="opc-muted">本期无新增订单</p>
            )}
            <h3>期内应收 Top</h3>
            {current.receivableTop.length ? (
              current.receivableTop.map((x) => (
                <p key={x.productId}>
                  <b>{x.productId}</b>
                  {x.customerName} · 应收 {money(x.amountCents)}
                </p>
              ))
            ) : (
              <p className="opc-muted">期内订单均已结清</p>
            )}
          </div>
          <div>
            <h3>回款与成交</h3>
            <p>
              <b>订单回款</b>
              {money(current.collected)}
            </p>
            <p>
              <b>笔均订单</b>
              {money(current.avgOrderAmount)}
            </p>
            <p>
              <b>新增客户</b>
              {current.newCustomers} 家
            </p>
            <p>
              <b>流水笔数</b>
              收 {current.incomeCount} / 支 {current.expenseCount}
            </p>
          </div>
        </div>
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <Lightbulb />
            复盘看板（Keep / Problem / Try）
          </h2>
          <span className="opc-tag">自动保存在本机</span>
        </div>
        <div className="opc-retro-kpt">
          {kptColumns.map((col) => (
            <div className="opc-retro-col" key={col.id}>
              <h3>
                <col.icon size={15} />
                {col.title}
              </h3>
              {col.id === "problem" && pastActions.length > 0 && (
                <div className="opc-retro-past">
                  <b>遗留行动项（来自更早周期）</b>
                  {pastActions.slice(0, 5).map(({ period, action, key }) => (
                    <p key={key + action.id}>
                      <span>{action.text}</span>
                      <small>{period}</small>
                      <button type="button" onClick={() => void savePastAction(key, action.id)}>
                        标记完成
                      </button>
                    </p>
                  ))}
                </div>
              )}
              <ul>
                {(state[col.id] as RetroNote[]).map((x) => (
                  <li key={x.id}>
                    <span>{x.text}</span>
                    <button
                      type="button"
                      aria-label={"删除「" + x.text + "」"}
                      onClick={() => removeNote(col.id, x.id)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="opc-retro-add">
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder={col.hint}
                  value={note[col.id] ?? ""}
                  onChange={(e) => setNote({ ...note, [col.id]: e.target.value })}
                />
                <Action size="sm" variant="outline" onClick={() => addNote(col.id)}>
                  <Plus />
                  添加
                </Action>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <Flag />
            行动项
          </h2>
          <span className="opc-tag">{state.actions.length} 项</span>
        </div>
        <form
          className="opc-form opc-padded opc-retro-action-form"
          onSubmit={(e) => {
            e.preventDefault();
            const text = actionDraft.text.trim();
            if (!text) return;
            update({
              ...state,
              actions: [
                ...state.actions,
                { id: crypto.randomUUID(), text, due: actionDraft.due || undefined },
              ],
            });
            setActionDraft({ text: "", due: "" });
          }}
        >
          <Field label="下轮行动">
            <input
              required
              maxLength={200}
              placeholder="例如：推出次年卡并回访 5 位老客户"
              value={actionDraft.text}
              onChange={(e) => setActionDraft({ ...actionDraft, text: e.target.value })}
            />
          </Field>
          <Field label="建议完成日（可选）">
            <input
              type="date"
              value={actionDraft.due}
              onChange={(e) => setActionDraft({ ...actionDraft, due: e.target.value })}
            />
          </Field>
          <Action type="submit" size="sm">
            <Plus />
            添加行动项
          </Action>
        </form>
        {state.actions.length ? (
          <ul className="opc-retro-actions">
            {state.actions.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="opc-retro-check"
                  aria-label={a.done ? "标记为未完成" : "标记为已完成"}
                  onClick={() => toggleAction(a.id)}
                >
                  {a.done ? <CircleCheck size={16} /> : <Circle size={16} className="ghost" />}
                </button>
                <span className={a.done ? "done" : ""}>
                  {a.text}
                  {a.due && <small>截止 {a.due}</small>}
                </span>
                {a.issueId ? (
                  <Link to={native("/issues/" + a.issueId)}>
                    {a.identifier ? "任务 " + a.identifier : "查看任务"} <ArrowRight size={13} />
                  </Link>
                ) : (
                  <button
                    type="button"
                    className="opc-text-btn"
                    disabled={busy}
                    onClick={() => void addTaskFor(a)}
                  >
                    转为任务
                  </button>
                )}
                <button
                  type="button"
                  aria-label={"删除行动项「" + a.text + "」"}
                  onClick={() => removeAction(a.id)}
                >
                  <Trash2 size={13} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="opc-retro-muted opc-padded">
            复盘不落到行动就只是吐槽：写下 1–3 条下轮行动，并一键转成项目任务跟踪。
          </p>
        )}
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <ClipboardList />
            复盘报告
          </h2>
          <div className="opc-tools">
            <Action
              size="sm"
              variant="outline"
              onClick={() =>
                downloadMarkdown("经营复盘-" + range.start + "~" + range.end + ".md", report)
              }
            >
              <Download />
              下载 Markdown
            </Action>
            <Action
              size="sm"
              onClick={() => void saveReport()}
              busy={savingDoc}
              disabled={!stageReady}
            >
              <Save />
              保存到复盘任务
            </Action>
          </div>
        </div>
        {!stageReady && (
          <p className="opc-note opc-padded">
            复盘任务尚未生成，报告可先下载存档；项目推进到「复盘增长」阶段后可一键保存到任务文档。
          </p>
        )}
        <pre className="opc-retro-report">{report}</pre>
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <Bot />
            AI 深度复盘
          </h2>
          <span className="opc-tag">{stage ? "复盘增长阶段" : "未开启"}</span>
        </div>
        <form className="opc-form opc-padded" onSubmit={makeAiTask}>
          <Field label="给经营分析师的复盘要求">
            <textarea
              rows={5}
              maxLength={9000}
              placeholder="说明本期最想搞清楚的问题，例如：应收为什么变多、哪个收入分类值得加大投入。"
              value={aiBrief}
              onChange={(e) => setAiBrief(e.target.value)}
            />
          </Field>
          <div className="opc-retro-ai-hint">
            <button
              type="button"
              className="opc-text-btn"
              onClick={() =>
                setAiBrief(
                  "本期指标摘要：" +
                    retroSummary(range, current, previous) +
                    "\n\n复盘看板要点：\n" +
                    [
                      ...state.keep.map((x) => "- Keep：" + x.text),
                      ...state.problem.map((x) => "- Problem：" + x.text),
                      ...state.tryList.map((x) => "- Try：" + x.text),
                    ].join("\n") +
                    "\n\n已确定的行动项：\n" +
                    (state.actions.length
                      ? state.actions.map((a) => "- " + a.text).join("\n")
                      : "- （暂无）") +
                    "\n\n请基于以上数据核对现金、客户转化、营销与交付，补充根因分析，并给出可执行的下一轮行动建议。",
                )
              }
            >
              <Bot size={14} />
              自动填入本期指标与看板要点
            </button>
          </div>
          {!aiAllowed && (
            <span className="opc-note">
              前置阶段（订单经营及之前）通过审核后才能派发 AI 复盘任务；期间可先用本页完成人工复盘。
            </span>
          )}
          <Problem text={err} />
          <div className="opc-toolbar">
            <Action type="submit" disabled={!aiAllowed || !aiBrief.trim()} busy={busy}>
              <Bot />
              创建 AI 复盘任务
            </Action>
            {created && (
              <Link to={native("/issues/" + created)}>
                查看新任务 <ArrowRight size={14} />
              </Link>
            )}
          </div>
        </form>
      </section>

      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>相关任务</h2>
          <Link to={native("/issues")}>
            全部任务 <ArrowRight size={14} />
          </Link>
        </div>
        <TaskRows tasks={retroTasks} native={native} />
      </section>
      <TaskOutput key="retrospective" tasks={retroTasks} native={native} notify={notify} />
    </>
  );
}
