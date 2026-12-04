import { strFromU8, unzipSync } from "fflate";
import { logger } from "../middleware/logger.js";

/** 转换结果缓存：同一文件（id + 大小）只转换一次。 */
const cache = new Map<string, string>();
const cacheLimit = 40;

/** 服务器生成的 Word 文档类型。 */
export const DOCX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function isWordDocument(contentType: string, filename?: string) {
  return contentType.split(";", 1)[0]!.trim().toLowerCase() === DOCX_CONTENT_TYPE
    || !!filename && filename.toLowerCase().endsWith(".docx");
}

function textOf(runXml: string) {
  let text = "";
  for (const piece of runXml.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:t\b[^>]*\/>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g)) {
    const token = piece[0];
    if (token.startsWith("<w:br")) text += "<br />";
    else if (token.startsWith("<w:tab")) text += "&emsp;";
    else text += piece[1] ?? "";
  }
  return text;
}

function formattingOn(rPr: string, tag: string) {
  return new RegExp(`<${tag}(?:\\s[^>]*)?/>`).test(rPr) && !new RegExp(`<${tag}[^>]*w:val="(?:0|false|none)"[^>]*/?>`).test(rPr);
}

function runHtml(runXml: string) {
  const rPr = /<w:rPr\b[^>]*>([\s\S]*?)<\/w:rPr>/.exec(runXml)?.[1] ?? "";
  const text = textOf(runXml);
  if (!text) return "";
  let html = text;
  if (formattingOn(rPr, "strike")) html = `<s>${html}</s>`;
  if (/<w:u\b(?![^>]*w:val="none")/.test(rPr)) html = `<u>${html}</u>`;
  if (formattingOn(rPr, "i")) html = `<em>${html}</em>`;
  if (formattingOn(rPr, "b") || formattingOn(rPr, "bCs")) html = `<strong>${html}</strong>`;
  return html;
}

function paragraphInfo(pXml: string) {
  const pPr = /<w:pPr\b[^>]*>([\s\S]*?)<\/w:pPr>/.exec(pXml)?.[1] ?? "";
  const text = [...pXml.matchAll(/<w:r\b[^>]*>([\s\S]*?)<\/w:r>|<w:r\b[^>]*\/>/g)]
    .map(piece => runHtml(piece[1] ?? piece[0])).join("");
  const style = /<w:pStyle\b[^>]*w:val="([^"]+)"/.exec(pPr)?.[1] ?? "";
  const outline = /<w:outlineLvl\b[^>]*w:val="(\d+)"/.exec(pPr)?.[1];
  const heading = /^Heading([1-6])$/i.exec(style)?.[1]
    ?? (/^[1-6]$/.test(style) ? style : outline !== undefined && outline !== "" ? String(Math.min(Number(outline) + 1, 6)) : null);
  const list = /<w:numPr\b/.test(pPr);
  const level = list ? Math.min(Number(/<w:ilvl\b[^>]*w:val="(\d+)"/.exec(pPr)?.[1] ?? 0), 5) : 0;
  return { text, heading: heading ? Number(heading) : null, list, level };
}

function cellHtml(tcXml: string) {
  return [...tcXml.matchAll(/<w:p\b[^>]*(?:\/>|>[\s\S]*?<\/w:p>)/g)]
    .map(piece => paragraphInfo(piece[0]).text.replace(/<br \/>\s*$/, ""))
    .filter(Boolean).join("<br />") || "&nbsp;";
}

function tableHtml(tblXml: string) {
  const rows = [...tblXml.matchAll(/<w:tr\b[^>]*(?:\/>|>[\s\S]*?<\/w:tr>)/g)].map(row =>
    `<tr>${[...row[0].matchAll(/<w:tc\b[^>]*(?:\/>|>[\s\S]*?<\/w:tc>)/g)]
      .map(cell => `<td>${cellHtml(cell[0])}</td>`).join("")}</tr>`);
  return rows.length ? `<table><tbody>${rows.join("")}</tbody></table>` : "";
}

function blockHtml(bodyXml: string) {
  const blocks: string[] = [];
  // 表格与非表格段落分段处理，避免表格内部的段落被误当成正文。
  const pieces = bodyXml.split(/(<w:tbl\b[\s\S]*?<\/w:tbl>)/g);
  for (const piece of pieces) {
    if (piece.startsWith("<w:tbl")) { blocks.push(tableHtml(piece)); continue; }
    let listOpen = false;
    for (const match of piece.matchAll(/<w:p\b[^>]*(?:\/>|>[\s\S]*?<\/w:p>)/g)) {
      const { text, heading, list, level } = paragraphInfo(match[0]);
      const plain = text.replace(/<[^>]+>/g, "").trim();
      if (list && !heading) {
        if (!listOpen) { blocks.push("<ul>"); listOpen = true; }
        blocks.push(`<li style="margin-left:${level}em">${text || "&nbsp;"}</li>`);
        continue;
      }
      if (listOpen) { blocks.push("</ul>"); listOpen = false; }
      if (heading && plain) blocks.push(`<h${heading}>${text}</h${heading}>`);
      else if (plain) blocks.push(`<p>${text}</p>`);
    }
    if (listOpen) blocks.push("</ul>");
  }
  return blocks.join("\n");
}

const pageStyle = `
  body { font-family: -apple-system, "Segoe UI", "Microsoft YaHei", sans-serif; color: #1f2328;
    max-width: 46em; margin: 2.5em auto; padding: 0 1.5em; line-height: 1.75; font-size: 15px; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.4; margin: 1.6em 0 0.6em; }
  h1 { font-size: 1.7em; } h2 { font-size: 1.4em; } h3 { font-size: 1.2em; }
  p { margin: 0.6em 0; }
  ul { margin: 0.6em 0; padding-left: 1.6em; }
  table { border-collapse: collapse; margin: 1em 0; width: 100%; }
  td, th { border: 1px solid #d0d7de; padding: 6px 10px; text-align: left; vertical-align: top; }
`;

/** 把 docx 字节转换为可内联预览的 HTML；无法解析时返回 null。 */
export function docxToHtml(bytes: Uint8Array): string | null {
  try {
    const files = unzipSync(bytes);
    const document = files["word/document.xml"];
    if (!document) return null;
    const body = /<w:body\b[^>]*>([\s\S]*?)<\/w:body>/.exec(strFromU8(document))?.[1];
    if (!body) return null;
    const content = blockHtml(body);
    if (!content.trim()) return null;
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>文档预览</title><style>${pageStyle}</style></head><body>${content}</body></html>`;
  } catch (error) {
    logger.warn({ err: error }, "docx preview conversion failed");
    return null;
  }
}

/** 带缓存的转换入口：转换失败返回 null，调用方回退为下载。 */
export function docxPreviewHtml(fileId: string, byteSize: number, bytes: Uint8Array): string | null {
  const key = `${fileId}:${byteSize}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const html = docxToHtml(bytes);
  if (html) {
    cache.set(key, html);
    if (cache.size > cacheLimit) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
  }
  return html;
}
