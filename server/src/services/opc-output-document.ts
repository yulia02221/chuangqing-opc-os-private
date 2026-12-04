import path from "node:path";
import { strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";
import { isAllowedContentType, MAX_ATTACHMENT_BYTES } from "../attachment-types.js";
import { unprocessable } from "../errors.js";
import { answerFilePaths } from "../vendor/openbot/answer-file-paths.js";
import { readRunWorkspaceFile } from "./opc-run-draft.js";
import { escapeXml, requestsWordOutput, WORD_CONTENT_TYPE } from "./opc-word-output.js";

const documents = {
  docx: { type: WORD_CONTENT_TYPE, entry: "word/document.xml" },
  xlsx: { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", entry: "xl/workbook.xml" },
  pptx: { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", entry: "ppt/presentation.xml" },
  pdf: { type: "application/pdf", entry: null },
  csv: { type: "text/csv", entry: null },
} as const;

export type OpcDocumentFormat = keyof typeof documents;
export type OpcDocument = { filename: string; contentType: string; bytes: Buffer };

// Only the small, single-part data files produced by our Word/Excel writers
// can be represented this way. Richer Office files need the actual file tools.
export function readSimpleOpcOfficeSource(bytes: Buffer, format: "docx" | "xlsx", maxBytes: number) {
  const dataPart = format === "docx" ? "word/document.xml" : "xl/worksheets/sheet1.xml";
  const expected = new Set(["[Content_Types].xml", "_rels/.rels", dataPart,
    ...(format === "xlsx" ? ["xl/workbook.xml", "xl/_rels/workbook.xml.rels"] : [])]);
  let valid = true;
  try {
    const parts = unzipSync(bytes, { filter: entry => {
      if (!expected.delete(entry.name) || entry.originalSize > maxBytes) valid = false;
      return valid && entry.name === dataPart && entry.originalSize > 0;
    } });
    if (!valid || expected.size || !parts[dataPart]) return undefined;
    const data = new TextDecoder("utf-8", { fatal: true }).decode(parts[dataPart]);
    return Buffer.byteLength(data) <= maxBytes ? data : undefined;
  } catch { return undefined; }
}

export function requestedOpcDocument(request: string): OpcDocumentFormat | null {
  const converted = /(?:转[为成]|转换[为成]|改[为成]|另存为|导出为|\b(?:convert|export)\b[^\r\n。！？；，,]{0,50}?\b(?:to|as)\b)\s*(?:一份\s*)?(Word|docx|Excel|xlsx|pptx?|pdf|csv)\b/iu.exec(request);
  if (converted) {
    const name = converted[1]!.toLowerCase();
    if (name === "word") return "docx";
    if (name === "excel") return "xlsx";
    if (name === "ppt") return "pptx";
    return name as OpcDocumentFormat;
  }
  if (requestsWordOutput(request)) return "docx";
  const delivery = /(?:生成|制作|创建|导出|输出|提交|交付|打包|转换|保存|做|发我|给我)[^\n。！？；，,]{0,60}(?:excel|xlsx|pptx?|pdf|csv)\b|\b(?:excel|xlsx|pptx?|pdf|csv)\b[^\n。！？；，,]{0,14}(?:格式发我|格式交付|给我|发我)|\b(?:return|deliver|export|create|save|generate)\b[^.\r\n,]{0,60}\b(?:excel|xlsx|pptx?|pdf|csv)\b/iu;
  const match = delivery.exec(request);
  if (!match) return null;
  if (/\b(?:excel|xlsx)\b/i.test(match[0])) return "xlsx";
  if (/\bpptx?\b/i.test(match[0])) return "pptx";
  if (/\bcsv\b/i.test(match[0])) return "csv";
  return "pdf";
}

function matchesBinaryFormat(bytes: Buffer, format: OpcDocumentFormat) {
  const target = documents[format].entry;
  if (target === null) return bytes.subarray(0, 5).toString("ascii") === "%PDF-" && bytes.includes("%%EOF", Math.max(0, bytes.length - 1024));
  let mainPart = false;
  let contentTypes = false;
  let macro = false;
  try {
    unzipSync(bytes, { filter: (entry) => {
      mainPart ||= entry.name === target && entry.originalSize > 0;
      contentTypes ||= entry.name === "[Content_Types].xml" && entry.originalSize > 0;
      macro ||= /(?:^|\/)vbaProject\.bin$/i.test(entry.name);
      return false;
    } });
    return mainPart && contentTypes && !macro;
  } catch {
    return false;
  }
}

export async function readNamedOpcDocument(
  turn: Parameters<typeof readRunWorkspaceFile>[0], summary: string | null | undefined, format: OpcDocumentFormat,
): Promise<OpcDocument | null> {
  const candidates = answerFilePaths(summary ?? "").slice(0, 12);
  const contentType = documents[format].type;
  if (format === "csv" || !isAllowedContentType(contentType)) return null;
  for (const candidate of candidates) {
    if (path.extname(candidate).toLowerCase() !== "." + format) continue;
    const file = await readRunWorkspaceFile(turn, candidate, MAX_ATTACHMENT_BYTES).catch(() => null);
    if (file && matchesBinaryFormat(file.bytes, format)) {
      return { filename: file.filename, contentType, bytes: file.bytes };
    }
  }
  return null;
}

const cell = z.union([z.string().max(512), z.number().finite(), z.boolean(), z.null()]);
const row = z.array(cell).min(1).max(40);
const data = z.object({ rows: z.array(row).min(1).max(1000) }).strict();

function parseSpreadsheetRows(value: string) {
  let decoded: unknown;
  try {
    decoded = JSON.parse(value);
  } catch {
    throw unprocessable("员工未返回有效的表格数据。");
  }
  const parsed = data.safeParse(decoded);
  if (!parsed.success) throw unprocessable("员工未返回有效的表格数据。");
  return parsed.data.rows;
}

export function makeOpcCsv(value: string): OpcDocument {
  const contentType = documents.csv.type;
  if (!isAllowedContentType(contentType)) throw unprocessable("工作区当前不允许提交 CSV 文件。");
  const csv = parseSpreadsheetRows(value).map(cells => cells.map(cell => {
    const text = typeof cell === "string" && /^(?:[\t\r\n]|\s*[=+\-@])/u.test(cell) ? "'" + cell : String(cell ?? "");
    return '"' + text.replaceAll('"', '""') + '"';
  }).join(",")).join("\r\n");
  const bytes = Buffer.from("\uFEFF" + csv + "\r\n", "utf8");
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw unprocessable("CSV 成果文件过大。");
  return { filename: "成果.csv", contentType, bytes };
}

export function makeOpcSpreadsheet(value: string): OpcDocument {
  const type = documents.xlsx.type;
  if (!isAllowedContentType(type)) throw unprocessable("工作区当前不允许提交 Excel 文件。");
  const rows = parseSpreadsheetRows(value).map((cells, index) => {
    const content = cells.map((value, column) => {
      if (value === null) return "";
      const name = (column < 26 ? "" : "A") + String.fromCharCode(65 + column % 26) + (index + 1);
      const tag = '<c r="' + name + '"';
      if (typeof value === "number") return tag + "><v>" + value + "</v></c>";
      if (typeof value === "boolean") return tag + ' t="b"><v>' + Number(value) + "</v></c>";
      return tag + ' t="inlineStr"><is><t xml:space="preserve">' + escapeXml(value) + "</t></is></c>";
    }).join("");
    return '<row r="' + (index + 1) + '">' + content + "</row>";
  }).join("");
  const xmlns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rels = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const packageRels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const bytes = Buffer.from(zipSync({
    "[Content_Types].xml": strToU8('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'),
    "_rels/.rels": strToU8('<Relationships xmlns="' + packageRels + '"><Relationship Id="rId1" Type="' + rels + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'),
    "xl/workbook.xml": strToU8('<workbook xmlns="' + xmlns + '" xmlns:r="' + rels + '"><sheets><sheet name="成果" sheetId="1" r:id="rId1"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships xmlns="' + packageRels + '"><Relationship Id="rId1" Type="' + rels + '/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    "xl/worksheets/sheet1.xml": strToU8('<worksheet xmlns="' + xmlns + '"><sheetData>' + rows + "</sheetData></worksheet>"),
  }));
  return { filename: "成果.xlsx", contentType: type, bytes };
}
