import type { Business, Entry, Order } from "./model";

export type PeriodPreset = "thisMonth" | "lastMonth" | "last30" | "custom";

export type PeriodRange = {
  start: string;
  end: string;
  label: string;
  prevStart: string;
  prevEnd: string;
  prevLabel: string;
};

export type CategoryFact = { category: string; amountCents: number; count: number };
export type PipelineFact = { status: string; count: number; amountCents: number };
export type ReceivableFact = {
  productId: string;
  customerName: string;
  amountCents: number;
  paidCents: number;
};

export type PeriodMetrics = {
  income: number;
  expense: number;
  net: number;
  incomeCount: number;
  expenseCount: number;
  ordersCreated: number;
  orderAmount: number;
  ordersCompleted: number;
  orderReceivable: number;
  collected: number;
  activeCustomers: number;
  newCustomers: number;
  avgOrderAmount: number;
  expenseTop: CategoryFact[];
  incomeTop: CategoryFact[];
  pipeline: PipelineFact[];
  receivableTop: ReceivableFact[];
};

export type MetricDelta = { abs: number; pct: number | null };

const pad = (n: number) => String(n).padStart(2, "0");
export const day = (d: Date) =>
  d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const addDays = (d: Date, n: number) => {
  const copy = new Date(d.getTime());
  copy.setDate(copy.getDate() + n);
  return copy;
};
const monthStart = (d: Date, back = 0) =>
  new Date(d.getFullYear(), d.getMonth() - back, 1);
const monthEnd = (d: Date, back = 0) =>
  new Date(d.getFullYear(), d.getMonth() - back + 1, 0);
const monthLabel = (d: Date) =>
  d.getFullYear() + " 年 " + (d.getMonth() + 1) + " 月";

const dateInRange = (value: string | undefined, start: string, end: string) =>
  !!value && value >= start && value <= end;

export function periodRange(
  preset: PeriodPreset,
  now: Date,
  custom?: { start: string; end: string },
): PeriodRange {
  if (preset === "custom" && custom?.start && custom.end && custom.start <= custom.end) {
    const days =
      Math.round(
        (new Date(custom.end).getTime() - new Date(custom.start).getTime()) / 86400000,
      ) + 1;
    const prevEnd = day(addDays(new Date(custom.start), -1));
    const prevStart = day(addDays(new Date(custom.start), -days));
    return {
      start: custom.start,
      end: custom.end,
      label: custom.start + " ~ " + custom.end,
      prevStart,
      prevEnd,
      prevLabel: prevStart + " ~ " + prevEnd,
    };
  }
  if (preset === "lastMonth") {
    const start = monthStart(now, 1);
    const end = monthEnd(now, 1);
    return {
      start: day(start),
      end: day(end),
      label: monthLabel(start),
      prevStart: day(monthStart(now, 2)),
      prevEnd: day(monthEnd(now, 2)),
      prevLabel: monthLabel(monthStart(now, 2)),
    };
  }
  if (preset === "last30") {
    const end = now;
    const start = addDays(end, -29);
    return {
      start: day(start),
      end: day(end),
      label: "近 30 天",
      prevStart: day(addDays(start, -30)),
      prevEnd: day(addDays(start, -1)),
      prevLabel: "上一个 30 天",
    };
  }
  const start = monthStart(now);
  const end = monthEnd(now);
  return {
    start: day(start),
    end: day(end),
    label: monthLabel(start),
    prevStart: day(monthStart(now, 1)),
    prevEnd: day(monthEnd(now, 1)),
    prevLabel: monthLabel(monthStart(now, 1)),
  };
}

function paidCentsOf(order: Order, entries: Entry[]) {
  const linked = entries
    .filter((e) => e.orderId === order.id && e.type === "income")
    .reduce((sum, e) => sum + e.amountCents, 0);
  return Math.max(linked, order.paidCents ?? 0);
}

export function periodMetrics(
  data: Pick<Business, "customers" | "orders" | "entries">,
  start: string,
  end: string,
): PeriodMetrics {
  const entries = data.entries.filter((e) => dateInRange(e.date, start, end));
  const orders = data.orders.filter((o) =>
    dateInRange(o.createdAt?.slice(0, 10) ?? o.deliveryDate, start, end),
  );
  const orderById = new Map(data.orders.map((o) => [o.id, o]));
  const customerName = (id?: string) =>
    data.customers.find((c) => c.id === id)?.name ?? "未关联客户";

  const sumBy = (rows: Entry[]) => rows.reduce((s, e) => s + e.amountCents, 0);
  const income = sumBy(entries.filter((e) => e.type === "income"));
  const expense = sumBy(entries.filter((e) => e.type === "expense"));
  const topCategories = (type: string) => {
    const map = new Map<string, CategoryFact>();
    for (const e of entries.filter((x) => x.type === type)) {
      const row = map.get(e.category) ?? { category: e.category, amountCents: 0, count: 0 };
      row.amountCents += e.amountCents;
      row.count += 1;
      map.set(e.category, row);
    }
    return [...map.values()].sort((a, b) => b.amountCents - a.amountCents).slice(0, 3);
  };

  const liveOrders = orders.filter((o) => o.status !== "cancelled");
  const collected = entries
    .filter((e) => e.type === "income" && e.orderId && orderById.has(e.orderId))
    .reduce((s, e) => s + e.amountCents, 0);
  const receivableOf = (o: Order) =>
    Math.max(0, o.amountCents - paidCentsOf(o, data.entries));
  const receivableRows = liveOrders
    .map((o) => ({
      productId: o.product,
      customerName: customerName(o.customerId),
      amountCents: o.amountCents,
      paidCents: paidCentsOf(o, data.entries),
      receivable: receivableOf(o),
      status: o.status,
    }))
    .filter((r) => r.receivable > 0)
    .sort((a, b) => b.receivable - a.receivable);

  const pipelineMap = new Map<string, PipelineFact>();
  for (const o of liveOrders) {
    const row = pipelineMap.get(o.status) ?? { status: o.status, count: 0, amountCents: 0 };
    row.count += 1;
    row.amountCents += o.amountCents;
    pipelineMap.set(o.status, row);
  }

  const activeIds = new Set<string>();
  for (const o of liveOrders) if (o.customerId) activeIds.add(o.customerId);
  for (const e of entries)
    if (e.orderId) {
      const customer = orderById.get(e.orderId)?.customerId;
      if (customer) activeIds.add(customer);
    }

  const orderAmount = liveOrders.reduce((s, o) => s + o.amountCents, 0);
  return {
    income,
    expense,
    net: income - expense,
    incomeCount: entries.filter((e) => e.type === "income").length,
    expenseCount: entries.filter((e) => e.type === "expense").length,
    ordersCreated: liveOrders.length,
    orderAmount,
    ordersCompleted: liveOrders.filter((o) => o.status === "completed").length,
    orderReceivable: receivableRows.reduce((s, r) => s + r.receivable, 0),
    collected,
    activeCustomers: activeIds.size,
    newCustomers: data.customers.filter((c) =>
      dateInRange(c.createdAt?.slice(0, 10), start, end),
    ).length,
    avgOrderAmount: liveOrders.length ? Math.round(orderAmount / liveOrders.length) : 0,
    expenseTop: topCategories("expense"),
    incomeTop: topCategories("income"),
    pipeline: [...pipelineMap.values()].sort((a, b) => b.amountCents - a.amountCents),
    receivableTop: receivableRows.slice(0, 3).map(({ receivable, ...r }) => ({
      ...r,
      amountCents: receivable,
    })),
  };
}

/** 大于为好（up）还是小于为好（down），决定环比变化的好坏着色。 */
export const metricDirection: Record<
  keyof Pick<
    PeriodMetrics,
    "income" | "expense" | "net" | "ordersCreated" | "orderReceivable" | "activeCustomers"
  >,
  "up" | "down"
> = {
  income: "up",
  expense: "down",
  net: "up",
  ordersCreated: "up",
  orderReceivable: "down",
  activeCustomers: "up",
};

export function delta(current: number, previous: number): MetricDelta {
  const abs = current - previous;
  if (!previous) return { abs, pct: current ? null : 0 };
  return { abs, pct: (abs / previous) * 100 };
}

export function metricDelta(name: keyof typeof metricDirection, cur: PeriodMetrics, prev: PeriodMetrics) {
  return delta(cur[name], prev[name]);
}

export type RetroNote = { id: string; text: string };
export type RetroAction = {
  id: string;
  text: string;
  due?: string;
  done?: boolean;
  issueId?: string;
  identifier?: string;
};
export type RetroState = {
  keep: RetroNote[];
  problem: RetroNote[];
  tryList: RetroNote[];
  actions: RetroAction[];
};
export const emptyRetroState = (): RetroState => ({
  keep: [],
  problem: [],
  tryList: [],
  actions: [],
});

const statusLabels: Record<string, string> = {
  pending: "待确认",
  confirmed: "已确认",
  delivering: "交付中",
  completed: "已完成",
  cancelled: "已取消",
};
export const pipelineLabel = (status: string) => statusLabels[status] ?? status;

const pctText = (value: number | null) =>
  value === null ? "—" : (value > 0 ? "+" : "") + value.toFixed(0) + "%";
const signedMoney = (cents: number) =>
  (cents > 0 ? "+" : cents < 0 ? "−" : "") + moneyAbs(cents);
const moneyAbs = (cents: number) =>
  new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" }).format(
    Math.abs(cents) / 100,
  );

export function buildRetroReport(input: {
  range: PeriodRange;
  current: PeriodMetrics;
  previous: PeriodMetrics;
  state: RetroState;
  generatedAt?: string;
}): string {
  const { range, current: c, previous: p, state } = input;
  const rows: [string, string, string, string][] = [
    ["收入", moneyAbs(c.income), moneyAbs(p.income), pctText(delta(c.income, p.income).pct)],
    ["支出", moneyAbs(c.expense), moneyAbs(p.expense), pctText(delta(c.expense, p.expense).pct)],
    ["净现金流", signedMoney(c.net), signedMoney(p.net), pctText(delta(c.net, p.net).pct)],
    ["新增订单", c.ordersCreated + " 笔", p.ordersCreated + " 笔", pctText(delta(c.ordersCreated, p.ordersCreated).pct)],
    ["订单金额", moneyAbs(c.orderAmount), moneyAbs(p.orderAmount), pctText(delta(c.orderAmount, p.orderAmount).pct)],
    ["期内应收余额", moneyAbs(c.orderReceivable), moneyAbs(p.orderReceivable), pctText(delta(c.orderReceivable, p.orderReceivable).pct)],
    ["订单回款", moneyAbs(c.collected), moneyAbs(p.collected), pctText(delta(c.collected, p.collected).pct)],
    ["活跃客户", c.activeCustomers + " 家", p.activeCustomers + " 家", pctText(delta(c.activeCustomers, p.activeCustomers).pct)],
    ["新增客户", c.newCustomers + " 家", p.newCustomers + " 家", pctText(delta(c.newCustomers, p.newCustomers).pct)],
  ];
  const lines: string[] = [
    "# 经营复盘 · " + range.label,
    "",
    "- 复盘周期：" + range.start + " ~ " + range.end + "，对比期 " + range.prevLabel,
    "- 生成时间：" + (input.generatedAt ?? new Date().toISOString().slice(0, 16).replace("T", " ")),
    "",
    "## 本期指标（对比 " + range.prevLabel + "）",
    "",
    "| 指标 | 本期 | 上期 | 变化 |",
    "| --- | --- | --- | --- |",
    ...rows.map((r) => "| " + r.join(" | ") + " |"),
    "",
    "## 经营事实",
    "",
  ];
  if (c.expenseTop.length)
    lines.push(
      "### 支出分类 Top",
      "",
      ...c.expenseTop.map(
        (x) => "- " + x.category + "：" + moneyAbs(x.amountCents) + "（" + x.count + " 笔）",
      ),
      "",
    );
  if (c.incomeTop.length)
    lines.push(
      "### 收入分类 Top",
      "",
      ...c.incomeTop.map(
        (x) => "- " + x.category + "：" + moneyAbs(x.amountCents) + "（" + x.count + " 笔）",
      ),
      "",
    );
  if (c.pipeline.length)
    lines.push(
      "### 期内订单状态",
      "",
      ...c.pipeline.map(
        (x) => "- " + pipelineLabel(x.status) + "：" + x.count + " 笔 / " + moneyAbs(x.amountCents),
      ),
      "",
    );
  if (c.receivableTop.length)
    lines.push(
      "### 期内应收 Top",
      "",
      ...c.receivableTop.map(
        (x) =>
          "- " + x.productId + "（" + x.customerName + "）：应收 " + moneyAbs(x.amountCents),
      ),
      "",
    );
  if (!c.expenseTop.length && !c.incomeTop.length && !c.pipeline.length)
    lines.push("本期暂无收支与订单记录，先在财务收支中补录流水。", "");
  lines.push("## Keep · 做得好，继续保持", "");
  lines.push(...(state.keep.length ? state.keep.map((x) => "- " + x.text) : ["- （未填写）"]));
  lines.push("", "## Problem · 问题与原因", "");
  lines.push(
    ...(state.problem.length ? state.problem.map((x) => "- " + x.text) : ["- （未填写）"]),
  );
  lines.push("", "## Try · 下轮尝试", "");
  lines.push(
    ...(state.tryList.length ? state.tryList.map((x) => "- " + x.text) : ["- （未填写）"]),
  );
  lines.push("", "## 行动项", "");
  lines.push(
    ...(state.actions.length
      ? state.actions.map((a) => {
          const due = a.due ? "（截止 " + a.due + "）" : "";
          const task = a.identifier ? "（任务 " + a.identifier + "）" : "";
          return "- [" + (a.done ? "x" : " ") + "] " + a.text + due + task;
        })
      : ["- （未填写）"]),
  );
  return lines.join("\n");
}

export function retroSummary(range: PeriodRange, c: PeriodMetrics, p: PeriodMetrics) {
  return (
    "复盘周期 " +
    range.start +
    " ~ " +
    range.end +
    "（对比 " +
    range.prevLabel +
    "）：收入 " +
    moneyAbs(c.income) +
    "（环比 " +
    pctText(delta(c.income, p.income).pct) +
    "），支出 " +
    moneyAbs(c.expense) +
    "，净现金流 " +
    signedMoney(c.net) +
    "，新增订单 " +
    c.ordersCreated +
    " 笔，期内应收余额 " +
    moneyAbs(c.orderReceivable) +
    "，活跃客户 " +
    c.activeCustomers +
    " 家。"
  );
}

const retroStoragePrefix = "opc-retro-v1:";
export const retroStorageKey = (companyId: string, start: string, end: string) =>
  retroStoragePrefix + companyId + ":" + start + ":" + end;
export function loadRetroState(companyId: string, start: string, end: string): RetroState {
  try {
    const raw = localStorage.getItem(retroStorageKey(companyId, start, end));
    if (!raw) return emptyRetroState();
    const parsed = JSON.parse(raw) as Partial<RetroState>;
    return { ...emptyRetroState(), ...parsed };
  } catch {
    return emptyRetroState();
  }
}
export function saveRetroState(companyId: string, start: string, end: string, state: RetroState) {
  try {
    localStorage.setItem(retroStorageKey(companyId, start, end), JSON.stringify(state));
  } catch {
    /* 存储不可用时仅在内存中保留 */
  }
}
/** 读取早于当前周期的历史行动项（Parabol 式：每次复盘先检视上期行动项）。 */
export function loadPastActions(companyId: string, start: string) {
  const past: { period: string; action: RetroAction; key: string }[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(retroStoragePrefix + companyId + ":")) continue;
      const [, , periodStart, periodEnd] = key.split(":");
      if (!periodStart || periodStart >= start) continue;
      const parsed = JSON.parse(localStorage.getItem(key) ?? "") as Partial<RetroState>;
      for (const action of parsed.actions ?? [])
        if (!action.done) past.push({ period: periodStart + " ~ " + periodEnd, action, key });
    }
  } catch {
    /* 忽略损坏的历史记录 */
  }
  return past;
}
