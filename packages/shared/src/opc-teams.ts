import { z } from "zod";
import type { ApprovalStatus, ApprovalType } from "./constants.js";

export const OPC_TASK_FILE_COUNT = 5;

const coordinate = z.number().min(-1_000_000).max(1_000_000);
const point = z.object({ x: coordinate, y: coordinate }).strict();
const viewport = point.extend({ zoom: z.number().min(0.05).max(8) });
const member = z.object({
  agentId: z.uuid(), role: z.string().trim().max(200).default(""), position: point.default({ x: 0, y: 0 }),
}).strict();
const teamFields = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(2000).default(""),
  members: z.array(member).min(1).max(100).refine(
    (members) => new Set(members.map(({ agentId }) => agentId)).size === members.length, "成员不能重复",
  ),
  center: point.default({ x: 0, y: 0 }),
  viewport: viewport.default({ x: 0, y: 0, zoom: 1 }),
}).strict();
export const opcTeamCreateSchema = teamFields.extend({ requestId: z.uuid() });
export const opcTeamUpdateSchema = teamFields.extend({ expectedUpdatedAt: z.iso.datetime({ offset: true }) });
export const opcTeamMessageSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("text"), requestId: z.uuid(), body: z.string().trim().min(1).max(12000), recipientAgentId: z.uuid().optional(), replyToId: z.uuid().optional() }).strict(),
  z.object({ kind: z.literal("task"), requestId: z.uuid(), body: z.string().trim().max(12000), title: z.string().trim().min(1).max(200).optional(), assigneeAgentId: z.uuid() }).strict().refine((m) => Boolean(m.title || m.body), "请填写任务标题或内容"),
]);
export type OpcTeamMember = z.output<typeof member>;
export type OpcTeamWrite = z.input<typeof opcTeamCreateSchema>;
export type OpcTeamUpdate = z.input<typeof opcTeamUpdateSchema>;
export type OpcTeamMessageInput = z.input<typeof opcTeamMessageSchema>;
export type OpcTeam = z.output<typeof teamFields> & { id: string; companyId: string; createdAt: string; updatedAt: string };
export interface OpcTeamMessage {
  id: string; teamId: string; companyId: string; kind: "text" | "task" | "approval"; body: string;
  approval?: { type: ApprovalType; status: ApprovalStatus } | null;
  authorUserId: string | null; authorAgentId: string | null; authorName: string;
  createdAt: string; requestId: string | null; issueId: string | null; issueIdentifier: string | null;
  issueStatus: string | null; issueTitle: string | null; assigneeAgentId: string | null;
  recipientAgentId: string | null; replyToId: string | null;
  legacyTaskReply?: boolean;
  replies?: OpcChatReply[];
}
export interface OpcTeamMessagesPage { messages: OpcTeamMessage[]; hasMore: boolean }

const mentionStart = /(^|[^a-zA-Z0-9._%+@＠-])[@＠]/gu;
const mentionBoundary = /^(?:[\s,，。.!！？?；;、：:()（）「」]|请|麻烦|介绍|说一下|能否|帮我|你能)/u;
const allNames = ["所有人", "全体成员", "全员", "everyone", "all"];
export function opcChatMentions(body: string, roster: readonly { id: string; name: string }[], preferredId?: string | null) {
  const ids = new Set<string>();
  const spans: Array<{ start: number; end: number }> = [];
  let all = false;
  let unmatchedLeading = false;
  for (const marker of body.matchAll(mentionStart)) {
    const start = marker.index + marker[1].length;
    const rest = body.slice(start + 1);
    const matchesName = (name: string) => rest.slice(0, name.length).toLocaleLowerCase() === name.toLocaleLowerCase()
      && (rest.length === name.length || mentionBoundary.test(rest.slice(name.length)));
    const allName = allNames.find(matchesName);
    if (allName) {
      all = true;
      spans.push({ start, end: start + 1 + allName.length });
      continue;
    }
    const candidates = roster.filter(member => matchesName(member.name));
    const member = candidates.find(item => item.id === preferredId) ?? candidates.sort((a, b) => b.name.length - a.name.length)[0];
    if (member) {
      ids.add(member.id);
      spans.push({ start, end: start + 1 + member.name.length });
    } else if (start === 0) {
      unmatchedLeading = true;
    }
  }
  return { ids: [...ids], spans, all, unmatchedLeading };
}

export function isOpcCollectiveChat(body: string) {
  return /^(?:大家|各位|所有人|全体成员|全员|你们|请大家|请各位|请你们)(?:[\s，,：:]|都|好|能|可|先|一|分|各|介|说|觉|怎|有|对|帮)|^(?:请\s*)?(?:分别|各自|轮流|挨个)\s*(?:做|说|回答|介绍|讲)|^(?:请\s*)?(?:介绍(?:一下|下)?(?:你们(?:自己)?|自己)|做(?:一个|个|一下)?自我介绍)(?:[\s。！？!?]|$)/u.test(body.trim());
}

export const opcDirectMessageSchema = z.object({
  conversationId: z.uuid(), requestId: z.uuid(), body: z.string().trim().min(1).max(12000),
}).strict();
export type OpcDirectMessageInput = z.input<typeof opcDirectMessageSchema>;
export interface OpcChatSearchProgress {
  kind: "news" | "web";
  status: "searching" | "done" | "empty" | "unavailable";
  sources: string[];
  count: number;
}

export type OpcChatToolStep = {
  tool: "search" | "calculate" | "read" | "create";
  status: "running" | "done" | "failed";
};
export type OpcChatFileInfo = { id: string; name: string; contentType: string; byteSize: number };
export type OpcChatExecution = {
  kind: "execution";
  steps: OpcChatToolStep[];
  inputs: OpcChatFileInfo[];
  outputs: OpcChatFileInfo[];
};
// The existing JSON column also contains historical search receipts.
export type OpcChatStoredFile = OpcChatFileInfo & { objectKey: string; sha256: string };
export type OpcChatWorkRecord = Omit<OpcChatExecution, "inputs" | "outputs"> & {
  inputs: OpcChatStoredFile[];
  outputs: OpcChatStoredFile[];
};

export function opcChatFileRequest(body: string) {
  const text = body.trim();
  if (!text || /^(?:请|你)?\s*(?:别|不要|不用|无需|禁止)/u.test(text) || /联网|上网|网上|全网|网页搜索/u.test(text) ||
      /(?:生成|制作|撰写|起草|创建|新建|导出|另存|转换|改成|做成|写(?:一)?[个份]|做(?:一)?[个份])/u.test(text)) return null;
  const formats = [
    [/\b(?:word|docx?)\b|\.docx?/iu, "word"],
    [/\bpdf\b/iu, "pdf"],
    [/\b(?:excel|xlsx?)\b|电子表格/iu, "excel"],
    [/\b(?:pptx?|powerpoint)\b/iu, "slides"],
  ] as const;
  const format = formats.find(([pattern]) => pattern.test(text))?.[1] ?? null;
  const output = /成果|交付物/u.test(text);
  if (!(format || output || /附件|文件|文档|报告/u.test(text))) return null;
  const where = /在哪|在哪里|什么地方|怎么(?:看|找|下|取)|哪里(?:看|找|下|取)|怎么打开|有什么|有(?:哪些|没有)|有哪些|查看|查找|找(?:一下|下)|列出|看看/u.test(text);
  const send = /发(?:送)?\s*(?:给\s*)?我|给我(?:看|下载|链接)|^(?:请)?给我\s*(?:word|docx|pdf|excel|ppt|附件|成果)|(?:把|将).{0,80}(?:给|传给)我|下载链接/iu.test(text);
  if (!where && !send) return null;
  return {
    format,
    outputOnly: output && !/附件/u.test(text),
    taskIdentifier: text.match(/(?<![a-z0-9])([a-z0-9]{1,16}-\d{1,12})(?![a-z0-9])/iu)?.[1]?.toUpperCase() ?? null,
  };
}

const newsTopic = /新闻|资讯|快讯|热点|头条|时事|news\b/i;
const lookupRequest = /查|搜|找|看看|播报|汇总|整理|search|look up|show/i;
const onlineRequest = /联网|上网|网上|全网|网页搜索|web search|search (?:the )?(?:web|online)|look up online/i;
const currentNews = /最新|最近|今日|今天|昨日|昨天|这[两几]天|近期|这周|目前|有什么|有哪些|what(?:'s| is) new|latest|recent|today/i;

export function opcChatLookup(body: string): { kind: OpcChatSearchProgress["kind"]; query: string; days: number } | null {
  const text = body.trim().replace(/^\s*(?:[@＠][^\s，,：:]+[\s，,：:]+)+/u, "").slice(0, 500);
  if (/^(?:请)?(?:别|不要|不用|无需|禁止)/u.test(text)) return null;
  const news = newsTopic.test(text) && (lookupRequest.test(text) || currentNews.test(text) || /^(?:新闻|news|头条)[？?]?$/i.test(text));
  if (!news && !onlineRequest.test(text)) return null;
  const days = Math.min(30, Math.max(1, Number(text.match(/(?:近|过去|最近)\s*(\d{1,2})\s*天/)?.[1]) || (/今天|今日/.test(text) ? 1 : 7)));
  const query = text
    .replace(/^(?:(?:请问|请你|请|帮我|麻烦你?|给我|能不能|可以|想看)\s*)+/u, "")
    .replace(/^(?:(?:联网|上网|在网上|网上|全网|网页)\s*)?(?:搜索|搜集|搜寻|搜|查找|查阅|查|找|看看|看|汇总|整理)(?:一下|下)?\s*/u, "")
    .replace(/^(?:web search|search (?:the web|online)(?: for)?|look up online|look up)\s*/i, "")
    .replace(/\s*[？?。！!]+\s*$/u, "")
    .trim();
  if (!news) return query && query !== text && !onlineRequest.test(query) ? { kind: "web", query: query.slice(0, 160), days } : null;
  const topic = query.replace(/过去\s*\d+\s*天|最近\s*\d*\s*天?|近\s*\d+\s*天|最新|近期|今天|今日|这周|这几天|新闻|资讯|热点|头条|快讯|时事|latest|recent|today(?:'s)?|news\b/gi, "")
    .replace(/^(?:有什么|有哪些|有无|的)+|(?:有哪些|有什么|怎么样|的)+$/gu, "").trim();
  return { kind: "news", query: topic.slice(0, 64), days };
}

export interface OpcChatReply {
  id: string; messageId: string; agentId: string;
  status: "pending" | "running" | "answered" | "failed";
  failure: string | null; startedAt: string | null; finishedAt: string | null;
  search?: OpcChatSearchProgress;
  execution?: OpcChatExecution;
}
export const opcDirectTaskSchema = z.object({
  conversationId: z.uuid(), requestId: z.uuid(), title: z.string().trim().min(1).max(200), body: z.string().trim().max(12000),
}).strict();
export type OpcDirectTaskInput = z.input<typeof opcDirectTaskSchema>;
export interface OpcDirectTaskReceipt {
  issueId: string; issueIdentifier: string | null; issueTitle: string; issueStatus: string; assigneeAgentId: string | null; commentId: string;
}

