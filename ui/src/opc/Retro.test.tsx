// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RetroPage } from "./Retro";
import { issuesApi } from "@/api/issues";
import type { Business, Venture } from "./model";

const business: Business = {
  customers: [
    { id: "c1", name: "拾光摄影", contact: "", source: "", needs: "", product: "", status: "won", notes: "", createdAt: "2026-11-02T10:00:00Z" },
    { id: "c2", name: "回头客", contact: "", source: "", needs: "", product: "", status: "won", notes: "" },
  ],
  orders: [
    { id: "o1", customerId: "c1", product: "证件照套餐", quantity: 1, amountCents: 30000, status: "completed", createdAt: "2026-11-05T09:00:00Z" },
    { id: "o2", customerId: "c2", product: "婚纱跟拍", quantity: 1, amountCents: 80000, status: "delivering", createdAt: "2026-11-10T09:00:00Z" },
  ],
  entries: [
    { id: "e1", type: "income", amountCents: 30000, category: "服务收入", date: "2026-11-06", orderId: "o1" },
    { id: "e2", type: "expense", amountCents: 5000, category: "器材", date: "2026-11-07" },
  ],
  summary: {
    incomeCents: 80000,
    expenseCents: 5000,
    cashCents: 75000,
    confirmedOrderCents: 110000,
    receivableCents: 80000,
    confirmedOrders: 2,
    leads: 2,
  },
};

const venture: Venture = {
  initialized: true,
  projectId: "project-1",
  stages: [
    { key: "diagnosis", title: "创业诊断", goalId: "g", issueId: "i1", status: "done", acceptedAt: "2026-10-01" },
    { key: "validation", title: "市场验证", goalId: "g", issueId: "i2", status: "done", acceptedAt: "2026-10-05" },
    { key: "planning", title: "商业策划", goalId: "g", issueId: "i3", status: "done", acceptedAt: "2026-10-10" },
    { key: "product", title: "产品开发", goalId: "g", issueId: "i4", status: "done", acceptedAt: "2026-10-15" },
    { key: "growth", title: "营销获客", goalId: "g", issueId: "i5", status: "done", acceptedAt: "2026-10-20" },
    { key: "operations", title: "订单经营", goalId: "g", issueId: "i6", status: "done", acceptedAt: "2026-10-25" },
    { key: "retrospective", title: "复盘增长", goalId: "g", issueId: "stage-7", status: "todo" },
  ],
  tasks: [{ id: "t1", identifier: "CMP-7", title: "复盘并提出下轮行动", status: "todo" }],
};

const nativeValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("经营复盘页", () => {
  let host: HTMLDivElement, root: Root, client: QueryClient;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient();
    localStorage.clear();
  });
  afterEach(() => {
    flushSync(() => root.unmount());
    host.remove();
    client.clear();
    vi.restoreAllMocks();
  });
  const render = () => {
    flushSync(() =>
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <RetroPage
              id="company-1"
              venture={venture}
              business={business}
              reload={async () => undefined}
              native={(p) => "/CMP" + p}
              notify={() => undefined}
            />
          </QueryClientProvider>
        </MemoryRouter>,
      ),
    );
    // 示例数据都在 2026 年 11 月，切到「上月」后再断言
    flushSync(() =>
      [...host.querySelectorAll("button")]
        .find((b) => b.textContent === "上月")!
        .click(),
    );
  };

  it("自动汇总本期指标并显示环比与经营事实", () => {
    render();
    expect(host.textContent).toContain("复盘周期");
    expect(host.textContent).toContain("¥300.00");
    expect(host.textContent).toContain("期内应收余额");
    expect(host.textContent).toContain("婚纱跟拍");
    expect(host.textContent).toContain("交付中");
  });

  it("添加 Keep 记录与行动项后写入本机并出现在报告中", () => {
    render();
    const addButtons = [...host.querySelectorAll("button")].filter((b) =>
      b.textContent?.includes("添加"),
    );
    const noteArea = [...host.querySelectorAll("textarea")].find((x) =>
      x.placeholder?.includes("继续保持"),
    )!;
    flushSync(() => nativeValue(noteArea, "证件照转化稳定"));
    flushSync(() => addButtons[0].click());
    expect(host.textContent).toContain("证件照转化稳定");
    const stored = localStorage.getItem(
      Object.keys(localStorage).find((k) => k.startsWith("opc-retro-v1:company-1:") && !k.endsWith("~")) ?? "",
    );
    expect(stored).toContain("证件照转化稳定");

    const actionInput = [...host.querySelectorAll("input")].find((x) =>
      (x as HTMLInputElement).placeholder?.includes("次年卡"),
    ) as HTMLInputElement;
    flushSync(() => nativeValue(actionInput, "推出次年卡"));
    const submit = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("添加行动项"),
    )!;
    flushSync(() => submit.click());
    expect(host.textContent).toContain("推出次年卡");
    expect(host.textContent!.replace(/\n/g, " ")).toContain("Keep · 做得好");
  });

  it("行动项可一键转为公司任务并回写任务编号", async () => {
    const create = vi
      .spyOn(issuesApi, "create")
      .mockResolvedValue({ id: "issue-9", identifier: "CMP-12" } as never);
    render();
    const actionInput = [...host.querySelectorAll("input")].find((x) =>
      (x as HTMLInputElement).placeholder?.includes("次年卡"),
    ) as HTMLInputElement;
    flushSync(() => nativeValue(actionInput, "回收婚纱订单尾款"));
    const submit = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("添加行动项"),
    )!;
    flushSync(() => submit.click());
    const convert = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("转为任务"),
    )!;
    flushSync(() => convert.click());
    await new Promise((r) => setTimeout(r, 20));
    flushSync(() => undefined);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]![0]).toBe("company-1");
    expect(create.mock.calls[0]![1]).toMatchObject({
      title: "回收婚纱订单尾款",
      projectId: "project-1",
      priority: "medium",
    });
    expect(host.textContent).toContain("任务 CMP-12");
  });

  it("报告预览包含指标表，且复盘阶段任务存在时允许保存文档", () => {
    const doc = vi
      .spyOn(issuesApi, "getDocument")
      .mockRejectedValue(Object.assign(new Error("nf"), { status: 404 }));
    const upsert = vi
      .spyOn(issuesApi, "upsertDocument")
      .mockResolvedValue({ id: "doc-1" } as never);
    render();
    expect(host.textContent).toContain("| 收入 | ¥300.00 | ¥0.00 |");
    const save = [...host.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("保存到复盘任务"),
    ) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    flushSync(() => save.click());
    // 保存为异步，仅确认入口已打通
    expect(doc).toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});
