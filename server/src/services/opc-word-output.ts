import { strToU8, zipSync } from "fflate";

export const WORD_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function requestsWordOutput(task: string) {
  if (/(?:以|用|按|作为)\s*(?:Word|\.?docx)\s*(?:的\s*)?(?:文档|文件|格式)(?=\s*(?:发|发给|给|保存|输出|提供|提交|交付|$|[，。；,.!?！？]))/iu.test(task)) return true;
  return /(?:生成|制作|创建|导出|输出|提交|交付|打包|转换|转|另存|保存|写入|做)[成一份个为到\s]{0,8}(?:可编辑的\s*)?(?:[`.]*docx\b|Word(?:\s*文档)?\b)|(?:deliver|export|package|convert|save|produce)[^\n,.;]{0,35}\b(?:as|to|into|a)\s+(?:an?\s+)?(?:editable\s+)?(?:word(?:\s+document)?|\.?docx)\b/iu.test(task);
}

export function escapeXml(value: string) {
  return Array.from(value).filter(character => {
    const code = character.codePointAt(0)!;
    return code === 9 || code === 10 || code === 13 || (code >= 32 && code < 0xd800)
      || (code >= 0xe000 && code <= 0xfffd) || code >= 0x10000;
  }).join("").replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[character]!);
}

function wordParagraphs(markdown: string) {
  let inCode = false;
  return markdown.split(/\r\n|\n|\r/u).map(line => {
    if (/^\s*```/.test(line)) { inCode = !inCode; return ""; }
    const heading = inCode ? null : /^\s{0,3}(#{1,6})\s+(.+)$/.exec(line);
    const text = (heading?.[2] ?? line).replace(/\t/g, "    ");
    const format = heading ? `<w:b/><w:sz w:val="${heading[1]!.length === 1 ? 34 : 28}"/>`
      : inCode ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="Microsoft YaHei"/>' : "";
    const style = heading ? `<w:pPr><w:keepNext/><w:spacing w:before="220" w:after="80"/><w:outlineLvl w:val="${heading[1]!.length - 1}"/></w:pPr>` : "";
    return `<w:p>${style}<w:r>${format ? `<w:rPr>${format}</w:rPr>` : ""}<w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  }).join("");
}

export function makeOpcWordDocument(markdown: string): Buffer {
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const document = `${declaration}<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${wordParagraphs(markdown)}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1260" w:right="1224" w:bottom="1260" w:left="1224" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return Buffer.from(zipSync({
    "[Content_Types].xml": strToU8(`${declaration}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    "_rels/.rels": strToU8(`${declaration}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    "word/document.xml": strToU8(document),
  }, { level: 5 }));
}
