import { agentRoleNames } from "@/lib/board-labels";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { HelpCircle, ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "../lib/utils";


/* ---- Help text for (?) tooltips ---- */
export const help: Record<string, string> = {
  name: "员工的显示名称。",
  title: "组织架构中显示的职务。",
  role: "组织角色决定员工的位置和能力。",
  reportsTo: "该员工在组织中的直属上级。",
  capabilities: "描述该员工能做的工作，供组织架构展示和任务分派使用。",
  adapterType: "选择员工的执行方式，例如本地命令行、OpenClaw 网关、独立进程或 HTTP 回调。",
  cwd: "旧版本地适配器的备用工作目录。新配置请使用项目工作空间。",
  promptTemplate: "每次唤醒时发送。建议仅保留当前任务所需的简短信息，可使用 {{ agent.id }}、{{ agent.name }}、{{ agent.role }} 等模板变量。",
  model: "指定适配器使用的模型。",
  thinkingEffort: "控制模型的推理深度，可选值由模型和适配器决定。",
  chrome: "传入 --chrome 参数以启用 Claude 的 Chrome 集成。",
  dangerouslySkipPermissions: "如果适配器支持，可自动批准权限请求并无人值守运行。",
  dangerouslyBypassSandbox: "允许 Codex 在沙箱外执行，访问文件系统和网络。",
  search: "允许 Codex 在运行期间搜索网页。",
  fastMode: "Codex 快速模式会显著增加额度和令牌消耗。可用模型包括 GPT-6、GPT-5.6、GPT-5.5、GPT-5.4 及手动输入的 Codex 模型。",
  workspaceStrategy: "指定执行工作空间。通常选择 project_primary；需要为每个任务创建隔离检出时选择 git_worktree。",
  workspaceBaseRef: "创建工作树分支的基础 Git 引用。留空时使用工作空间引用或 HEAD。",
  workspaceBranchTemplate: "派生分支的命名模板，支持 {{issue.identifier}}、{{issue.title}}、{{agent.name}}、{{project.id}}、{{workspace.repoRef}} 和 {{slug}}。",
  worktreeParentDir: "指定工作树目录，支持绝对路径、以 ~ 开头的路径和仓库相对路径。",
  runtimeServicesJson: "可选的工作空间服务定义，可配置共享应用服务器、后台进程等长期运行的服务。",
  maxTurnsPerRun: "单次唤醒允许执行的最大轮次（工具调用数）。",
  command: "需要执行的命令，例如 node 或 python。",
  localCommand: "指定适配器调用的命令行程序路径，例如 /usr/local/bin/claude、codex 或 opencode。",
  args: "命令行参数，使用英文逗号分隔。",
  extraArgs: "本地适配器的附加参数，使用英文逗号分隔。",
  envVars: "传入适配器进程的环境变量，可使用普通值或密钥引用。",
  secretAccess:
    "环境变量绑定会在运行开始时注入进程。接口绑定由员工在运行期间按需读取，密钥值不会写入环境变量。",
  bootstrapPrompt: "仅在新建会话时发送，适合放置长期有效的初始化指导。",
  payloadTemplateJson: "可选 JSON，在系统添加唤醒信息及工作空间字段前合并到远程适配器请求中。",
  webhookUrl: "调用员工时接收 POST 请求的网址。",
  heartbeatInterval: "定时唤醒员工，适用于巡查新任务等周期性工作。",
  intervalSec: "两次自动唤醒之间的秒数。",
  timeoutSec: "单次运行的时限（秒），0 表示不限时。",
  graceSec: "发送中断信号后，等待多少秒再强制终止进程。",
  wakeOnDemand: "允许任务分派、接口调用、界面操作或自动化系统唤醒员工。",
  cooldownSec: "连续两次唤醒之间的最短间隔（秒）。",
  maxConcurrentRuns: "该员工可同时执行的最大运行数。",
  maxTurnContinuationEnabled: "当适配器因达到轮次上限而停止时，自动加入有次数限制的后续运行。",
  maxTurnContinuationMaxAttempts: "单次达到轮次上限后自动继续的最大次数，与每次运行的最大轮次分别设置。",
  maxTurnContinuationDelaySec: "每次自动继续前等待的秒数。",
  budgetMonthlyCents: "每月支出上限，以美分计。0 表示不限额。",
};

import { getAdapterLabels } from "../adapters/adapter-display-registry";

export const adapterLabels = getAdapterLabels();

export const roleLabels = agentRoleNames as Record<string, string>;

/* ---- Primitive components ---- */

export function HintIcon({ text }: { text: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="inline-flex text-muted-foreground/50 hover:text-muted-foreground transition-colors">
          <HelpCircle className="h-3 w-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs">
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode; configSection?: import("../adapters/types").AdapterConfigSection }) {
  return (
    <div>
      <div className="flex items-center gap-1.5 mb-1">
        <label className="text-xs text-muted-foreground">{label}</label>
        {hint && <HintIcon text={hint} />}
      </div>
      {children}
    </div>
  );
}

export function ToggleField({
  label,
  hint,
  checked,
  onChange,
  toggleTestId,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  toggleTestId?: string;
}) {
  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        {hint && <HintIcon text={hint} />}
      </div>
      {/* Gallery feedback r3: was a hand-rolled h-5 w-9 pill with a bg-green-600
          track — the app's second switch implementation. Converged on the one
          canonical ToggleSwitch (status-green on-state), DESIGN.md principle 1. */}
      <ToggleSwitch
        data-testid={toggleTestId}
        aria-label={label}
        checked={checked}
        onCheckedChange={onChange}
      />
    </div>
  );
}

export function ToggleWithNumber({
  label,
  hint,
  checked,
  onCheckedChange,
  number,
  onNumberChange,
  numberLabel,
  numberHint,
  numberPrefix,
  showNumber,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onCheckedChange: (v: boolean) => void;
  number: number;
  onNumberChange: (v: number) => void;
  numberLabel: string;
  numberHint?: string;
  numberPrefix?: string;
  showNumber: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5">
          <span className="text-xs text-muted-foreground">{label}</span>
          {hint && <HintIcon text={hint} />}
        </div>
        <ToggleSwitch
          checked={checked}
          onCheckedChange={onCheckedChange}
        />
      </div>
      {showNumber && (
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          {numberPrefix && <span>{numberPrefix}</span>}
          <input
            type="number"
            className="w-16 rounded-md border border-border px-2 py-0.5 bg-transparent outline-none text-xs font-mono text-center"
            value={number}
            onChange={(e) => onNumberChange(Number(e.target.value))}
          />
          <span>{numberLabel}</span>
          {numberHint && <HintIcon text={numberHint} />}
        </div>
      )}
    </div>
  );
}

export function CollapsibleSection({
  title,
  icon,
  open,
  onToggle,
  bordered,
  children,
}: {
  title: string;
  icon?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  bordered?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn(bordered && "border-t border-border")}>
      <button
        type="button"
        aria-expanded={open}
        className="flex items-center gap-2 w-full px-4 py-2 text-xs font-medium text-muted-foreground hover:bg-accent/30 transition-colors"
        onClick={onToggle}
      >
        {open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
        {icon}
        {title}
      </button>
      {open && <div className="px-4 pb-3">{children}</div>}
    </div>
  );
}

export function AutoExpandTextarea({
  value,
  onChange,
  onBlur,
  placeholder,
  minRows,
}: {
  value: string;
  onChange: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  minRows?: number;
}) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const rows = minRows ?? 3;
  const lineHeight = 20;
  const minHeight = rows * lineHeight;

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
  }, [minHeight]);

  useEffect(() => { adjustHeight(); }, [value, adjustHeight]);

  return (
    <textarea
      ref={textareaRef}
      className="w-full rounded-md border border-border px-2.5 py-1.5 bg-transparent outline-none text-sm font-mono placeholder:text-muted-foreground/40 resize-none overflow-hidden"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onBlur}
      style={{ minHeight }}
    />
  );
}

/**
 * Text input that manages internal draft state.
 * Calls `onCommit` on blur (and optionally on every change if `immediate` is set).
 */
export function DraftInput({
  value,
  onCommit,
  immediate,
  className,
  ...props
}: {
  value: string;
  onCommit: (v: string) => void;
  immediate?: boolean;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className">) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <input
      className={className}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (immediate) onCommit(e.target.value);
      }}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      {...props}
    />
  );
}

/**
 * Auto-expanding textarea with draft state and blur-commit.
 */
export function DraftTextarea({
  value,
  onCommit,
  immediate,
  placeholder,
  minRows,
}: {
  value: string;
  onCommit: (v: string) => void;
  immediate?: boolean;
  placeholder?: string;
  minRows?: number;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const rows = minRows ?? 3;
  const lineHeight = 20;
  const minHeight = rows * lineHeight;

  const adjustHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(minHeight, el.scrollHeight)}px`;
  }, [minHeight]);

  useEffect(() => { adjustHeight(); }, [draft, adjustHeight]);

  return (
    <textarea
      ref={textareaRef}
      className="w-full rounded-md border border-border px-2.5 py-1.5 bg-transparent outline-none text-sm font-mono placeholder:text-muted-foreground/40 resize-none overflow-hidden"
      placeholder={placeholder}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (immediate) onCommit(e.target.value);
      }}
      onBlur={() => {
        if (draft !== value) onCommit(draft);
      }}
      style={{ minHeight }}
    />
  );
}

/**
 * Number input with draft state and blur-commit.
 */
export function DraftNumberInput({
  value,
  onCommit,
  immediate,
  className,
  ...props
}: {
  value: number;
  onCommit: (v: number) => void;
  immediate?: boolean;
  className?: string;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "className" | "type">) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);

  return (
    <input
      type="number"
      className={className}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (immediate) onCommit(Number(e.target.value) || 0);
      }}
      onBlur={() => {
        const num = Number(draft) || 0;
        if (num !== value) onCommit(num);
      }}
      {...props}
    />
  );
}

/**
 * "Choose" button that opens a dialog explaining the user must manually
 * type the path due to browser security limitations.
 */
export function ChoosePathButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="inline-flex items-center rounded-md border border-border px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent/50 transition-colors shrink-0"
        onClick={() => setOpen(true)}
      >
        选择
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>手动指定路径</DialogTitle>
            <DialogDescription>
              浏览器无法通过文件选择器读取完整的本地路径。请复制绝对路径并粘贴到输入框。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 text-sm">
            <section className="space-y-1.5">
              <p className="font-medium">macOS（访达）</p>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>在访达中找到文件夹。</li>
                <li>按住 <kbd>Option</kbd> 并右键点击文件夹。</li>
                <li>点击「将文件夹拷贝为路径名称」。</li>
                <li>将结果粘贴到路径输入框。</li>
              </ol>
              <p className="rounded-md bg-muted px-2 py-1 font-mono text-xs">
                /Users/yourname/Documents/project
              </p>
            </section>
            <section className="space-y-1.5">
              <p className="font-medium">Windows（文件资源管理器）</p>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>在文件资源管理器中找到文件夹。</li>
                <li>按住 <kbd>Shift</kbd> 并右键点击文件夹。</li>
                <li>点击「复制文件地址」。</li>
                <li>将结果粘贴到路径输入框。</li>
              </ol>
              <p className="rounded-md bg-muted px-2 py-1 font-mono text-xs">
                C:\Users\yourname\Documents\project
              </p>
            </section>
            <section className="space-y-1.5">
              <p className="font-medium">使用终端（macOS / Linux）</p>
              <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
                <li>运行 <code>cd /path/to/folder</code>.</li>
                <li>运行 <code>pwd</code>.</li>
                <li>将输出结果复制到路径输入框。</li>
              </ol>
            </section>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              确定
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/**
 * Label + input rendered on the same line (inline layout for compact fields).
 */
export function InlineField({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <div className="flex items-center gap-1.5 shrink-0">
        <label className="text-xs text-muted-foreground">{label}</label>
        {hint && <HintIcon text={hint} />}
      </div>
      <div className="w-24 ml-auto">{children}</div>
    </div>
  );
}
