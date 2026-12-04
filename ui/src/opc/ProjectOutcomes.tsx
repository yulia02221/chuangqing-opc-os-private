import { useDeferredValue, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Archive, ArrowDownToLine, ArrowUpRight, Bookmark, Boxes, CalendarDays, CheckCircle2, ChevronRight, ClipboardList, FileText, FolderOpen, Layers3, Plus, Search, Star, TrendingUp } from "lucide-react";
import type { Project } from "@paperclipai/shared";
import { outcomeCategories, type CreateOutcome, type OutcomeCategory, type ProjectOutcome, type UpdateOutcome } from "@paperclipai/shared/opc-outcomes";
import { outcomesApi } from "@/api/opc-outcomes";
import { projectsApi } from "@/api/projects";
import { safeExternalHttpUrl } from "@/lib/safe-url";
import { Action, Modal, Problem } from "./Forms";
import { TaskArtifactArchive } from "./Insights";
import { OutcomeEditor, outcomeCategoryEntries } from "./OutcomeEditor";
import { errorText, type Stage, type Task } from "./model";
import "./outcomes.css";

type ArchiveProps = {
  id: string;
  projectId?: string;
  stages: Stage[];
  tasks: Task[];
  agents: { id: string; name: string }[];
  native: (path: string) => string;
};
type RecordStatus = "active" | "verified" | "pending" | "featured" | "archived";
const categoryIcons = { delivery: Boxes, growth: TrendingUp, customer: ClipboardList, finance: Layers3, team: Bookmark, research: Search, other: FileText };
const categoryHelp: Record<OutcomeCategory, string> = {
  delivery: "上线版本、功能验收与交付",
  growth: "流量、获客与活动成效",
  customer: "成交、续约与合作进展",
  finance: "收入、节支与效率提升",
  team: "协作机制、流程与产能",
  research: "访谈、实验与需求结论",
  other: "奖项、展示与其他进展",
};
const statuses: [RecordStatus, string][] = [
  ["active", "全部状态"], ["verified", "已验证"], ["pending", "待验证"], ["featured", "重点成果"], ["archived", "已归档"],
];

function exportCsv(project: string, rows: ProjectOutcome[]) {
  const quote = (value: string) => '"' + (/^[\u0000-\u0020]*[=+\-@]/u.test(value) || /^[\t\r\n]/u.test(value) ? "'" : "") + value.replaceAll('"', '""') + '"';
  const csv = [
    ["项目", "成果名称", "分类", "达成日期", "验证状态", "负责人", "量化结果", "成果说明", "证据链接", "重点成果", "归档状态"],
    ...rows.map((row) => [
      project, row.title, outcomeCategories[row.category], row.achievedOn, row.verified ? "已验证" : "待验证",
      row.owner, row.impact, row.summary, row.evidenceUrl, row.featured ? "是" : "否", row.archivedAt ? "已归档" : "在用",
    ]),
  ].map((row) => row.map(quote).join(",")).join("\r\n");
  const blob = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = blob;
  anchor.download = project.replace(/[\\/:*?"<>|\x00-\x1f]/g, "-").slice(0, 72) + "-成果档案.csv";
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(blob), 1000);
}

export function ProjectOutcomes(props: ArchiveProps) {
  const [selectedId, setSelectedId] = useState("");
  const projects = useQuery({
    queryKey: ["opc", props.id, "outcome-projects"],
    queryFn: () => projectsApi.list(props.id, { includeArchived: true }),
  });
  const project = projects.data?.find((row) => row.id === selectedId)
    ?? projects.data?.find((row) => row.id === props.projectId) ?? projects.data?.[0];

  if (projects.isPending) return <section className="opc-panel oa-placeholder" role="status">正在读取项目…</section>;
  if (projects.isError) return <section className="opc-panel oa-placeholder"><Problem text={errorText(projects.error)} /><Action variant="outline" onClick={() => void projects.refetch()}>重新读取</Action></section>;
  if (!project) return (
    <section className="opc-panel oa-placeholder">
      <FolderOpen size={24} />
      <h2>工作区还没有项目</h2>
      <p>创建项目后即可记录成果和查看任务交付。</p>
    </section>
  );

  return <ProjectOutcomesPanel {...props} key={project.id} project={project} projects={projects.data ?? []} onProjectChange={setSelectedId} />;
}

function ProjectOutcomesPanel({ project, projects, onProjectChange, ...props }: ArchiveProps & {
  project: Project;
  projects: Project[];
  onProjectChange: (id: string) => void;
}) {
  const client = useQueryClient();
  const key = ["opc", props.id, "outcome-records", project.id];
  const records = useQuery({ queryKey: key, queryFn: () => outcomesApi.list(project.id) });
  const [view, setView] = useState<"records" | "artifacts">("records");
  const [category, setCategory] = useState<OutcomeCategory | "">("");
  const [status, setStatus] = useState<RecordStatus>("active");
  const [keyword, setKeyword] = useState("");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const [editor, setEditor] = useState<{ category: OutcomeCategory; record?: ProjectOutcome }>();
  const [detailId, setDetailId] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const all = records.data ?? [];
  const active = all.filter((row) => !row.archivedAt);
  const counts = outcomeCategoryEntries.map(([value, label]) => ({
    value, label, icon: categoryIcons[value], count: active.filter((row) => row.category === value).length,
  }));
  const term = useDeferredValue(keyword).trim().toLocaleLowerCase();
  const byDateOrFilter = all.filter((row) => (
    Boolean(row.archivedAt) === (status === "archived") &&
    (status !== "verified" || row.verified) && (status !== "pending" || !row.verified) &&
    (status !== "featured" || row.featured) &&
    (!category || row.category === category) && (!since || row.achievedOn >= since) && (!until || row.achievedOn <= until) &&
    (!term || [row.title, row.owner, row.summary, row.impact, outcomeCategories[row.category]].some((text) => text.toLocaleLowerCase().includes(term)))
  )).sort((a, b) => b.achievedOn.localeCompare(a.achievedOn) || b.createdAt.localeCompare(a.createdAt));
  const archived = all.length - active.length;
  const detail = all.find((row) => row.id === detailId);

  function reset() { setCategory(""); setKeyword(""); setStatus("active"); setSince(""); setUntil(""); }
  function add(next: OutcomeCategory = category || "delivery") {
    setNotice("");
    setError("");
    setDetailId("");
    setEditor({ category: next });
  }
  function merge(row: ProjectOutcome) {
    client.setQueryData<ProjectOutcome[]>(key, (previous) => [...(previous ?? []).filter((old) => old.id !== row.id), row]);
  }
  async function save(data: CreateOutcome) {
    const { id, ...fields } = data;
    const saved = editor?.record
      ? await outcomesApi.update(project.id, id, { ...fields, revision: editor.record.revision })
      : await outcomesApi.create(project.id, data);
    merge(saved);
    setNotice(editor?.record ? "成果已更新" : "成果已保存");
    setView("records");
    reset();
    setEditor(undefined);
    setDetailId(saved.id);
  }
  async function change(row: ProjectOutcome, data: Omit<UpdateOutcome, "revision">) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const updated = await outcomesApi.update(project.id, row.id, { ...data, revision: row.revision });
      merge(updated);
      if (data.archived !== undefined) {
        setDetailId("");
        setNotice(data.archived ? "成果已归档，可在已归档中恢复" : "成果已恢复");
      }
    } catch (cause) {
      setError(errorText(cause));
      void records.refetch();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="oa">
      <section className="opc-panel oa-overview" aria-label="项目成果概况">
        <div className="oa-project-bar">
          <div className="oa-project">
            <span className="oa-project-icon"><FolderOpen size={21} /></span>
            <label><span>查看项目</span>
              <select aria-label="查看项目" value={project.id} onChange={(event) => onProjectChange(event.target.value)}>
                {projects.map((item) => <option value={item.id} key={item.id}>{item.name}{item.archivedAt ? "（已归档）" : ""}</option>)}
              </select>
            </label>
          </div>
          <div className="oa-actions">
            <Action variant="outline" disabled={view !== "records" || byDateOrFilter.length === 0} onClick={() => exportCsv(project.name, byDateOrFilter)}><ArrowDownToLine size={16} />导出成果</Action>
            <Action disabled={records.isPending || records.isError} onClick={() => add()}><Plus size={17} />记录成果</Action>
          </div>
        </div>
        <dl className="oa-metrics">
          {[
            ["成果记录", active.length],
            ["已验证", active.filter((row) => row.verified).length],
            ["重点成果", active.filter((row) => row.featured).length],
            ["涉及领域", counts.filter((entry) => entry.count > 0).length + " / " + counts.length],
          ].map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{records.isPending || records.isError ? "—" : value}</dd></div>)}
        </dl>
      </section>

      <nav className="oa-views" aria-label="成果视图">
        <button type="button" aria-pressed={view === "records"} onClick={() => setView("records")}><Bookmark size={15} />成果记录</button>
        <button type="button" aria-pressed={view === "artifacts"} onClick={() => setView("artifacts")}><FileText size={15} />任务产出</button>
      </nav>

      {view === "artifacts" ? (
        <TaskArtifactArchive id={props.id} projectId={project.id} agents={props.agents} native={props.native}
          stages={project.id === props.projectId ? props.stages : []} tasks={props.tasks} />
      ) : (
        <div className="oa-content">
          <aside className="opc-panel oa-categories" aria-label="成果分类导航">
            <h2>成果领域</h2>
            <button type="button" aria-pressed={!category} onClick={() => setCategory("")}><Layers3 size={16} /><span>全部领域</span><small>{active.length}</small></button>
            {counts.map(({ value, label, count, icon: Icon }) => (
              <button key={value} type="button" aria-pressed={category === value} onClick={() => setCategory(value)}>
                <Icon size={16} /><span>{label}</span><small>{count}</small>
              </button>
            ))}
          </aside>
          <section className="opc-panel oa-list" aria-label="成果记录">
            <div className="oa-list-tools">
              <label className="oa-search"><Search size={16} /><input aria-label="搜索成果" value={keyword} onChange={(event) => setKeyword(event.target.value)} placeholder="搜索成果、指标和负责人" /></label>
              <select aria-label="验证与归档状态" value={status} onChange={(event) => setStatus(event.target.value as RecordStatus)}>
                {statuses.map(([value, label]) => <option key={value} value={value}>{label}{value === "archived" && archived ? "（" + archived + "）" : ""}</option>)}
              </select>
              <details className="oa-dates"><summary><CalendarDays size={15} />日期筛选</summary>
                <div className="oa-date-fields">
                  <label>起始日期<input type="date" aria-label="起始日期" value={since} max={until || undefined} onChange={(event) => setSince(event.target.value)} /></label>
                  <label>截止日期<input type="date" aria-label="截止日期" value={until} min={since || undefined} onChange={(event) => setUntil(event.target.value)} /></label>
                </div>
              </details>
            </div>
            {records.isPending ? <p className="oa-placeholder" role="status">正在读取成果…</p>
              : records.isError ? <div className="oa-placeholder"><Problem text={errorText(records.error)} /><Action variant="outline" onClick={() => void records.refetch()}>重新读取</Action></div>
              : byDateOrFilter.length ? (
                <>
                  <div className="oa-list-caption">{byDateOrFilter.length} 项成果<span>按达成日期排序</span></div>
                  <ul className="oa-rows">
                    {byDateOrFilter.map((row) => (
                      <li key={row.id}>
                        <button className="oa-row" type="button" onClick={() => { setError(""); setDetailId(row.id); }}>
                          <time dateTime={row.achievedOn}>{row.achievedOn}</time>
                          <span className="oa-row-main"><strong>{row.featured && <Star size={14} aria-label="重点成果" />}{row.title}</strong><small>{outcomeCategories[row.category]}{row.owner && " · " + row.owner}{row.impact && " · " + row.impact}</small></span>
                          <span className={row.verified ? "oa-badge verified" : "oa-badge"}>{row.verified ? "已验证" : "待验证"}</span>
                          <ChevronRight className="oa-arrow" size={16} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              ) : keyword || status !== "active" || since || until || active.length ? (
                <div className="oa-placeholder"><Search size={23} /><h3>暂无符合条件的成果</h3><Action variant="outline" onClick={reset}>清除筛选</Action></div>
              ) : (
                <div className="oa-first">
                  <h2>记录项目的第一项成果</h2>
                  <p>选一个领域，记录做成了什么、带来了什么变化。</p>
                  <div className="oa-examples">
                    {(category ? counts.filter((entry) => entry.value === category) : counts.filter((entry) => entry.value !== "other")).map(({ value, label, icon: Icon }) => (
                      <button type="button" key={value} onClick={() => add(value)}>
                        <Icon size={18} /><span><strong>{label}</strong><small>{categoryHelp[value]}</small></span><Plus size={15} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
          </section>
        </div>
      )}
      <div className="sr-only" role="status">{notice}</div>
      {editor && <OutcomeEditor initial={editor.record} category={editor.category} projectName={project.name} onClose={() => setEditor(undefined)} onSave={save} />}
      {detail && !editor && (
        <Modal title={detail.title} description={project.name + " · " + outcomeCategories[detail.category]} onClose={() => { if (!busy) setDetailId(""); }}>
          <div className="oa-detail">
            <dl><div><dt>达成日期</dt><dd>{detail.achievedOn}</dd></div><div><dt>负责人</dt><dd>{detail.owner || "未填写"}</dd></div>
              <div><dt>验证状态</dt><dd>{detail.verified ? "已验证" : "待验证"}</dd></div>
            </dl>
            {detail.impact && <div className="oa-detail-result"><h3>量化结果</h3><p>{detail.impact}</p></div>}
            {detail.summary && <div><h3>成果说明</h3><p>{detail.summary}</p></div>}
            {safeExternalHttpUrl(detail.evidenceUrl) && <a className="oa-evidence" href={safeExternalHttpUrl(detail.evidenceUrl) ?? undefined} target="_blank" rel="noreferrer"><ArrowUpRight size={16} />打开证据</a>}
            <Problem text={error} />
            <div className="oa-detail-actions">
              <Action variant="outline" busy={busy} onClick={() => void change(detail, { archived: !detail.archivedAt })}><Archive size={16} />{detail.archivedAt ? "恢复" : "归档"}</Action>
              {!detail.archivedAt && <>
                <Action variant="outline" disabled={busy} onClick={() => void change(detail, { featured: !detail.featured })}><Star size={16} />{detail.featured ? "取消重点" : "设为重点"}</Action>
                <Action variant="outline" disabled={busy} onClick={() => void change(detail, { verified: !detail.verified })}><CheckCircle2 size={16} />{detail.verified ? "设为待验证" : "标记已验证"}</Action>
                <Action disabled={busy} onClick={() => setEditor({ category: detail.category, record: detail })}>编辑成果</Action>
              </>}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
