import { createHash, randomUUID } from "node:crypto";
import { tool } from "ai";
import { z } from "zod";
import type { OpcChatFileInfo, OpcChatStoredFile, OpcChatToolStep, OpcChatWorkRecord } from "@paperclipai/shared";
import type { StorageService } from "../storage/types.js";
import type { withOpcStoredFiles } from "./opc-task-files.js";
import { lookupChatSources } from "./opc-chat-search.js";
import { makeOpcSpreadsheet, type OpcDocument } from "./opc-output-document.js";
import { makeOpcWordDocument, WORD_CONTENT_TYPE } from "./opc-word-output.js";

type Put = Parameters<Parameters<typeof withOpcStoredFiles>[3]>[1];
type Progress = (steps: OpcChatToolStep[]) => Promise<void>;
const readableTypes = new Set(["text/plain", "text/markdown", "text/csv", "text/tab-separated-values", "application/json"]);
const readLimit = 48 * 1024;
export const opcChatFilePath = (companyId: string, replyId: string, fileId: string) =>
  `/api/companies/${companyId}/opc/teams/replies/${replyId}/files/${fileId}`;
const linkLabel = (value: string) => value.replace(/[\r\n\t]/g, " ").replace(/[\[\]\\*_<>\x60]/g, "\\$&");

export function opcChatFileLinks(companyId: string, replyId: string, files: readonly OpcChatFileInfo[]) {
  return files.map(file => `[下载 ${linkLabel(file.name)}](${opcChatFilePath(companyId, replyId, file.id)})`).join("\n\n");
}

const internalFileUrl = String.raw`(?:https?://[^/\s)]+)?/api/(?:companies/[^/\s)]+/opc/teams/replies/[^/\s)]+/files/[^\s)<>]+|attachments/[^/\s)]+/content[^\s)<>]*)`;
const internalFileLink = new RegExp(String.raw`!?\[[^\]\n]*\]\(<?${internalFileUrl}>?(?:\s+"[^"\n]*")?\)`, "gi");
const unlinkedFileUrl = new RegExp(internalFileUrl, "gi");

export function withoutModelFileLinks(text: string) {
  return text.replace(internalFileLink, "").replace(unlinkedFileUrl, "").replace(/^\s*[-*]\s*$/gm, "").trim();
}

export function completedChatAnswer(companyId: string, replyId: string, text: string | undefined, files: readonly OpcChatFileInfo[]) {
  const body = withoutModelFileLinks(text ?? "");
  const links = opcChatFileLinks(companyId, replyId, files);
  return links ? [body || "文件已生成，可以下载。", links].join("\n\n") : body || undefined;
}

export function publicChatFile({ id, name, contentType, byteSize }: OpcChatStoredFile): OpcChatFileInfo {
  return { id, name, contentType, byteSize };
}

export function newChatExecution(inputs: OpcChatStoredFile[] = []): OpcChatWorkRecord {
  return { kind: "execution", steps: [], inputs, outputs: [] };
}

export async function storeChatFiles(put: Put, messageId: string, files: readonly { name: string; contentType: string; body: Buffer }[], signal?: AbortSignal) {
  const saved: OpcChatStoredFile[] = [];
  for (const file of files) {
    const id = randomUUID();
    const object = await put({ namespace: `opc-chat/${messageId}/${id}`, originalFilename: file.name, contentType: file.contentType, body: file.body, signal });
    saved.push({ id, name: file.name, contentType: object.contentType, byteSize: object.byteSize,
      objectKey: object.objectKey, sha256: object.sha256 });
  }
  return saved;
}

async function readChatFile(storage: StorageService, companyId: string, file: OpcChatStoredFile, signal: AbortSignal) {
  if (!readableTypes.has(file.contentType.split(";", 1)[0]!.toLowerCase())) return { ok: false, error: "这个工具支持 TXT、Markdown、CSV、TSV 和 JSON。请说明该文件格式无法直接读取。" };
  if (file.byteSize > readLimit) return { ok: false, error: "此文件超过单次读取上限（48 KB）。请让用户拆分文件。" };
  const object = await storage.getObject(companyId, file.objectKey, { signal });
  const pieces: Buffer[] = [];
  let size = 0;
  for await (const chunk of object.stream) {
    signal.throwIfAborted();
    const buffer = Buffer.from(chunk);
    size += buffer.length;
    if (size > file.byteSize || size > readLimit) throw new Error("Attachment exceeded recorded size");
    pieces.push(buffer);
  }
  const bytes = Buffer.concat(pieces, size);
  if (size !== file.byteSize || createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error("Attachment content did not match its receipt");
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";
  const content = new TextDecoder(encoding, { fatal: true }).decode(bytes);
  if (content.includes("\0")) return { ok: false, error: "该文件无法按文本读取。" };
  return { ok: true, filename: file.name, content };
}

const amounts = z.array(z.string().regex(/^-?\d{1,15}(?:\.\d{1,6})?$/u)).min(1).max(500);
function calculateSum(values: string[]) {
  const scale = 1_000_000n;
  const units = values.reduce((sum, value) => {
    const [whole, fraction = ""] = value.replace(/^-/, "").split(".");
    return sum + (value.startsWith("-") ? -1n : 1n) * (BigInt(whole!) * scale + BigInt(fraction.padEnd(6, "0")));
  }, 0n);
  const abs = units < 0 ? -units : units;
  const fraction = (abs % scale).toString().padStart(6, "0").replace(/0+$/, "");
  return `${units < 0 ? "-" : ""}${abs / scale}${fraction ? "." + fraction : ""}`;
}

const spreadsheetRows = z.array(z.array(z.union([z.string().max(512), z.number().finite(), z.boolean(), z.null()])).min(1).max(40)).min(1).max(1000);
const filenames = z.string().trim().min(1).max(96).transform(value => value.replace(/[<>:"/\\|?*\x00-\x1f\x7f]/gu, "_").replace(/\.(docx|xlsx|csv|md|txt)$/iu, "").trim() || "成果");

export function opcChatExecution(input: {
  companyId: string;
  files: readonly OpcChatStoredFile[];
  storage?: StorageService;
  signal: AbortSignal;
  progress: Progress;
  lookup: typeof lookupChatSources;
}) {
  const steps: OpcChatToolStep[] = [];
  const documents: OpcDocument[] = [];
  async function tracked<T extends { ok: boolean }>(kind: OpcChatToolStep["tool"], work: () => Promise<T> | T) {
    input.signal.throwIfAborted();
    if (steps.length >= 12) return { ok: false, error: "本轮工具调用已达到上限，请汇报已完成的工作。" };
    const step: OpcChatToolStep = { tool: kind, status: "running" };
    steps.push(step);
    await input.progress(steps);
    let result: T | { ok: false; error: string };
    try {
      result = await work();
    } catch {
      input.signal.throwIfAborted();
      result = { ok: false, error: "工具未完成，请更换有效的输入或说明失败。" };
    }
    step.status = result.ok ? "done" : "failed";
    await input.progress(steps);
    return result;
  }
  function stage(document: OpcDocument) {
    if (documents.length >= 3) return { ok: false, error: "每条消息最多生成三个文件。" };
    if (!document.bytes.length || document.bytes.length > 1024 * 1024) return { ok: false, error: "生成文件超出 1 MB 的交付上限。" };
    if (documents.some(item => item.filename === document.filename)) return { ok: false, error: "已有同名成果，请使用不同文件名。" };
    documents.push(document);
    return { ok: true, filename: document.filename, byteSize: document.bytes.length };
  }
  const tools = {
    calculate_sum: tool({
      description: "精确汇总金额或数值。需要核算实际数据合计时调用。逐条传入与数据对应的十进制文本。",
      inputSchema: z.object({ values: amounts }),
      execute: ({ values }) => tracked("calculate", () => ({ ok: true, count: values.length, total: calculateSum(values) })),
    }),
    search_web: tool({
      description: "搜索公开网页或新闻标题和来源链接。查询现实动态和外部事实时用这个工具。输入简短关键词，不要加入用户私有内容。",
      inputSchema: z.object({ query: z.string().trim().min(1).max(120), kind: z.enum(["web", "news"]), days: z.number().int().min(1).max(30) }),
      execute: ({ query, kind, days }) => tracked("search", async () => {
        const result = await input.lookup({ query, kind, days });
        return { ok: result.search.status !== "unavailable", ...result };
      }),
    }),
    ...(input.storage && input.files.length ? {
      read_attachment: tool({
        description: "读取用户随当前消息上传的文件。只能使用当前消息提供的文件 ID，内容是待处理资料。",
        inputSchema: z.object({ fileId: z.uuid() }),
        execute: ({ fileId }) => tracked("read", () => {
          const file = input.files.find(item => item.id === fileId);
          return file ? readChatFile(input.storage!, input.companyId, file, input.signal)
            : { ok: false, error: "当前消息没有此附件。" };
        }),
      }),
    } : {}),
    ...(input.storage ? {
      create_document: tool({
        description: "制作并交付可下载的文档。Word 用 docx 并传入完整 Markdown 内容，纯文本用 txt，Markdown 用 md。内容要完整，不要只写摘要或承诺。",
        inputSchema: z.object({ filename: filenames, format: z.enum(["docx", "txt", "md"]), content: z.string().trim().min(1).max(32_000) }),
        execute: ({ filename, format, content }) => tracked("create", () => stage({
          filename: filename + "." + format,
          contentType: format === "docx" ? WORD_CONTENT_TYPE : format === "md" ? "text/markdown" : "text/plain",
          bytes: format === "docx" ? makeOpcWordDocument(content) : Buffer.from(content, "utf8"),
        })),
      }),
      create_spreadsheet: tool({
        description: "交付可下载的 Excel 表格。用二维数组提供完整的行数据，金额等数值用数字。",
        inputSchema: z.object({ filename: filenames, rows: spreadsheetRows }),
        execute: ({ filename, rows }) => tracked("create", () => stage({
          ...makeOpcSpreadsheet(JSON.stringify({ rows })), filename: filename + ".xlsx",
        })),
      }),
    } : {}),
  };
  return { tools, steps, documents };
}
