import { useId } from "react";
import { ChartNoAxesColumn } from "lucide-react";
import type { BrowserAnalyticsConfig } from "@paperclipai/shared";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { browserBlocksAnalytics, storeAnalyticsChoice, useAnalyticsConsent } from "@/lib/analytics/consent";
import { PRIVACY_POLICY_URL } from "./AnalyticsConsentBanner";

export function ProductAnalyticsSetting({ config }: { config: BrowserAnalyticsConfig | null | undefined }) {
  const consent = useAnalyticsConsent(config ?? null);
  const labelId = useId();
  const descriptionId = useId();
  if (!config || !consent) return null;
  const blocked = browserBlocksAnalytics(config);
  return (
    <section className="space-y-4" aria-labelledby={labelId}>
      <div className="flex max-w-2xl items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ChartNoAxesColumn className="h-5 w-5 text-muted-foreground" />
            <h2 id={labelId} className="text-base font-semibold">产品使用分析</h2>
          </div>
          <p id={descriptionId} className="text-sm text-muted-foreground">
            {config.replayEnabled
              ? "分享此浏览器的使用统计和会话录制以改善产品。录制会遮盖输入、消息、文档和关联账户，但可能显示任务标题等页面名称。"
              : "分享此浏览器的使用统计以改善产品。"}
            {blocked ? "浏览器已启用「请勿追踪」，因此分析保持关闭。" : null}
            <a
              href={PRIVACY_POLICY_URL}
              target="_blank"
              rel="noreferrer"
              className="font-medium text-foreground underline underline-offset-4 hover:opacity-90"
            >
              隐私政策
            </a>
          </p>
        </div>
        <ToggleSwitch
          checked={consent === "granted"}
          disabled={blocked}
          onCheckedChange={(checked) => storeAnalyticsChoice(checked ? "granted" : "denied")}
          aria-labelledby={labelId}
          aria-describedby={descriptionId}
        />
      </div>
    </section>
  );
}
