import { describe, expect, it } from "vitest";
import { parseAcpxStdoutLine } from "./ui.js";

describe("parseAcpxStdoutLine", () => {
  it("tags thought text deltas as summary thinking so activity UIs can show them", () => {
    const parsed = parseAcpxStdoutLine(
      JSON.stringify({
        type: "acpx.text_delta",
        text: "**正在评估现有搜索路径**",
        channel: "thought",
        tag: "agent_thought_chunk",
      }),
      "2026-12-03T09:00:00.000Z",
    );

    expect(parsed).toEqual([{
      kind: "thinking",
      ts: "2026-12-03T09:00:00.000Z",
      text: "**正在评估现有搜索路径**",
      delta: true,
      channel: "summary",
    }]);
  });

  it("does not tag output text deltas as thinking", () => {
    const parsed = parseAcpxStdoutLine(
      JSON.stringify({
        type: "acpx.text_delta",
        text: "你好",
        channel: "output",
        tag: "agent_message_chunk",
      }),
      "2026-12-03T09:00:01.000Z",
    );

    expect(parsed).toEqual([{
      kind: "assistant",
      ts: "2026-12-03T09:00:01.000Z",
      text: "你好",
      delta: true,
    }]);
  });

  it("treats the thinking channel alias as summary thinking too", () => {
    const parsed = parseAcpxStdoutLine(
      JSON.stringify({ type: "acpx.text_delta", text: "查一下", channel: "thinking" }),
      "2026-12-03T09:00:02.000Z",
    );

    expect(parsed[0]).toMatchObject({ kind: "thinking", channel: "summary", delta: true });
  });
});
