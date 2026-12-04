import { expect, it } from "vitest";
import type { Db } from "@paperclipai/db";
import type { StorageService } from "../../storage/types.js";
import { parseOpcInlineResult, prepareOpcFileHandoff } from "./opc-file-handoff.js";

it("prepares an inline Word result even when the task has no input files or local workspace", async () => {
  const binding = { companyId: "company", issueId: "issue", agentId: "agent", runId: "run" };
  const task = {
    origin: "opc_direct_task", executionRunId: binding.runId, workMode: "standard",
    title: "生成一个3000字的二手手机市场调研报告",
    description: "生成一个3000字的二手手机市场调研报告，以word的格式发我",
  };
  const filesQuery = {
    from: () => filesQuery, innerJoin: () => filesQuery, where: () => filesQuery,
    orderBy: () => filesQuery, limit: async () => [],
  };
  let selectCount = 0;
  const db = {
    select: () => ++selectCount === 1 ? { from: () => ({ where: async () => [task] }) } : filesQuery,
  } as unknown as Db;

  const handoff = await prepareOpcFileHandoff({
    ...binding, db, cwd: "read-only-workspace", startedAt: new Date(), signal: new AbortController().signal,
    storage: {} as StorageService, acceptsInlineText: true,
  });
  expect(handoff).toMatchObject({ clearSummaryAfterSubmit: true, count: 0 });
  expect(handoff?.inlineData).toBeUndefined();
  expect(handoff?.prompt).toContain("editable Word (.docx)");
  const marker = handoff?.prompt.match(/OPC_RESULT_[0-9a-f]{32}/)?.[0];
  expect(marker).toBeDefined();
  const body = "# 二手手机市场调研\n\n可核验的数据与分析。".repeat(8);
  expect(parseOpcInlineResult(`${marker}\n${body}\nEND_${marker}`, marker!)).toBe(body);
  expect(parseOpcInlineResult("资料不足", marker!)).toBeNull();
  await handoff?.cleanup();
});
