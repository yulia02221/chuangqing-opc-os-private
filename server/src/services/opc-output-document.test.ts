import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { strFromU8, unzipSync } from "fflate";
import { expect, it, vi } from "vitest";
import { materializeIsolatedTaskDirectory } from "./isolated-task-directory.js";
import { makeOpcCsv, makeOpcSpreadsheet, readNamedOpcDocument, requestedOpcDocument } from "./opc-output-document.js";
import { readRunWorkspaceResult } from "./opc-run-draft.js";

it("recognizes new document requests without treating an attached document as the output", () => {
  expect(requestedOpcDocument("根据我整理的订单制作一份 Excel 表格")).toBe("xlsx");
  expect(requestedOpcDocument("交付产品需求的 PPTX")).toBe("pptx");
  expect(requestedOpcDocument("把这份报告导出 PDF")).toBe("pdf");
  expect(requestedOpcDocument("分析附件里的 PDF，并总结内容")).toBeNull();
  expect(requestedOpcDocument("读取流水并交付可下载的 CSV 文件")).toBe("csv");
  expect(requestedOpcDocument("读取附件 CSV，告诉我净回款")).toBeNull();
  expect(requestedOpcDocument("把之前的 CSV 转成 Excel")).toBe("xlsx");
  expect(requestedOpcDocument("把之前的 Excel 另存为 CSV")).toBe("csv");
  expect(requestedOpcDocument("Export my CSV as PDF")).toBe("pdf");
});

it("builds a CSV with the actual values and quotes untrusted cells", () => {
  const result = makeOpcCsv(JSON.stringify({ rows: [["回款", "支出", "结余"], [800, 300, 500], ["含,逗号", '带"引号', "=1+2"]] }));
  expect(result.filename).toBe("成果.csv");
  expect(result.contentType).toBe("text/csv");
  expect(result.bytes.toString("utf8").split("\r\n")).toEqual([
    '\uFEFF"回款","支出","结余"', '"800","300","500"', `"含,逗号","带""引号","'=1+2"`, "",
  ]);
  expect(() => makeOpcCsv("已完成")).toThrow();
});

it("creates an editable Excel package with numeric cells and literal text", () => {
  const output = makeOpcSpreadsheet(JSON.stringify({ rows: [["渠道", "金额", "备注"], ["门店", 125.5, "=1+1"], ["网上", null, true]] }));
  const files = unzipSync(output.bytes);
  expect(files["xl/workbook.xml"]).toBeDefined();
  const worksheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
  expect(worksheet).toContain('<c r="B2"><v>125.5</v></c>');
  expect(worksheet).toContain('<c r="C3" t="b"><v>1</v></c>');
  expect(worksheet).toContain("=1+1");
  expect(worksheet).not.toContain("<f>");
  expect(() => makeOpcSpreadsheet('[["自由文本"]]')).toThrow();
});

it("locates a real named workbook while rejecting another task, a stale result and a fake file", async () => {
  const home = await mkdtemp(path.join(tmpdir(), "opc-openbot-documents-"));
  vi.stubEnv("PAPERCLIP_HOME", home);
  try {
    const cwd = await materializeIsolatedTaskDirectory({ companyId: "company", issueId: "orders" });
    const unrelated = await materializeIsolatedTaskDirectory({ companyId: "company", issueId: "another-task" });
    const turnedAt = new Date();
    const payload = makeOpcSpreadsheet(JSON.stringify({ rows: [["项目", "订单"], ["实收", 125]] }));
    const expectedPath = path.join(cwd, "11 月 实收订单.xlsx");
    const stalePath = path.join(cwd, "以前的报告.xlsx");
    const fakePath = path.join(cwd, "不是真的.xlsx");
    const siblingPath = path.join(unrelated, "他人结果.xlsx");
    await Promise.all([
      writeFile(expectedPath, payload.bytes),
      writeFile(stalePath, payload.bytes),
      writeFile(fakePath, "已完成"),
      writeFile(siblingPath, payload.bytes),
    ]);
    await utimes(stalePath, 0, 0);
    const turn = { companyId: "company", issueId: "orders", workspace: { cwd }, startedAt: turnedAt, finishedAt: new Date() };
    const wrap = (location: string) => "文件已经生成 `" + location + "`";
    await expect(readRunWorkspaceResult(turn)).rejects.toThrow();
    for (const pathToReject of [stalePath, fakePath, siblingPath]) {
      await expect(readNamedOpcDocument(turn, wrap(pathToReject), "xlsx")).resolves.toBeNull();
    }
    await expect(readNamedOpcDocument(turn, wrap(expectedPath), "xlsx")).resolves.toEqual({
      filename: "11 月 实收订单.xlsx", contentType: payload.contentType, bytes: payload.bytes,
    });
    await expect(readNamedOpcDocument(turn, wrap(expectedPath), "docx")).resolves.toBeNull();
  } finally {
    vi.unstubAllEnvs();
    await rm(home, { recursive: true, force: true });
  }
});
