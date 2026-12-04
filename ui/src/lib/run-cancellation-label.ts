export function runCancellationLabel(input: { grokWork?: boolean; isFailed: boolean; isPending: boolean }, locale?: "zh-CN"): string {
  if (locale === "zh-CN") {
    if (input.grokWork) return input.isPending ? "正在停止 Paperclip 任务…" : "停止 Paperclip 任务";
    if (input.isFailed) return input.isPending ? "正在停止…" : "停止执行";
    return input.isPending ? "正在取消…" : "取消执行";
  }
  if (input.grokWork) return input.isPending ? "Stopping Paperclip work…" : "Stop Paperclip work";
  if (input.isFailed) return input.isPending ? "Stopping…" : "Stop";
  return input.isPending ? "Cancelling…" : "Cancel";
}
