import { useEffect } from "react";
import "@/opc/settings.css";
import { useCompany } from "../context/CompanyContext";
import { useBreadcrumbs } from "../context/BreadcrumbContext";
import { DecisionModelSettingsSection } from "../components/decision-models/DecisionModelSettings";
import { FastResponseSettingsSection } from "../components/fast-responses/FastResponseSettings";
import { useFastResponsesEnabled } from "../hooks/useFastResponsesEnabled";
import { PromptInjectionPreventionSettingsSection } from "../components/prompt-injection-prevention/PromptInjectionPreventionSettings";

export function CompanyConnections() {
  const { selectedCompany, selectedCompanyId } = useCompany();
  const { setBreadcrumbs } = useBreadcrumbs();
  const { enabled } = useFastResponsesEnabled();

  useEffect(() => {
    setBreadcrumbs([
      { label: selectedCompany?.name ?? "公司", href: "/dashboard" },
      { label: "设置", href: "/company/settings" },
      { label: "服务连接" },
    ]);
  }, [setBreadcrumbs, selectedCompany?.name]);

  if (!selectedCompanyId) {
    return (
      <div className="text-sm text-muted-foreground">
        请先在上方的切换器中选择一个组织。
      </div>
    );
  }

  return (
    <div className="opc-settings-page">
      <header className="opc-settings-heading">
        <h1>服务连接</h1>
        <p>管理工作区的决策模型、回复设置和输入防护。</p>
      </header>
      <div className="opc-settings-connections">
        <div className="opc-settings-connection">
          <DecisionModelSettingsSection key={selectedCompanyId} companyId={selectedCompanyId} />
        </div>
        <div className="opc-settings-connection">
          <PromptInjectionPreventionSettingsSection key={`injection-${selectedCompanyId}`} companyId={selectedCompanyId} />
        </div>
        {enabled && <div className="opc-settings-connection">
          <FastResponseSettingsSection key={`fast-${selectedCompanyId}`} companyId={selectedCompanyId} />
        </div>}
      </div>
    </div>
  );
}
