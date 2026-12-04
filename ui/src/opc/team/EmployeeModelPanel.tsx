import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Cpu, Save, LoaderCircle } from "lucide-react";
import { agentsApi, type AdapterModel } from "@/api/agents";
import { queryKeys } from "@/lib/queryKeys";
import { useCompany } from "@/context/CompanyContext";

type AgentRow = {
  id: string;
  name: string;
  role?: string | null;
  adapterType: string;
  adapterConfig?: Record<string, unknown> | null;
};

function readModel(config: Record<string, unknown> | null | undefined): string {
  const value = config?.model;
  return typeof value === "string" && value.trim() ? value : "";
}

/**
 * 每个数字员工单独配备模型。
 * Paperclip 的 adapterConfig 本来就是 per-agent，这里把它做成中文工作台里的
 * 一等配置：一次看到全部员工的当前模型，逐个切换并保存。
 */
export function EmployeeModelPanel({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const { selectedCompanyId } = useCompany();
  const scopeId = companyId || selectedCompanyId || "";
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  const roster = useQuery({
    queryKey: queryKeys.agents.list(scopeId),
    queryFn: () => agentsApi.list(scopeId),
    enabled: !!scopeId,
  });

  const agents = useMemo<AgentRow[]>(
    () => (roster.data ?? []).map(a => ({
      id: a.id,
      name: a.name,
      role: a.role,
      adapterType: a.adapterType,
      adapterConfig: a.adapterConfig,
    })),
    [roster.data],
  );

  const adapterTypes = useMemo(() => [...new Set(agents.map(a => a.adapterType))], [agents]);
  const models = useQuery({
    queryKey: ["opc-employee-models", scopeId, adapterTypes.join(",")],
    enabled: !!scopeId && adapterTypes.length > 0,
    queryFn: async () => {
      const pairs = await Promise.all(adapterTypes.map(async type => {
        try {
          const list = await agentsApi.adapterModels(scopeId, type, { agentId: undefined });
          return [type, list] as const;
        } catch {
          return [type, [] as AdapterModel[]] as const;
        }
      }));
      return Object.fromEntries(pairs) as Record<string, AdapterModel[]>;
    },
    staleTime: 60_000,
  });

  useEffect(() => {
    setDraft(Object.fromEntries(agents.map(a => [a.id, readModel(a.adapterConfig)])));
  }, [agents]);

  async function save(agent: AgentRow) {
    const next = (draft[agent.id] ?? "").trim();
    if (!next || next === readModel(agent.adapterConfig) || busy) return;
    setBusy(agent.id);
    setNotice("");
    try {
      await agentsApi.update(agent.id, {
        adapterConfig: { ...(agent.adapterConfig ?? {}), model: next },
      }, scopeId);
      setNotice(`已为「${agent.name}」保存模型 ${next}`);
      await client.invalidateQueries({ queryKey: queryKeys.agents.list(scopeId) });
      await client.invalidateQueries({ queryKey: queryKeys.agents.detail(agent.id) });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "保存失败，请重试");
    } finally {
      setBusy(null);
    }
  }

  return <section className="opc-employee-models" aria-label="员工模型配置">
    <header className="opc-employee-models-head">
      <h3><Cpu size={16} />员工模型配置</h3>
      <p>每个数字员工可以单独选模型；保存后下一次执行即生效。模型来自该运行器已配置的可用列表。</p>
    </header>

    {roster.isPending ? <p className="opc-note" role="status">正在读取员工列表…</p>
      : roster.isError ? <p className="opc-note" role="alert">员工列表读取失败。</p>
        : <div className="opc-employee-models-grid">
          {agents.map(agent => {
            const current = readModel(agent.adapterConfig);
            const options = models.data?.[agent.adapterType] ?? [];
            const value = draft[agent.id] ?? current;
            const changed = value.trim() !== current;
            return <div className="opc-employee-model-card" key={agent.id}>
              <div className="opc-employee-model-name">
                <strong>{agent.name}</strong>
                <span>{agent.adapterType}</span>
              </div>
              <label className="opc-employee-model-field">
                <span>模型</span>
                <select value={value} onChange={e => setDraft({ ...draft, [agent.id]: e.target.value })}>
                  {!value && <option value="">（未设置）</option>}
                  {!options.some(o => o.id === value) && value && <option value={value}>{value}</option>}
                  {options.map(o => <option key={o.id} value={o.id}>{o.label || o.id}</option>)}
                </select>
                {options.length === 0 && <input
                  aria-label="自定义模型 ID"
                  placeholder="或直接填写模型 ID"
                  value={value}
                  onChange={e => setDraft({ ...draft, [agent.id]: e.target.value })}
                />}
              </label>
              <button type="button" disabled={!changed || !!busy} onClick={() => void save(agent)}>
                {busy === agent.id ? <LoaderCircle size={13} className="opc-agent-spin" /> : <Save size={13} />}
                {busy === agent.id ? "保存中" : "保存"}
              </button>
            </div>;
          })}
        </div>}
    {notice && <p role="status" className="opc-note">{notice}</p>}
  </section>;
}
