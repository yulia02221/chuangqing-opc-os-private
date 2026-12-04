import { describeError } from "@/api/errors";
import { ShieldCheck, ShieldX, ArrowRight } from "lucide-react";
import { Button } from "./ui/button";
import { cn } from "../lib/utils";

export interface ProjectAccessNoticeProps {
  agentName?: string;
  projectName?: string;
  ready: boolean;
  canManage: boolean;
  canRetry: boolean;
  onManage: () => void;
  onRetry: () => void;
  error?: Error | null;
  className?: string;
}

export function ProjectAccessNotice({ agentName = "This agent", projectName, ready, canManage, canRetry, onManage, onRetry, error, className }: ProjectAccessNoticeProps) {
  return <section role={ready ? "status" : "alert"} aria-label="项目准入" className={cn("space-y-4 rounded-lg border border-border p-4", className)}>
    <div className="flex items-start gap-3">
      {ready ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-hidden /> : <ShieldX className="mt-0.5 size-5 shrink-0 text-destructive" aria-hidden />}
      <div className="min-w-0 space-y-2">
        <h3 className="text-sm font-semibold">{ready ? "项目接入准备就绪" : `${agentName} 无法访问此工程`}</h3>
        <p className="text-sm text-muted-foreground">{ready
          ? "员工现在可以访问所需的工程。 重试继续保存您保存的消息。"
          : `此任务需要${projectName ?? "a project"}在员工机允许的项目之外。 员工机尚未启动。您的消息已被保存。`}</p>
        {!ready && !canManage && <p className="text-sm text-muted-foreground">拥有员工管理权限的人可以在员工权限/信任设置中添加此项目。</p>}
      </div>
    </div>
    <div className="flex flex-wrap gap-2 pl-8">
      {ready ? canRetry && <Button size="sm" onClick={onRetry}>重试任务<ArrowRight className="size-4" aria-hidden /></Button>
        : <Button size="sm" variant="outline" onClick={onManage}>{canManage ? "管理项目访问" : "查看员工访问"}<ArrowRight className="size-4" aria-hidden /></Button>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{describeError(error).body}</p>}
    {!ready && <details className="pl-8 text-xs text-muted-foreground"><summary className="cursor-pointer">运行细节</summary>
      <dl className="mt-3 grid grid-cols-2 gap-2"><dt>停止期间</dt><dd>工作空间设置</dd><dt>原因</dt><dd>超出允许范围的项目</dd><dt>提供商已启动</dt><dd>没有</dd></dl>
    </details>}
  </section>;
}
