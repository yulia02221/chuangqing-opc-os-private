import { useId } from "react";
import { Button } from "@/components/ui/button";

export const PRIVACY_POLICY_URL = "https://paperclip.ing/privacy/";

export function AnalyticsConsentBanner({
  recordings,
  onAccept,
  onDecline,
}: {
  recordings: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const textId = useId();
  return (
    <section
      aria-label="使用情况分析偏好"
      aria-describedby={textId}
      className="fixed inset-x-4 bottom-(--sz-calc-14) z-40 mx-auto max-w-xl rounded-md border bg-popover text-popover-foreground shadow-lg md:bottom-4"
    >
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <p id={textId} className="flex-1 text-sm text-muted-foreground">
          {recordings
            ? "Paperclip 使用统计数据和会话回放来改进产品。回放会遮盖你输入的内容、消息、文档和已连接账户，但可能包含任务标题等页面名称。"
            : "Paperclip 使用统计数据来改进产品。"}
          <a
            href={PRIVACY_POLICY_URL}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline underline-offset-4 hover:opacity-90"
          >
            隐私政策
          </a>
        </p>
        <div className="flex shrink-0 gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onDecline}>
            拒绝
          </Button>
          <Button type="button" size="sm" onClick={onAccept}>
            同意
          </Button>
        </div>
      </div>
    </section>
  );
}
