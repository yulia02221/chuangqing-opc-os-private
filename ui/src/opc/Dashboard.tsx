import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Binary,
  BookOpen,
  CalendarCheck,
  Check,
  ChevronRight,
  ClipboardCheck,
  Compass,
  FileText,
  Flag,
  Layers3,
  ListChecks,
  Mountain,
  Route,
  ShieldCheck,
  TrendingUp,
  UsersRound,
  Wallet,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Action, Field, Modal, Problem } from "./Forms";
import { TaskRows } from "./Studio";
import { ProjectOutcomes } from "./ProjectOutcomes";
import { RunDraft } from "./RunDraft";
import { TaskFlow } from "./TaskFlow";
import { teamTaskHref } from "./team-routes";
import {
  displayStatus,
  errorText,
  linkTo,
  money,
  roles,
  stageNames,
  ventureApi,
  type Business,
  type Stage,
  type Task,
  type Venture,
} from "./model";

type AgentRow = {
  id: string;
  name: string;
  status: string;
  reportsTo?: string | null;
};
export type DashboardProps = {
  id: string;
  companyName: string;
  founder: string;
  venture?: Venture;
  business?: Business;
  tasks: Task[];
  agents: AgentRow[];
  approvals: number;
  project: string;
  onStart: () => void;
  native: (p: string) => string;
  reload: () => Promise<unknown>;
  notify: (v: string) => void;
  tab: number;
  loading: boolean;
};
export const roleIcons = [
  Compass,
  BookOpen,
  Layers3,
  TrendingUp,
  Wallet,
  ShieldCheck,
];
export function Resources({
  title,
  description,
  path,
  native,
  icon: Icon = FileText,
}: {
  title: string;
  description: string;
  path: string;
  native: (p: string) => string;
  icon?: LucideIcon;
}) {
  return (
    <div className="opc-panel opc-resource">
      <Icon />
      <div>
        <h3>{title}</h3>
        <p>{description}</p>
        <Link to={native(path)}>
          打开{title} <ArrowUpRight size={15} />
        </Link>
      </div>
    </div>
  );
}
function Stats({
  items,
}: {
  items: {
    label: string;
    value: string | number;
    icon: LucideIcon;
    detail: string;
    to: string;
    color: string;
  }[];
}) {
  return (
    <div className="opc-stats">
      {items.map((m) => (
        <Link className="opc-stat" to={m.to} key={m.label}>
          <span className={"opc-icon-tile " + m.color}>
            <m.icon size={18} />
          </span>
          <span className="opc-stat-label">{m.label}</span>
          <strong>{m.value}</strong>
          <small>{m.detail}</small>
          <ArrowUpRight className="opc-stat-arrow" size={13} />
        </Link>
      ))}
    </div>
  );
}
export function Dashboard(p: DashboardProps) {
  const { venture: v, onStart, native, tab } = p,
    stages = v?.stages ?? [],
    ready = !!v?.initialized,
    done = stages.filter((x) => x.acceptedAt).length,
    idx = Math.min(done, 6);
  const [detail, setDetail] = useState<number | null>(null),
    [summary, setSummary] = useState(""),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false),
    [status, setStatus] = useState("");
  const stage = detail === null ? undefined : stages[detail],
    assigned = stage
      ? p.tasks.find((t) => t.id === stage.issueId)?.assigneeAgentId
      : null;
  const openStage = (i: number) => {
    if (!ready) {
      onStart();
      return;
    }
    setDetail(i);
    setSummary("");
    setErr("");
  };
  async function gate(s: Stage, action: "advance" | "review") {
    setBusy(true);
    setErr("");
    try {
      await ventureApi.gate(p.id, s.key, action, summary);
      await p.reload();
      p.notify(action === "review" ? "已提交审批" : "阶段进度已更新");
      setDetail(null);
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const tracked = p.tasks.filter(
    (t) => !["done", "cancelled", "backlog"].includes(t.status),
  );
  const showNum = (n: number) => (p.loading ? "…" : n);
  if (tab === 1)
    return (
      <>
        {p.id && <TaskFlow key={p.id} companyId={p.id} founder={p.founder} demo={p.companyName.includes("演示")} />}
        <details className="opc-panel opc-today-team" open={p.id ? undefined : true}>
          <summary><ChevronRight size={16} />工作区任务</summary>
          <div className="opc-panel-head">
            <select
              aria-label="任务状态"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">全部状态</option>
              {[
                "todo",
                "in_progress",
                "in_review",
                "blocked",
                "done",
                "backlog",
                "cancelled",
              ].map((s) => (
                <option key={s} value={s}>
                  {displayStatus(s)}
                </option>
              ))}
            </select>
          </div>
          {p.loading && !p.tasks.length ? <p className="opc-message" role="status">正在读取任务…</p> : <TaskRows
            tasks={p.tasks.filter((t) => !status || t.status === status)}
            native={native}
            taskHref={teamTaskHref}
          />}
        </details>
      </>
    );
  if (tab === 3)
    return p.id ? (
      <ProjectOutcomes
        id={p.id}
        projectId={v?.projectId}
        stages={v?.stages ?? []}
        tasks={p.tasks}
        agents={p.agents}
        native={native}
      />
    ) : (
      <StartPanel onStart={onStart} />
    );
  if (tab === 2) {
    const sum = p.business?.summary;
    if (!sum)
      return p.id ? (
        <p className="opc-message">正在读取经营记录…</p>
      ) : (
        <StartPanel onStart={onStart} />
      );
    return (
      <>
        <Stats
          items={[
            {
              label: "累计实收",
              value: money(sum.incomeCents),
              icon: Wallet,
              detail: "已记录的现金收入",
              to: linkTo("business", 2),
              color: "mint",
            },
            {
              label: "实际支出",
              value: money(sum.expenseCents),
              icon: TrendingUp,
              detail: "已记录的经营支出",
              to: linkTo("business", 2),
              color: "sand",
            },
            {
              label: "现金结余",
              value: money(sum.cashCents),
              icon: Binary,
              detail: "实际收入减去支出",
              to: linkTo("business", 2),
              color: "blue",
            },
            {
              label: "应收余额",
              value: money(sum.receivableCents),
              icon: ClipboardCheck,
              detail: "已确认订单尚欠款项",
              to: linkTo("business", 1),
              color: "lilac",
            },
          ]}
        />
        <div className="opc-studio-grid">
          <section className="opc-panel">
            <div className="opc-panel-head">
              <h2>经营摘要</h2>
            </div>
            <div className="opc-kv">
              {[
                ["已确认订单", sum.confirmedOrders + " 笔"],
                ["确认订单总额", money(sum.confirmedOrderCents)],
                ["潜在客户", sum.leads + " 位"],
                ["待审批事项", p.approvals + " 项"],
              ].map(([k, n]) => (
                <div key={k}>
                  <span>{k}</span>
                  <b>{n}</b>
                </div>
              ))}
            </div>
          </section>
          <Resources
            title="运行成本"
            description="按员工和项目查看模型报告的实际成本及预算。"
            path="/activity/costs"
            native={native}
            icon={Zap}
          />
        </div>
        <CashTrend data={p.business!} />
      </>
    );
  }
  return (
    <>
      <section className="opc-hero">
        <div className="opc-hero-inner">
          <div className="opc-hero-label">
            <span />
            {ready ? "当前创业项目" : "创业工作台"}
          </div>
          <h2>{ready ? p.project : "一个人，也能成就一家公司。"}</h2>
          <p>
            {ready
              ? "跟进" +
                (done === 7 ? "已完成的创业路线" : stageNames[idx] + "阶段") +
                "，查看团队的下一步工作。"
              : "从一个想法出发，和你的 AI 团队一起迈出第一步。"}
          </p>
          <button onClick={() => (ready ? openStage(idx) : onStart())}>
            {ready ? "查看当前阶段" : "开启创业之旅"}
            <ArrowRight size={15} />
          </button>
        </div>
      </section>
      <Stats
        items={[
          {
            label: "实际营收",
            value: p.loading
              ? "…"
              : p.id && !p.business
                ? "—"
                : money(p.business?.summary.incomeCents ?? 0),
            icon: Wallet,
            detail: "累计已收款",
            to: linkTo("overview", 2),
            color: "mint",
          },
          {
            label: "待办任务",
            value: showNum(tracked.length),
            icon: ListChecks,
            detail: "当前项目",
            to: linkTo("overview", 1),
            color: "sand",
          },
          {
            label: "团队成员",
            value: showNum(p.agents.length),
            icon: UsersRound,
            detail: "AI 专业员工",
            to: linkTo("team", 1),
            color: "blue",
          },
          {
            label: "待审批事项",
            value: showNum(p.approvals),
            icon: ClipboardCheck,
            detail: "等待你的决定",
            to: linkTo("team", 3),
            color: "lilac",
          },
        ]}
      />
      <section className="opc-panel opc-road-panel">
        <div className="opc-panel-head">
          <h2>
            <Route />
            创业路线图
          </h2>
          <span className="opc-progress-count">
            <i />
            {done} / 7 阶段已完成
          </span>
        </div>
        <div className="opc-road">
          {stageNames.map((name, i) => (
            <button
              onClick={() => openStage(i)}
              className={
                "opc-stop " + (i < done ? "complete" : i === idx ? "now" : "")
              }
              key={name}
            >
              <span className="opc-station">
                {i < done ? (
                  <Check size={14} />
                ) : i === idx ? (
                  <Flag size={14} />
                ) : (
                  String(i + 1).padStart(2, "0")
                )}
              </span>
              <b>{name}</b>
              <small>
                {i < done
                  ? "已完成"
                  : i === idx
                    ? ready
                      ? "当前阶段"
                      : "待开启"
                    : "未开启"}
              </small>
            </button>
          ))}
        </div>
      </section>
      <div className="opc-lower">
        <section className="opc-panel">
          <div className="opc-panel-head">
            <h2>
              <CalendarCheck />
              近期任务
            </h2>
            <Link to={linkTo("overview", 1)}>
              查看全部 <ChevronRight size={14} />
            </Link>
          </div>
          <TaskRows tasks={tracked.slice(0, 4)} native={native} taskHref={teamTaskHref} />
        </section>
        <section className="opc-panel">
          <div className="opc-panel-head">
            <h2>
              <UsersRound />
              {p.agents.length ? "我的团队" : "创业团队配置"}
            </h2>
            <Link to={linkTo("team")}>
              查看团队 <ChevronRight size={14} />
            </Link>
          </div>
          <div className="opc-mini-team">
            {(p.agents.length
              ? p.agents.slice(0, 3).map((a) => a.name)
              : roles.slice(0, 3)
            ).map((name, i) => {
              const Icon = roleIcons[i];
              return (
                <div key={name}>
                  <span className={"opc-role-icon tone" + i}>
                    <Icon size={17} />
                  </span>
                  <b>{name}</b>
                  <small>
                    {p.agents[i]
                      ? displayStatus(p.agents[i].status)
                      : "预设岗位"}
                  </small>
                </div>
              );
            })}
          </div>
        </section>
      </div>
      {stage && (
        <Modal
          title={stage.title}
          description={
            "第 " +
            ((detail ?? 0) + 1) +
            " 阶段 · " +
            displayStatus(stage.status)
          }
          onClose={() => {
            if (!busy) setDetail(null);
          }}
        >
          <div className="opc-kv">
            <div>
              <span>负责人</span>
              <b>
                {p.agents.find((a) => a.id === assigned)?.name ?? "尚未指派"}
              </b>
            </div>
            <div>
              <span>任务完成</span>
              <b>
                {
                  p.tasks.filter(
                    (t) => t.goalId === stage.goalId && t.status === "done",
                  ).length
                }{" "}
                / {p.tasks.filter((t) => t.goalId === stage.goalId).length}
              </b>
            </div>
            <div>
              <span>进入下一阶段</span>
              <b>完成阶段任务、提交成果并获得批准</b>
            </div>
          </div>
          <Link className="opc-inline" to={teamTaskHref(stage.issueId)}>
            <FileText size={16} />
            查看阶段任务与成果 <ArrowUpRight size={14} />
          </Link>
          {!stage.acceptedAt && detail === idx && (
            <RunDraft
              key={stage.issueId}
              companyId={p.id}
              issueId={stage.issueId}
              runs={v?.completedRuns ?? []}
              busy={busy}
              setBusy={setBusy}
              native={native}
            />
          )}
          {stage.approvalId && (
            <Link
              className="opc-inline"
              to={native("/approvals/" + stage.approvalId)}
            >
              查看审批记录 · {displayStatus(stage.approvalStatus ?? "pending")}{" "}
              <ArrowUpRight size={14} />
            </Link>
          )}
          {!stage.acceptedAt && detail === idx && (
            <div className="opc-form">
              {stage.approvalStatus === "approved" ? (
                <Action busy={busy} onClick={() => gate(stage, "advance")}>
                  确认完成阶段
                </Action>
              ) : (
                (!stage.approvalId ||
                  ["rejected", "revision_requested"].includes(
                    stage.approvalStatus ?? "",
                  )) && (
                  <>
                    <Field label="阶段审核说明">
                      <textarea
                        value={summary}
                        onChange={(e) => setSummary(e.target.value)}
                        placeholder="说明需要审核的成果和依据"
                      />
                    </Field>
                    <Action
                      disabled={!summary.trim() || stage.status !== "done"}
                      busy={busy}
                      onClick={() => gate(stage, "review")}
                    >
                      提交阶段审核
                    </Action>
                  </>
                )
              )}
            </div>
          )}
          <Problem text={err} />
        </Modal>
      )}
    </>
  );
}
export function StartPanel({ onStart }: { onStart: () => void }) {
  return (
    <div className="opc-panel opc-resource">
      <Mountain />
      <div>
        <h3>创建你的创业工作区</h3>
        <p>填写创业者画像，建立一个项目并配置六个专业岗位。</p>
        <Action onClick={onStart}>
          开始设置 <ArrowRight size={15} />
        </Action>
      </div>
    </div>
  );
}
function CashTrend({ data }: { data: Business }) {
  const months: Record<string, { income: number; expense: number }> = {};
  for (const e of data.entries) {
    const m = e.date.slice(0, 7);
    const row = (months[m] ??= { income: 0, expense: 0 });
    if (e.type === "income") row.income += e.amountCents;
    else row.expense += e.amountCents;
  }
  const values = Object.entries(months).sort().slice(-12);
  const max = Math.max(1, ...values.flatMap(([, x]) => [x.income, x.expense]));
  return (
    <section className="opc-panel">
      <div className="opc-panel-head">
        <h2>
          <TrendingUp />
          月度收支趋势
        </h2>
      </div>
      {values.length ? (
        <div className="opc-trend">
          {values.map(([m, x]) => (
            <div key={m}>
              <b>{m}</b>
              <span>
                <i style={{ width: (100 * x.income) / max + "%" }} />
                {money(x.income)} 收入
              </span>
              <span>
                <i style={{ width: (100 * x.expense) / max + "%" }} />
                {money(x.expense)} 支出
              </span>
            </div>
          ))}
        </div>
      ) : (
        <div className="opc-empty">
          <TrendingUp />
          <strong>暂无收支记录</strong>
          <span>记录第一笔流水后即可查看月度趋势。</span>
        </div>
      )}
    </section>
  );
}
