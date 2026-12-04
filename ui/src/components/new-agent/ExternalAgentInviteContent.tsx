import { agentRoleNames } from "@/lib/board-labels";
import { useId } from "react";
import { AGENT_ROLES } from "@paperclipai/shared";
import type { MuseInvitationDraft } from "@/lib/muse-invitation-draft";
import { Input } from "../ui/input";
import { Link } from "@/lib/router";
import { ArrowLeft, Bot, Check, Circle, CircleAlert, Loader2 } from "lucide-react";
import { AdapterMark } from "../AdapterMark";
import { AgentSetupPrompt } from "../AgentSetupPrompt";
import { Button } from "../ui/button";
import { DialogDescription, DialogTitle } from "../ui/dialog";
import { cn } from "@/lib/utils";

export type ExternalAgentPreset = "dot" | "grok_bot" | "muse" | "hermes" | "other";
export type DotConnectionState = {
  phase: "waiting" | "connected" | "subscribed" | "testing" | "finishing" | "ready";
  problem?: "event_timeout" | "prompt_unavailable" | "offline" | "agent_unavailable";
};

const presets = [
  { id: "dot", name: "Dot", adapter: "openai_dot", description: "你在 ChatGPT 中使用的 Dot" },
  { id: "grok_bot", name: "Grok Bot", adapter: "grok_bot", description: "已在 Grok 中创建的机器人" },
  { id: "muse", name: "Muse 个人助理", adapter: "muse", description: "你在 muse.ai 使用的个人 Muse" },
  { id: "hermes", name: "Hermes", adapter: "hermes_gateway", description: "现有 Hermes 智能员工" },
  { id: "other", name: "其他", adapter: "http", description: "任何可接入 Paperclip 的智能员工" },
] as const;

export function ExternalAgentPresetPicker({ onSelect, dotDisabledReason, grokDisabledReason, museEnabled = false }: { onSelect: (preset: ExternalAgentPreset) => void; dotDisabledReason?: string; grokDisabledReason?: string; museEnabled?: boolean }) {
  return <div className={cn("grid grid-cols-2 gap-3", !museEnabled && "sm:grid-cols-4")}>
    {presets.filter(preset => preset.id !== "muse" || museEnabled).map(preset => <button
      key={preset.id}
      type="button"
      onClick={() => onSelect(preset.id)}
      disabled={preset.id === "dot" && !!dotDisabledReason || preset.id === "grok_bot" && !!grokDisabledReason}
      title={preset.id === "dot" ? dotDisabledReason : preset.id === "grok_bot" ? grokDisabledReason : undefined}
      className="flex aspect-square flex-col items-center justify-center gap-3 rounded-lg border border-border bg-card px-3 py-4 text-center transition-colors disabled:opacity-50 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <AdapterMark type={preset.adapter} className="size-8" />
      <span className="text-sm font-medium">{preset.name}</span>
      <span className="sr-only">{preset.description}</span>
    </button>)}
  </div>;
}

const checks = [
  { title: "已连接到平台", description: "你的 Dot 已连接到这名员工。" },
  { title: "已开启任务更新", description: "你的 Dot 已订阅新任务和消息。" },
  { title: "已确认测试事件", description: "你的 Dot 已收到测试事件，并向平台发回了回复。" },
];

/** Controlled by server evidence in the invite controller, never by copying a prompt. */
export function DotConnectionChecks({ state }: { state: DotConnectionState }) {
  const completed = { waiting: 0, connected: 1, subscribed: 2, testing: 2, finishing: 3, ready: 3 }[state.phase];
  const message = state.problem === "agent_unavailable" ? "连接检查通过，但这名员工暂时无法接收任务。请先在平台中处理员工设置问题。"
    : state.problem === "offline" ? "连接状态更新已暂停。请重新连接以查看最新状态。"
    : state.problem === "prompt_unavailable" ? "设置提示已在其他窗口被替换，请生成新提示后继续。"
    : state.problem === "event_timeout" ? "Dot 已连接，但尚未确认收到测试事件。请让 Dot 检查平台消息后重试。"
    : state.phase === "finishing" ? "Dot 已确认收到测试事件，平台正在完成员工设置。"
    : state.phase === "ready" ? "Dot 已可接收任务，双向消息验证通过。"
    : state.phase === "waiting" ? "正在等待 Dot 连接，状态会自动更新。"
    : state.phase === "connected" ? "Dot 已连接，正在等待它启用任务更新。"
    : "正在等待 Dot 确认收到测试事件。此次测试不会创建任务。";
  return <section aria-label="Dot 连接检查" className="space-y-4">
    <ol className="space-y-4">
      {checks.map((check, index) => {
        const done = index < completed;
        const failed = index === completed && state.problem === "event_timeout";
        const active = index === completed && !state.problem;
        const Icon = done ? Check : failed ? CircleAlert : active ? Loader2 : Circle;
        return <li key={check.title} className="flex items-start gap-3" aria-current={active ? "step" : undefined}>
          <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", done ? "bg-accent text-foreground" : failed ? "text-destructive" : "text-muted-foreground")}>
            <Icon className={cn("size-4", active && "animate-spin motion-reduce:animate-none")} />
          </span>
          <div className="min-w-0 pt-0.5">
            <p className={cn("text-sm", done || active || failed ? "font-medium" : "text-muted-foreground")}>
              {check.title}<span className="sr-only">{done ? "：已完成" : failed ? "：需要处理" : active ? "：进行中" : "：等待中"}</span>
            </p>
            {done && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{check.description}</p>}
          </div>
        </li>;
      })}
    </ol>
    <p role={state.problem && state.problem !== "prompt_unavailable" ? "alert" : "status"} aria-live="polite" className={cn("text-sm leading-relaxed", state.problem && state.problem !== "prompt_unavailable" ? "text-destructive" : "text-muted-foreground")}>{message}</p>
  </section>;
}

export type MuseConnectionState = {
  paired: boolean;
  receiverDetected: boolean;
  backgroundReplyVerified: boolean;
  ready: boolean;
  finishing?: boolean;
  testing?: boolean;
  problem?: "no_recent_response" | "prompt_unavailable" | "offline" | "agent_unavailable" | "disconnected" | "disabled" | "connection_expired";
};

/** Receiver contact is separate from an authenticated, independent worker reply. */
export function MuseConnectionChecks({ state }: { state: MuseConnectionState }) {
  const milestones = [
    { title: "已与平台配对", done: state.paired, description: "平台已授权 Muse 在指定员工的权限范围内连接。" },
    { title: "已检测到接收端", done: state.receiverDetected, description: "已检测到公开接收端的响应。还需验证经过身份验证的回复，才能确认 Muse 可以执行工作。" },
    { title: "已验证后台回复", done: state.backgroundReplyVerified, description: "Muse 已回复独立的后台测试。" },
  ];
  const checksPassed = milestones.every(item => item.done);
  const message = state.problem === "offline" ? "连接更新已暂停。请刷新查看最新记录。"
    : state.problem === "disconnected" ? "已断开连接。这里显示上次的连接检查结果，检测器清理和工作进程停止记录需分别查看。"
    : state.problem === "connection_expired" ? "Muse 连接已过期，请生成新的设置提示并重新配对。旧的验证记录无法恢复授权。"
    : state.problem === "disabled" ? "Muse 已停用。这里显示最后一次连接检查结果，目前无法启动新任务。"
    : state.problem === "prompt_unavailable" ? "设置提示已被替换或过期，请生成新提示后继续。"
    : state.problem === "agent_unavailable" ? "连接检查通过。请先完成员工配置或审批，再分配任务。"
    : state.problem === "no_recent_response" ? "近期未收到回复。请打开 Muse 检查当前对话和主机名授权，再重新测试。没有回复也可能有其他原因。"
    : state.testing ? "正在等待 Muse 回复本次后台测试。"
    : checksPassed && state.ready ? "Muse 已可接收任务，连接检查和员工配置均已完成。"
    : checksPassed ? "连接检查全部通过，平台正在完成员工设置。"
    : !state.paired ? "正在等待 Muse 配对。请将设置提示复制到当前 Muse 对话中。"
    : !state.receiverDetected ? "Muse 已配对，正在等待首次接收端连接记录。"
    : "已检测到接收端，正在等待 Muse 回复后台测试。";
  return <section aria-label="Muse 连接检查" className="space-y-4">
    <ol className="space-y-4">
      {milestones.map(item => <li key={item.title} className="flex items-start gap-3">
        <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-full", item.done ? "bg-accent text-foreground" : "text-muted-foreground")}>
          {item.done ? <Check className="size-4" /> : <Circle className="size-4" />}
        </span>
        <div className="min-w-0 pt-0.5">
          <p className={cn("text-sm", item.done ? "font-medium" : "text-muted-foreground")}>
            {item.title}<span className="sr-only">{item.done ? "：已完成" : "：等待中"}</span>
          </p>
          {item.done && <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>}
        </div>
      </li>)}
    </ol>
    <p role="status" aria-live="polite" className="text-sm leading-relaxed text-muted-foreground">{message}</p>
  </section>;
}

/** Shared presentation for the invitation flow. The caller owns invitations and watching. */
export function ExternalAgentInviteContent({
  preset, prompt, companyName, connection, onSelect, onBack, onClose, onCopied, onRetry, onNewPrompt,
  dotDisabledReason, grokDisabledReason, busy = false, error, approvalHref, museEnabled = false, museConnection, museDraft, onMuseDraftChange, onMuseContinue,
}: {
  museEnabled?: boolean;
  museConnection?: MuseConnectionState;
  museDraft?: MuseInvitationDraft;
  onMuseDraftChange?: (draft: MuseInvitationDraft) => void;
  onMuseContinue?: () => void;
  dotDisabledReason?: string;
  grokDisabledReason?: string;
  busy?: boolean;
  error?: string;
  approvalHref?: string;
  preset: ExternalAgentPreset | null;
  prompt: string;
  companyName: string;
  connection: DotConnectionState;
  onSelect: (preset: ExternalAgentPreset) => void;
  onBack: () => void;
  onClose: () => void;
  onCopied: () => void;
  onRetry: () => void;
  onNewPrompt: () => void;
}) {
  const detailsId = useId();
  const muse = preset === "muse";
  const museDetails = muse && !!museDraft;
  const museAwaitingInvitation = muse && !museDetails && !museConnection && !approvalHref;
  const museReady = muse && !!museConnection?.ready && museConnection.paired && museConnection.receiverDetected && museConnection.backgroundReplyVerified && !museConnection.problem && !museConnection.testing;
  const provider = presets.find(item => item.id === preset);
  const dot = preset === "dot";
  const ready = museReady || (dot && connection.phase === "ready" && !connection.problem);
  const connecting = dot && connection.phase !== "waiting";
  const progressLabel = connection.problem === "agent_unavailable" ? "员工不可用"
    : connection.problem === "offline" ? "更新已暂停"
    : connection.problem === "event_timeout" ? "需要处理"
    : connection.phase === "finishing" ? "正在完成设置…"
    : connection.phase === "connected" ? "Connecting…" : "正在确认连接…";
  return <>
    <div className="min-h-0 space-y-6 overflow-y-auto px-6 pb-6 pt-8 sm:px-8">
      <div className="space-y-3 pr-5">
        {muse && <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft className="size-4" />返回</Button>}
        {provider && <AdapterMark type={provider.adapter} className="size-10" />}
        <div className="space-y-2">
          <DialogTitle className="text-xl font-semibold tracking-tight">
            {!provider ? "邀请外部员工" : muse ? ready ? "Muse 已连接" : museDetails || museAwaitingInvitation ? "邀请你的 Muse" : "连接 Muse" : dot ? ready ? "你的 Dot 已连接" : "连接 Dot" : preset === "hermes" ? "邀请 Hermes 员工" : "邀请外部员工"}
          </DialogTitle>
          <DialogDescription className="text-sm leading-relaxed">
            {!provider ? `将正在使用的智能员工接入${companyName}。`
              : muse ? museDetails ? `为个人 Muse 设置在${companyName}中使用的名称和角色。`
              : museAwaitingInvitation ? "连接 Muse 需要启用身份验证的公开 HTTPS 实例，以及组织运营人员账户。"
              : ready ? `Muse 已可接收任务，与${companyName}协作。`
              : !prompt && !museConnection?.paired ? "正在检查当前实例是否支持 Muse 设置。"
              : "将设置提示粘贴到当前 Muse 对话。若 Muse 提示授权，请完成 Paperclip 连接并允许访问此主机名。Muse 会将凭据保存在安全密钥库中；主机名授权也适用于后续请求。"
              : ready ? `你的 Dot 已可接收任务，与${companyName}协作。`
              : connection.problem === "agent_unavailable" ? "Dot 已连接。这名员工需要能访问 Paperclip 才能收到任务。"
              : connection.phase === "finishing" ? "Dot 已连接并确认收到任务更新。平台正在完成设置。"
              : connecting ? "Dot 已连接，正在验证任务更新能否双向传递。"
              : dot ? "请复制设置提示并发送给 ChatGPT 中的 Dot。它会自行连接，你可以在这里查看进度。"
              : `复制邀请并发送给${preset === "hermes" ? "Hermes " : ""}员工。对方准备就绪后，你可以在平台中审批加入申请。`}
          </DialogDescription>
        </div>
      </div>
      {error && <div role="alert" className="space-y-3 text-sm text-destructive"><p>{error}</p>{!museAwaitingInvitation && <Button variant="outline" disabled={busy} onClick={onRetry}>重试</Button>}</div>}
      {!provider ? <><ExternalAgentPresetPicker onSelect={onSelect} dotDisabledReason={dotDisabledReason} grokDisabledReason={grokDisabledReason} museEnabled={museEnabled} />
        {dotDisabledReason && <p className="text-sm text-muted-foreground">{dotDisabledReason}</p>}{grokDisabledReason && grokDisabledReason !== dotDisabledReason && <p className="text-sm text-muted-foreground">{grokDisabledReason}</p>}</>
        : approvalHref ? <p className="text-sm text-muted-foreground">组织管理员需要先批准这名员工： {muse ? "Muse" : "Dot"} 。批准后，此页会自动更新。</p>
        : museAwaitingInvitation ? busy ? <p role="status" className="text-sm text-muted-foreground">正在加载 Muse 邀请…</p> : null
        : muse && busy && !museDetails && !prompt && !museConnection?.paired ? <p role="status" className="text-sm text-muted-foreground">正在加载 Muse 设置…</p>
        : museDetails ? <form id={detailsId} className="space-y-4" onSubmit={event => { event.preventDefault(); if (museDraft.name.trim() && !busy) onMuseContinue?.(); }}>
          <div className="space-y-2">
            <label htmlFor={`${detailsId}-name`} className="text-sm font-medium">员工名称</label>
            <Input id={`${detailsId}-name`} disabled={busy} autoFocus maxLength={100} value={museDraft.name} placeholder="Muse" onChange={event => onMuseDraftChange?.({ ...museDraft, name: event.target.value })} />
          </div>
          <div className="space-y-2">
            <label htmlFor={`${detailsId}-role`} className="text-sm font-medium">职责</label>
            <select id={`${detailsId}-role`} disabled={busy} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm" value={museDraft.role} onChange={event => {
              const role = AGENT_ROLES.find(value => value === event.target.value);
              if (role) onMuseDraftChange?.({ ...museDraft, role });
            }}>{AGENT_ROLES.map(role => <option key={role} value={role}>{agentRoleNames[role]}</option>)}</select>
          </div>
          <p className="text-xs text-muted-foreground">Muse 使用自己的授权工具。平台无法获取其服务商用量及费用。</p>
        </form>
        : muse && museConnection ? <>
          <MuseConnectionChecks state={museConnection} />
          {museConnection.problem === "no_recent_response" && <Button variant="outline" disabled={busy} onClick={onRetry}>测试后台回复</Button>}
          {museConnection.problem === "offline" && <Button variant="outline" disabled={busy} onClick={onRetry}>刷新连接</Button>}
          {!museConnection.paired && <a href="https://muse.ai" target="_blank" rel="noopener noreferrer" className="inline-flex text-sm text-foreground underline underline-offset-4">打开 Muse</a>}
          <p className="text-xs text-muted-foreground">接收端的连接记录分批更新，显示可能稍有延迟。设置阶段不会创建任务，服务商用量及费用暂不可查看。</p>
        </>
        : busy && !prompt && connection.phase === "waiting" ? <p role="status" className="text-sm text-muted-foreground">正在准备邀请…</p> : dot ? <>
        <div className="border-t pt-6"><DotConnectionChecks state={connection} />
          {connection.phase === "waiting" && <p className="mt-4 text-xs text-muted-foreground">Dot 使用你的 OpenAI 账户，平台无法获取服务商用量及费用。</p>}</div>
        {connection.problem === "event_timeout" && <Button variant="outline" disabled={busy} onClick={onRetry}>重新发送测试事件</Button>}
        {connection.problem === "offline" && <Button variant="outline" disabled={busy} onClick={onRetry}>恢复连接状态更新</Button>}
      </> : <p className="text-sm leading-relaxed text-muted-foreground">此邀请包含智能员工加入组织所需的信息 {companyName}. You can review its request before granting access.</p>}
    </div>
    <div className="flex items-center justify-between gap-3 border-t px-6 py-4 sm:px-8">
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={muse ? onClose : provider ? onBack : onClose}>
          {provider && !muse && <ArrowLeft className="size-4" />}{muse ? ready ? "关闭" : "保存并退出" : provider ? "返回" : "取消"}
        </Button>
      </div>
      {provider && (approvalHref ? <Button asChild><Link to={approvalHref} onClick={onClose}>查看审批</Link></Button>
        : museDetails ? <Button type="submit" form={detailsId} disabled={busy || !museDraft.name.trim()}>{busy ? "正在准备…" : "继续"}</Button>
        : ready ? <Button onClick={onClose}>完成</Button>
        : museAwaitingInvitation ? <Button disabled={busy} onClick={onRetry}>{busy ? "正在加载设置…" : "刷新设置"}</Button>
        : muse ? museConnection?.problem === "disconnected" || museConnection?.problem === "connection_expired" ? <Button disabled={busy} onClick={onNewPrompt}>重新连接 Muse</Button>
          : museConnection?.problem === "prompt_unavailable" ? <Button disabled={busy} onClick={onNewPrompt}>生成新提示</Button>
          : !museConnection?.paired && prompt ? <AgentSetupPrompt key={prompt} prompt={prompt} label="复制设置提示" title="连接 Muse" agent={{ name: "Muse", icon: <Bot className="size-5" /> }} description="将完整提示发送到当前 Muse 对话中。" align="end" className="min-w-0 shrink" onCopied={onCopied} />
          : busy ? <Button disabled>正在准备…</Button>
          : <Button asChild><a href="https://muse.ai" target="_blank" rel="noopener noreferrer">打开 Muse</a></Button>
        : connecting ? <Button disabled aria-live="polite">
          {!connection.problem && <Loader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />}
          {progressLabel}
        </Button>
        : dot && connection.problem === "prompt_unavailable" ? <Button disabled={busy} onClick={onNewPrompt}>生成新提示</Button>
        : !prompt || busy ? <Button disabled>{busy ? "正在准备…" : "正在等待 Dot…"}</Button>
        : <AgentSetupPrompt
          key={preset}
          prompt={prompt}
          label={dot ? "复制设置提示" : "复制邀请提示"}
          title={dot ? "连接 Dot" : "邀请外部员工"}
          description={dot ? "将完整提示发送给 ChatGPT 中的 Dot。" : "将完整提示发送给你的智能员工。"}
          agent={dot ? { name: "Dot", src: "/brands/adapters/openai-dot.svg" } : undefined}
          align="end"
          className="min-w-0 shrink"
          onCopied={onCopied}
        />)}
    </div>
  </>;
}
