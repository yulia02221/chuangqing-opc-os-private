// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TranscriptEntry } from "@/adapters";
import type { RunForIssue } from "@/api/activity";

vi.mock("@/components/MarkdownBody", () => ({
  MarkdownBody: ({ children }: { children: string }) => <span>{children}</span>,
}));

import { ConversationActivity } from "./ConversationActivity";

function makeRun(overrides: Partial<RunForIssue> = {}): RunForIssue {
  return {
    runId: "run-1",
    status: "succeeded",
    agentId: "agent-1",
    adapterType: "paperclip_runner",
    startedAt: "2026-12-03T09:00:00.000Z",
    finishedAt: "2026-12-03T09:01:00.000Z",
    createdAt: "2026-12-03T09:00:00.000Z",
    invocationSource: "user",
    usageJson: null,
    resultJson: null,
    ...overrides,
  } as unknown as RunForIssue;
}

describe("ConversationActivity thinking summary", () => {
  let box: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    box = document.createElement("div");
    document.body.appendChild(box);
    root = createRoot(box);
  });

  afterEach(() => {
    act(() => root.unmount());
    box.remove();
  });

  const render = (entries: TranscriptEntry[], run = makeRun()) => {
    act(() => root.render(<ConversationActivity run={run} entries={entries} />));
    return box.textContent ?? "";
  };

  it("shows a thinking summary even when thinking has no channel tag (legacy runs)", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "**正在评估现有搜索路径**", delta: true },
      { kind: "thinking", ts: "2026-12-03T09:00:08.000Z", text: "**正在准备查找公开材料**", delta: true },
    ];
    const text = render(entries);
    expect(text).toContain("思考摘要");
    expect(text).toContain("正在评估现有搜索路径");
    expect(text).toContain("正在准备查找公开材料");
  });

  it("collects channel-tagged summary thinking as well", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "**Checking environment variables**", delta: true, channel: "summary" },
    ];
    const text = render(entries);
    expect(text).toContain("思考摘要");
    expect(text).toContain("Checking environment variables");
  });

  it("does not emit an empty summary for lifecycle-only thinking entries", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "", lifecycle: "started" },
      { kind: "thinking", ts: "2026-12-03T09:00:06.000Z", text: "", lifecycle: "completed" },
    ];
    const text = render(entries);
    expect(text).not.toContain("思考摘要");
    expect(text).not.toContain("正在评估");
  });

  it("never leaks detail-channel raw reasoning into the summary", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "RAW_DETAIL_THOUGHT", channel: "detail" },
    ];
    const text = render(entries);
    expect(text).not.toContain("思考摘要");
    expect(text).not.toContain("RAW_DETAIL_THOUGHT");
  });

  it("shows the latest reasoning headline in the title while running", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "**正在评估现有搜索路径**", delta: true },
      { kind: "thinking", ts: "2026-12-03T09:00:08.000Z", text: "**正在核对公开数据**", delta: true },
    ];
    const text = render(entries, makeRun({ status: "running", finishedAt: null }));
    expect(text).toContain("执行过程 · 正在核对公开数据");
  });

  it("uses the run status label when the run is not active", () => {
    const entries: TranscriptEntry[] = [
      { kind: "thinking", ts: "2026-12-03T09:00:05.000Z", text: "**正在评估现有搜索路径**", delta: true },
    ];
    const text = render(entries, makeRun({ status: "succeeded" }));
    expect(text).toContain("执行过程 · 本轮运行结束");
    expect(text).not.toContain("执行过程 · 正在评估");
  });
});
