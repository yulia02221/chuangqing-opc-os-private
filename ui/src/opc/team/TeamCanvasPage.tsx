import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageCircle, Pencil, Plus, UsersRound, Workflow } from "lucide-react";
import type { Agent } from "@paperclipai/shared";
import { agentsApi } from "@/api/agents";
import { AgentAvatar } from "@/components/AgentAvatar";
import { QueryErrorState } from "@/components/QueryView";
import { Button } from "@/components/ui/button";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { createUuid } from "@/lib/uuid";
import { teamCanvasPath, teamMessagesPath } from "../team-routes";
import { TeamCanvas } from "./TeamCanvas";
import { teamApi, teamKeys, type Team, type TeamDraft } from "./api";
import "./team-directory.css";

function TeamDirectory({ teams, agents }: { teams: Team[]; agents: Agent[] }) {
  const roster = new Map(agents.map((agent) => [agent.id, agent]));
  return (
    <section className="opc-team-directory" aria-labelledby="opc-team-directory-title">
      <header>
        <div>
          <h2 id="opc-team-directory-title">我的团队</h2>
          <p>{teams.length ? `共 ${teams.length} 个团队` : "把员工连接到团队，写下分工，保存后就能进入群聊。"}</p>
        </div>
        <Button asChild><Link to={teamCanvasPath + "/new"}><Plus />组建团队</Link></Button>
      </header>
      {teams.length === 0 ? (
        <div className="opc-team-empty">
          <Workflow size={36} strokeWidth={1.5} aria-hidden />
          <h3>还没有自定义团队</h3>
          <p>同一位员工可以加入多个团队，在每个团队承担不同职责。</p>
        </div>
      ) : (
        <div className="opc-team-grid-list">
          {teams.map((team) => (
            <article key={team.id}>
              <header><UsersRound size={18} /><h3>{team.name}</h3></header>
              {team.description && <p className="opc-team-purpose">{team.description}</p>}
              <ul aria-label="成员和分工">
                {team.members.map((member) => {
                  const employee = roster.get(member.agentId);
                  return <li key={member.agentId}>
                    <AgentAvatar agent={employee} size={24} />
                    <span>{employee?.name ?? "历史成员"}</span>
                    {member.role && <small>{member.role}</small>}
                  </li>;
                })}
              </ul>
              <footer>
                <Button asChild variant="outline" size="sm"><Link to={teamCanvasPath + "/" + team.id}><Pencil />编辑画布</Link></Button>
                <Button asChild size="sm"><Link to={teamMessagesPath + "?group=" + team.id}><MessageCircle />进入群聊</Link></Button>
              </footer>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}

function TeamEditor({ companyId, existing, agents }: { companyId: string; existing?: Team; agents: Agent[] }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  // Keep the version the user actually edited through background refetches.
  const [baseTeam, setBaseTeam] = useState(existing);
  const [versionConflict, setVersionConflict] = useState(false);
  const [session, setSession] = useState(0);
  const [requestId] = useState(createUuid);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  async function save(draft: TeamDraft) {
    let saved: Team;
    try {
      saved = baseTeam
        ? await teamApi.update(companyId, baseTeam.id, { ...draft, expectedUpdatedAt: baseTeam.updatedAt })
        : await teamApi.create(companyId, { ...draft, requestId });
    } catch (error) {
      if (mounted.current && baseTeam && (error as { status?: number })?.status === 409) {
        setVersionConflict(true);
        void client.invalidateQueries({ queryKey: teamKeys.list(companyId) });
      }
      throw error;
    }
    client.setQueryData<Team[]>(teamKeys.list(companyId), (old = []) =>
      [saved, ...old.filter((team) => team.id !== saved.id)]);
    void client.invalidateQueries({ queryKey: teamKeys.list(companyId) });
    if (mounted.current) navigate(teamMessagesPath + "?group=" + saved.id, { replace: true });
  }
  return <>
    {versionConflict && existing && existing.updatedAt !== baseTeam?.updatedAt && <div className="opc-team-conflict" role="alert">
      团队已在其他窗口更新。
      <Button variant="outline" size="sm" onClick={() => { setBaseTeam(existing); setSession((n) => n + 1); setVersionConflict(false); }}>放弃本次草稿并打开最新版</Button>
    </div>}
    <TeamCanvas key={session} team={baseTeam} roster={agents.filter((agent) => agent.status !== "terminated" && agent.status !== "pending_approval")}
      onSave={save} onCancel={() => navigate(teamCanvasPath)} />
  </>;
}

export function TeamCanvasPage() {
  const { selectedCompany } = useCompany();
  const companyId = selectedCompany?.id ?? "";
  const { teamId } = useParams();
  const teams = useQuery({ queryKey: teamKeys.list(companyId), enabled: !!companyId, queryFn: () => teamApi.list(companyId) });
  const agents = useQuery({ queryKey: queryKeys.agents.list(companyId), enabled: !!companyId, queryFn: () => agentsApi.list(companyId) });
  if (!companyId) return <p>请先选择工作区。</p>;
  const failed = [teams, agents].find((query) => query.isError && !query.data);
  if (failed) return <QueryErrorState error={failed.error} action="读取团队画布" onRetry={() => { void failed.refetch(); }} />;
  if (!teams.data || !agents.data) return <p role="status">正在加载团队和员工…</p>;
  if (!teamId) return <TeamDirectory teams={teams.data} agents={agents.data} />;
  const existing = teams.data.find((team) => team.id === teamId);
  if (teamId !== "new" && !existing) return <div className="opc-team-empty">
    <h3>当前组织中没有这个团队</h3>
    <Button asChild variant="outline"><Link to={teamCanvasPath}><ArrowLeft />返回团队列表</Link></Button>
  </div>;
  return <TeamEditor key={companyId + ":" + teamId} companyId={companyId} existing={existing} agents={agents.data} />;
}
