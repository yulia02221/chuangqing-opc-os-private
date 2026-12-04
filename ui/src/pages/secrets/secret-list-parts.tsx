import type { ReactNode } from "react";
import type { Agent } from "@paperclipai/shared";
import { Building2, ChevronRight, CircleHelp, Users } from "lucide-react";
import { AgentAvatar } from "../../components/AgentAvatar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "../../lib/utils";
import type { SecretOriginGroup } from "./secret-origin";

/** Which agents hold the secret; falls back to other places it is set, then to "Not used yet". */
export function SecretUsedBy({ agents, otherUseCount = 0 }: { agents: readonly Agent[]; otherUseCount?: number }) {
  if (agents.length === 0) {
    return (
      <span className="truncate text-sm text-muted-foreground">
        {otherUseCount > 0 ? `在 ${otherUseCount} ${otherUseCount === 1 ? "place" : "places"} 中设置` : "尚未使用"}
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-center gap-2 text-sm">
      <span className="flex shrink-0 -space-x-1.5">
        {agents.slice(0, 3).map((agent) => (
          <AgentAvatar key={agent.id} agent={agent} size={24} className="ring-2 ring-background" />
        ))}
      </span>
      <span className="truncate text-muted-foreground">
        {agents.length === 1 ? agents[0].name : `${agents.length} 名员工`}
      </span>
    </span>
  );
}

/** Who supplies the value: the organization, or each user (with how many have). */
export function SecretProvidedBy({ perUser, coverage }: { perUser: boolean; coverage?: ReactNode }) {
  const Icon = perUser ? Users : Building2;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {perUser ? "每位用户" : "组织"}
        {perUser && coverage ? <> · {coverage}</> : null}
      </span>
    </span>
  );
}

export function HowSecretsWork() {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground">
          <CircleHelp className="h-3.5 w-3.5" aria-hidden />
          密钥如何使用
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 text-sm">
        <ol className="flex list-decimal flex-col gap-2 pl-4 text-muted-foreground">
          <li>只需添加一次密钥。可由组织提供一个共享值，也可让用户各自填写。</li>
          <li>在此处或员工设置中选择哪些员工可使用此密钥。项目也可为其下的所有任务统一设置密钥。</li>
          <li>
            运行开始时，员工会通过环境变量取得密钥，例如{" "}
            <code className="font-mono text-foreground">GITHUB_TOKEN</code>。此后将不再显示密钥值。
          </li>
        </ol>
      </PopoverContent>
    </Popover>
  );
}

/** One collapsible origin ("Connections", "Model sign-ins", …) inside Managed by Paperclip. */
export function ManagedSecretGroup({
  group,
  count,
  open,
  onToggle,
  children,
}: {
  group: SecretOriginGroup;
  count: number;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const Icon = group.icon;
  return (
    <div data-testid={`managed-secret-group-${group.id}`}>
      <button
        type="button"
        className="flex w-full items-center gap-2.5 border-b border-border/60 px-3 py-2.5 text-left hover:bg-accent/40"
        aria-expanded={open}
        onClick={onToggle}
      >
        <ChevronRight
          className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", open && "rotate-90")}
          aria-hidden
        />
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="shrink-0 text-sm font-medium">{group.label}</span>
        <span className="hidden min-w-0 flex-1 truncate text-xs text-muted-foreground @min-[40rem]:inline">{group.detail}</span>
        <span className="ml-auto shrink-0 text-sm tabular-nums text-muted-foreground">
          {count} 个密钥
        </span>
      </button>
      {open ? children : null}
    </div>
  );
}
