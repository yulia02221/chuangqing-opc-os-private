import { memo, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Background, BackgroundVariant, Controls, Handle, Position, ReactFlow, ReactFlowProvider,
  applyNodeChanges, useNodesInitialized, useReactFlow,
  type Edge, type Node, type NodeProps, type XYPosition } from "@xyflow/react";
import { Check, CircleHelp, GripVertical, Link2, Network, Plus, Save, Search, Trash2, Unlink2, Users } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { AgentAvatar } from "@/components/AgentAvatar";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { agentRoleNames } from "@/lib/board-labels";
import { Action, Field, Modal, Problem } from "../Forms";
import { errorText } from "../model";
import type { Team, TeamDraft } from "./api";
import "@xyflow/react/dist/style.css";
import "./team-canvas.css";

type Employee = Pick<Agent, "id" | "name" | "title" | "role">;
type Props = {
  team?: Team;
  roster: Employee[];
  onSave: (draft: TeamDraft) => Promise<void>;
  onCancel: () => void;
};
type Card = { name: string; role: string; joined: boolean; employee?: Employee; count?: number };
type GraphNode = Node<Card, "center" | "employee">;
const centerId = "team";
const dragType = "application/x-opc-team-employee";
const initialCenter = { x: 0, y: 0 };
const fitOptions = { padding: 0.2, maxZoom: 1, duration: 150 };

function roleOf(employee: Employee) {
  return employee.title?.trim() || agentRoleNames[employee.role] || employee.role;
}

const CenterCard = memo(function CenterCard({ data }: NodeProps<GraphNode>) {
  return <div className="team-canvas-center" data-team-center="">
    <div className="team-canvas-symbol"><Network size={22} aria-hidden /></div>
    <div><span>团队中心</span><strong>{data.name || "未命名团队"}</strong><small>{data.count ?? 0} 位成员</small></div>
    <Handle type="target" position={Position.Top} aria-label="团队连入点" />
    <Handle type="source" position={Position.Bottom} aria-label="团队连出点" />
  </div>;
});

const EmployeeCard = memo(function EmployeeCard({ data }: NodeProps<GraphNode>) {
  return <div className="team-canvas-person" data-joined={data.joined}>
    <Handle type="target" position={Position.Top} aria-label="员工连入点" />
    <AgentAvatar agent={data.employee ?? { name: data.name }} size={40} />
    <div><strong>{data.name}</strong><small>{data.joined ? data.role || "待填写分工" : "待加入团队"}</small></div>
    <Handle type="source" position={Position.Bottom} aria-label="员工连出点" />
  </div>;
});
const nodeTypes = { center: CenterCard, employee: EmployeeCard };

function initialNodes(team: Team | undefined, employees: Map<string, Employee>): GraphNode[] {
  const root: GraphNode = { id: centerId, type: "center", position: team?.center ?? initialCenter, deletable: false,
    ariaLabel: "团队中心", data: { name: team?.name ?? "", role: "", joined: false } };
  return [root, ...(team?.members ?? []).map((m): GraphNode => {
    const employee = employees.get(m.agentId);
    return { id: m.agentId, type: "employee", position: m.position, ariaLabel: employee?.name ?? "原团队成员",
      data: { employee, name: employee?.name ?? "原团队成员", role: m.role, joined: true } };
  })];
}

/** Choose a free slot below the team without moving individually positioned cards. */
function nextPosition(nodes: GraphNode[], ignoreId?: string) {
  const center = nodes.find(n => n.id === centerId)?.position ?? initialCenter;
  for (let slot = 0; ; slot++) {
    const column = [0, -1, 1][slot % 3];
    const point = { x: center.x + 20 + column * 203, y: center.y + 140 + Math.floor(slot / 3) * 94 };
    if (!nodes.some(n => n.id !== ignoreId && Math.abs(n.position.x - point.x) < 174 && Math.abs(n.position.y - point.y) < 70)) return point;
  }
}

function overTeam(event: DragEvent<HTMLDivElement>) {
  const box = event.currentTarget.querySelector("[data-team-center]")?.getBoundingClientRect();
  return !!box && event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
}

function Editor({ team, roster, onSave, onCancel }: Props) {
  const employees = useMemo(() => new Map(roster.map(a => [a.id, a])), [roster]);
  const [nodes, setNodes] = useState<GraphNode[]>(() => initialNodes(team, employees));
  const [name, setName] = useState(team?.name ?? "");
  const [description, setDescription] = useState(team?.description ?? "");
  const [search, setSearch] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [edgeId, setEdgeId] = useState<string | null>(null);
  const [hoverCenter, setHoverCenter] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const savingRef = useRef(false);
  const fitAfterAdd = useRef(false);
  const stage = useRef<HTMLDivElement>(null);
  const lastWidth = useRef(0);
  const focusName = useRef<HTMLInputElement>(null);
  const initialized = useNodesInitialized();
  const flow = useReactFlow<GraphNode, Edge>();
  const people = nodes.filter(n => n.type === "employee");
  const members = people.filter(n => n.data.joined);
  const candidates = people.length - members.length;
  const active = people.find(n => n.id === activeId);
  const byId = new Map(people.map(n => [n.id, n]));
  const visibleRoster = roster.filter(a => (a.name + " " + roleOf(a)).toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const drawnNodes = useMemo(() => nodes.map(n => {
    if (n.type === "center") return { ...n, data: { ...n.data, name, count: members.length } };
    const employee = employees.get(n.id);
    if (employee === n.data.employee || !employee) return n;
    return { ...n, ariaLabel: employee.name, data: { ...n.data, name: employee.name, employee } };
  }), [nodes, name, members.length, employees]);
  const edges: Edge[] = members.map(n => ({ id: n.id, source: centerId, target: n.id, type: "smoothstep",
    selected: edgeId === n.id, ariaLabel: `团队与${n.data.name}的成员连接`, interactionWidth: 22 }));

  useEffect(() => {
    if (!initialized || !fitAfterAdd.current) return;
    fitAfterAdd.current = false;
    const frame = requestAnimationFrame(() => { void flow.fitView(fitOptions); });
    return () => cancelAnimationFrame(frame);
  }, [initialized, people.length, flow]);

  useEffect(() => {
    const element = stage.current;
    if (!element) return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { void flow.fitView(fitOptions); });
    };
    const observer = new ResizeObserver(() => {
      const width = element.clientWidth;
      if (!width) return;
      const previous = lastWidth.current;
      lastWidth.current = width;
      if (previous && Math.abs(previous - width) / previous > 0.25) {
        fit();
      } else if (!previous && team && width < 550) {
        const scene = team.viewport;
        const centerX = scene.x + (team.center.x + 107) * scene.zoom;
        const centerY = scene.y + (team.center.y + 40) * scene.zoom;
        if (centerX < 0 || centerX > width || centerY < 0 || centerY > element.clientHeight) {
          fit();
        }
      }
    });
    frame = requestAnimationFrame(() => observer.observe(element));
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [flow, team]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [dirty]);

  function changed() {
    setDirty(true);
    setError("");
  }

  function inspect(id: string) {
    setActiveId(id);
    setEdgeId(null);
    const node = flow.getNode(id);
    const element = stage.current;
    if (!node || !element) return;
    const center = { x: node.position.x + (node.measured?.width ?? 174) / 2, y: node.position.y + (node.measured?.height ?? 58) / 2 };
    const point = flow.flowToScreenPosition(center);
    const bounds = element.getBoundingClientRect();
    if (point.x < bounds.left || point.x > bounds.right || point.y < bounds.top || point.y > bounds.bottom) {
      void flow.setCenter(center.x, center.y, { zoom: Math.min(1, Math.max(flow.getZoom(), 0.7)), duration: 150 });
    }
  }

  function place(employee: Employee, joined: boolean, point?: XYPosition) {
    const existing = byId.get(employee.id);
    if (joined && !existing?.data.joined && members.length >= 100) {
      setError("每个团队最多可加入 100 位员工。");
      return;
    }
    if (existing && !point && existing.data.joined === joined) {
      setActiveId(employee.id);
      return;
    }
    if (!point) fitAfterAdd.current = true;
    setNodes(current => {
      const old = current.find(n => n.id === employee.id);
      const position = point ?? old?.position ?? nextPosition(current);
      const data = { employee, name: employee.name, role: old?.data.role ?? roleOf(employee), joined: joined || !!old?.data.joined };
      if (old) return current.map(n => n.id === employee.id ? { ...n, position, data } : n);
      return [...current, { id: employee.id, type: "employee", ariaLabel: employee.name, position, data }];
    });
    changed();
    setActiveId(employee.id);
    setEdgeId(null);
    setNotice(joined ? `${employee.name}已加入团队。` : `${employee.name}已放入画布，连接至团队中心即可加入。`);
  }

  function join(id: string, move = false) {
    const employee = byId.get(id);
    if (!employee || employee.data.joined) return;
    if (members.length >= 100) { setError("每个团队最多可加入 100 位员工。"); return; }
    setNodes(current => current.map(n => n.id === id
      ? { ...n, position: move ? nextPosition(current, id) : n.position, data: { ...n.data, joined: true } } : n));
    changed();
    setActiveId(id);
    setNotice(`${employee.data.name}已加入团队。`);
  }

  function detach(ids: Set<string>) {
    if (!ids.size) return;
    setNodes(current => current.map(n => ids.has(n.id) ? { ...n, data: { ...n.data, joined: false } } : n));
    changed();
    setActiveId(ids.values().next().value ?? null);
    setEdgeId(null);
    setNotice("成员连接已移除，可重新连线加入。");
  }

  function remove(id: string) {
    setNodes(current => current.filter(n => n.id !== id));
    changed();
    setActiveId(null);
    setEdgeId(null);
    setNotice(`${byId.get(id)?.data.name ?? "员工"}已从画布移除。`);
  }

  function drop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setHoverCenter(false);
    const employee = employees.get(event.dataTransfer.getData(dragType));
    if (!employee) return;
    const onTeam = overTeam(event);
    const point = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    place(employee, onTeam, onTeam ? undefined : { x: point.x - 82, y: point.y - 27 });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;
    if (!name.trim()) { setError("请给团队起一个名字。"); focusName.current?.focus(); return; }
    if (!members.length) { setError("请先加入至少一位团队成员。"); return; }
    const draft: TeamDraft = { name: name.trim(), description: description.trim(),
      members: members.map(n => ({ agentId: n.id, role: n.data.role.trim(), position: n.position })),
      center: nodes.find(n => n.id === centerId)!.position, viewport: flow.getViewport() };
    savingRef.current = true;
    setSaving(true);
    setError("");
    try { await onSave(draft); setDirty(false); setNotice("团队已保存。"); }
    catch (e) { setError(errorText(e)); }
    finally { savingRef.current = false; setSaving(false); }
  }

  return <section className="team-canvas" aria-label={team ? "编辑自定义团队" : "创建自定义团队"}>
    <form onSubmit={submit}>
      <header className="team-canvas-heading">
        <div className="team-canvas-title"><div className="team-canvas-heading-icon"><Network size={23} /></div>
          <div><h2>{team ? "编辑团队" : "创建团队"}</h2><p>从员工库选择伙伴，为这支团队分配工作。</p></div>
        </div>
        <div className="team-canvas-actions">
          <Action type="button" variant="outline" disabled={saving} onClick={() => dirty ? setConfirmLeave(true) : onCancel()}>取消</Action>
          <Action type="submit" busy={saving}>{!saving && <Save size={15} />}保存团队</Action>
        </div>
      </header>
      <Problem text={error} />
      <div inert={saving || undefined}>
        <div className="team-canvas-fields">
          <Field label="团队名称"><Input ref={focusName} value={name} maxLength={100} aria-required="true" placeholder="例如，毕业季影像小组" onChange={e => { setName(e.target.value); changed(); }} /></Field>
          <Field label="团队职能"><Textarea rows={2} value={description} maxLength={2000} placeholder="这支团队负责什么？" onChange={e => { setDescription(e.target.value); changed(); }} /></Field>
        </div>
        <div className="team-canvas-workspace">
          <aside className="team-canvas-roster" aria-label="员工库">
            <div className="team-canvas-section-title"><Users size={17} /><h3>员工库</h3><span>{roster.length}</span></div>
            <label className="team-canvas-search"><Search size={15} /><Input type="search" value={search} aria-label="搜索员工" placeholder="搜索姓名或职能" onChange={e => setSearch(e.target.value)} /></label>
            <ul>
              {visibleRoster.map(employee => {
                const added = byId.get(employee.id)?.data.joined ?? false;
                return <li key={employee.id} draggable onDragStart={e => {
                  e.dataTransfer.setData(dragType, employee.id); e.dataTransfer.effectAllowed = "copy";
                }} onDragEnd={() => setHoverCenter(false)}>
                  <GripVertical size={13} className="team-canvas-grip" aria-hidden />
                  <AgentAvatar agent={employee} size={32} />
                  <span className="team-canvas-identity"><strong>{employee.name}</strong><small>{roleOf(employee)}</small></span>
                  <button type="button" className="team-canvas-roster-action" data-joined={added} aria-label={`${added ? "查看" : "加入"}${employee.name}`} title={added ? "查看成员分工" : "加入团队"}
                    onClick={() => {
                      if (added) inspect(employee.id);
                      else place(employee, true);
                    }}>{added ? <Check size={16} /> : <Plus size={16} />}</button>
                </li>;
              })}
            </ul>
            {!visibleRoster.length && <p className="team-canvas-empty">{roster.length ? "未找到匹配的员工。" : "当前组织尚未添加员工。"}</p>}
          </aside>
          <div className="team-canvas-graph">
            <div className="team-canvas-graph-title"><Network size={16} /><h3>协作画布</h3><span>{members.length} 位成员</span></div>
            <div ref={stage} className="team-canvas-stage" data-hover-center={hoverCenter} onDragOver={e => {
              if (!e.dataTransfer.types.includes(dragType)) return;
              e.preventDefault(); e.dataTransfer.dropEffect = "copy";
              setHoverCenter(overTeam(e));
            }} onDragLeave={e => { if (!(e.relatedTarget instanceof globalThis.Node) || !e.currentTarget.contains(e.relatedTarget)) setHoverCenter(false); }} onDrop={drop}>
              <ReactFlow nodes={drawnNodes} edges={edges} nodeTypes={nodeTypes}
                aria-label="团队成员关系画布" minZoom={0.05} maxZoom={8} fitView={!team} fitViewOptions={fitOptions}
                defaultViewport={team?.viewport} noPanClassName="nopan" deleteKeyCode={["Delete", "Backspace"]}
                ariaLabelConfig={{
                  "controls.ariaLabel": "画布控制", "controls.zoomIn.ariaLabel": "放大", "controls.zoomOut.ariaLabel": "缩小", "controls.fitView.ariaLabel": "查看全部节点",
                  "node.a11yDescription.default": "团队画布节点。",
                  "node.a11yDescription.keyboardDisabled": "按回车或空格选择节点，方向键移动已选节点，删除键移除所选员工。",
                  "node.a11yDescription.ariaLiveMessage": ({ x, y }) => `节点位置：横坐标 ${x}，纵坐标 ${y}。`,
                  "edge.a11yDescription.default": "按回车或空格选择成员连接，按删除键断开。",
                }}
                onNodesChange={changes => {
                  const allowed = changes.filter(c => c.type !== "remove" || c.id !== centerId);
                  if (allowed.some(c => c.type === "position" || c.type === "remove")) changed();
                  for (const change of allowed) {
                    if (change.type === "select" && change.selected) setActiveId(change.id === centerId ? null : change.id);
                  }
                  setNodes(current => applyNodeChanges(allowed, current));
                }}
                onEdgesChange={changes => {
                  const deleted = new Set(changes.filter(c => c.type === "remove").map(c => c.id));
                  if (deleted.size) detach(deleted);
                  else for (const change of changes) if (change.type === "select") setEdgeId(id => change.selected ? change.id : id === change.id ? null : id);
                }}
                isValidConnection={c => c.source !== c.target && (c.source === centerId || c.target === centerId) && byId.get(c.source === centerId ? c.target : c.source)?.data.joined === false}
                onConnect={c => join(c.source === centerId ? c.target : c.source)}
                onNodeClick={(_, n) => { setActiveId(n.id === centerId ? null : n.id); setEdgeId(null); }}
                onNodeDragStop={(_, node) => { if (node.type === "employee" && !node.data.joined && flow.getIntersectingNodes(node).some(n => n.id === centerId)) join(node.id, true); }}
                onMoveEnd={event => { if (event) changed(); }}
                onEdgeClick={(_, e) => { setEdgeId(e.id); setActiveId(e.target); }}
                onPaneClick={() => { setActiveId(null); setEdgeId(null); }}>
                <Background variant={BackgroundVariant.Dots} gap={18} size={1} color="var(--team-canvas-dot)" />
                <Controls position="bottom-left" showInteractive={false} />
              </ReactFlow>
            </div>
            <p className="team-canvas-hint"><CircleHelp size={14} />拖到团队中心即可加入；拖到空白处后，也可通过连线加入。</p>
          </div>
        </div>
        {active && <section className="team-canvas-inspector" aria-label="成员分工">
          <div className="team-canvas-inspect-id"><AgentAvatar agent={employees.get(active.id) ?? { name: active.data.name }} size={40} /><div><strong>{active.data.name}</strong><small>{active.data.joined ? "团队成员" : "候选成员"}</small></div></div>
          <Field label="成员分工"><Input maxLength={200} value={active.data.role} placeholder="填写此人在团队中的具体职责" onChange={e => {
            const role = e.target.value;
            setNodes(current => current.map(n => n.id === active.id ? { ...n, data: { ...n.data, role } } : n));
            changed();
          }} /></Field>
          <div className="team-canvas-actions">
            {active.data.joined ? <Action type="button" variant="outline" onClick={() => detach(new Set([active.id]))}><Unlink2 size={14} />断开连接</Action>
              : <Action type="button" variant="outline" onClick={() => join(active.id)}><Link2 size={14} />加入团队</Action>}
            <Action type="button" variant="ghost" onClick={() => remove(active.id)} aria-label={`从画布移除${active.data.name}`} title="从画布移除"><Trash2 size={15} /></Action>
          </div>
        </section>}
        {candidates > 0 && <p className="team-canvas-candidates">另有 {candidates} 位员工尚未连入团队。保存时仅保留已加入的成员。</p>}
      </div>
      <span className="sr-only" role="status">{notice}</span>
    </form>
    {confirmLeave && <Modal title="放弃未保存的修改？" onClose={() => setConfirmLeave(false)}>
      <p>团队资料、成员和画布位置的本次修改将被舍弃。</p>
      <div className="team-canvas-actions"><Action type="button" variant="outline" onClick={() => setConfirmLeave(false)}>继续编辑</Action><Action type="button" onClick={onCancel}>放弃修改</Action></div>
    </Modal>}
  </section>;
}

export function TeamCanvas(props: Props) {
  return <ReactFlowProvider key={props.team?.id ?? "new"}><Editor {...props} /></ReactFlowProvider>;
}
