import { expect, it } from "vitest";
import { classifyDailyPlan } from "./opc-daily-policy.js";

it("distinguishes a deliverable and its skill from an open-ended task", () => {
  expect(classifyDailyPlan("核对订单回款并生成 CSV", "回款 800 元，支出 300 元，输出净额。")).toEqual({ skill: "analysis" });
  expect(classifyDailyPlan("中译英", "原文是：明天下午寄出样品。")).toEqual({ skill: "translation" });
  expect(classifyDailyPlan("整理", "")).toHaveProperty("manual");
  expect(classifyDailyPlan("重构整个系统", "")).toHaveProperty("manual");
});

it("leaves external actions and ambiguous multi-step work for a person", () => {
  expect(classifyDailyPlan("发送给客户", "把写好的文案直接发送给客户。")).toHaveProperty("manual");
  expect(classifyDailyPlan("撰写客户邮件草稿", "告诉客户我们周一下午有两个时段。")).toEqual({ skill: "writing" });
  expect(classifyDailyPlan("翻译原文并且校对文案", "逐个处理所有历史文档")).toHaveProperty("manual");
});
