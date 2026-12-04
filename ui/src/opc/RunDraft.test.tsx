// @vitest-environment jsdom
import { useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RunDraft } from "./RunDraft";
import { ventureApi, type CompletedRun } from "./model";

const linked: CompletedRun = {
  id: "run-a",
  issueId: "stage-task",
  agentId: "employee",
  finishedAt: "2026-11-28T15:00:00Z",
};
const unrelated: CompletedRun = {
  ...linked,
  id: "run-b",
  issueId: "other-task",
};
function View({ runs }: { runs: CompletedRun[] }) {
  const [busy, setBusy] = useState(false);
  return (
    <RunDraft
      companyId="founder-company"
      issueId="stage-task"
      native={(p) => "/CMP" + p}
      runs={runs}
      busy={busy}
      setBusy={setBusy}
    />
  );
}
describe("save a successful employee run as a stage draft", () => {
  let host: HTMLDivElement, root: Root, client: QueryClient;
  beforeEach(() => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient();
  });
  afterEach(() => {
    flushSync(() => root.unmount());
    host.remove();
    client.clear();
    vi.restoreAllMocks();
  });
  const render = (runs: CompletedRun[]) =>
    flushSync(() =>
      root.render(
        <MemoryRouter>
          <QueryClientProvider client={client}>
            <View runs={runs} />
          </QueryClientProvider>
        </MemoryRouter>,
      ),
    );
  it("offers no write action when all successful runs belong to other tasks", () => {
    const save = vi.spyOn(ventureApi, "saveRunDraft");
    render([unrelated]);
    expect(host.textContent).toContain("暂无与此阶段主任务关联的记录");
    expect(host.querySelector("button")).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });
  it("saves the explicitly selected source, shows a recoverable missing-file error, and never advances a stage", async () => {
    const save = vi
      .spyOn(ventureApi, "saveRunDraft")
      .mockRejectedValueOnce(new Error("运行工作区中找不到 result.md"))
      .mockResolvedValue({
        id: "doc-id",
        key: "draft-summary",
        title: "运行摘要草稿",
        latestRevisionNumber: 1,
      });
    const gate = vi.spyOn(ventureApi, "gate");
    render([unrelated, linked]);
    expect(host.querySelectorAll("select")[0].options).toHaveLength(1);
    expect(host.querySelector("a")?.getAttribute("href")).toBe(
      "/CMP/agents/employee/runs/run-a",
    );
    const button = host.querySelector("button")!;
    expect(save).not.toHaveBeenCalled();
    flushSync(() => button.click());
    await vi.waitFor(() =>
      expect(host.querySelector("[role=alert]")?.textContent).toBe(
        "运行工作区中找不到 result.md",
      ),
    );
    expect(save).toHaveBeenNthCalledWith(
      1,
      "founder-company",
      "stage-task",
      "run-a",
      "workspace_result",
    );
    const source = host.querySelectorAll("select")[1];
    source.value = "summary";
    flushSync(() =>
      source.dispatchEvent(new Event("change", { bubbles: true })),
    );
    flushSync(() => button.click());
    await vi.waitFor(() =>
      expect(host.querySelector("[role=status]")?.textContent).toContain(
        "运行摘要草稿",
      ),
    );
    expect(save).toHaveBeenNthCalledWith(
      2,
      "founder-company",
      "stage-task",
      "run-a",
      "summary",
    );
    expect(button.disabled).toBe(true);
    expect(gate).not.toHaveBeenCalled();
  });
});
