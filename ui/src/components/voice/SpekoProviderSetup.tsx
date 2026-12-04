import { Button } from "@/components/ui/button";
import { SetupWizardFooter } from "@/components/SetupWizard";
import { Input } from "@/components/ui/input";

export interface SpekoProviderSetupProps {
  agentName: string;
  onSaveExit?(): void;
  credentials: Record<string, string>;
  onChange(values: Record<string, string>): void;
  onConnect(values: Record<string, string>): void;
  callbackUrl?: string | null;
  pending?: boolean;
  repairing?: boolean;
  /** Presence only; existing callback secrets never reach the browser. */
  signingSecretConfigured?: boolean;
}
export function SpekoProviderSetup({ agentName, onSaveExit, credentials, onChange, onConnect, callbackUrl, pending = false, repairing = false, signingSecretConfigured }: SpekoProviderSetupProps) {
  const hasSavedSecret = signingSecretConfigured ?? repairing;
  const ready = repairing && hasSavedSecret || Boolean(credentials.apiKey?.trim() && credentials.agentId?.trim());
  const reachable = callbackUrl?.startsWith("https://") === true;
  function connect() {
    if (!ready || !reachable || pending) return;
    const values = Object.fromEntries(Object.entries(credentials).filter(([, value]) => value.trim()));
    if (!hasSavedSecret && !values.signingSecret) {
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      values.signingSecret = `whsec_${btoa(String.fromCharCode(...bytes))}`;
      onChange(values);
    }
    onConnect(values);
  }
  return <div className="space-y-5">
    <div>
      <h1 className="text-xl font-bold">连接 {agentName} 转到斯佩科</h1>
      <p className="mt-1 text-sm text-muted-foreground">选择一个专用的 Speko 语音人物a。 纸张剪贴在它的语音时 {agentName} 保留其现有的运行时间、工具和任务背景。</p>
    </div>
    <ol className="list-decimal space-y-2 pl-5 text-sm">
      <li>在 Speko 创建专用员工并选择其语音。只保留 Speko 的默认工具; Paperclip 添加任务连接。</li>
      <li>复制它的员工ID和下面的Speko API密钥。</li>
      <li>在测试前审查您 Speko 工作空间中的记录和保留设置。</li>
    </ol>
    <Button asChild variant="outline"><a href="https://platform.speko.ai/agents" target="_blank" rel="noreferrer">打开 Speko 员工</a></Button>
    <label className="grid gap-2 text-sm font-medium">Speko 员工标识<Input autoComplete="off" value={credentials.agentId ?? ""} placeholder={repairing ? "留空以保留当前人物a" : "员工_…"} onChange={(event) => onChange({ ...credentials, agentId: event.target.value })} /></label>
    <label className="grid gap-2 text-sm font-medium">Speko API 密钥<Input type="password" autoComplete="new-password" value={credentials.apiKey ?? ""} placeholder={repairing ? "留空以保留保存的密钥" : "粘贴您的 Speko API 密钥"} onChange={(event) => onChange({ ...credentials, apiKey: event.target.value })} /></label>
    {!reachable && <p role="alert" className="text-sm text-destructive">首先为 Paperclip 配置一个公共 HTTPS回调源。 本地实例需要明确配置的隧道或反向代理。</p>}
    {reachable && <p className="break-all text-xs text-muted-foreground">回调： {callbackUrl}</p>}
    <p className="text-sm text-muted-foreground">证书和生成的回调签名密钥保存在公司金库中。 Speko对语音使用收费和员工工作分开。 发送的电话是实验性的。 连接后，请保存您的回调号码，让员工给您打电话。</p>
    {onSaveExit ? <SetupWizardFooter onSaveExit={onSaveExit} disabled={pending}><Button disabled={!ready || !reachable || pending} onClick={connect}>{pending ? "正在校验 Speko…" : repairing ? "重新连接 Speko" : "连接 Speko"}</Button></SetupWizardFooter> : <div className="flex justify-end"><Button disabled={!ready || !reachable || pending} onClick={connect}>{pending ? "正在校验 Speko…" : repairing ? "重新连接 Speko" : "连接 Speko"}</Button></div>}
  </div>;
}
