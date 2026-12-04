import { memberName } from "@/components/access/member-labels";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { ChangeEvent, type ReactNode, useEffect, useId, useState } from "react";
import { AgentObservabilitySettingsSection } from "../components/observability/AgentObservabilitySettings";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type InteractionResolverGovernance,
  type IssueThreadInteractionKind,
} from "@paperclipai/shared";
import { useCompany } from "../context/CompanyContext";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { useOptionalToastActions } from "../context/ToastContext";
import { useCloudInstance } from "../hooks/useCloudInstance";
import { resolveCompanyArchiveDeparture } from "../lib/company-selection";
import { cloudPortfolioManageUrl } from "../lib/cloudLinks";
import { navigateTopLevel } from "@/lib/browserNavigation";
import { companiesApi } from "../api/companies";
import { accessApi } from "../api/access";
import { assetsApi } from "../api/assets";
import { describeError } from "@/api/errors";
import { queryKeys } from "../lib/queryKeys";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { Archive, ChevronDown, ClipboardCheck, Settings2, Wallet, type LucideIcon } from "lucide-react";
import "@/opc/settings.css";
import {
  InteractionGovernancePanel,
  applyGovernanceChange,
  type GovernanceField,
  type GovernanceSelectValue,
} from "../components/InteractionGovernancePanel";
import { CompanyPatternIcon } from "../components/CompanyPatternIcon";
import {
  HintIcon,
  ToggleField,
} from "../components/agent-config-primitives";
import { InstanceGeneralSettings } from "./InstanceGeneralSettings";

export function CompanySettings() {
  const {
    companies,
    selectedCompany,
    selectedCompanyId,
    setSelectedCompanyId
  } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toastActions = useOptionalToastActions();
  const cloud = useCloudInstance();
  // Managed instances derive the task ID prefix from the company name, so a
  // rename here also renumbers the existing task IDs.
  const isCloudManaged = Boolean(cloud);
  // General settings local state
  const [companyName, setCompanyName] = useState("");
  const [description, setDescription] = useState("");
  const [logoUrl, setLogoUrl] = useState("");
  const profileTitle = useId();
  const rulesTitle = useId();
  const [governance, setGovernance] = useState<InteractionResolverGovernance>({});

  // Sync local state from the selected company. Keyed on the saved values, not
  // the company object: the sections that save on change (Hiring, Decisions,
  // governance, logo) refetch the company list, and that fresh object must not
  // wipe an unsaved name or description draft.
  const savedName = selectedCompany?.name ?? null;
  const savedDescription = selectedCompany?.description ?? "";
  const savedLogoUrl = selectedCompany?.logoUrl ?? "";
  const savedGovernance = selectedCompany?.interactionResolverGovernance;
  useEffect(() => {
    if (savedName === null) return;
    setCompanyName(savedName);
    setDescription(savedDescription);
  }, [selectedCompanyId, savedName, savedDescription]);
  useEffect(() => {
    if (savedName === null) return;
    setLogoUrl(savedLogoUrl);
    setGovernance(savedGovernance ?? {});
  }, [selectedCompanyId, savedName, savedLogoUrl, savedGovernance]);

  const generalDirty =
    !!selectedCompany &&
    (companyName !== selectedCompany.name ||
      description !== (selectedCompany.description ?? ""));

  const generalMutation = useMutation({
    mutationFn: (data: {
      name: string;
      description: string | null;
    }) => companiesApi.update(selectedCompanyId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    }
  });

  const settingsMutation = useMutation({
    mutationFn: (requireApproval: boolean) =>
      companiesApi.update(selectedCompanyId!, {
        requireBoardApprovalForNewAgents: requireApproval
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    }
  });

  // Members populate the default decision owner and budget owner pickers.
  // Ownerless "Needs You" cards route to the default decision owner's "For
  // you" list; clearing it sends them to the claimable Unassigned pool
  // (PAP-749 task 1d-lite). A budget hard stop also goes to the budget owner,
  // and Company keeps showing it (task 1d).
  const membersQuery = useQuery({
    queryKey: queryKeys.access.companyMembers(selectedCompanyId ?? ""),
    queryFn: () => accessApi.listMembers(selectedCompanyId!),
    enabled: !!selectedCompanyId,
  });

  // Each owner saves on change with only its own field, so neither belongs to
  // the General draft or its "Save changes" button. Waiting for the refetch
  // keeps the picker on the new owner instead of flashing back to the old one.
  async function saveDefaultDecisionOwner(defaultDecisionOwnerUserId: string | null) {
    const company = await companiesApi.update(selectedCompanyId!, { defaultDecisionOwnerUserId });
    await queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    return company;
  }

  async function saveBudgetOwner(budgetOwnerUserId: string | null) {
    const company = await companiesApi.update(selectedCompanyId!, { budgetOwnerUserId });
    await queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    return company;
  }

  const membersView = useQueryView(membersQuery);
  const memberOptions = (membersQuery.data?.members ?? [])
    .filter((member) => member.user?.id)
    .map((member) => (
      <option key={member.user!.id} value={member.user!.id}>
        {memberName(member.user!)}
      </option>
    ));

  const governanceMutation = useMutation({
    mutationFn: (next: InteractionResolverGovernance) =>
      companiesApi.update(selectedCompanyId!, { interactionResolverGovernance: next }),
    onSuccess: (company) => {
      setGovernance(company.interactionResolverGovernance ?? {});
      queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
    }
  });

  function handleGovernanceChange(
    kind: IssueThreadInteractionKind,
    field: GovernanceField,
    value: GovernanceSelectValue,
  ) {
    const next = applyGovernanceChange(governance, kind, field, value);
    setGovernance(next);
    governanceMutation.mutate(next);
  }

  const syncLogoState = (nextLogoUrl: string | null) => {
    setLogoUrl(nextLogoUrl ?? "");
    void queryClient.invalidateQueries({ queryKey: queryKeys.companies.all });
  };

  const logoUploadMutation = useMutation({
    mutationFn: (file: File) =>
      assetsApi
        .uploadCompanyLogo(selectedCompanyId!, file)
        .then((asset) => companiesApi.update(selectedCompanyId!, { logoAssetId: asset.assetId })),
    onSuccess: (company) => {
      syncLogoState(company.logoUrl);
    }
  });

  const clearLogoMutation = useMutation({
    mutationFn: () => companiesApi.update(selectedCompanyId!, { logoAssetId: null }),
    onSuccess: (company) => {
      syncLogoState(company.logoUrl);
    }
  });

  function handleLogoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.currentTarget.value = "";
    if (!file) return;
    logoUploadMutation.mutate(file);
  }

  function handleClearLogo() {
    clearLogoMutation.mutate();
  }

  const archiveMutation = useMutation({
    mutationFn: ({ companyId }: { companyId: string }) =>
      companiesApi.archive(companyId),
    onSuccess: async (_result, { companyId }) => {
      // Never stay on the archived company's settings: the only visible
      // change would be the archive button going inert. Leave for wherever
      // still makes sense (another active company, the Cloud portfolio, or
      // the companies list), with a toast naming what happened.
      const archived = companies.find((company) => company.id === companyId);
      const archivedName = archived?.name ?? "组织";
      const departure = resolveCompanyArchiveDeparture({
        archivedCompanyId: companyId,
        companies,
        cloudPortfolioUrl: cloudPortfolioManageUrl(cloud?.cloudBaseUrl),
      });
      if (departure.kind === "cloud_portfolio") {
        // The whole organization is on its way to being archived by the
        // control plane; a full navigation to the Cloud portfolio replaces
        // this document, so cache invalidation below would never run.
        navigateTopLevel(departure.url);
        return;
      }
      if (departure.kind === "company") {
        toastActions?.pushToast({
          title: `${archivedName}已归档`,
          body: `已切换至${departure.company.name}。`,
          tone: "info",
          dedupeKey: `company-archive-departure:${companyId}`,
        });
        setSelectedCompanyId(departure.company.id);
        navigate(`/${departure.company.issuePrefix}/dashboard`, { replace: true });
      } else {
        toastActions?.pushToast({
          title: `${archivedName}已归档`,
          body: "你可以在此列表中恢复已归档的组织。",
          tone: "info",
          dedupeKey: `company-archive-departure:${companyId}`,
        });
        navigate(`/${archived?.issuePrefix ?? ""}/companies`, { replace: true });
      }
      await queryClient.invalidateQueries({
        queryKey: queryKeys.companies.all
      });
      await queryClient.invalidateQueries({
        queryKey: queryKeys.companies.stats
      });
    }
  });

  useEffect(() => {
    setBreadcrumbs([
      { label: selectedCompany?.name ?? "工作区", href: "/workbench/overview" },
      { label: "系统设置" }
    ]);
  }, [setBreadcrumbs, selectedCompany?.name]);

  if (!selectedCompany) {
    return (
      <div className="text-sm text-muted-foreground">
        请先在上方的切换器中选择一个组织。
      </div>
    );
  }

  function handleSaveGeneral() {
    generalMutation.mutate({
      name: companyName.trim(),
      description: description.trim() || null
    });
  }

  const logoBusy = logoUploadMutation.isPending || clearLogoMutation.isPending;
  const logoError = logoUploadMutation.error ?? clearLogoMutation.error;
  return (
    <div className="opc-settings-page">
      <header className="opc-settings-heading">
        <h1>工作区设置</h1>
        <p>更新工作区资料，并按需调整审批和管理规则。</p>
      </header>

      <form className="opc-settings-profile" aria-labelledby={profileTitle} onSubmit={(event) => {
        event.preventDefault();
        if (generalDirty && companyName.trim() && !generalMutation.isPending) handleSaveGeneral();
      }}>
        <div className="opc-settings-profile-body">
          <div className="opc-settings-fields">
            <h2 id={profileTitle}>工作区资料</h2>
            <label className="opc-settings-field">
              <span>工作区名称</span>
              <input required type="text" value={companyName} onChange={(event) => setCompanyName(event.target.value)} />
            </label>
            {isCloudManaged && (
              <p className="opc-settings-note">重命名可能更改任务编号前缀。请确认现有任务链接是否需要更新。</p>
            )}
            <label className="opc-settings-field">
              <span>简介 <small>可选</small></span>
              <textarea value={description} placeholder="写一句话介绍这个工作区" rows={3}
                onChange={(event) => setDescription(event.target.value)} />
            </label>
          </div>
          <div className="opc-settings-logo">
            <h3>工作区标志</h3>
            <CompanyPatternIcon companyName={companyName || selectedCompany.name} logoUrl={logoUrl || null}
              className="opc-settings-logo-preview" />
            <div className="opc-settings-logo-actions">
              <label className="opc-settings-file">
                {logoUploadMutation.isPending ? "正在上传…" : logoUrl ? "更换标志" : "上传标志"}
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                  className="sr-only" onChange={handleLogoFileChange} disabled={logoBusy} />
              </label>
              {logoUrl && <Button type="button" size="sm" variant="ghost" disabled={logoBusy} onClick={handleClearLogo}>
                {clearLogoMutation.isPending ? "正在移除…" : "移除"}
              </Button>}
            </div>
            <p className="opc-settings-note" role={logoError ? "alert" : undefined}>
              {logoError ? describeError(logoError).body : "支持 PNG、JPEG、WEBP、GIF 和 SVG"}
            </p>
          </div>
        </div>
        <footer className="opc-settings-form-footer">
          <div aria-live="polite" className="opc-settings-save-feedback">
            {generalMutation.isError ? <span role="alert">{describeError(generalMutation.error).body}</span> :
              generalDirty ? "有未保存的修改" : generalMutation.isSuccess ? "已保存" : null}
          </div>
          <div className="opc-settings-form-actions">
            {generalDirty && <Button type="button" size="sm" variant="ghost" disabled={generalMutation.isPending}
              onClick={() => {
                setCompanyName(selectedCompany.name);
                setDescription(selectedCompany.description ?? "");
                generalMutation.reset();
              }}>撤销修改</Button>}
            <Button type="submit" size="sm" disabled={!generalDirty || generalMutation.isPending || !companyName.trim()}>
              {generalMutation.isPending ? "正在保存…" : "保存更改"}
            </Button>
          </div>
        </footer>
      </form>

      <section className="opc-settings-rule-section" aria-labelledby={rulesTitle}>
        <h2 id={rulesTitle}>管理规则</h2>
        <div className="opc-settings-disclosure-list">
          <SettingsDisclosure title="员工与审批" description="新员工审批和对话应答范围" icon={ClipboardCheck}>
            <div data-testid="company-settings-team-section">
              <ToggleField label="新增 AI 员工需要审批" hint="需要通过人工审批后，新员工才会就任。"
                checked={!!selectedCompany.requireBoardApprovalForNewAgents}
                onChange={(next) => { if (!settingsMutation.isPending) settingsMutation.mutate(next); }}
                toggleTestId="company-settings-team-approval-toggle" />
              {settingsMutation.isError && <p role="alert" className="text-sm text-destructive">{describeError(settingsMutation.error).body}</p>}
            </div>
            <div className="min-w-0 overflow-x-auto" data-testid="company-settings-interaction-governance-frame">
              <InteractionGovernancePanel governance={governance} onChange={handleGovernanceChange}
                isPending={governanceMutation.isPending} errorMessage={governanceMutation.error ? describeError(governanceMutation.error).body : null} />
            </div>
          </SettingsDisclosure>
          <SettingsDisclosure title="决策与预算" description="指定待决策事项与预算预警的负责人" icon={Wallet}>
            <div className="space-y-4" data-testid="company-settings-decisions-section">
              <p className="opc-settings-note">选择负责人后立即保存。</p>
              {membersView.kind === "error" && <QueryErrorState error={membersView.error} onRetry={membersView.retry} />}
              <DecisionOwnerField label="默认决策负责人" hint="未明确指派的决策事项会进入该成员的待处理列表。"
                testId="company-settings-default-decision-owner" unsetLabel="未分配（由成员自行领取）"
                savedUserId={selectedCompany.defaultDecisionOwnerUserId ?? null} memberOptions={memberOptions}
                membersLoading={membersQuery.isLoading} fallbackError="无法保存默认决策负责人。" save={saveDefaultDecisionOwner} />
              <DecisionOwnerField label="预算负责人" hint="达到预算上限的事项会通知该成员。"
                testId="company-settings-budget-owner" unsetLabel="未分配（仅公司视图可见）"
                savedUserId={selectedCompany.budgetOwnerUserId ?? null} memberOptions={memberOptions}
                membersLoading={membersQuery.isLoading} fallbackError="无法保存预算负责人。" save={saveBudgetOwner} />
            </div>
          </SettingsDisclosure>
          <SettingsDisclosure title="实例与运行记录" description="日志、保留期限和实例设置" icon={Settings2}>
            <AgentObservabilitySettingsSection companyId={selectedCompany.id} />
            <InstanceGeneralSettings embedded />
          </SettingsDisclosure>
          <SettingsDisclosure title="归档工作区" description="停止在工作台侧栏中显示此工作区" icon={Archive}>
            <p className="opc-settings-note">归档后，可以在工作区列表中恢复。</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="destructive" disabled={archiveMutation.isPending || selectedCompany.status === "archived"}
                onClick={() => {
                  if (window.confirm("确定归档「" + selectedCompany.name + "」吗？")) archiveMutation.mutate({ companyId: selectedCompany.id });
                }}>
                {archiveMutation.isPending ? "正在归档…" : selectedCompany.status === "archived" ? "已归档" : "归档工作区"}
              </Button>
              {archiveMutation.error && <span role="alert" className="text-sm text-destructive">{describeError(archiveMutation.error).body}</span>}
            </div>
          </SettingsDisclosure>
        </div>
      </section>
    </div>
  );
}

function SettingsDisclosure({ title, description, icon: Icon, children }: {
  title: string;
  description: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  const [visited, setVisited] = useState(false);
  return (
    <details className="opc-settings-disclosure" onToggle={(event) => {
      if (event.currentTarget.open) setVisited(true);
    }}>
      <summary>
        <span className="opc-settings-disclosure-icon"><Icon size={18} aria-hidden="true" /></span>
        <span className="opc-settings-disclosure-label"><strong>{title}</strong><small>{description}</small></span>
        <ChevronDown className="opc-settings-chevron" size={16} aria-hidden="true" />
      </summary>
      {visited && <div className="opc-settings-disclosure-body">{children}</div>}
    </details>
  );
}


/**
 * One Decisions owner picker. It saves on change, on its own, so the page's
 * General "Save changes" never carries it. A real `<label htmlFor>` names the
 * select, and the line under it reports saving, saved, or the server's error
 * (for example the 422 for an owner who is not an active member).
 */
function DecisionOwnerField({
  label,
  hint,
  testId,
  unsetLabel,
  savedUserId,
  memberOptions,
  membersLoading,
  fallbackError,
  save,
}: {
  label: string;
  hint: string;
  testId: string;
  unsetLabel: string;
  savedUserId: string | null;
  memberOptions: ReactNode;
  membersLoading: boolean;
  fallbackError: string;
  save: (userId: string | null) => Promise<unknown>;
}) {
  const controlId = useId();
  const errorId = `${controlId}-error`;
  const mutation = useMutation({
    mutationFn: save,
    // Quick successive picks save in order, so the last choice is what sticks.
    scope: { id: `company-settings:${testId}` },
  });
  // Show the choice while it saves. Otherwise show what the server holds, so
  // a rejected owner snaps back beside its error.
  const value = mutation.isPending ? (mutation.variables ?? "") : (savedUserId ?? "");
  const errorMessage = mutation.error ? describeError(mutation.error).body ?? fallbackError : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-1.5">
        <label htmlFor={controlId} className="text-xs text-muted-foreground">
          {label}
        </label>
        <HintIcon text={hint} />
      </div>
      <NativeSelect
        id={controlId}
        data-testid={testId}
        value={value}
        // Not disabled while saving: disabling would drop keyboard focus.
        disabled={membersLoading}
        aria-busy={mutation.isPending || undefined}
        aria-invalid={errorMessage ? true : undefined}
        aria-describedby={errorMessage ? errorId : undefined}
        onChange={(event) => mutation.mutate(event.target.value === "" ? null : event.target.value)}
      >
        <option value="">{unsetLabel}</option>
        {memberOptions}
      </NativeSelect>
      {errorMessage ? (
        <p id={errorId} role="alert" className="text-xs text-destructive">
          {errorMessage}
        </p>
      ) : (
        <p role="status" className="min-h-4 text-xs text-muted-foreground">
          {mutation.isPending ? "正在保存…" : mutation.isSuccess ? "已保存" : null}
        </p>
      )}
    </div>
  );
}
