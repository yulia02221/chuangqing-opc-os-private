import { useId } from "react";
import { Check, Circle, Loader2 } from "lucide-react";
import { AGENT_ROLES, type CreateGrokInvitation, type DotPairing, type GrokConnection } from "@paperclipai/shared";
import { AdapterMark } from "../AdapterMark";
import { AgentSetupPrompt } from "../AgentSetupPrompt";
import { Button, buttonVariants } from "../ui/button";
import { CopyText } from "../CopyText";
import { Input } from "../ui/input";
import { NativeSelect } from "../ui/select";
import { DialogDescription, DialogTitle } from "../ui/dialog";
import { buildGrokAccessPrompt, buildGrokRoutinePrompt } from "@/lib/grok-bot-setup-prompt";
import { Link } from "@/lib/router";

export type GrokSetupStep = 0 | 1 | 2 | 3;
export interface GrokBotSetupContentProps {
  step: GrokSetupStep; companyName: string; details: CreateGrokInvitation;
  created: boolean; loading?: boolean; busy?: boolean; error?: string;
  managers: Array<{ id: string; name: string }>;
  connection?: GrokConnection; pairing: DotPairing | null; approvalHref?: string;
  webhookUrl: string; webhookKey: string; editingCredentials?: boolean;
  onEditCredentials?: () => void;
  onDetails: (details: CreateGrokInvitation) => void;
  onCredentials: (url: string, key: string) => void;
  onBack: () => void; onExit: () => void; onNext: () => void; onRetry: () => void;
}
const steps = ["确认机器人身份", "授权连接", "启用任务分配", "Verify"];
export function GrokBotSetupContent(p: GrokBotSetupContentProps) {
  const pairingCodeId = useId();
  const binding = p.connection?.binding;
  const routine = binding?.routine;
  const exchange = routine?.lastExchange;
  const delivered = exchange?.status === "accepted" || exchange?.status === "acknowledged";
  const replied = !!routine?.verified && exchange?.status === "acknowledged";
  const ready = replied && p.connection?.agentLifecycleState === "ready" && !!p.connection.canConfigureConnection && !routine?.recoveryNeeded;
  const pending = exchange && ["prepared", "sending", "accepted"].includes(exchange.status) && Date.parse(exchange.expiresAt) > Date.now();
  const nextDisabled = p.busy || p.loading || !!p.approvalHref
    || p.step === 0 && (!p.details.name.trim() || !p.details.botName.trim())
    || p.step === 1 && !binding?.connected
    || p.step === 2 && ((!routine?.configured || p.editingCredentials) && (!p.webhookUrl || !p.webhookKey))
    || p.step === 3 && !ready && (!!pending || !!routine?.recoveryNeeded || !!replied);
  return <>
    <div className="min-h-0 space-y-6 overflow-y-auto px-6 pb-6 pt-8 sm:px-8">
      <div className="space-y-3 pr-5">
        <AdapterMark type="grok_bot" className="size-10" />
        <DialogTitle className="text-xl font-semibold tracking-tight">{ready ? "Grok Bot 已连接" : "连接 Grok Bot"}</DialogTitle>
        <DialogDescription className="text-sm leading-relaxed">{ready ? `${p.details.botName}可以接收任务，并与${p.companyName}协作。` : `将现有机器人接入${p.companyName}。它仍在 Grok Bot 上运行。`}</DialogDescription>
      </div>
      <ol aria-label="Grok Bot 设置" className="grid grid-cols-2 gap-2 text-xs text-muted-foreground sm:grid-cols-4">
        {steps.map((label, index) => <li key={label} aria-current={p.step === index ? "step" : undefined} className={p.step === index ? "font-medium text-foreground" : ""}>{index + 1}. {label}</li>)}
      </ol>
      {p.error && <div role="alert" className="space-y-2 text-sm text-destructive"><p>{p.error}</p><Button variant="outline" disabled={p.busy} onClick={p.onRetry}>重试</Button></div>}
      {p.loading ? <p role="status" className="text-sm text-muted-foreground">正在恢复已保存的设置…</p> : p.approvalHref ? <p className="text-sm text-muted-foreground">此员工需要组织管理员批准。设置已保存，批准后可继续。</p> : <>
        {p.step === 0 && <div className="space-y-4">
          <label className="block space-y-2 text-sm"><span>平台显示名称</span><Input value={p.details.name} disabled={p.created} onChange={e => p.onDetails({ ...p.details, name: e.target.value })} autoComplete="off" maxLength={100} /></label>
          <label className="block space-y-2 text-sm"><span>Grok 中的机器人名称</span><Input value={p.details.botName} disabled={p.created} onChange={e => p.onDetails({ ...p.details, botName: e.target.value })} autoComplete="off" maxLength={100} /></label>
          <p className="text-xs text-muted-foreground">请使用 Grok Bot 桌面应用中显示的名称。机器人的网页链接可能已失效。</p>
          <label className="block space-y-2 text-sm"><span>角色</span><NativeSelect disabled={p.created} value={p.details.role ?? "general"} onChange={e => p.onDetails({ ...p.details, role: e.target.value as CreateGrokInvitation["role"] })}>{AGENT_ROLES.map(role => <option key={role} value={role}>{role.replaceAll("_", " ")}</option>)}</NativeSelect></label>
          <label className="block space-y-2 text-sm"><span>直属主管</span><NativeSelect disabled={p.created} value={p.details.reportsTo ?? ""} onChange={e => p.onDetails({ ...p.details, reportsTo: e.target.value || null })}><option value="">无直属主管</option>{p.managers.map(manager => <option key={manager.id} value={manager.id}>{manager.name}</option>)}</NativeSelect></label>
        </div>}
        {p.step === 1 && <div className="space-y-4 text-sm">
          <p>将连接指令复制到机器人的对话中，然后添加自定义 MCP 插件并在浏览器中授权。</p>
          {p.connection?.resourceUrl && <AgentSetupPrompt prompt={buildGrokAccessPrompt(p.connection.resourceUrl, p.details.botName)} label="复制连接指令" title="授权访问平台" description="将以下指令发送给机器人。配对码仅在你的浏览器中显示。" />}
          {!binding?.connected && p.pairing && <div className="space-y-2">
            <label htmlFor={pairingCodeId}>一次性配对码</label>
            <div className="flex items-center gap-2">
              <Input id={pairingCodeId} value={p.pairing.pairingCode} readOnly type="password" autoComplete="off" />
              <CopyText text={p.pairing.pairingCode} ariaLabel="复制配对码" className={buttonVariants({ variant: "outline", size: "sm" })}>复制配对码</CopyText>
            </div>
            <p className="text-xs text-muted-foreground">请将配对码复制到 Paperclip 授权页面。请勿粘贴到机器人对话中。有效期至 {new Date(p.pairing.expiresAt).toLocaleTimeString()}.</p>
          </div>}
          <p role="status" aria-live="polite" className="text-muted-foreground">{binding?.connected ? "员工访问已获授权。" : "正在等待授权。该连接将以指定员工的身份执行操作。"}</p>
          <p className="text-xs text-muted-foreground">Grok 插件在整个账户内共享。关联一个机器人后，其凭据不会与同一账户的其他机器人隔离。</p>
        </div>}
        {p.step === 2 && <div className="space-y-4 text-sm">
          <p>请让机器人创建仅由 Webhook 触发的例行任务，再在桌面应用中打开该任务的 Webhook 面板。</p>
          {binding && <AgentSetupPrompt prompt={buildGrokRoutinePrompt(binding.id, p.details.botName)} label="复制例行任务指令" title="启用任务分配" description="将此指令发送给已连接的机器人。平台工作内容发生变更时，此例行任务会唤醒机器人。" />}
          <p className="text-xs text-muted-foreground">如果点击例行任务没有反应，请使用机器人提供的「Webhook URL」链接。</p>
          {routine?.configured && !p.editingCredentials && !p.webhookUrl && !p.webhookKey ? <div className="space-y-2"><p role="status" className="text-muted-foreground">例行任务凭据已保存，请继续验证双向连接。</p>{p.onEditCredentials && <Button variant="outline" onClick={p.onEditCredentials} disabled={p.busy}>替换例行任务凭据</Button>}</div> : <>
            <label className="block space-y-2"><span>Webhook URL</span><Input value={p.webhookUrl} onChange={e => p.onCredentials(e.target.value, p.webhookKey)} type="password" autoComplete="off" spellCheck={false} /></label>
            <label className="block space-y-2"><span>Webhook 密钥</span><Input value={p.webhookKey} onChange={e => p.onCredentials(p.webhookUrl, e.target.value)} type="password" autoComplete="off" spellCheck={false} /></label>
          </>}
          <p className="text-xs text-muted-foreground">请直接从 Grok 复制这些字段。平台会安全保存凭据，连接指令中不会包含这些值。</p>
        </div>}
        {p.step === 3 && <section aria-label="Grok 连接检查" className="space-y-4 text-sm">
          {[{ label: "任务已送达", done: delivered }, { label: "已收到回复", done: replied }].map(check => <p key={check.label} className="flex items-center gap-3">{check.done ? <Check className="size-4" /> : pending ? <Loader2 className="size-4 animate-spin motion-reduce:animate-none" /> : <Circle className="size-4 text-muted-foreground" />}{check.label}<span className="text-muted-foreground">{check.done ? "完成" : "等待中"}</span></p>)}
          <p role="status" aria-live="polite" className="text-muted-foreground">{routine?.recoveryNeeded ? "需要恢复连接。再次投递前，请先在员工设置中检查 Grok 的活动记录。" : ready ? "双向连接验证通过，机器人可以接收任务了。" : replied ? "双向连接验证通过，平台正在完成员工设置。" : exchange?.status === "rejected" ? "例行任务拒绝了投递。请检查网址和密钥后重试。" : delivered ? "例行任务已接收测试，正在等待向平台发回经过身份验证的回复。" : "发送一次测试消息以验证连接，不会创建任务。"}</p>
          <p className="text-xs text-muted-foreground">Grok 在外部运行，平台无法获取用量和费用。最近收到连接信号不代表机器人始终在线。</p>
        </section>}
      </>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t px-6 py-4 sm:px-8">
      <div className="flex items-center gap-2"><Button variant="ghost" onClick={p.onBack} disabled={p.busy}>返回</Button><Button variant="ghost" onClick={p.onExit} disabled={p.busy}>保存并退出</Button></div>
      {p.approvalHref ? <Button asChild><Link to={p.approvalHref} onClick={p.onExit}>查看审批</Link></Button> : <Button onClick={p.onNext} disabled={nextDisabled}>{p.busy ? "正在保存…" : ready ? "完成" : p.step === 3 ? pending ? "正在等待回复…" : replied ? "正在完成设置…" : "验证连接" : "继续"}</Button>}
    </div>
  </>;
}
