import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Building2,
  ChevronsUpDown,
  Moon,
  Plus,
  Settings2,
  Sun,
} from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { useTheme } from "@/context/ThemeContext";
import { linkTo, type SectionId } from "./model";
import { WorkspaceSections } from "./WorkspaceRail";
import "./opc.css";
import "./glass.css";

export function Brand() {
  return (
    <Link to="/" className="opc-brand" aria-label="创擎首页">
      <span className="opc-brand-mark" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <b>创擎</b>
      <em>OPC OS</em>
    </Link>
  );
}
type NavContext = {
  current?: SectionId;
  tab?: number;
  onNew?: () => void;
  onFollow?: () => void;
  onCompanyChange?: () => void;
};

export function WorkspaceSwitcher({ current, onNew, onFollow, onCompanyChange }: NavContext) {
  const navigate = useNavigate(),
    { companies, selectedCompany, setSelectedCompanyId } = useCompany(),
    [switcher, setSwitcher] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!switcher) return;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target))
        setSwitcher(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setSwitcher(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, [switcher]);
  return (
    <div className="opc-switch-wrap" ref={wrap}>
      <button
        className="opc-company"
        ref={trigger}
        onClick={() => setSwitcher(!switcher)}
        aria-expanded={switcher}
        aria-label={"切换公司：" + (selectedCompany?.name ?? "我的工作空间")}
        title="切换公司"
      >
        <span className="opc-company-icon">
          <Building2 size={18} />
        </span>
        <span className="opc-company-name">
          <strong>{selectedCompany?.name ?? "我的工作空间"}</strong>
          <small>创业工作区</small>
        </span>
        <ChevronsUpDown size={14} />
      </button>
      {switcher && (
        <div className="opc-switch-menu">
          {companies.map((c) => (
            <button
              key={c.id}
              onClick={() => {
                setSelectedCompanyId(c.id);
                if (c.id !== selectedCompany?.id) onCompanyChange?.();
                setSwitcher(false);
                if (!current) navigate(linkTo("overview"));
                onFollow?.();
              }}
            >
              {c.name}
            </button>
          ))}
          {onNew ? (
            <button
              onClick={() => {
                setSwitcher(false);
                onNew();
              }}
            >
              <Plus size={15} />
              创建创业工作区
            </button>
          ) : (
            <Link to="/">管理工作区</Link>
          )}
        </div>
      )}
    </div>
  );
}

export function SettingsLink({ onNew, onFollow }: NavContext) {
  const { selectedCompany } = useCompany();
  return (
    <Link
      to={
        selectedCompany
          ? "/" + selectedCompany.issuePrefix + "/company/settings"
          : "/workbench/team"
      }
      title="系统设置"
      onClick={(e) => {
        if (!selectedCompany && onNew) {
          e.preventDefault();
          onNew();
        }
        onFollow?.();
      }}
    >
      <Settings2 />
      <span>系统设置</span>
    </Link>
  );
}

export function Navigation({
  current,
  tab,
  drawer,
  onNew,
  onFollow,
  onCompanyChange,
  children,
}: NavContext & { children?: ReactNode; drawer?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  const themeLabel = theme === "dark" ? "切换到浅色主题" : "切换到深色主题";
  return (
    <aside className="opc-sidebar" aria-label="工作台侧栏">
      <div className="opc-brand-row">
        <Brand />
      </div>
      <WorkspaceSwitcher current={current} onNew={onNew} onFollow={onFollow} onCompanyChange={onCompanyChange} />
      <nav aria-label="业务导航">
        <WorkspaceSections current={current} tab={tab} drawer={drawer} onFollow={onFollow} />
      </nav>
      {children}
      <footer>
        <SettingsLink onNew={onNew} onFollow={onFollow} />
        <button type="button" aria-label={themeLabel} title={themeLabel} onClick={toggleTheme}>
          {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
          <span>{theme === "dark" ? "浅色主题" : "深色主题"}</span>
        </button>
      </footer>
    </aside>
  );
}
export function NativeNavigation({ children }: { children?: ReactNode }) {
  return (
    <div className="opc-native">
      <Navigation>{children}</Navigation>
    </div>
  );
}
