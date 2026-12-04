import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  Compass,
  Check,
  FileText,
  FlaskConical,
  Layers3,
  Play,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import { issuesApi } from "@/api/issues";
import { ApiError } from "@/api/client";
import { Action, Field, Problem, ProfileFields } from "./Forms";
import { csvRead } from "./Business";
import { TaskOutput } from "./TaskOutput";
import {
  displayStatus,
  errorText,
  money,
  roles,
  ventureApi,
  type Business,
  type SectionId,
  type Task,
  type Venture,
} from "./model";

type Recipe = [
  kind: string,
  role: number,
  title: string,
  brief: string,
  outputs: string[],
];
const recipes: Record<string, Recipe> = {
  机会发现: [
    "opportunity",
    1,
    "寻找适合你的创业方向",
    "希望解决什么问题？有哪些时间、预算和资源限制？",
    ["候选创业方向", "适配依据", "最低成本验证方法"],
  ],
  市场调研: [
    "research",
    1,
    "发起市场调研",
    "描述目标市场、地区、人群与预算，可附公开资料网址。",
    ["客户需求与规模证据", "来源与检索日期", "尚待确认的假设"],
  ],
  竞品分析: [
    "competitors",
    1,
    "分析竞争格局",
    "列出竞品名称、网址和希望比较的维度。",
    ["定价与功能矩阵", "竞品资料来源", "差异化机会"],
  ],
  需求验证: [
    "validation",
    1,
    "设计需求验证实验",
    "列出需要验证的客户假设与可接触的样本。",
    ["访谈提纲", "验证实验", "通过标准"],
  ],
  商业策划: [
    "plan",
    1,
    "制定商业方案",
    "描述已验证的客户需求、定价约束与近期目标。",
    ["商业模式画布", "成本与收益假设", "30 天执行计划"],
  ],
  产品设计: [
    "product",
    2,
    "设计产品与服务",
    "需要解决哪个客户问题？说明已确认的业务方向和交付边界。",
    ["产品或服务方案", "需求优先级", "验收标准"],
  ],
  品牌设计: [
    "brand",
    3,
    "建立品牌规范",
    "描述品牌受众、语气、偏好配色和要传达的价值。",
    ["品牌候选名称", "品牌语气", "视觉设计简报"],
  ],
  原型制作: [
    "prototype",
    2,
    "创建产品原型",
    "说明核心页面、目标用户与关键交互。",
    ["原型任务", "交互流程", "受控预览或代码成果"],
  ],
  产品开发: [
    "develop",
    2,
    "拆解开发任务",
    "引用通过审核的产品方案，明确本轮开发范围。",
    ["任务拆解", "实现与构建记录", "交付文件"],
  ],
  测试验收: [
    "test",
    5,
    "提交质量验收",
    "列出构建成果位置、验收标准与主要用户流程。",
    ["实际测试结果", "缺陷清单", "修复建议"],
  ],
  产品发布: [
    "release",
    2,
    "准备产品发布",
    "填写版本变更和目标运行环境。外部部署需授权。",
    ["发布说明", "部署前检查清单", "审批材料"],
  ],
  营销策略: [
    "strategy",
    3,
    "制定营销策略",
    "选择首次获客、品牌曝光、转化或复购目标，并说明预算。",
    ["渠道优先级", "预算分配", "执行日历"],
  ],
  内容创作: [
    "content",
    3,
    "起草营销内容",
    "描述要推广的产品、受众、写作风格及篇幅。",
    ["营销初稿", "发布前检查", "人工审核材料"],
  ],
  渠道推广: [
    "channel",
    3,
    "规划渠道推广",
    "填写现有网站或渠道地址、覆盖人群和可用预算。",
    ["渠道分析", "内容日历", "待审核推广计划"],
  ],
  客户获取: [
    "leads",
    3,
    "准备客户开发材料",
    "说明理想客户和可合法接触的渠道。",
    ["客户筛选标准", "销售沟通材料", "跟进计划"],
  ],
  增长分析: [
    "analysis",
    4,
    "分析增长表现",
    "指定分析周期与来源数据。样本不足时列出证据缺口。",
    ["渠道表现", "真实转化情况", "下一轮实验建议"],
  ],
  经营复盘: [
    "retrospective",
    4,
    "发起经营复盘",
    "选择本期起止日期，说明想复盘的问题。",
    ["收支和订单摘要", "经营风险", "待确认的改进任务"],
  ],
};
export function TaskRows({
  tasks,
  native,
  taskHref,
}: {
  tasks: Task[];
  native: (p: string) => string;
  taskHref?: (issueRef: string) => string;
}) {
  return !tasks.length ? (
    <div className="opc-empty">
      <FileText />
      <strong>暂无任务记录</strong>
      <span>创建任务后，可在这里跟进执行进度。</span>
    </div>
  ) : (
    <div className="opc-task-list">
      {tasks.map((t) => (
        <Link key={t.id} to={taskHref?.(t.identifier || t.id) ?? native("/issues/" + (t.identifier || t.id))}>
          <span className={"opc-task-dot " + t.status} />
          <span>
            <b>{t.title}</b>
            <small>{t.identifier ?? t.id.slice(0, 8)}</small>
          </span>
          <em>{displayStatus(t.status)}</em>
          <ArrowUpRight size={14} />
        </Link>
      ))}
    </div>
  );
}
const canvasLabels = [
  "关键伙伴",
  "关键活动",
  "关键资源",
  "价值主张",
  "客户关系",
  "渠道通路",
  "客户细分",
  "成本结构",
  "收入来源",
];
function Canvas({
  issueId,
  notify,
}: {
  issueId: string;
  notify: (s: string) => void;
}) {
  const key = "business-model-canvas";
  const q = useQuery({
    queryKey: ["opc-canvas", issueId],
    queryFn: async () => {
      try {
        return await issuesApi.getDocument(issueId, key);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) return null;
        throw e;
      }
    },
    retry: false,
  });
  const [draft, setDraft] = useState<string[] | null>(null),
    [base, setBase] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState("");
  const saved =
    q.data?.body
      .split(/^## .+$/m)
      .slice(1)
      .map((x) => x.trim()) ?? [];
  const values = draft ?? canvasLabels.map((_, i) => saved[i] ?? "");
  async function save() {
    setBusy(true);
    setErr("");
    try {
      await issuesApi.upsertDocument(issueId, key, {
        title: "商业模式画布",
        format: "markdown",
        body: canvasLabels
          .map((v, i) => "## " + v + "\n" + values[i])
          .join("\n\n"),
        baseRevisionId: base,
        changeSummary: "创业者更新商业模式画布",
      });
      await q.refetch();
      setDraft(null);
      notify("画布已保存到阶段任务文档");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="opc-panel">
      <div className="opc-panel-head">
        <h2>
          <Layers3 />
          商业模式画布
        </h2>
        <Action
          size="sm"
          onClick={save}
          busy={busy}
          disabled={!draft || q.isError || q.isPending}
        >
          <Save />
          保存画布
        </Action>
      </div>
      <Problem text={err || (q.error ? errorText(q.error) : "")} />
      <div className="opc-canvas">
        {canvasLabels.map((v, i) => (
          <Field label={v} key={v}>
            <textarea
              value={values[i]}
              placeholder="填写假设或已验证的信息"
              disabled={q.isPending || q.isError}
              onChange={(e) => {
                if (!draft) setBase(q.data?.latestRevisionId ?? null);
                setDraft(values.map((s, j) => (j === i ? e.target.value : s)));
              }}
            />
          </Field>
        ))}
      </div>
    </div>
  );
}
export function Studio({
  id,
  section,
  label,
  venture,
  business,
  reload,
  native,
  notify,
}: {
  id: string;
  section: SectionId;
  label: string;
  venture: Venture;
  business?: Business;
  reload: () => Promise<unknown>;
  native: (s: string) => string;
  notify: (s: string) => void;
}) {
  const [profile, setProfile] = useState(venture.profile ?? {}),
    [brief, setBrief] = useState(""),
    [channel, setChannel] = useState("小红书图文"),
    [source, setSource] = useState("访谈记录"),
    [feedback, setFeedback] = useState(""),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState(""),
    [created, setCreated] = useState(""),
    [direction, setDirection] = useState(venture.direction ?? "");
  const recipe = recipes[label];
  const summary = label === "经营复盘" ? business?.summary : undefined;
  const ledgerFacts = summary ? [
    ["累计实收", money(summary.incomeCents)],
    ["累计支出", money(summary.expenseCents)],
    ["净现金", money(summary.cashCents)],
    ["订单应收", money(summary.receivableCents)],
    ["确认订单", summary.confirmedOrders + " 笔"],
  ] : [];
  async function act(fn: () => Promise<void>) {
    setErr("");
    setBusy(true);
    try {
      await fn();
      await reload();
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  async function makeTask(e: FormEvent) {
    e.preventDefault();
    await act(async () => {
      const ledgerContext = ledgerFacts.length
        ? "\n\n当前账本累计指标（与指定复盘期分开解读）\n" + ledgerFacts.map(([name, value]) => name + " " + value).join("\n")
        : "";
      const result = await ventureApi.task(
        id,
        recipe[0],
        (label === "内容创作" ? "平台与形式：" + channel + "\n" : "") + brief + ledgerContext,
      );
      setCreated(result.issueId ?? result.id ?? "");
      notify("任务已创建，请在任务详情查看执行状态。");
      setBrief("");
    });
  }
  if (label === "个人画像")
    return (
      <div className="opc-panel">
        <div className="opc-panel-head">
          <h2>
            <BookOpen />
            创业者画像
          </h2>
          <span className="opc-tag">项目共享</span>
        </div>
        <form
          className="opc-form opc-padded"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              await ventureApi.profile(id, profile);
              notify("创业者画像已保存");
            });
          }}
        >
          <ProfileFields profile={profile} setProfile={setProfile} />
          <div className="opc-form-grid">
            <Field label="创业状态">
              <select
                value={profile.situation ?? "explore"}
                onChange={(e) =>
                  setProfile({ ...profile, situation: e.target.value })
                }
              >
                {["explore", "idea", "operating"].map((s) => (
                  <option key={s} value={s}>
                    {displayStatus(s)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="创业类型">
              <select
                value={profile.businessType ?? "自定义业务"}
                onChange={(e) =>
                  setProfile({ ...profile, businessType: e.target.value })
                }
              >
                {[
                  "数字产品",
                  "本地服务",
                  "内容创作",
                  "电子商务",
                  "自定义业务",
                ].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </Field>
          </div>
          <Problem text={err} />
          <Action busy={busy} type="submit">
            <Save />
            保存画像
          </Action>
        </form>
      </div>
    );
  if (!recipe) return null;
  const taskTitles: Record<string, string> = {
    opportunity: "发现创业机会",
    research: "调研目标市场",
    competitors: "建立竞品矩阵",
    validation: "验证用户需求",
    plan: "编制商业方案",
    product: "设计产品与服务",
    brand: "编写品牌档案",
    prototype: "制作可交互原型",
    develop: "实现产品功能",
    test: "执行产品验收",
    release: "准备发布清单",
    strategy: "制定获客计划",
    content: "撰写营销内容",
    channel: "拟定渠道运营方案",
    leads: "准备客户获取材料",
    analysis: "核对经营记录",
    retrospective: "复盘并提出下轮行动",
  };
  const commonTasks =
    venture.tasks?.filter(
      (t) => t.title === taskTitles[recipe[0]] || t.title.includes(label),
    ) ?? [];
  const planStage = venture.stages?.find((s) => s.title === "商业策划");
  const stageIndex = (
    {
      opportunity: 0,
      research: 1,
      competitors: 1,
      validation: 1,
      plan: 2,
      product: 3,
      brand: 3,
      prototype: 3,
      develop: 3,
      test: 3,
      release: 3,
      strategy: 4,
      content: 4,
      channel: 4,
      leads: 4,
      analysis: 5,
      retrospective: 6,
    } as Record<string, number>
  )[recipe[0]];
  const requiredStage = venture.stages
    ?.slice(0, stageIndex)
    .find((s) => !s.acceptedAt);
  return (
    <>
      <div className="opc-studio-grid">
        <section className="opc-panel">
          <div className="opc-panel-head">
            <h2>
              {section === "growth" ? (
                <Send />
              ) : (
                <FlaskConical />
              )}
              {recipe[2]}
            </h2>
            <span className="opc-tag">{roles[recipe[1]]}</span>
          </div>
          <form className="opc-form opc-padded" onSubmit={makeTask}>
            {ledgerFacts.length > 0 && (
              <div aria-label="账本累计指标" className="opc-kv">
                {ledgerFacts.map(([name, value]) => <div key={name}><span>{name}</span><b>{value}</b></div>)}
              </div>
            )}
            {label === "内容创作" && (
              <Field label="平台与形式">
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value)}
                >
                  {[
                    "小红书图文",
                    "短视频口播与分镜",
                    "微信公众号文章",
                    "产品宣传文案",
                    "电商商品描述",
                    "网站首页文案",
                    "营销邮件草稿",
                    "海报设计简报",
                  ].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="任务要求">
              <textarea
                placeholder={recipe[3]}
                required
                minLength={2}
                maxLength={ledgerFacts.length ? 9600 : 9900}
                rows={6}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
              />
            </Field>
            {requiredStage && (
              <span className="opc-note">
                请先完成「{requiredStage.title}」及后续前置阶段的审核。
              </span>
            )}
            <Problem text={err} />
            <div className="opc-toolbar">
              <Action type="submit" disabled={!!requiredStage} busy={busy}>
                <Play />
                创建任务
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
            <h2>
              <FileText />
              交付要求
            </h2>
          </div>
          <ul className="opc-deliverables">
            {recipe[4].map((o) => (
              <li key={o}>
                <Check />
                {o}
              </li>
            ))}
          </ul>
          <p className="opc-footnote">
            <ShieldCheck />
            执行需要可用的员工适配器。外部搜索、代码运行与发布取决于已配置的工具和权限。
          </p>
        </section>
      </div>
      {label === "机会发现" && (
        <section className="opc-panel">
          <div className="opc-panel-head">
            <h2>
              <Compass />
              确认创业方向
            </h2>
          </div>
          <form
            className="opc-form opc-padded"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await ventureApi.direction(id, direction);
                notify("方向已确认，市场调研任务已创建");
              });
            }}
          >
            <Field label="选定的方向">
              <textarea
                value={direction}
                onChange={(e) => setDirection(e.target.value)}
                minLength={2}
                maxLength={2000}
                required
                placeholder="从已核验的机会中，填写准备继续调研的方向"
              />
            </Field>
            <span className="opc-note">
              创业诊断阶段审核通过后可确认方向，系统将派发市场调研任务。
            </span>
            <Action
              type="submit"
              disabled={
                !venture.stages?.[0]?.acceptedAt ||
                !!venture.stages?.[1]?.acceptedAt
              }
              busy={busy}
            >
              确认并发起市场调研
            </Action>
          </form>
        </section>
      )}
      {label === "商业策划" && planStage && (
        <Canvas issueId={planStage.issueId} notify={notify} />
      )}
      {label === "需求验证" && (
        <section className="opc-panel">
          <div className="opc-panel-head">
            <h2>真实反馈记录</h2>
            <span className="opc-tag">{venture.feedback?.length ?? 0} 条</span>
          </div>
          <form
            className="opc-form opc-padded"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await ventureApi.feedback(id, feedback, source);
                setFeedback("");
                notify("反馈已记录");
              });
            }}
          >
            <Field label="来源">
              <input
                required
                value={source}
                onChange={(e) => setSource(e.target.value)}
              />
            </Field>
            <Field label="访谈或问卷原始反馈">
              <textarea
                required
                maxLength={10000}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                rows={3}
              />
            </Field>
            <Field label="从 CSV 载入待确认内容">
              <input
                type="file"
                accept=".csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f)
                    try {
                      if (f.size > 30000)
                        throw new Error("请将样本文件拆分为小于 30 KB 的批次");
                      const rows = csvRead(await f.text());
                      setSource(f.name);
                      setFeedback(rows.map((r) => r.join(" ｜ ")).join("\n"));
                    } catch (ex) {
                      setErr(errorText(ex));
                    }
                }}
              />
            </Field>
            <Action type="submit" busy={busy}>
              确认记录反馈
            </Action>
          </form>
          {venture.feedback?.map((v, i) => (
            <p className="opc-feedback" key={i}>
              <b>{v.source}</b>
              {v.text}
            </p>
          ))}
        </section>
      )}
      <section className="opc-panel">
        <div className="opc-panel-head">
          <h2>相关任务</h2>
          <Link to={native("/issues")}>
            全部任务 <ArrowRight size={14} />
          </Link>
        </div>
        <TaskRows tasks={commonTasks} native={native} />
      </section>
      <TaskOutput
        key={recipe[0]}
        tasks={commonTasks}
        native={native}
        notify={notify}
      />
    </>
  );
}
