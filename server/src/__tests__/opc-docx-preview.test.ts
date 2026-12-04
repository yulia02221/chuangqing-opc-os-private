import { describe, expect, it } from "vitest";
import { makeOpcWordDocument } from "../services/opc-word-output.js";
import { docxToHtml, isWordDocument } from "../services/opc-docx-preview.js";

describe("docx 预览转换", () => {
  it("把系统生成的 Word 文档转换为 HTML，保留标题与正文", () => {
    const docx = makeOpcWordDocument("# 今日新闻罗列\n\n美国商人土绅杯股神巴菲特（13:43）\n\n## 阅读建议\n正文第二段。");
    const html = docxToHtml(new Uint8Array(docx));
    expect(html).toBeTruthy();
    expect(html).toContain("<h1>");
    expect(html).toContain("今日新闻罗列");
    expect(html).toContain("<h2>阅读建议</h2>");
    expect(html).toContain("巴菲特");
  });

  it("普通段落不加标题标签", () => {
    const docx = makeOpcWordDocument("第一段正文。\n第二段正文。");
    const html = docxToHtml(new Uint8Array(docx))!;
    expect(html).toContain("<p>第一段正文。</p>");
    expect(html).not.toContain("<h1");
  });

  it("损坏或非 docx 输入返回 null 而不是抛错", () => {
    expect(docxToHtml(new Uint8Array([0x50, 0x4b, 0x00, 0x01]))).toBeNull();
    expect(docxToHtml(new Uint8Array("不是zip".split("").map(c => c.charCodeAt(0))))).toBeNull();
  });

  it("isWordDocument 识别 MIME 与扩展名", () => {
    expect(isWordDocument("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe(true);
    expect(isWordDocument("application/vnd.openxmlformats-officedocument.wordprocessingml.document;charset=utf-8")).toBe(true);
    expect(isWordDocument("application/octet-stream", "今日新闻罗列.docx")).toBe(true);
    expect(isWordDocument("text/plain", "notes.txt")).toBe(false);
  });
});
