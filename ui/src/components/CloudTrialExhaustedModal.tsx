import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type {
  AiConnectionBinding,
  CloudTrialInferenceStatus,
  MigrateCloudTrialAgentsResult,
} from "@paperclipai/shared";
import { cloudInferenceApi } from "@/api/cloud-inference";
import { describeError } from "@/api/errors";
import { AiProviderSetup } from "@/components/ai-connections/AiProviderSetup";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";

export interface CloudTrialExhaustedModalProps {
  open: boolean;
  companyId: string;
  status: CloudTrialInferenceStatus;
  /** When true, blocks closing until the user connects a model provider and migrates agents. */
  required?: boolean;
  /** Initial visual phase override (primarily for Storybook & previewing states). */
  initialPhase?: "connect" | "migrating" | "done" | "error";
  initialResult?: MigrateCloudTrialAgentsResult | null;
  initialError?: string | null;
  onOpenChange?: (open: boolean) => void;
  onMigrationStart?: () => void;
  onMigrated?: (result: MigrateCloudTrialAgentsResult) => void;
}

export function CloudTrialExhaustedModal({
  open,
  companyId,
  status,
  required = true,
  initialPhase = "connect",
  initialResult = null,
  initialError = null,
  onOpenChange,
  onMigrationStart,
  onMigrated,
}: CloudTrialExhaustedModalProps) {
  const queryClient = useQueryClient();
  const [phase, setPhase] = useState<"connect" | "migrating" | "done" | "error">(initialPhase);
  const [migrationResult, setMigrationResult] = useState<MigrateCloudTrialAgentsResult | null>(initialResult);
  const [errorMessage, setErrorMessage] = useState<string | null>(initialError);
  const [lastBinding, setLastBinding] = useState<Exclude<AiConnectionBinding, { mode: "responsible_user" }> | null>(
    null,
  );
  const modalShownTrackedRef = useRef(false);

  useEffect(() => {
    if (!open) {
      modalShownTrackedRef.current = false;
      return;
    }
    if (phase !== "connect" || modalShownTrackedRef.current) return;
    modalShownTrackedRef.current = true;
    void cloudInferenceApi
      .trackTelemetry(companyId, {
        event: "modal_shown",
        trialAgentCount: status.trialAgents.length,
      })
      .catch(() => {
        // Best-effort analytics must never interrupt connecting a provider.
      });
  }, [open, phase, companyId, status.trialAgents.length]);

  const migrateMutation = useMutation({
    mutationFn: (binding: Exclude<AiConnectionBinding, { mode: "responsible_user" }>) =>
      cloudInferenceApi.migrate(companyId, {
        connectionId: binding.connectionId,
        grantId: binding.grantId,
        provider: binding.provider,
        method: binding.method,
        ownership: binding.mode === "shared" ? "shared" : "personal",
        resumeBlockedWork: true,
      }),
    onMutate: (binding) => {
      onMigrationStart?.();
      setLastBinding(binding);
      setErrorMessage(null);
      setPhase("migrating");
    },
    onSuccess: (result) => {
      setMigrationResult(result);
      setPhase("done");
      onMigrated?.(result);
      void queryClient.invalidateQueries({ queryKey: queryKeys.cloudInference.status(companyId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.agents.list(companyId) });
      void queryClient.invalidateQueries({ queryKey: ["ai-connections", companyId] });
    },
    onError: (err) => {
      setErrorMessage(describeError(err).body);
      setPhase("error");
    },
  });

  const canMigrate = status.canMigrate !== false;
  const canClose = !required || !canMigrate || phase === "done";
  const agentCount = status.trialAgents.length;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !canClose) return;
        onOpenChange?.(nextOpen);
      }}
    >
      <DialogContent
        showCloseButton={canClose}
        onEscapeKeyDown={(event) => {
          if (!canClose) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (!canClose) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (!canClose) event.preventDefault();
        }}
        className="max-h-(--sz-85vh) sm:max-w-2xl overflow-y-auto p-0 gap-0"
      >
        {/* Header */}
        <div className="border-b border-border bg-card px-6 py-4">
          <div className="flex items-start gap-3">
            <div
              className={cn(
                "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-lg border",
                phase === "done"
                  ? "border-(--status-task-icon-done)/30 bg-(--diff-add-bg) text-(--diff-add-fg)"
                  : "border-border bg-muted/50 text-foreground",
              )}
            >
              {phase === "done" ? (
                <CheckCircle2 className="size-4" />
              ) : (
                <Sparkles className="size-4" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <DialogHeader className="text-left">
                <DialogTitle className="text-base font-semibold">
                  {phase === "done"
                    ? "模式提供者已连接"
                    : "连接一个模型提供者以继续"}
                </DialogTitle>
              </DialogHeader>
              <DialogDescription className="text-sm text-muted-foreground">
                {phase === "done"
                  ? "您的员工已更新，以便使用您的连接模型提供者。"
                  : !canMigrate
                    ? "公司管理员需要连接一个模型提供者，然后这些员工才能继续运行。"
                    : `您需要连接模型提供者才能继续。我们将自动更新 ${agentCount === 1
                          ? status.trialAgents[0]?.name || "your agent"
                          : agentCount > 1
                            ? `all ${agentCount} agents`
                            : "your agents"} 并拾取您留下的地方。`}
              </DialogDescription>
              {phase !== "done" && status.trialAgents.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-2">
                  <span className="text-xs text-muted-foreground mr-1">
                    {canMigrate ? "将更新：" : "正在等待提供者："}
                  </span>
                  {status.trialAgents.map((agent) => (
                    <span
                      key={agent.id}
                      className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2 py-0.5 text-xs text-foreground"
                    >
                      <Bot className="size-3 text-muted-foreground" />
                      <span className="font-medium">{agent.name}</span>
                      {agent.title ? (
                        <span className="text-muted-foreground">· {agent.title}</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-4">
          {phase === "connect" && !canMigrate && (
            <div className="space-y-4 py-2">
              <p className="text-sm text-muted-foreground">
                您有只读权限访问此公司的员工模型设置。请管理员连接一个模型提供者，这样暂停的员工工作就可以恢复。
              </p>
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => onOpenChange?.(false)}>
                  收起
                </Button>
              </div>
            </div>
          )}

          {phase === "connect" && canMigrate && (
            <AiProviderSetup
              companyId={companyId}
              hideCancel={!canClose}
              hideProviderHeading
              submitLabel="Connect & update agents"
              onCancel={() => {
                if (canClose) onOpenChange?.(false);
              }}
              onComplete={(binding) => {
                migrateMutation.mutate(binding);
              }}
            />
          )}

          {phase === "migrating" && (
            <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
              <Loader2 className="size-6 animate-spin text-primary" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  更新您的员工到您的模型提供者…
                </p>
                <p className="text-xs text-muted-foreground">
                  切换绳索并恢复暂停工作。
                </p>
              </div>
            </div>
          )}

          {phase === "error" && (
            <div className="space-y-4 py-4">
              <div
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm text-destructive"
              >
                <p className="font-medium">无法完成您的员工员工更新</p>
                <p className="mt-1 text-xs opacity-90">
                  {errorMessage ?? "更新您的员工时发生了意外错误。"}
                </p>
              </div>
              <div className="flex items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    setErrorMessage(null);
                    setPhase("connect");
                  }}
                >
                  选择另一个提供者
                </Button>
                {lastBinding && (
                  <Button onClick={() => migrateMutation.mutate(lastBinding)}>
                    <RotateCcw className="size-3.5 mr-1.5" />
                    重试更新
                  </Button>
                )}
              </div>
            </div>
          )}

          {phase === "done" && (
            <div className="space-y-5">
              {migrationResult && migrationResult.agents.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/20 divide-y divide-border">
                  {migrationResult.agents.map((agent) => (
                    <div
                      key={agent.agentId}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Bot className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium text-foreground">{agent.name}</span>
                      </div>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground">
                        {agent.runnerProvider ? `${agent.runnerProvider} · ` : ""}
                        {agent.model}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {migrationResult && migrationResult.resumedRunIds.length > 0 && (
                <div className="flex items-center gap-2 rounded-lg border border-(--status-task-icon-done)/30 bg-(--diff-add-bg) px-3.5 py-2.5 text-xs text-(--diff-add-fg)">
                  <Sparkles className="size-3.5 shrink-0" />
                  <span>你的暂停工作已自动恢复。</span>
                </div>
              )}

              <div className="flex justify-end">
                <Button onClick={() => onOpenChange?.(false)}>
                  继续工作空间
                  <ArrowRight className="size-3.5 ml-1.5" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
