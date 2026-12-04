import { AlertTriangle } from "lucide-react";
export function EmailSafetyNotice() {
  return (
    <div
      role="note"
      className="space-y-3 rounded-lg border border-border bg-muted/30 p-4"
    >
      <div className="flex items-start gap-2">
        <AlertTriangle className="size-4 shrink-0 text-(--status-agent-paused)" />
        <div className="space-y-1">
          <p className="text-sm font-medium">
            任何人都可以发电子邮件给一个不受限制的收件箱
          </p>
          <p className="text-sm text-muted-foreground">
            来信邮件可以创建任务并触发员工工作。在 AgentMail 中设置一个允许列表，以限制谁可以联系这个收件箱。
          </p>
          <p className="text-xs text-muted-foreground">
            纸张剪贴不验证发送者的限制。 AgentMail 单独控制新信件和回复; 检查两个列表。
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <a
          href="https://console.agentmail.to"
          target="_blank"
          rel="noreferrer"
          className="underline underline-offset-4"
        >
          打开代理Mail QQ
        </a>
        <a
          href="https://docs.agentmail.to/knowledge-base/allowlists-blocklists"
          target="_blank"
          rel="noreferrer"
          className="text-muted-foreground underline underline-offset-4"
        >
          设置允许列表QQ
        </a>
      </div>
    </div>
  );
}
