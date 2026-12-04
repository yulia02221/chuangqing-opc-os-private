import { describe, expect, it } from "vitest";
import { parseCodexStdoutLine } from "@paperclipai/adapter-codex-local/ui";

describe("数字员工工具调用过程可解析", () => {
  it("把思考、命令调用、命令结果还原为时间线事件", () => {
    const ts = "2026-12-01T10:00:00.000Z";
    const thinking = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed", item: { type: "reasoning", text: "先检查工作区文件" },
    }), ts);
    const started = parseCodexStdoutLine(JSON.stringify({
      type: "item.started", item: { type: "command_execution", id: "c1", command: "npm run build" },
    }), ts);
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed", item: { type: "command_execution", id: "c1", command: "npm run build", status: "completed", exit_code: 0, aggregated_output: "build ok" },
    }), ts);
    const fileChange = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed", item: { type: "file_change", changes: [{ kind: "add", path: "dist/index.html" }] },
    }), ts);
    const entries = [...thinking, ...started, ...completed, ...fileChange];
    expect(entries.some(e => e.kind === "thinking")).toBe(true);
    expect(entries.some(e => e.kind === "tool_call" && e.name === "command_execution")).toBe(true);
    expect(entries.some(e => e.kind === "tool_result" && !e.isError)).toBe(true);
    expect(entries.some(e => e.kind === "system" && e.text.includes("dist/index.html"))).toBe(true);
  });
});
