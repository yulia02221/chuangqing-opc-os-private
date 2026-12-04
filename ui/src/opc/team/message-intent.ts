import { opcChatMentions } from "@paperclipai/shared";

type Member = { id: string; name: string };
type Intent = { kind: "text" | "task"; memberId: string; title: string; body: string } | { error: string };

const mentionStart = /(^|[^a-zA-Z0-9._%+@＠-])[@＠]/gu;
const explicitTask = /^(?:(?:请\s*)?(?:派发|分派|下发|安排|创建|新建)(?:一(?:个|项))?任务(?:\s*[:：,，]\s*|\s+|$)|任务\s*[:：]\s*)/u;
const requestPrefix = /^(?:(?:请你?|麻烦你?|帮我|给我|为我|需要你)\s*)+/u;
const executionRequest = /(?:生成|制作|创建|导出|输出|交付|回传|上传|发我|给我|写(?:一|个|份|出))[^。！？！？\n]{0,60}(?:\b(?:csv|xlsx|docx|pptx|pdf|word|excel)\b|可下载|文件|附件|电子表格|工作簿)|\b(?:create|generate|export|deliver|produce)\b[^.?!\n]{0,60}\b(?:csv|xlsx|docx|pptx|pdf|file|spreadsheet)\b/iu;

export function activeTeamMention(value: string, caret: number) {
  const before = value.slice(0, caret);
  const marker = [...before.matchAll(mentionStart)].at(-1);
  if (!marker) return null;
  const start = marker.index + marker[1].length;
  const query = before.slice(start + 1);
  if (/[^\p{L}\p{N}_·-]/u.test(query) || query.length > 80) return null;
  return { start, end: caret, query };
}

export function teamMessageIntent(value: string, members: readonly Member[], group: boolean, preferredId: string | null, hasFiles = false): Intent {
  const original = value.trim();
  const mentions = group ? opcChatMentions(original, members, preferredId) : null;
  if (mentions?.unmatchedLeading) {
    return { error: "请选择一位可接收消息的群成员。" };
  }
  const memberId = mentions?.ids[0] ?? members[0]?.id;
  if (!memberId) return { error: "当前没有可接收消息的员工。" };

  let content = original;
  for (const { start, end } of [...(mentions?.spans ?? [])].reverse()) content = content.slice(0, start) + content.slice(end);
  content = content.trim();
  const body = content.replace(explicitTask, "").trim();
  const action = body.replace(requestPrefix, "");
  const isTask = explicitTask.test(content) || (!/[？?]\s*$/u.test(content) && executionRequest.test(action));
  if (hasFiles && !isTask) {
    if (mentions?.all || (mentions?.ids.length ?? 0) > 1) return { error: "请选择一位员工处理附件。" };
    return {
      kind: "text", memberId, title: "",
      body: content ? original : "请打开随附文件，简要说明内容。",
    };
  }
  if (body && isTask) {
    if (mentions?.all || (mentions?.ids.length ?? 0) > 1) return { error: "派发任务时，请指定一位负责员工。" };
    const title = action.split(/[\n，,。；;]/u, 1)[0].trim().slice(0, 200);
    if (title) return { kind: "task", memberId, title, body };
  }
  if (explicitTask.test(content)) return { error: "请输入要派发的任务内容。" };
  if (!content) return { error: "请输入要发送的内容。" };
  return { kind: "text", memberId, title: "", body: original };
}
