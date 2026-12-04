import { useMemo } from "react";
import { Building2, Cpu, Download, KeyRound, Link2, MonitorCog, Puzzle, Shield, Upload, UserRoundPen, Users, type LucideIcon } from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { useCloudInstance } from "@/hooks/useCloudInstance";
import { useHiddenSettings } from "@/hooks/useHiddenSettings";
import { INSTANCE_SETTINGS_PATH_PREFIX } from "@/lib/instance-settings";
import { useLocation, useNavigate } from "@/lib/router";
import { usePluginSlots } from "@/plugins/slots";

interface CompanySettingsPluginSlotLike {
  id: string;
  pluginKey: string;
  displayName: string;
  routePath?: string | null;
}

interface SettingsItem {
  value: CompanySettingsTab;
  label: string;
  href: string;
  icon: LucideIcon;
  hiddenKey?: string;
  hideOnCloud?: boolean;
}

const primaryItems: readonly SettingsItem[] = [
  { value: "general", label: "工作区设置", href: "/company/settings", icon: Building2 },
  { value: "instance-profile", label: "个人资料", href: INSTANCE_SETTINGS_PATH_PREFIX + "/profile", icon: UserRoundPen, hiddenKey: "instance.profile" },
  { value: "members", label: "成员管理", href: "/company/settings/members", icon: Users, hiddenKey: "company.members" },
  { value: "connections", label: "服务连接", href: "/company/settings/connections", icon: Link2 },
];

const advancedItems: readonly SettingsItem[] = [
  { value: "instance-access", label: "访问权限", href: INSTANCE_SETTINGS_PATH_PREFIX + "/access", icon: Shield, hiddenKey: "instance.access" },
  { value: "secrets", label: "密钥管理", href: "/company/settings/secrets", icon: KeyRound, hiddenKey: "company.secrets" },
  { value: "instance-environments", label: "运行环境", href: INSTANCE_SETTINGS_PATH_PREFIX + "/environments", icon: MonitorCog, hiddenKey: "instance.environments" },
  { value: "export", label: "导出", href: "/company/export", icon: Download, hiddenKey: "company.export" },
  { value: "import", label: "导入", href: "/company/import", icon: Upload, hiddenKey: "company.import", hideOnCloud: true },
  { value: "instance-plugins", label: "系统插件", href: INSTANCE_SETTINGS_PATH_PREFIX + "/plugins", icon: Puzzle, hiddenKey: "instance.plugins" },
  { value: "instance-adapters", label: "适配器", href: INSTANCE_SETTINGS_PATH_PREFIX + "/adapters", icon: Cpu, hiddenKey: "instance.adapters" },
];


export type CompanySettingsTab =
  | "general"
  | "export"
  | "import"
  | "members"
  | "secrets"
  | "instance-profile"
  | "instance-environments"
  | "connections"
  | "instance-access"
  | "instance-experimental"
  | "instance-plugins"
  | "instance-adapters"
  | `plugin:${string}:${string}`;

function normalizePluginRoutePath(routePath: string | null | undefined): string {
  return routePath?.replace(/^\/+|\/+$/g, "") ?? "";
}

function matchesSettingsPath(normalizedPath: string, suffix: string): boolean {
  return normalizedPath.endsWith(suffix) || normalizedPath.includes(`${suffix}/`);
}

export function getCompanySettingsTab(
  pathname: string,
  pluginSlots?: readonly CompanySettingsPluginSlotLike[],
): CompanySettingsTab {
  const normalizedPath = pathname.replace(/\/+$/, "");

  if (matchesSettingsPath(normalizedPath, "/company/settings/connections")) {
    return "connections";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/profile`)) {
    return "instance-profile";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/environments`)) {
    return "instance-environments";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/access`)) {
    return "instance-access";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/experimental`)) {
    return "instance-experimental";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/plugins`)) {
    return "instance-plugins";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/adapters`)) {
    return "instance-adapters";
  }

  if (matchesSettingsPath(normalizedPath, `${INSTANCE_SETTINGS_PATH_PREFIX}/general`)) {
    return "general";
  }

  if (matchesSettingsPath(normalizedPath, "/company/settings/environments")) {
    return "instance-environments";
  }

  if (matchesSettingsPath(normalizedPath, "/company/export")) {
    return "export";
  }

  if (matchesSettingsPath(normalizedPath, "/company/import")) {
    return "import";
  }

  if (
    matchesSettingsPath(normalizedPath, "/company/settings/members")
    || matchesSettingsPath(normalizedPath, "/company/settings/access")
  ) {
    return "members";
  }

  if (matchesSettingsPath(normalizedPath, "/company/settings/invites")) {
    return "members";
  }

  if (matchesSettingsPath(normalizedPath, "/company/settings/secrets")) {
    return "secrets";
  }

  if (pluginSlots && pluginSlots.length > 0) {
    for (const slot of pluginSlots) {
      const routePath = normalizePluginRoutePath(slot.routePath);
      if (!routePath) continue;
      if (matchesSettingsPath(normalizedPath, `/company/settings/${routePath}`)) {
        return `plugin:${slot.pluginKey}:${slot.id}`;
      }
    }
  }

  return "general";
}

export function useCompanySettingsNavigation() {
  const location = useLocation();
  const { selectedCompanyId } = useCompany();
  const { hidden: hiddenSettings } = useHiddenSettings();
  const isCloud = Boolean(useCloudInstance());
  const { slots } = usePluginSlots({
    slotTypes: ["companySettingsPage"],
    companyId: selectedCompanyId,
    enabled: !!selectedCompanyId,
  });
  const activeTab = getCompanySettingsTab(location.pathname, slots);
  const groups = useMemo(() => {
    const canShow = (item: SettingsItem) =>
      !(item.hideOnCloud && isCloud) && (!item.hiddenKey || !hiddenSettings.has(item.hiddenKey));
    const pluginItems: SettingsItem[] = slots.flatMap((slot) => {
      const routePath = normalizePluginRoutePath(slot.routePath);
      if (!routePath) return [];
      return [{
        value: ("plugin:" + slot.pluginKey + ":" + slot.id) as CompanySettingsTab,
        label: slot.displayName, href: "/company/settings/" + routePath, icon: Puzzle,
      }];
    });
    return { primary: primaryItems.filter(canShow), advanced: [...advancedItems.filter(canShow), ...pluginItems] };
  }, [slots, hiddenSettings, isCloud]);
  return { ...groups, activeTab };
}

export function CompanySettingsNav() {
  const navigate = useNavigate();
  const { primary, advanced, activeTab } = useCompanySettingsNavigation();
  const items = [...primary, ...advanced];
  const active = items.some((item) => item.value === activeTab) ? activeTab : "";
  return (
    <nav aria-label="设置分类" className="opc-settings-mobile-nav">
      <label htmlFor="opc-settings-destination">设置分类</label>
      <select id="opc-settings-destination" value={active} onChange={(event) => {
        const destination = items.find((item) => item.value === event.target.value);
        if (destination && destination.value !== activeTab) navigate(destination.href);
      }}>
        {!active && <option value="" hidden>{activeTab === "instance-experimental" ? "实验功能" : "选择设置页面"}</option>}
        {primary.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        {advanced.length > 0 && <optgroup label="高级管理">
          {advanced.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
        </optgroup>}
      </select>
    </nav>
  );
}
