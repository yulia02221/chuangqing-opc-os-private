import { useId, useState } from "react";
import {
  Download,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";

export interface SlackAvatarProps {
  agentName: string;
  appName: string;
  avatarUrl: string;
}

/** Manual fallback shared by Slack onboarding and its Settings page. */
export function SlackAvatarContent({
  agentName,
  appName,
  avatarUrl,
  compact = false,
}: SlackAvatarProps & { compact?: boolean }) {
  const id = useId();
  const filename = `${appName.replace(/[^a-zA-Z0-9_-]+/g, "-") || "agent"}-avatar.png`;
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState(false);
  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError(false);
    try {
      const response = await fetch(avatarUrl);
      if (
        !response.ok ||
        !response.headers.get("content-type")?.startsWith("image/png")
      )
        throw new Error("Avatar unavailable");
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch {
      setDownloadError(true);
    } finally {
      setDownloading(false);
    }
  };
  return (
    <div className="space-y-8">
      <section
        aria-labelledby={`${id}-download`}
        className="flex flex-col items-start gap-6 sm:flex-row sm:items-center"
      >
        <img
          src={avatarUrl}
          width={512}
          height={512}
          alt={`${agentName}’s Cliptoon avatar`}
          className="size-40 shrink-0 rounded-lg bg-muted object-contain"
        />
        <div className="space-y-3">
          <div className="space-y-1">
            <h2 id={`${id}-download`} className="text-sm font-semibold">
              {compact
                ? "下载员工头像"
                : "1. 下载员工头像"}
            </h2>
            <p className="text-xs text-muted-foreground">
              PNG · 512 × 512 · 适用于 Slack
            </p>
          </div>
          <Button variant="outline" asChild>
            <a
              href={avatarUrl}
              download={filename}
              aria-disabled={downloading}
              onClick={(event) => {
                event.preventDefault();
                void download();
              }}
            >
              {downloading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Download className="size-4" />
              )}
              下载头像
            </a>
          </Button>
          {downloadError && (
            <p role="alert" className="text-sm text-destructive">
              无法下载头像，请重试。
            </p>
          )}
        </div>
      </section>

      <details open={compact ? undefined : true} className="space-y-4">
        <summary
          className={
            compact
              ? "cursor-pointer text-sm underline underline-offset-4"
              : "hidden"
          }
        >
          如何上传到 Slack
        </summary>
        <section aria-labelledby={`${id}-upload`} className="space-y-4">
          <div className="space-y-1">
            <h2 id={`${id}-upload`} className="text-sm font-semibold">
              {compact ? "上传到 Slack" : "2. 上传到 Slack"}
            </h2>
            <p className="text-sm text-muted-foreground">
              请在 Slack 应用的设置中直接上传刚下载的图片。
            </p>
          </div>
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            <li>
              <a
                href="https://api.slack.com/apps"
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4"
              >
                打开 Slack 应用设置{" "}
                <ExternalLink className="inline size-3" />
              </a>{" "}
              并选择 <strong>{appName}</strong>.
            </li>
            <li>
              并选择 <strong>基本信息（Basic Information）</strong>，然后滚动至{" "}
              <strong>显示信息（Display Information）</strong>.
            </li>
            <li>
              在 <strong>应用图标与预览（App icon &amp; Preview）</strong>下，点击图标并上传{" "}
              <span className="break-all font-mono text-xs">{filename}</span>.
            </li>
            <li>
              确认裁剪后点击 <strong>保存更改（Save Changes）</strong> 至 Slack。
            </li>
          </ol>
        </section>
      </details>
    </div>
  );
}


export function SlackAvatarSettings(props: SlackAvatarProps) {
  return (
    <section className="space-y-4" aria-label="Slack 头像">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">员工头像</h2>
        <p className="text-sm text-muted-foreground">
          使用 {props.agentName}的头像，便于团队识别这位员工
        </p>
      </div>
      <SlackAvatarContent {...props} compact />
    </section>
  );
}
