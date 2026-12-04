import type { Ref } from "react";
import { Link, Outlet } from "react-router-dom";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { Brand, WorkspaceSwitcher } from "./Nav";
import { AgentContextualMobileNav, AgentContextualSidebar } from "@/components/AgentContextualSidebar";
import { PropertiesPanel } from "@/components/PropertiesPanel";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import "./employee.css";

export function EmployeeWorkspace({ agentRef, mobile, mainRef }: { agentRef: string; mobile: boolean; mainRef: Ref<HTMLElement> }) {
  return (
    <div className="opc-employee" lang="zh-CN" data-mobile={mobile}>
      <header className="opc-employee-bar">
        <Brand />
        <WorkspaceSwitcher />
        <nav aria-label="当前位置" className="opc-employee-path">
          <Link to="/workbench/team">产品工坊</Link><ChevronRight size={14} aria-hidden="true" /><strong>员工管理</strong>
        </nav>
        <Link to="/workbench/overview" className="opc-employee-back"><ArrowLeft size={16} />返回工作台</Link>
      </header>
      <div className="opc-employee-body">
        {mobile ? <AgentContextualMobileNav agentRef={agentRef} /> : <AgentContextualSidebar agentRef={agentRef} />}
        <main id="main-content" ref={mainRef} tabIndex={-1} className="opc-employee-main">
          <RouteErrorBoundary><Outlet /></RouteErrorBoundary>
        </main>
        <PropertiesPanel />
      </div>
    </div>
  );
}
