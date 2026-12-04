import { ArrowLeft, ChevronDown, Settings2 } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { sidebarBadgesApi } from "@/api/sidebarBadges";
import { ApiError } from "@/api/client";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { useCompanySettingsNavigation } from "./access/CompanySettingsNav";
import { ContextualSidebarFrame } from "./ContextualSidebarFrame";
import { SidebarNavItem } from "./SidebarNavItem";
import { primarySidebarStyles } from "./primary-sidebar-styles";
import "@/opc/settings.css";

export function CompanySettingsSidebar() {
  const { selectedCompanyId } = useCompany();
  const { primary, advanced, activeTab } = useCompanySettingsNavigation();
  const membersVisible = primary.some((item) => item.value === "members");
  const { data: badges } = useQuery({
    queryKey: selectedCompanyId ? queryKeys.sidebarBadges(selectedCompanyId) : ["sidebar-badges", "__disabled__"],
    queryFn: async () => {
      try {
        return await sidebarBadgesApi.get(selectedCompanyId!);
      } catch (error) {
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
        throw error;
      }
    },
    enabled: !!selectedCompanyId && membersVisible,
    refetchInterval: 15_000,
  });

  return (
    <ContextualSidebarFrame surface="settings" title="系统设置" showHeader={false} className={primarySidebarStyles.surface + " opc-settings-rail"}>
      <div data-slot="settings-sidebar-header" className="opc-settings-back">
        <SidebarNavItem to="/workbench/overview" label="返回工作台" icon={ArrowLeft} />
      </div>
      <nav aria-label="系统设置" data-slot="contextual-sidebar-nav" className={primarySidebarStyles.nav}>
        <div data-slot="contextual-sidebar-group" className={primarySidebarStyles.group}>
          {primary.map(({ value, href, label, icon }) => (
            <SidebarNavItem key={value} to={href} label={label} icon={icon} end={value === "general"}
              active={activeTab === value} badge={value === "members" ? badges?.joinRequests : undefined}
              className="opc-settings-nav-link" />
          ))}
        </div>
        {advanced.length > 0 && (
          <details className="opc-settings-advanced" open={advanced.some((item) => item.value === activeTab) || undefined}>
            <summary><Settings2 size={16} aria-hidden="true" /><span>高级管理</span><ChevronDown size={15} aria-hidden="true" /></summary>
            <div className={primarySidebarStyles.group}>
              {advanced.map(({ value, href, label, icon }) => (
                <SidebarNavItem key={value} to={href} label={label} icon={icon}
                  active={activeTab === value} className="opc-settings-nav-link" />
              ))}
            </div>
          </details>
        )}
      </nav>
    </ContextualSidebarFrame>
  );
}
