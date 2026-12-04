import { lazy, Suspense, useCallback } from "react";
import { ArrowLeft, ChevronRight } from "lucide-react";
import { Link, Navigate, useLocation, useOutlet, type To } from "react-router-dom";
import { AgentContextualMobileNav } from "@/components/AgentContextualSidebar";
import { PropertiesPanel } from "@/components/PropertiesPanel";
import { RouteErrorBoundary } from "@/components/RouteErrorBoundary";
import { SidePanelToggleButton } from "@/components/side-panel";
import { ToastViewport } from "@/components/ToastViewport";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { AGENT_FILTER_TABS } from "@/lib/agent-filter-tabs";
import { RouteScopeContext } from "@/lib/RouteScopeContext";
import { linkTo } from "./model";
import { scopeTeamDestination, TEAM_WORKBENCH_PATH, teamTabHref, teamTaskHref } from "./team-routes";
import { TaskExecutionRecords } from "./team/TaskExecutionRecords";
import { EmployeeModelPanel } from "./team/EmployeeModelPanel";
import { useCompany } from "@/context/CompanyContext";
import "./team.css";

const BoardDialogs = lazy(() => import("@/components/BoardDialogs").then((module) => ({ default: module.BoardDialogs })));

const backLabels = ["员工管理", "员工列表", "今日任务", "待审批事项", "技能列表", "今日任务"];
const agentCollectionPaths = new Set<string>([...AGENT_FILTER_TABS, "new"]);

export function TeamWorkspace({ companyPrefix, tab }: { companyPrefix: string; tab: number }) {
  const location = useLocation();
  const outlet = useOutlet();
  const { selectedCompanyId } = useCompany();
  const { breadcrumbs, breadcrumbToolbar, breadcrumbPanelControl, mobileToolbar } = useBreadcrumbs();
  const scope = useCallback((to: To) => scopeTeamDestination(to, companyPrefix, tab), [companyPrefix, tab]);
  const [, item, subview] = location.pathname.slice(TEAM_WORKBENCH_PATH.length + 1).split("/");
  const agentRef = tab === 1 && item && !agentCollectionPaths.has(item) ? item : null;
  const taskDetail = tab === 2 && Boolean(item) && !["all", "active", "backlog", "done", "recent"].includes(item);
  const agentDetail = agentRef || (tab === 1 && item === "new");
  const approvalDetail = tab === 3 && item && !["pending", "all"].includes(item);
  const skillDetail = tab === 4 && item && (subview || !["studio", "sources"].includes(item));
  const orgDetail = tab === 0 && Boolean(item);
  const runDetail = tab === 5 && item === "agents";
  const detail = orgDetail || agentDetail || taskDetail || approvalDetail || skillDetail || runDetail;
  const taskTitle = taskDetail ? breadcrumbs.at(-1) : null;
  const returnTask = runDetail && typeof location.state?.taskIssueRef === "string" ? location.state.taskIssueRef : null;
  const back = returnTask ? teamTaskHref(returnTask)
    : taskDetail || runDetail ? linkTo("overview", 1)
    : orgDetail ? teamTabHref(1)
    : teamTabHref(tab);

  if (location.pathname.replace(/\/+$/, "") === TEAM_WORKBENCH_PATH) {
    const search = new URLSearchParams(location.search);
    search.delete("tab");
    return <Navigate replace to={{ pathname: teamTabHref(tab), search: search.toString(), hash: location.hash }} />;
  }

  return (
    <RouteScopeContext.Provider value={scope}>
      <section className="opc-panel opc-team-view" aria-label="产品工坊内容" data-team-tab={tab} data-team-detail={detail ? "" : undefined}>
        {detail && (
          <div className="opc-team-toolbar">
            <Link to={back}><ArrowLeft size={15} />{returnTask ? "返回任务" : backLabels[tab]}</Link>
            {taskTitle?.identifier && (
              <div className="opc-team-task-title">
                <ChevronRight size={14} aria-hidden="true" />
                {taskTitle.leading}
                <span>{taskTitle.label}</span>
              </div>
            )}
            {taskDetail && item && <TaskExecutionRecords key={item} issueRef={item} />}
            {taskDetail && breadcrumbPanelControl && <SidePanelToggleButton {...breadcrumbPanelControl} />}
            {taskDetail && (breadcrumbToolbar ?? mobileToolbar)}
          </div>
        )}
        {agentRef && <AgentContextualMobileNav agentRef={agentRef} />}
        <div className="opc-team-body">
          <div className="opc-team-content" id="main-content" data-task-detail={taskDetail || undefined}>
            <RouteErrorBoundary>{outlet}</RouteErrorBoundary>
            {tab === 1 && !detail && selectedCompanyId && (
              <EmployeeModelPanel companyId={selectedCompanyId} />
            )}
          </div>
          {taskDetail && <PropertiesPanel taskDetailLayout />}
        </div>
      </section>
      <Suspense fallback={null}><BoardDialogs showStarPrompt={false} /></Suspense>
      <ToastViewport />
    </RouteScopeContext.Provider>
  );
}
