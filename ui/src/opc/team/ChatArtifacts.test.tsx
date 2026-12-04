// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { splitChatFileLinks, ChatMessageBody } from "./ChatArtifacts";

vi.mock("@/context/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));

let box: HTMLDivElement | null = null;
let root: Root | null = null;
function render(node: React.ReactNode) {
  box = document.createElement("div");
  document.body.append(box);
  root = createRoot(box);
  act(() => root!.render(node));
}
afterEach(() => {
  act(() => root?.unmount());
  box?.remove();
  box = null; root = null;
});

it("剥离服务端追加的下载链接并还原文件名", () => {
  const { body, files } = splitChatFileLinks(
    "Word 文档做好了：今日新闻罗列.docx，下载链接接在文件后面。\n\n[下载 今日新闻罗列.docx](/api/companies/c1/opc/teams/replies/r1/files/f-1)",
  );
  expect(body).not.toContain("下载 今日新闻罗列");
  expect(body).toContain("Word 文档做好了");
  expect(files).toHaveLength(1);
  expect(files[0]).toMatchObject({ name: "今日新闻罗列.docx", href: "/api/companies/c1/opc/teams/replies/r1/files/f-1" });
});

it("处理列表形态与附件接口的链接，并清理残留的列表符", () => {
  const { body, files } = splitChatFileLinks(
    "结果如下：\n\n- [下载 汇总.xlsx](/api/companies/c1/opc/teams/replies/r2/files/f-2)\n- [下载 说明.md](/api/attachments/f-3/content?download=1)\n\n完成。",
  );
  expect(files).toHaveLength(2);
  expect(files[0]).toMatchObject({ name: "汇总.xlsx" });
  expect(files[1]).toMatchObject({ name: "说明.md" });
  expect(body).not.toMatch(/^\s*-\s*$/m);
  expect(body).toContain("结果如下：");
  expect(body).toContain("完成。");
});

it("识别带主机名的绝对链接，同一链接去重", () => {
  const { files } = splitChatFileLinks(
    "[下载 a.txt](https://try.example.com/api/companies/c1/opc/teams/replies/r3/files/f-4)\n\n[下载 a.txt](https://try.example.com/api/companies/c1/opc/teams/replies/r3/files/f-4)",
  );
  expect(files).toHaveLength(1);
  expect(files[0]!.href).toContain("/api/companies/c1/opc/teams/replies/r3/files/f-4");
});

it("没有文件链接时正文原样保留", () => {
  const text = "普通回复，包含 [外部链接](https://example.com) 与正文。";
  const { body, files } = splitChatFileLinks(text);
  expect(files).toHaveLength(0);
  expect(body).toBe(text);
});

it("ChatMessageBody 渲染正文与产物卡片", () => {
  render(<ChatMessageBody
    body={"文档已完成。\n\n[下载 今日新闻罗列.docx](/api/companies/c1/opc/teams/replies/r1/files/f-1)"} />);
  expect(box!.textContent).toContain("文档已完成。");
  const card = box!.querySelector(".opc-artifact-card");
  expect(card?.textContent).toContain("今日新闻罗列.docx");
  expect(card?.textContent).toContain("预览");
  expect(card?.querySelector(".opc-artifact-dl")).toBeTruthy();
});
