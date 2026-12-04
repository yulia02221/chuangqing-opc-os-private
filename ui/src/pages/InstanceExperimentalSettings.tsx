import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, FlaskConical, Lock, Play } from "lucide-react";
import type {
  InstanceExperimentalSettings,
  InstanceExperimentalSettingsWithManaged,
  InstanceFeatureKey,
  ManagedSettingMetadata,
  PatchInstanceExperimentalSettings,
} from "@paperclipai/shared";
import { experimentalSettingKey } from "@paperclipai/shared";
import { instanceSettingsApi } from "@/api/instanceSettings";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { useHiddenSettings } from "@/hooks/useHiddenSettings";
import { getWorktreeInstanceId, isWorktreeRuntime } from "../lib/worktree-branding";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { queryKeys } from "../lib/queryKeys";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ClassicWorkspaceSetting } from "@/components/ClassicWorkspaceSetting";
import { describeError } from "@/api/errors";

type WorktreeRunExecutionDisplayState =
  | { kind: "off" }
  | { kind: "armed"; activatedAt: string }
  | { kind: "fail_closed"; reason: "missing_cutoff" | "missing_instance_id" | "instance_mismatch" };

/**
 * Mirror of the server's `resolveWorktreeRunExecutionActivation` fail-closed
 * ladder (server/src/services/instance-settings.ts) so the card never claims a
 * copied/legacy row is arming execution. The derived fields are display-only —
 * the PATCH the toggle sends still writes just the boolean.
 */
function resolveWorktreeRunExecutionDisplayState(
  settings:
    | Pick<
        InstanceExperimentalSettings,
        | "enableWorktreeRunExecution"
        | "worktreeRunExecutionActivatedAt"
        | "worktreeRunExecutionActivationInstanceId"
      >
    | undefined,
  currentInstanceId: string | null,
): WorktreeRunExecutionDisplayState {
  if (settings?.enableWorktreeRunExecution !== true) return { kind: "off" };
  if (!settings.worktreeRunExecutionActivatedAt) return { kind: "fail_closed", reason: "missing_cutoff" };
  if (!currentInstanceId) return { kind: "fail_closed", reason: "missing_instance_id" };
  if (settings.worktreeRunExecutionActivationInstanceId !== currentInstanceId) {
    return { kind: "fail_closed", reason: "instance_mismatch" };
  }
  return { kind: "armed", activatedAt: settings.worktreeRunExecutionActivatedAt };
}

function formatActivationTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

// PAP-11233: keep Conference Room code intact, but hide the user-facing opt-in for now.
const SHOW_CONFERENCE_ROOM_EXPERIMENTAL_SETTING = false;

function ManagedByCloudBadge() {
  return (
    <Badge variant="outline" className="text-muted-foreground">
      <Lock aria-hidden="true" />
      由 Paperclip Cloud 管理
    </Badge>
  );
}

function ExperimentalToggleCard({
  title,
  description,
  footnote,
  checked,
  onCheckedChange,
  disabled,
  settingKey,
  managed,
}: {
  title: string;
  description: string;
  footnote?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled: boolean;
  /** Flag key backing this card; operator-hidden keys render nothing. */
  settingKey: InstanceFeatureKey;
  managed?: ManagedSettingMetadata;
}) {
  const { hidden: hiddenSettings } = useHiddenSettings();
  const isManaged = managed?.managed === true;
  if (hiddenSettings.has(experimentalSettingKey(settingKey))) return null;
  return (
    <Card id={`experimental-${settingKey}`} className="block scroll-mt-4 bg-transparent p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {isManaged ? <ManagedByCloudBadge /> : null}
          </div>
          <p className="max-w-2xl text-sm text-muted-foreground">{description}</p>
          {footnote ? <p className="max-w-2xl text-xs text-muted-foreground">{footnote}</p> : null}
        </div>
        <ToggleSwitch
          checked={checked}
          onCheckedChange={(next) => {
            if (isManaged) return;
            onCheckedChange(next);
          }}
          disabled={disabled || isManaged}
          aria-label={title}
        />
      </div>
    </Card>
  );
}

export function InstanceExperimentalSettings() {
  const { setBreadcrumbs } = useBreadcrumbs();
  const queryClient = useQueryClient();
  const { hidden: hiddenSettings } = useHiddenSettings();
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    setBreadcrumbs([
      { label: "设置", href: "/company/settings" },
      { label: "实验功能" },
    ]);
  }, [setBreadcrumbs]);

  const experimentalQuery = useQuery({
    queryKey: queryKeys.instance.experimentalSettings,
    queryFn: () => instanceSettingsApi.getExperimental(),
  });
  const experimentalView = useQueryView(experimentalQuery);

  const toggleMutation = useMutation<
    InstanceExperimentalSettingsWithManaged,
    Error,
    PatchInstanceExperimentalSettings,
    { previousSettings?: InstanceExperimentalSettingsWithManaged }
  >({
    mutationFn: async (patch: PatchInstanceExperimentalSettings) =>
      instanceSettingsApi.updateExperimental(patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: queryKeys.instance.experimentalSettings });
      const previousSettings = queryClient.getQueryData<InstanceExperimentalSettingsWithManaged>(
        queryKeys.instance.experimentalSettings,
      );
      if (previousSettings) {
        queryClient.setQueryData<InstanceExperimentalSettingsWithManaged>(
          queryKeys.instance.experimentalSettings,
          { ...previousSettings, ...patch },
        );
      }
      return { previousSettings };
    },
    onSuccess: async (updatedSettings) => {
      setActionError(null);
      queryClient.setQueryData(queryKeys.instance.experimentalSettings, updatedSettings);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.instance.experimentalSettings }),
        queryClient.invalidateQueries({ queryKey: queryKeys.adapters.all }),
        queryClient.invalidateQueries({ queryKey: ["built-in-agents"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.health }),
        queryClient.invalidateQueries({ queryKey: ["apps"] }),
      ]);
    },
    onError: (error, _patch, context) => {
      if (context?.previousSettings) {
        queryClient.setQueryData(queryKeys.instance.experimentalSettings, context.previousSettings);
      }
      setActionError(describeError(error).body);
    },
  });

  if (experimentalQuery.isLoading || experimentalView.kind === "reconnecting") {
    return (
      <div className="max-w-6xl space-y-6">
        <ClassicWorkspaceSetting key="personal-workspace" />
        <div className="text-sm text-muted-foreground">正在加载实验设置…</div>
      </div>
    );
  }

  if (experimentalView.kind === "error") {
    return (
<div className="max-w-6xl space-y-6"><ClassicWorkspaceSetting key="personal-workspace" />      <QueryErrorState
        size="page"
        error={experimentalQuery.error}
        action="加载实验设置"
        onRetry={experimentalView.retry}
        retrying={experimentalView.isFetching}
      />
</div>
    );
  }

  const inWorktree = isWorktreeRuntime();
  // Present only on cloud-managed instances: keys the managed overlay controls
  // render locked with the "Managed by Paperclip Cloud" badge. Self-hosted
  // responses carry no `managedKeys`, so every card stays editable.
  const managedKeys = experimentalQuery.data?.managedKeys ?? {};
  const enableWorktreeRunExecution = experimentalQuery.data?.enableWorktreeRunExecution === true;
  const worktreeRunExecutionManaged = managedKeys.enableWorktreeRunExecution?.managed === true;
  const worktreeRunExecutionState = resolveWorktreeRunExecutionDisplayState(
    experimentalQuery.data,
    getWorktreeInstanceId(),
  );
  const enableEnvironments = experimentalQuery.data?.enableEnvironments === true;
  const enableNativeRunner = experimentalQuery.data?.enableNativeRunner === true;
  const enableChatConnectors = experimentalQuery.data?.enableChatConnectors === true;
  const enableManagedSandboxOnly = experimentalQuery.data?.enableManagedSandboxOnly === true;
  const enableIsolatedWorkspaces = experimentalQuery.data?.enableIsolatedWorkspaces === true;
  const enableIsolatedWorkspacesByDefault =
    experimentalQuery.data?.enableIsolatedWorkspacesByDefault === true;
  // Streamlined left navigation is now the standard sidebar (PAP-12472); the
  // experimental opt-out was retired, so it no longer surfaces a toggle here.
  const enableStreamlinedUi = experimentalQuery.data?.enableStreamlinedUi !== false;
  const enableConferenceRoomChat = experimentalQuery.data?.enableConferenceRoomChat === true;
  const enableClassicTaskInterface = experimentalQuery.data?.enableClassicTaskInterface === true;
  const enableIssuePlanDecompositions =
    experimentalQuery.data?.enableIssuePlanDecompositions === true;
  const enableExperimentalFileViewer =
    experimentalQuery.data?.enableExperimentalFileViewer === true;
  const enableExternalObjects = experimentalQuery.data?.enableExternalObjects === true;
  const enableBuiltInAgents = experimentalQuery.data?.enableBuiltInAgents === true;
  const enableBetaSkills = experimentalQuery.data?.enableBetaSkills === true;
  const enableSummaries = experimentalQuery.data?.enableSummaries === true;
  const enableStatusCards = experimentalQuery.data?.enableStatusCards === true;
  const summariesManaged = managedKeys.enableSummaries?.managed === true;
  const statusCardsManaged = managedKeys.enableStatusCards?.managed === true;
  const statusCardsBlockedByManagedSummaries = summariesManaged && !enableSummaries;
  const summariesRequiredByManagedStatusCards = statusCardsManaged && enableStatusCards;
  const enableDecisions = experimentalQuery.data?.enableDecisions === true;
  const enableResponsibilities = experimentalQuery.data?.enableResponsibilities === true;
  const enableGoalsSidebarLink = experimentalQuery.data?.enableGoalsSidebarLink === true;
  const enableCases = experimentalQuery.data?.enableCases === true;
  const enableServerInfoDebugView = experimentalQuery.data?.enableServerInfoDebugView === true;
  const enablePaperclipDeveloperMode =
    experimentalQuery.data?.enablePaperclipDeveloperMode === true;
  const enableSimplifiedEnglishInteractions =
    experimentalQuery.data?.enableSimplifiedEnglishInteractions === true;
  const enableFirstTaskPlanProposal =
    experimentalQuery.data?.enableFirstTaskPlanProposal === true;
  const enableCloudTrialInference =
    experimentalQuery.data?.enableCloudTrialInference === true;
  const enableSmokeLab = experimentalQuery.data?.enableSmokeLab === true;
  const autoRestartDevServerWhenIdle = experimentalQuery.data?.autoRestartDevServerWhenIdle === true;
  const isVisible = (key: InstanceFeatureKey) => !hiddenSettings.has(experimentalSettingKey(key));
  const showWorktreeRunExecution = inWorktree && isVisible("enableWorktreeRunExecution");
  const showDeveloperSection = showWorktreeRunExecution || ([
    "autoRestartDevServerWhenIdle",
    "enableManagedSandboxOnly",
    "enablePaperclipDeveloperMode",
    "enableServerInfoDebugView",
    "enableSmokeLab",
    "enableIssuePlanDecompositions",
  ] satisfies InstanceFeatureKey[]).some(isVisible);
  const showLegacySection = isVisible("enableClassicTaskInterface") || isVisible("enableGoalsSidebarLink");
  return (
    <div className="max-w-6xl space-y-6">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <FlaskConical className="h-5 w-5 text-muted-foreground" />
          <h1 className="text-lg font-semibold">实验功能</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          选择试用仍在评估、尚未默认启用的功能。
        </p>
      </div>

      <ClassicWorkspaceSetting key="personal-workspace" />

      <div
        role="alert"
        className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <div className="space-y-1 text-sm">
            <p className="font-medium text-foreground">实验功能可能随时中断。</p>
            <p className="text-muted-foreground">
              这些功能需要手动启用，可能随时变更、停用或移除，不保证兼容性。请避免将其用于关键业务或生产流程。
            </p>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
          {actionError}
        </div>
      )}

      <section className="space-y-3" aria-labelledby="experimental-features-heading">
        <div className="space-y-1">
          <h2 id="experimental-features-heading" className="text-sm font-semibold">
            实验功能
          </h2>
          <p className="text-sm text-muted-foreground">
            仍在评估中的可选功能。
          </p>
        </div>

        <ExperimentalToggleCard
          title="领域与职责工作台"
          description="按你关心的领域和承担的职责组织工作台。智能员工可通过访谈协助创建，所有更改都可撤销。"
          footnote="关闭后恢复经典工作台，已设置的领域与职责会保留。"
          checked={enableResponsibilities}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableResponsibilities: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableResponsibilities"
          managed={managedKeys.enableResponsibilities}

        />

        <ExperimentalToggleCard
          title="测试版技能"
          description="允许智能员工固定使用 Paperclip 核心技能的测试版本。关闭后会恢复默认正式版，保留已保存的版本选择。"
          checked={enableBetaSkills}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableBetaSkills: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableBetaSkills"
          managed={managedKeys.enableBetaSkills}

        />

        <ExperimentalToggleCard
          title="内置智能员工"
          description="显示系统管理的内置智能员工，包括名单徽标、内置员工标签页和设置入口。"
          checked={enableBuiltInAgents}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableBuiltInAgents: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableBuiltInAgents"
          managed={managedKeys.enableBuiltInAgents}

        />

        <ExperimentalToggleCard
          title="成果案例"
          description="让任务创建并持续完善博客文章、系列帖子等成果。启用案例标签页和员工案例 API。"
          footnote="关闭后隐藏案例标签并停用案例 API，现有案例数据会保留。"
          checked={enableCases}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableCases: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableCases"
          managed={managedKeys.enableCases}

        />

        <ExperimentalToggleCard
          title="聊天连接器"
          description="让智能员工接入 Slack、Discord、Microsoft Teams 和 Telegram 会话。"
          footnote="关闭后隐藏实验性聊天设置和关联任务控件，已有聊天连接继续运行。AgentMail、GitHub 审查机器人和工具连接器可照常使用。"
          checked={enableChatConnectors}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableChatConnectors: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableChatConnectors"
          managed={managedKeys.enableChatConnectors}

        />

        <ExperimentalToggleCard
          title="云端初始推理服务"
          description="新的云工作区可通过服务器代理，先用 OpenCode 和 GPT-6 Luna 启动首个智能员工，稍后再连接模型提供方。"
          checked={enableCloudTrialInference}
          onCheckedChange={(checked) =>
            toggleMutation.mutate({ enableCloudTrialInference: checked })
          }
          disabled={toggleMutation.isPending}
          settingKey="enableCloudTrialInference"
          managed={managedKeys.enableCloudTrialInference}

        />

        <ExperimentalToggleCard
          title="合并收件箱与任务列表"
          description="在经典工作区中将收件箱并入任务。任务项显示未读数，可通过视图菜单打开个人及组织任务视图。"
          footnote="协调工作区始终在任务中包含个人视图。经典工作区关闭此项后将恢复独立收件箱，已有数据会保留。"
          checked={experimentalQuery.data?.enableCombinedInboxTasks ?? false}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableCombinedInboxTasks: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableCombinedInboxTasks"
          managed={managedKeys.enableCombinedInboxTasks}

        />

        {SHOW_CONFERENCE_ROOM_EXPERIMENTAL_SETTING ? (
          <ExperimentalToggleCard
            title="团队会议室"
            description="在同一聊天中与全队协作，查看实时动态，体验新版入门流程和气泡式任务对话。关闭后恢复经典界面。"
            checked={enableConferenceRoomChat}
            onCheckedChange={(checked) => toggleMutation.mutate({ enableConferenceRoomChat: checked })}
            disabled={toggleMutation.isPending}
            settingKey="enableConferenceRoomChat"
            managed={managedKeys.enableConferenceRoomChat}

          />
        ) : null}

        <ExperimentalToggleCard
          title="使用 Command/Ctrl + Enter 提交"
          description="恢复任务回复和新任务的旧版快捷键。按 Command/Ctrl + Enter 提交，按 Enter 换行。"
          footnote="默认关闭。按 Enter 提交，按 Shift + Enter 换行。"
          checked={experimentalQuery.data?.enableLegacyComposerSubmit === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableLegacyComposerSubmit: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableLegacyComposerSubmit"
          managed={managedKeys.enableLegacyComposerSubmit}

        />

        <ExperimentalToggleCard
          title="决策"
          description="在主侧栏显示「决策」，集中查看等待你处理的任务。此功能仍在评估中。"
          checked={enableDecisions}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableDecisions: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableDecisions"
          managed={managedKeys.enableDecisions}

        />

        <ExperimentalToggleCard
          title="持久化应用操作（MCP 任务）"
          description="将持续集成或部署等耗时操作作为任务跟踪。即使调用结束、重启或重新部署，智能员工也可稍后获取结果，避免重复执行。"
          footnote="适用于支持 MCP 任务的应用。关闭后将停止新建任务，应用恢复原有的响应方式。"
          checked={experimentalQuery.data?.enableMcpTasks === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableMcpTasks: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableMcpTasks"
          managed={managedKeys.enableMcpTasks}

        />

        <ExperimentalToggleCard
          title="Google Antigravity 协作群"
          description="在 Google Antigravity 员工的任务中以 /swarm 开头评论，即可让协调员、助手和检查员在任务目录中协作。"
          footnote="仅支持已登录 Google 的本地计算机。助手操作会自动批准，助手命令可写入任务目录以外的位置，例如临时目录。"
          checked={experimentalQuery.data?.enableAntigravitySwarm === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableAntigravitySwarm: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableAntigravitySwarm"
          managed={managedKeys.enableAntigravitySwarm}

        />

        <ExperimentalToggleCard
          title="启用运行环境"
          description="在公司设置中显示环境管理，并允许为项目和智能员工分配环境。"
          checked={enableEnvironments}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableEnvironments: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableEnvironments"
          managed={managedKeys.enableEnvironments}

        />

        <ExperimentalToggleCard
          title="启用外部对象"
          description="识别任务中的外部网址，显示关联代码合并请求、工单等对象的当前状态。"
          checked={enableExternalObjects}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableExternalObjects: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableExternalObjects"
          managed={managedKeys.enableExternalObjects}

        />

        <ExperimentalToggleCard
          title="启用隔离工作区"
          description="在项目配置中显示执行工作区控件，允许新旧任务在隔离工作区运行。"
          checked={enableIsolatedWorkspaces}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableIsolatedWorkspaces: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableIsolatedWorkspaces"
          managed={managedKeys.enableIsolatedWorkspaces}

        />

        <ExperimentalToggleCard
          title="实验性快速回复"
          description="允许智能员工开始工作时先发送简短回应。可在「设置 → 服务连接」中配置。"
          checked={experimentalQuery.data?.enableFastResponses ?? false}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableFastResponses: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableFastResponses"
          managed={managedKeys.enableFastResponses}

        />

        <ExperimentalToggleCard
          title="实验性文件查看器"
          description="在任务详情中浏览并预览与该任务关联的工作区文件。"
          checked={enableExperimentalFileViewer}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableExperimentalFileViewer: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableExperimentalFileViewer"
          managed={managedKeys.enableExperimentalFileViewer}

        />

        <ExperimentalToggleCard
          title="首个任务先提交计划文档"
          description="当用户首次提出单项任务时，创业参谋长将撰写简短计划并附上勾选卡片。仅适用于开启后创建的组织。"
          checked={enableFirstTaskPlanProposal}
          onCheckedChange={(checked) =>
            toggleMutation.mutate({ enableFirstTaskPlanProposal: checked })
          }
          disabled={toggleMutation.isPending}
          settingKey="enableFirstTaskPlanProposal"
          managed={managedKeys.enableFirstTaskPlanProposal}

        />

        <ExperimentalToggleCard
          title="Google Workspace 连接器（Paperclip）"
          description="在 Google 审核期间显示内置的 Gmail、云端硬盘和日历连接器。"
          footnote="默认关闭。关闭时 Google 应用通过 Composio 和 Arcade 提供，内置连接器无法配置或运行。"
          checked={experimentalQuery.data?.enableGoogleWorkspaceConnector === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableGoogleWorkspaceConnector: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableGoogleWorkspaceConnector"
          managed={managedKeys.enableGoogleWorkspaceConnector}

        />


        <ExperimentalToggleCard
          title="Grok Bot"
          description="将现有 Grok Bot 接为智能员工。分配任务前请验证例行任务送达及身份验证后的回复。"
          footnote="需要 Paperclip Runner 和启用身份验证的公开 HTTPS 地址。用量不会上报。关闭后会阻止 Grok 调用及新任务分派。"
          checked={experimentalQuery.data?.enableGrokBot === true}
          onCheckedChange={checked => toggleMutation.mutate({ enableGrokBot: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableGrokBot" managed={managedKeys.enableGrokBot}

        />


        <ExperimentalToggleCard
          title="记忆连接器"
          description="连接 Mem0、Zep、Supermemory、Cognee 和 Honcho，提供长期记忆和上下文。"
          footnote="关闭后隐藏这些连接器的设置，现有连接继续运行。"
          checked={experimentalQuery.data?.enableMemoryConnectors === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableMemoryConnectors: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableMemoryConnectors"
          managed={managedKeys.enableMemoryConnectors}

        />

        <ExperimentalToggleCard
          title="Muse 个人助理"
          description="连接个人 Meta Muse。完成配对并检测接收端，确认可以独立在后台回复后即可分配任务。"
          footnote="需要 Paperclip Runner 和启用身份验证的公开 HTTPS 实例。关闭后将停止接受新任务，仍可查看清理和停止记录。服务商不提供用量及成本。"
          checked={experimentalQuery.data?.enableMuse === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableMuse: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableMuse"
          managed={managedKeys.enableMuse}

        />

        <ExperimentalToggleCard
          title="OpenAI Dot"
          description="将 OpenAI Dot 添加为独立的智能员工。分配工作前请先配对并验证事件送达。"
          footnote="需要启用身份验证的公开 HTTPS 实例。关闭后会阻止 Dot 调用和新任务，已保存的连接会保留。"
          checked={experimentalQuery.data?.enableOpenAiDot === true}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableOpenAiDot: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableOpenAiDot"
          managed={managedKeys.enableOpenAiDot}

        />


        <ExperimentalToggleCard
          title="Paperclip Runner"
          description="允许选择 Paperclip Runner，并在沙箱需要时使用经过验证的运行器入口。首次设置会提供符合条件的 GitHub Copilot。关闭后隐藏该选项，现有原生运行不受影响。"
          checked={enableNativeRunner}
          onCheckedChange={(checked) =>
            toggleMutation.mutate({ enableNativeRunner: checked })
          }
          disabled={toggleMutation.isPending}
          settingKey="enableNativeRunner"
          managed={managedKeys.enableNativeRunner}

        />

        <ExperimentalToggleCard
          title="简明英语交互"
          description="要求智能员工使用 ASD-STE100 简明技术英语编写计划确认、问题、建议任务等交互，简述决策所需信息及各选项的结果。"
          checked={enableSimplifiedEnglishInteractions}
          onCheckedChange={(checked) =>
            toggleMutation.mutate({ enableSimplifiedEnglishInteractions: checked })
          }
          disabled={toggleMutation.isPending}
          settingKey="enableSimplifiedEnglishInteractions"
          managed={managedKeys.enableSimplifiedEnglishInteractions}

        />

        <ExperimentalToggleCard
          title="状态卡片"
          description="启用实验性的共享状态看板及其 API。关闭后保留现有卡片数据。"
          footnote="启用状态卡片时，也会启用摘要。"
          checked={enableStatusCards}
          onCheckedChange={(checked) =>
            toggleMutation.mutate(
              checked
                ? { enableSummaries: true, enableStatusCards: true }
                : { enableStatusCards: false },
            )
          }
          disabled={toggleMutation.isPending || statusCardsBlockedByManagedSummaries}
          settingKey="enableStatusCards"
          managed={managedKeys.enableStatusCards}

        />

        <ExperimentalToggleCard
          title="简化界面"
          description="启用精简主侧栏、统一任务与收件箱视图、专注式任务详情，以及智能员工、例行任务、技能和设置的分区导航。"
          footnote="关闭后将恢复旧版框架与导航，任务及页面数据会保留。"
          checked={enableStreamlinedUi}
          onCheckedChange={(checked) => toggleMutation.mutate({ enableStreamlinedUi: checked })}
          disabled={toggleMutation.isPending}
          settingKey="enableStreamlinedUi"
          managed={managedKeys.enableStreamlinedUi}

        />

        <ExperimentalToggleCard
          title="摘要"
          description="在项目与工作区页面显示自动生成的状态摘要，可手动刷新并查看历史版本。关闭后保留已有摘要。"
          footnote="状态卡片依赖摘要，关闭摘要也会停用状态卡片。"
          checked={enableSummaries}
          onCheckedChange={(checked) =>
            toggleMutation.mutate(
              checked || !enableStatusCards
                ? { enableSummaries: checked }
                : { enableSummaries: false, enableStatusCards: false },
            )
          }
          disabled={toggleMutation.isPending || summariesRequiredByManagedStatusCards}
          settingKey="enableSummaries"
          managed={managedKeys.enableSummaries}

        />

        {enableIsolatedWorkspaces && (
          <ExperimentalToggleCard
            title="默认使用隔离工作区"
            description="未指定执行工作区策略的项目将为每项任务创建独立工作树。已设置策略的项目继续使用自己的配置。"
            checked={enableIsolatedWorkspacesByDefault}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableIsolatedWorkspacesByDefault: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableIsolatedWorkspacesByDefault"
            managed={managedKeys.enableIsolatedWorkspacesByDefault}

          />
        )}
      </section>

      {showDeveloperSection ? (
        <section className="space-y-3" aria-labelledby="developer-mode-heading">
          <div className="space-y-1">
            <h2 id="developer-mode-heading" className="text-sm font-semibold">
              Paperclip 开发者模式
            </h2>
            <p className="text-sm text-muted-foreground">
              用于开发、测试和调试 Paperclip 的内部工具。
            </p>
          </div>

          <ExperimentalToggleCard
            title="空闲时自动重启开发服务器"
            description="使用 pnpm dev:once 时，待本地智能员工的排队及运行任务结束后，如后端变更或迁移需要重启，将自动重启服务器。"
            checked={autoRestartDevServerWhenIdle}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ autoRestartDevServerWhenIdle: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="autoRestartDevServerWhenIdle"
            managed={managedKeys.autoRestartDevServerWhenIdle}

          />

          <ExperimentalToggleCard
            title="仅使用托管环境"
            description="隐藏本地环境，所有智能员工在平台托管环境中运行。"
            checked={enableManagedSandboxOnly}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableManagedSandboxOnly: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableManagedSandboxOnly"
            managed={managedKeys.enableManagedSandboxOnly}

          />

          <ExperimentalToggleCard
            title="Paperclip 开发者模式"
            description="显示内部维护工具和可观测性链接，包括运行页面中的 Honeycomb 追踪查询。"
            checked={enablePaperclipDeveloperMode}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enablePaperclipDeveloperMode: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enablePaperclipDeveloperMode"
            managed={managedKeys.enablePaperclipDeveloperMode}

          />

          {showWorktreeRunExecution ? (
            <Card className="block bg-transparent p-5">
              <div className="flex flex-col gap-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold">在此工作树中运行任务</h3>
                      {worktreeRunExecutionManaged ? <ManagedByCloudBadge /> : null}
                    </div>
                    <p className="max-w-2xl text-sm text-muted-foreground">
                      这是独立的 Git 工作树预览实例。开启后，调度器只会自动运行此后创建的任务，复制或已有任务保持暂停。重新开启将重置起始时间。
                    </p>
                  </div>
                  <ToggleSwitch
                    checked={enableWorktreeRunExecution}
                    onCheckedChange={(checked) => {
                      if (worktreeRunExecutionManaged) return;
                      toggleMutation.mutate({ enableWorktreeRunExecution: checked });
                    }}
                    disabled={toggleMutation.isPending || worktreeRunExecutionManaged}
                    aria-label="切换工作树任务执行设置"
                  />
                </div>

                {worktreeRunExecutionState.kind === "armed" ? (
                  <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-sm text-foreground">
                    <Play className="h-4 w-4 shrink-0 text-emerald-600" />
                    <span>
                      只运行此时间之后创建的任务：{" "}
                      <span className="font-medium">
                        {formatActivationTimestamp(worktreeRunExecutionState.activatedAt)}
                      </span>
                      .
                    </span>
                  </div>
                ) : null}

                {worktreeRunExecutionState.kind === "fail_closed" ? (
                  <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-sm">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                    <div className="space-y-0.5">
                      <p className="font-medium text-foreground">任务执行已停用。</p>
                      <p className="text-muted-foreground">
                        {worktreeRunExecutionState.reason === "instance_mismatch"
                          ? "此设置从其他实例复制而来，当前不会自动运行任务。"
                          : "缺少启用时间，当前不会自动运行任务。"}{" "}
                        请关闭后重新开启，以运行在此创建的任务。
                      </p>
                    </div>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          <ExperimentalToggleCard
            title="服务器调试信息"
            description="在账户面板显示服务器重启时间和正在使用的提交版本。"
            checked={enableServerInfoDebugView}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableServerInfoDebugView: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableServerInfoDebugView"
            managed={managedKeys.enableServerInfoDebugView}

          />

          <ExperimentalToggleCard
            title="集成自测"
            description="在「应用 → 开发者」下添加「集成自测」，并在工作台通过本地模拟 OAuth 和 MCP 服务验证各项集成。仅限非公开部署。"
            checked={enableSmokeLab}
            onCheckedChange={(checked) => toggleMutation.mutate({ enableSmokeLab: checked })}
            disabled={toggleMutation.isPending}
            settingKey="enableSmokeLab"
            managed={managedKeys.enableSmokeLab}

          />

          <ExperimentalToggleCard
            title="任务计划拆解"
            description="在任务详情中显示已接受计划的拆解记录，用于调试和验证子任务创建情况。此功能仍在完善中。"
            checked={enableIssuePlanDecompositions}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableIssuePlanDecompositions: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableIssuePlanDecompositions"
            managed={managedKeys.enableIssuePlanDecompositions}

          />
        </section>
      ) : null}

      {showLegacySection ? (
        <section className="space-y-3" aria-labelledby="legacy-heading">
          <div className="space-y-1">
            <h2 id="legacy-heading" className="text-sm font-semibold">
              旧版功能
            </h2>
            <p className="text-sm text-muted-foreground">这些功能计划移除。</p>
          </div>

          <ExperimentalToggleCard
            title="经典任务界面"
            description="恢复旧版任务详情，包括可直接编辑描述的页头、普通评论串和固定属性侧栏。经典视图无法使用折叠实时动态、内联计划和问题卡片及三模式输入框等聊天功能。"
            footnote="切换立即生效，任务数据会保留。"
            checked={enableClassicTaskInterface}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableClassicTaskInterface: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableClassicTaskInterface"
            managed={managedKeys.enableClassicTaskInterface}

          />

          <ExperimentalToggleCard
            title="在侧栏显示目标"
            description="在主侧栏恢复「目标」入口，此功能仍在评估中。"
            checked={enableGoalsSidebarLink}
            onCheckedChange={(checked) =>
              toggleMutation.mutate({ enableGoalsSidebarLink: checked })
            }
            disabled={toggleMutation.isPending}
            settingKey="enableGoalsSidebarLink"
            managed={managedKeys.enableGoalsSidebarLink}

          />
        </section>
      ) : null}
    </div>
  );
}
