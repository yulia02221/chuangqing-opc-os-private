import { strFromU8, unzipSync } from "fflate";
import { JSDOM } from "jsdom";
import { expect, it } from "vitest";
import { makeOpcWordDocument, requestsWordOutput } from "./opc-word-output.js";

it("recognizes requested Word deliverables and leaves Word inputs as inputs", () => {
  expect(requestsWordOutput("这个文档是干什么的，把它翻译成中文并且打包成word文档")).toBe(true);
  expect(requestsWordOutput("Please deliver the full translation as an editable Word document")).toBe(true);
  expect(requestsWordOutput("生成一个3000字的二手手机市场调研报告，以word的格式发我")).toBe(true);
  expect(requestsWordOutput("读一下 Word 文档，然后告诉我它是干什么的")).toBe(false);
  expect(requestsWordOutput("用 Word 文档中的数据做摘要")).toBe(false);
});

it("creates an editable Word package that retains Unicode paragraphs and headings", () => {
  const files = unzipSync(makeOpcWordDocument("# 执行说明\n\n甲方 <乙方> & 丙方\n- 交付计划\n```\n# 原始示例\n```"));
  expect(Object.keys(files)).toEqual(["[Content_Types].xml", "_rels/.rels", "word/document.xml"]);
  const dom = new JSDOM(strFromU8(files["word/document.xml"]!), { contentType: "text/xml" });
  const document = dom.window.document;
  const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
  expect([...document.getElementsByTagNameNS(wordNamespace, "t")].map(node => node.textContent)).toEqual(["执行说明", "", "甲方 <乙方> & 丙方", "- 交付计划", "# 原始示例"]);
  expect(document.getElementsByTagNameNS(wordNamespace, "outlineLvl")).toHaveLength(1);
  dom.window.close();
});
