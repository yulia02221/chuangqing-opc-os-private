import { InlineBanner } from "@/components/InlineBanner";
import { webhookUrlWarningReason } from "@/lib/webhook-url-warning";

const warnings = {
  loopback: {
    title: "其他应用程序无法到达本地主机 URL",
    message: "This address points back to the machine sending the request. Services such as GitHub can’t use it to reach Paperclip on your computer.",
  },
  private: {
    title: "此 Webhook URL 似乎为私有",
    message: "Only senders with access to this network can reach this address. Apps on the public internet, such as GitHub, usually can’t deliver webhooks here.",
  },
  tailscale: {
    title: "此 Tailscale URL 可能不公开",
    message: "Tailscale Serve is private to your tailnet, even with HTTPS. Apps outside your tailnet need Tailscale Funnel or another public HTTPS address. If Funnel is already enabled for this URL, you can continue.",
  },
  https: {
    title: "使用 HTTPS 来选择来自其他应用程序的 Webhoks",
    message: "This URL uses HTTP. Many apps require HTTPS, and HTTP does not encrypt webhook credentials or payloads.",
  },
  invalid: {
    title: "检查网点 URL",
    message: "This is not a valid HTTP or HTTPS URL. Your sending app needs a complete address it can reach.",
  },
};

export function WebhookUrlWarning({ url }: { url: string }) {
  const reason = webhookUrlWarningReason(url);
  if (!reason) return null;
  const warning = warnings[reason];
  return <InlineBanner tone="warning" title={warning.title}>
    <div className="space-y-2">
      <p>{warning.message}</p>
      <p>您可以继续本地或私人网络使用。对于公共发送者，请使用可公开获取的 HTTPS URL。</p>
      <a className="underline underline-offset-4" href="https://docs.paperclip.ing/reference/deploy/https/" target="_blank" rel="noopener noreferrer">学习如何建立HTTPS和公共接入</a>
    </div>
  </InlineBanner>;
}
