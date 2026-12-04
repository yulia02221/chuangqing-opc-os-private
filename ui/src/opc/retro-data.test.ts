import { describe, expect, it } from "vitest";
import {
  buildRetroReport,
  delta,
  emptyRetroState,
  metricDelta,
  periodMetrics,
  periodRange,
  pipelineLabel,
} from "./retro-data";

const baseBusiness = {
  customers: [
    { id: "c1", name: "拾光摄影", createdAt: "2026-11-02T10:00:00Z" },
    { id: "c2", name: "老客户", createdAt: "2026-09-20T10:00:00Z" },
  ],
  orders: [
    {
      id: "o1",
      customerId: "c1",
      product: "证件照套餐",
      amountCents: 30000,
      status: "completed",
      createdAt: "2026-11-05T09:00:00Z",
    },
    {
      id: "o2",
      customerId: "c2",
      product: "婚纱跟拍",
      amountCents: 80000,
      status: "delivering",
      createdAt: "2026-11-10T09:00:00Z",
    },
    {
      id: "o3",
      customerId: "c1",
      product: "旧单",
      amountCents: 50000,
      status: "completed",
      createdAt: "2026-10-08T09:00:00Z",
    },
  ],
  entries: [
    { id: "e1", type: "income", amountCents: 30000, category: "服务收入", date: "2026-11-06", orderId: "o1" },
    { id: "e2", type: "expense", amountCents: 5000, category: "器材", date: "2026-11-07" },
    { id: "e3", type: "expense", amountCents: 2000, category: "推广", date: "2026-11-08" },
    { id: "e4", type: "expense", amountCents: 1000, category: "器材", date: "2026-10-09" },
    { id: "e5", type: "income", amountCents: 50000, category: "服务收入", date: "2026-10-10", orderId: "o3" },
  ],
} as unknown as Parameters<typeof periodMetrics>[0];

describe("经营复盘周期", () => {
  it("本月为月初到月末，上期为上一个自然月", () => {
    const range = periodRange("thisMonth", new Date(2026, 11, 1, 12));
    expect(range.start).toBe("2026-12-01");
    expect(range.end).toBe("2026-12-31");
    expect(range.prevStart).toBe("2026-11-01");
    expect(range.prevEnd).toBe("2026-11-30");
  });

  it("近 30 天的上期为紧邻的前 30 天", () => {
    const range = periodRange("last30", new Date(2026, 11, 1, 12));
    expect(range.start).toBe("2026-11-02");
    expect(range.end).toBe("2026-12-01");
    expect(range.prevStart).toBe("2026-10-03");
    expect(range.prevEnd).toBe("2026-11-01");
  });

  it("自定义周期自动生成等长对比期", () => {
    const range = periodRange("custom", new Date(), { start: "2026-11-01", end: "2026-11-15" });
    expect(range.prevStart).toBe("2026-10-17");
    expect(range.prevEnd).toBe("2026-10-31");
  });

  it("自定义周期起止无效时回退到本月", () => {
    const range = periodRange("custom", new Date(2026, 11, 1, 12), { start: "2026-11-15", end: "2026-11-01" });
    expect(range.start).toBe("2026-12-01");
  });
});

describe("经营复盘指标", () => {
  it("按期间聚合收支、订单、应收与客户", () => {
    const m = periodMetrics(baseBusiness, "2026-11-01", "2026-11-30");
    expect(m.income).toBe(30000);
    expect(m.expense).toBe(7000);
    expect(m.net).toBe(23000);
    expect(m.ordersCreated).toBe(2);
    expect(m.orderAmount).toBe(110000);
    expect(m.ordersCompleted).toBe(1);
    // o2 未收任何款，应收 80000
    expect(m.orderReceivable).toBe(80000);
    expect(m.collected).toBe(30000);
    expect(m.activeCustomers).toBe(2);
    expect(m.newCustomers).toBe(1);
    expect(m.avgOrderAmount).toBe(55000);
    expect(m.expenseTop[0]).toEqual({ category: "器材", amountCents: 5000, count: 1 });
    expect(m.pipeline.map((x) => x.status)).toEqual(["delivering", "completed"]);
  });

  it("应收 Top 只列出未结清订单并扣除已收款", () => {
    const m = periodMetrics(baseBusiness, "2026-11-01", "2026-11-30");
    expect(m.receivableTop).toHaveLength(1);
    expect(m.receivableTop[0]).toMatchObject({
      productId: "婚纱跟拍",
      customerName: "老客户",
      amountCents: 80000,
    });
  });

  it("订单缺 createdAt 时按交付日期归属期间", () => {
    const business = {
      ...baseBusiness,
      orders: [{ id: "o9", customerId: "c1", product: "写真的精修", amountCents: 2000, status: "confirmed", deliveryDate: "2026-11-20" }],
    } as unknown as Parameters<typeof periodMetrics>[0];
    expect(periodMetrics(business, "2026-11-01", "2026-11-30").ordersCreated).toBe(1);
  });
});

describe("环比与报告", () => {
  it("上期为零时百分比记为空而不是除零", () => {
    expect(delta(5000, 0)).toEqual({ abs: 5000, pct: null });
    expect(delta(0, 0)).toEqual({ abs: 0, pct: 0 });
    expect(delta(5000, 10000).pct).toBe(-50);
  });

  it("支出按 down 方向解读好坏", () => {
    const cur = { ...emptyRetroState(), expense: 1000 } as never;
    const prev = { ...emptyRetroState(), expense: 2000 } as never;
    expect(metricDelta("expense", cur, prev).pct).toBe(-50);
  });

  it("报告包含指标表、KPT、行动项与任务编号", () => {
    const cur = periodMetrics(baseBusiness, "2026-11-01", "2026-11-30");
    const prev = periodMetrics(baseBusiness, "2026-10-01", "2026-10-31");
    const report = buildRetroReport({
      range: periodRange("lastMonth", new Date(2026, 11, 1, 12)),
      current: cur,
      previous: prev,
      state: {
        ...emptyRetroState(),
        keep: [{ id: "k1", text: "证件照转化稳定" }],
        problem: [{ id: "p1", text: "器材采购集中在月末" }],
        tryList: [{ id: "t1", text: "提前一个月询价" }],
        actions: [
          { id: "a1", text: "推出次年卡", due: "2026-12-15" },
          { id: "a2", text: "回收应收款", issueId: "issue-1", identifier: "CMP-9" },
        ],
      },
    });
    expect(report).toContain("# 经营复盘 · 2026 年 11 月");
    expect(report).toContain("| 期内应收余额 | ¥800.00 | ¥0.00 | — |");
    expect(report).toContain("### 支出分类 Top");
    expect(report).toContain("- 证件照转化稳定");
    expect(report).toContain("- [ ] 推出次年卡（截止 2026-12-15）");
    expect(report).toContain("- [ ] 回收应收款（任务 CMP-9）");
    expect(pipelineLabel("delivering")).toBe("交付中");
  });
});
