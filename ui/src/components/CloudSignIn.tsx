import { useEffect, useRef, useState } from "react";
import type { CloudInstanceHealthStatus } from "@/api/health";
import { cloudStackEntryUrl } from "@/lib/cloudLinks";
import { beginCloudSignIn, clearCloudSignInAttempt } from "@/lib/cloud-sign-in";
import { PaperclipLoading } from "@/components/AnimatedPaperclipIcon";
import { AccessCard } from "./AccessCard";
import { Button } from "@/components/ui/button";

export function CloudSignIn({ cloud, returnTo }: { cloud: CloudInstanceHealthStatus; returnTo: string }) {
  const entryUrl = cloudStackEntryUrl(cloud.cloudBaseUrl, cloud.stackSlug, returnTo);
  const started = useRef(false);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    if (!entryUrl || started.current) return;
    started.current = true;
    setBlocked(!beginCloudSignIn(entryUrl));
  }, [entryUrl]);

  if (entryUrl && !blocked) return <PaperclipLoading />;

  return (
    <AccessCard>
      <h1 className="text-2xl font-semibold tracking-tight">登录 Paperclip Cloud</h1>
      <p role="alert" className="mt-2 text-sm text-muted-foreground">
        {entryUrl
          ? "未能恢复登录状态。请前往 Paperclip Cloud 重新登录。"
          : "此工作区暂时无法使用云端登录，请联系管理员。"}
      </p>
      {entryUrl && (
        <Button asChild className="mt-6 w-full rounded-xl">
          <a href={entryUrl} onClick={clearCloudSignInAttempt}>前往 Paperclip Cloud</a>
        </Button>
      )}
    </AccessCard>
  );
}
