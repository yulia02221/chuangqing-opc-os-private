import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Shown above a composer while a send waits for the connection. The text stays
 * on this device and resends with its original request ID, so it cannot post
 * twice; the user can resend now or take the text back with Cancel.
 *
 * Without `onResendNow` (a send saved by an older version, with no stored
 * request to replay) it only says the outcome is unknown and offers Cancel.
 */
export function PendingSendNotice({
  noun = "message",
  resending,
  stalled,
  persisted = false,
  onResendNow,
  onCancel,
  className,
}: {
  /** What is being sent: "comment", "task", "update". */
  noun?: string;
  resending: boolean;
  stalled: boolean;
  persisted?: boolean;
  onResendNow?: () => void;
  onCancel: () => void;
  className?: string;
}) {
  const subject = ({ message: "消息", comment: "评论", task: "任务" } as Record<string, string>)[noun] ?? noun;
  const replayable = Boolean(onResendNow);
  const title = !replayable
    ? `暂时无法确认这条${subject}是否已发出。`
    : resending
      ? "正在发送…"
      : stalled
        ? `这条${subject}暂时未能发送。`
        : "连接恢复后将自动发送…";
  const detail = replayable
    ? persisted ? `这条${subject}已保存在此设备上。`
      : "浏览器无法保存草稿，请保持此页面打开，或在离开前复制正文。"
    : "消息可能已出现在对话中，请先核对再重发。取消后仍会保留正文。";
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="pending-send-notice"
      className={cn("space-y-2 rounded-md border border-border bg-muted p-3 text-sm", className)}
    >
      <p className="flex items-center gap-2 font-medium">
        {resending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
        {title}
      </p>
      <p className="text-muted-foreground">{detail}</p>
      <div className="flex items-center gap-2">
        {onResendNow ? (
          <Button type="button" size="sm" variant="outline" disabled={resending} onClick={onResendNow}>
            立即重发
          </Button>
        ) : null}
        <Button type="button" size="sm" variant="ghost" disabled={resending} onClick={onCancel}>
          取消
        </Button>
      </div>
    </div>
  );
}
