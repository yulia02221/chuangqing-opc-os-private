import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  Check,
  ChevronRight,
  ClipboardCheck,
  FolderKanban,
  Menu,
  Search,
  X,
} from "lucide-react";
import { useCompany } from "@/context/CompanyContext";
import { agentsApi } from "@/api/agents";
import { approvalsApi, isOpenApproval } from "@/api/approvals";
import { issuesApi } from "@/api/issues";
import { projectsApi } from "@/api/projects";
import { queryKeys } from "@/lib/queryKeys";
import { connectivity } from "@/lib/connectivity";
import { Action, Field, Modal, Onboard } from "./Forms";
import { Navigation } from "./Nav";
import { CostStudio } from "./CostStudio";
import { BusinessLedger } from "./BusinessLedger";
import { Dashboard, StartPanel } from "./Dashboard";
import { GrowthWorkspace } from "./growth/GrowthWorkspace";
import { RadarWorkspace } from "./radar/RadarWorkspace";
import { Studio } from "./Studio";
import { RetroPage } from "./Retro";
import { TeamWorkspace } from "./TeamWorkspace";
import { WorkbenchAtmosphere } from "./WorkbenchAtmosphere";
import { teamTabIndex, teamTabOrder } from "./team-routes";
import {
  errorText,
  linkTo,
  sections,
  ventureApi,
  type Task,
} from "./model";

export default function Workbench({ team = false }: { team?: boolean } = {}) {
  const ctx = useCompany(),
    id = ctx.selectedCompany?.id ?? "",
    nav = useNavigate(),
    { pathname } = useLocation(),
    { section } = useParams(),
    [qs] = useSearchParams(),
    client = useQueryClient();
  const page = sections.find((s) => s.id === (team ? "team" : section)) ?? sections[0],
    queryTab = Math.max(
      0,
      Math.min(
        page.tabs.length - 1,
          Number.parseInt(qs.get("tab") ?? (team ? "6" : "0"), 10) || 0,
      ),
    ),
    tab = team ? teamTabIndex(pathname, queryTab) : queryTab;
  const ledgerTab = page.id === "business" && tab < 3;
  const costTab = page.id === "business" && tab === 3;
  const pageTitle = team && tab === 2 ? "任务详情"
    : team && tab === 3 ? "审批事项"
    : team && tab === 5 ? "执行记录"
    : page.tabs[tab] ?? page.label;
  const pageDescription = costTab ? "查看经营支出、模型用量与项目预算。"
    : page.id === "business" && tab === 4 ? "基于账本自动对比本期与上期，结构化沉淀经验与问题，行动项一键转为任务。"
    : page.id === "overview" && tab === 1 ? "安排周期任务，跟踪年度目标与完成记录。"
    : page.id === "overview" && tab === 3 ? "按项目记录交付、增长与经营成果，随时回查证据和原件。"
    : page.id === "radar" && tab === 1 ? "阅读 AIHOT 精选要闻、当前热点和编辑推荐。"
    : page.id === "radar" && tab === 2 ? "查看 GitHub Trending 官方日榜、周榜和月榜。"
    : page.description;
  const [mobile, setMobile] = useState(false),
    [modal, setModal] = useState(""),
    [toast, setToast] = useState(""),
    [search, setSearch] = useState("");
  const opts = { enabled: !!id, retry: 1, refetchInterval: 30000 };
  const menuButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!mobile) return;
    const desktop = window.matchMedia("(min-width: 681px)");
    const closeOnDesktop = () => {
      if (desktop.matches) setMobile(false);
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => {
      desktop.removeEventListener("change", closeOnDesktop);
      menuButton.current?.focus({ preventScroll: true });
    };
  }, [mobile]);
  const venture = useQuery({
    queryKey: ["opc", id, "venture"],
    queryFn: () => ventureApi.get(id),
    ...opts,
  });
  const business = useQuery({
    queryKey: ["opc", id, "business"],
    queryFn: () => ventureApi.business(id),
    ...opts,
  });
  const agents = useQuery({
    queryKey: queryKeys.agents.list(id),
    queryFn: () => agentsApi.list(id),
    ...opts,
  });
  const approvals = useQuery({
    queryKey: queryKeys.approvals.list(id),
    queryFn: () => approvalsApi.list(id),
    ...opts,
  });
  const projects = useQuery({
    queryKey: ["opc", id, "projects"],
    queryFn: () => projectsApi.list(id),
    ...opts,
  });
  const todayTasks = page.id === "overview" && tab === 1;
  const needsCompanyTasks = todayTasks || venture.data?.initialized === false;
  const originalTasks = useQuery({
    queryKey: ["opc", id, "tasks"],
    queryFn: () => issuesApi.list(id),
    ...opts,
    enabled: !!id && needsCompanyTasks,
  });
  const native = (p: string) =>
    "/" + (ctx.selectedCompany?.issuePrefix ?? "") + p;
  const ventureProject = projects.data?.find(
    (p) => p.id === venture.data?.projectId,
  );
  const companyTasks = originalTasks.data
    ?.filter((t) => !t.conversationAgentId)
    .map((t) => ({
      id: t.id,
      title: t.title,
      identifier: t.identifier,
      status: t.status,
      assigneeAgentId: t.assigneeAgentId,
      projectId: t.projectId,
      goalId: t.goalId,
      priority: t.priority,
    }));
  const projectTasks = venture.data?.tasks;
  const tasks: Task[] = (todayTasks ? companyTasks ?? projectTasks : projectTasks ?? companyTasks) ?? [];
  const pendingApprovals = approvals.data?.filter(isOpenApproval).length ?? 0;
  const approvalLabel = pendingApprovals > 0 ? `待审批事项（${pendingApprovals}）` : "待审批事项";
  const mainRef = useRef<HTMLElement>(null);
  const onCompanyChange = team ? () => nav(linkTo("team", tab), { replace: true }) : undefined;
  const reload = () => client.invalidateQueries({ queryKey: ["opc", id] });
  const onStart = () => setModal("onboard");
  const open = (m: string) => {
    setSearch("");
    setModal(m);
  };

  useEffect(() => {
    document.title = pageTitle + " · 创擎 OPC OS";
    setMobile(false);
  }, [pageTitle]);
  useLayoutEffect(() => {
    const panel = mainRef.current;
    if (!panel) return;
    panel.scrollTop = 0;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const motion = getComputedStyle(panel);
    const reveal = panel.animate([
      { opacity: "var(--opc-view-start-opacity)", translate: "var(--opc-view-offset)" },
      { opacity: 1, translate: "none" },
    ], {
      duration: Number.parseFloat(motion.getPropertyValue("--opc-view-time")),
      easing: motion.getPropertyValue("--opc-nav-ease").trim() || undefined,
    });
    return () => reveal.cancel();
  }, [pathname, tab]);
  useEffect(() => {
    setMobile(false);
    setModal("");
  }, [id]);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        open("search");
      }
      if (e.key === "Escape") setMobile(false);
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  const currentBusiness = business.data;
  const dataError =
    ctx.error ??
    (!team && !ledgerTab && !costTab ? [venture, agents, approvals, projects, business, ...(needsCompanyTasks ? [originalTasks] : [])].find(
      (q) => q.isError,
    )?.error : undefined);
  const loading =
    ctx.loading ||
    (!!id &&
      [venture, agents, approvals, projects, business].some(
        (q) => q.isPending,
      )) ||
    (!!id && todayTasks && originalTasks.isPending);
  const company = ctx.selectedCompany?.name ?? "工作空间",
    person = String(venture.data?.profile?.nickname ?? "创业者");
  const searchSections = sections
    .flatMap((s) => (s.id === "team" ? teamTabOrder : s.tabs.map((_, i) => i))
      .map((i) => ({ label: s.tabs[i] + " · " + s.label, url: linkTo(s.id, i) })))
    .filter((item) => !search || item.label.includes(search));
  const dashboardProps = {
    id,
    companyName: company,
    founder: person,
    venture: venture.data,
    business: currentBusiness,
    agents: agents.data ?? [],
    tasks,
    approvals: pendingApprovals,
    project: ventureProject?.name ?? "创业项目",
    onStart,
    native,
    reload,
    notify: setToast,
    tab,
    loading,
  };
  return (
    <div className={"opc-app" + (mobile ? " mobile-open" : "")} data-section={page.id}>
      <Navigation
        current={page.id}
        tab={tab}
        drawer={mobile}
        onCompanyChange={onCompanyChange}
        onNew={() => {
          setMobile(false);
          onStart();
        }}
        onFollow={() => setMobile(false)}
      />
      {mobile && (
        <button
          aria-label="关闭导航"
          className="opc-scrim"
          autoFocus
          onClick={() => setMobile(false)}
        />
      )}
      <div className="opc-work" inert={mobile}>
        <WorkbenchAtmosphere />
        <header className="opc-top">
          <div className="opc-top-identity">
            <button
              ref={menuButton}
              className="opc-mobile-menu"
              aria-label="打开导航"
              aria-expanded={mobile}
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={21} />
            </button>
          </div>
          <span className="opc-top-title">{pageTitle}</span>
          <div className="opc-top-tools">
            <button
              className="opc-search-btn"
              aria-label="搜索工作空间"
              onClick={() => open("search")}
            >
              <Search size={16} />
              <span>搜索工作空间</span>
              <kbd>Ctrl K</kbd>
            </button>
            <button
              className="opc-project"
              onClick={() => (id ? open("project") : onStart())}
              title="当前创业项目"
            >
              <FolderKanban size={16} />
              <span>{ventureProject?.name ?? "创业项目"}</span>
            </button>
            <button
              className="opc-head-icon"
              aria-label="消息通知"
              title="消息通知"
              onClick={() => (id ? nav(native("/inbox")) : open("messages"))}
            >
              <Bell size={17} />
            </button>
            {pendingApprovals > 0 && (
              <button
                className="opc-head-icon"
                title={approvalLabel}
                aria-label={approvalLabel}
                onClick={() => nav(linkTo("team", 3))}
              >
                <ClipboardCheck size={17} />
                {pendingApprovals > 0 && (
                  <span className="opc-approval-count" aria-hidden="true">{pendingApprovals > 99 ? "99+" : pendingApprovals}</span>
                )}
              </button>
            )}
            <button
              className="opc-avatar"
              aria-label="个人资料"
              title={person}
              onClick={() => (id ? nav(native("/company/settings/instance/profile")) : onStart())}
            >
              {person.slice(0, 1)}
            </button>
          </div>
        </header>
        <main className="opc-main" key={id + page.id} ref={mainRef}>
          <header className="opc-heading">
            <h1>{pageTitle}</h1>
            <p>{pageDescription}</p>
          </header>
          {page.id !== "radar" && dataError && (
            <div className="opc-error-banner" role="alert">
              <span>数据读取失败。{errorText(dataError)}</span>
              <button
                onClick={() => {
                  void ctx.retryCompanies();
                  void reload();
                  void agents.refetch();
                  void approvals.refetch();
                  if (todayTasks) void originalTasks.refetch();
                }}
              >
                重试
              </button>
            </div>
          )}
          {page.id === "overview" ? (
            <Dashboard {...dashboardProps} />
          ) : page.id === "radar" ? (
            <RadarWorkspace key={tab} tab={tab} />
          ) : team && ctx.selectedCompany ? (
            <TeamWorkspace companyPrefix={ctx.selectedCompany.issuePrefix} tab={tab} />
          ) : ledgerTab && id ? (
            <BusinessLedger key={id} companyId={id} tab={tab} projects={projects.data}
              projectId={ventureProject?.id} customerId={qs.get("customer")} onSaved={() => void reload()} />
          ) : costTab && id ? (
            <CostStudio
              key={id}
              companyId={id}
              data={currentBusiness}
              projects={projects.data}
              cashStatus={currentBusiness ? "ready" : business.isError || business.fetchStatus === "paused" ? "error" : "loading"}
              reload={reload}
            />
          ) : page.id === "business" && tab === 4 && id && venture.data?.initialized && currentBusiness ? (
            <RetroPage
              key={id}
              id={id}
              venture={venture.data}
              business={currentBusiness}
              reload={reload}
              native={native}
              notify={setToast}
            />
          ) : loading ? (
            <p className="opc-message">正在读取工作区…</p>
          ) : page.id === "growth" && id ? (
            <GrowthWorkspace
              key={id + ":" + tab}
              id={id}
              data={currentBusiness}
              notify={setToast}
              reload={reload}
              tab={tab}
              projectId={ventureProject?.id}
            />
          ) : venture.data?.initialized ? (
            <>
              <Studio
                key={id + page.id + tab}
                id={id}
                section={page.id}
                label={page.tabs[tab] ?? page.label}
                venture={venture.data}
                business={currentBusiness}
                reload={reload}
                native={native}
                notify={setToast}
              />
            </>
          ) : !dataError ? (
            <StartPanel onStart={onStart} />
          ) : null}
        </main>
      </div>
      {modal === "onboard" && (
        <Onboard
          onClose={() => setModal("")}
          onCreated={async (next) => {
            await ctx.reloadCompanies();
            ctx.setSelectedCompanyId(next);
            nav(linkTo("overview"));
            setToast("创业工作区已创建");
          }}
        />
      )}
      {modal === "search" && (
        <Modal title="搜索工作空间" onClose={() => setModal("")}>
          <form
            className="opc-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (id && search.trim()) {
                setModal("");
                nav(native("/search?q=" + encodeURIComponent(search.trim())));
              }
            }}
          >
            <Field label="关键词">
              <input
                autoFocus
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索功能、任务、项目和成果"
              />
            </Field>
            {id && search.trim() && (
              <Action type="submit">
                <Search size={16} />
                搜索「{company}」中的内容
              </Action>
            )}
          </form>
          <div className="opc-quick-links">
            {searchSections.slice(0, 8).map((s) => (
              <Link key={s.url} to={s.url} onClick={() => setModal("")}>
                {s.label}
                <ChevronRight size={14} />
              </Link>
            ))}
            {search && !searchSections.length && !id && <p>没有匹配的功能。</p>}
          </div>
        </Modal>
      )}
      {modal === "project" && (
        <Modal title="公司项目" onClose={() => setModal("")}>
          <div className="opc-quick-links">
            {projects.data?.map((p) => (
              <Link to={native("/projects/" + p.id)} key={p.id}>
                {p.name}
                {venture.data?.projectId === p.id && (
                  <small>当前孵化项目</small>
                )}
                <ChevronRight size={14} />
              </Link>
            ))}
            <Link to={native("/projects")}>
              管理全部项目
              <ArrowUpRight size={14} />
            </Link>
          </div>
        </Modal>
      )}
      {modal === "messages" && (
        <Modal title="消息通知" onClose={() => setModal("")}>
          <div className="opc-empty">
            <Bell />
            <strong>暂无消息</strong>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="opc-toast" role="status">
          <Check size={16} />
          {toast}
          <button aria-label="关闭提示" onClick={() => setToast("")}>
            <X size={14} />
          </button>
        </div>
      )}
    </div>
  );
}
