import { describe, expect, it } from "vitest";
import { parseCodexStdoutLine } from "./parse-stdout.js";

describe("parseCodexStdoutLine", () => {
  it("marks completed tool_use items as resolved tool results", () => {
    const started = parseCodexStdoutLine(JSON.stringify({
      type: "item.started",
      item: {
        id: "tool-1",
        type: "tool_use",
        name: "search",
        input: { query: "paperclip" },
      },
    }), "2026-04-08T12:00:00.000Z");

    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: {
        id: "tool-1",
        type: "tool_use",
        name: "search",
        status: "completed",
      },
    }), "2026-04-08T12:00:01.000Z");

    expect(started).toEqual([{
      kind: "tool_call",
      ts: "2026-04-08T12:00:00.000Z",
      name: "search",
      toolUseId: "tool-1",
      input: { query: "paperclip" },
    }]);
    expect(completed).toEqual([{
      kind: "tool_result",
      ts: "2026-04-08T12:00:01.000Z",
      toolUseId: "tool-1",
      content: "search completed",
      isError: false,
    }]);
  });

  it("keeps explicit tool_result payloads authoritative after tool_use completion", () => {
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: {
        id: "tool-2",
        type: "tool_result",
        tool_use_id: "tool-1",
        content: "final payload",
        status: "completed",
      },
    }), "2026-04-08T12:00:02.000Z");

    expect(completed).toEqual([{
      kind: "tool_result",
      ts: "2026-04-08T12:00:02.000Z",
      toolUseId: "tool-1",
      content: "final payload",
      isError: false,
    }]);
  });

  it("marks reasoning items as user-facing summary thinking", () => {
    const reasoning = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: {
        id: "rs-1",
        type: "reasoning",
        text: "**正在评估现有搜索路径**",
      },
    }), "2026-12-03T09:00:00.000Z");

    expect(reasoning).toEqual([{
      kind: "thinking",
      ts: "2026-12-03T09:00:00.000Z",
      text: "**正在评估现有搜索路径**",
      delta: true,
      channel: "summary",
    }]);
  });

  it("keeps empty reasoning as a lifecycle system entry", () => {
    const started = parseCodexStdoutLine(JSON.stringify({
      type: "item.started",
      item: { id: "rs-2", type: "reasoning" },
    }), "2026-12-03T09:00:01.000Z");

    expect(started).toEqual([{
      kind: "system",
      ts: "2026-12-03T09:00:01.000Z",
      text: "reasoning started",
    }]);
  });

  it("marks failed completed tool_use items as error results", () => {
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: {
        id: "tool-3",
        type: "tool_use",
        name: "write_file",
        status: "error",
        error: { message: "permission denied" },
      },
    }), "2026-04-08T12:00:03.000Z");

    expect(completed).toEqual([{
      kind: "tool_result",
      ts: "2026-04-08T12:00:03.000Z",
      toolUseId: "tool-3",
      content: "permission denied",
      isError: true,
    }]);
  });

  it("parses mcp_tool_call items into tool steps", () => {
    const started = parseCodexStdoutLine(JSON.stringify({
      type: "item.started",
      item: { id: "item_2", type: "mcp_tool_call", server: "paperclip-connections", tool: "connections_search", arguments: { query: "今日新闻" }, status: "in_progress" },
    }), "2026-04-08T12:00:00.000Z");
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: { id: "item_2", type: "mcp_tool_call", server: "paperclip-connections", tool: "connections_search", result: { results: [1, 2] }, status: "completed" },
    }), "2026-04-08T12:00:01.000Z");
    expect(started).toEqual([{
      kind: "tool_call",
      ts: "2026-04-08T12:00:00.000Z",
      name: "paperclip-connections.connections_search",
      toolUseId: "item_2",
      input: { server: "paperclip-connections", tool: "connections_search", arguments: { query: "今日新闻" } },
    }]);
    expect(completed).toEqual([{
      kind: "tool_result",
      ts: "2026-04-08T12:00:01.000Z",
      toolUseId: "item_2",
      content: JSON.stringify({ results: [1, 2] }, null, 2),
      isError: false,
    }]);
  });

  it("marks failed mcp_tool_call items as errors", () => {
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: { id: "item_7", type: "mcp_tool_call", server: "paperclip-projects", tool: "list_projects", error: { message: "MCP tool call requires approval" }, status: "failed" },
    }), "2026-04-08T12:00:02.000Z");
    expect(completed).toEqual([{
      kind: "tool_result",
      ts: "2026-04-08T12:00:02.000Z",
      toolUseId: "item_7",
      content: "MCP tool call requires approval",
      isError: true,
    }]);
  });

  it("parses web_search items into tool steps", () => {
    const started = parseCodexStdoutLine(JSON.stringify({
      type: "item.started",
      item: { id: "item_9", type: "web_search", query: "今日新闻" },
    }), "2026-04-08T12:00:03.000Z");
    const completed = parseCodexStdoutLine(JSON.stringify({
      type: "item.completed",
      item: { id: "item_9", type: "web_search", query: "今日新闻", result: "3 hits" },
    }), "2026-04-08T12:00:04.000Z");
    expect(started[0]?.kind).toBe("tool_call");
    expect(completed[0]?.kind).toBe("tool_result");
    expect((completed[0] as { content?: string }).content).toBe("3 hits");
  });
});
