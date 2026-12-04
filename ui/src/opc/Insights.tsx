import { useDeferredValue, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Download,
  FileSearch,
  FileText,
  TrendingUp,
} from "lucide-react";
import { artifactsApi, type ArtifactKindFilter } from "@/api/artifacts";
import { artifactUrl } from "@/lib/artifact-card-data";
import { Action, Field, Problem } from "./Forms";
import {
  errorText,
  money,
  type Business,
  type Stage,
  type Task,
} from "./model";

export function TaskArtifactArchive({
  id,
  projectId,
  stages,
  tasks,
  agents,
  native,
}: {
  id: string;
  projectId?: string;
  stages: Stage[];
  tasks: Task[];
  agents: { id: string; name: string }[];
  native: (s: string) => string;
}) {
  const [stage, setStage] = useState(""),
    [agent, setAgent] = useState(""),
    [kind, setKind] = useState<ArtifactKindFilter>("all"),
    [date, setDate] = useState(""),
    [search, setSearch] = useState("");
  const query = useDeferredValue(search).trim();
  const result = useInfiniteQuery({
    queryKey: ["opc", id, "artifacts", projectId, kind, agent, query],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      artifactsApi.list(id, {
        projectId,
        agentId: agent || undefined,
        kind,
        q: query || undefined,
        cursor: pageParam || undefined,
        limit: 50,
      }),
    getNextPageParam: (page) => page.nextCursor ?? undefined,
  });
  const files = (result.data?.pages.flatMap((x) => x.artifacts) ?? []).filter(
    (a) =>
      (!stage || tasks.find((t) => t.id === a.issue.id)?.goalId === stage) &&
      (!date || a.updatedAt.slice(0, 10) >= date),
  );
  return (
    <section className="opc-panel">
      <div className="opc-panel-head">
        <h2>
          <FileSearch />
          任务产出
        </h2>
        <Link to={native("/artifacts")}>
          公司全部成果 <ArrowUpRight size={14} />
        </Link>
      </div>
      <div className="opc-filters">
        <Field label="搜索任务产出">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="文件名或任务名" />
        </Field>
        {stages.length > 0 && (
        <Field label="创业阶段">
          <select value={stage} onChange={(e) => setStage(e.target.value)}>
            <option value="">所有阶段</option>
            {stages.map((s) => (
              <option key={s.goalId} value={s.goalId}>
                {s.title}
              </option>
            ))}
          </select>
        </Field>
        )}
        <Field label="成果类型">
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value as ArtifactKindFilter)}
          >
            {[
              ["all", "所有类型"],
              ["text", "文本"],
              ["document", "文档"],
              ["image", "图片"],
              ["video", "视频"],
              ["file", "其他文件"],
            ].map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="负责人">
          <select value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">全部员工</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="更新起始日">
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>
      {result.isError ? (
        <Problem text={errorText(result.error)} />
      ) : result.isPending ? (
        <div className="opc-empty">正在加载成果…</div>
      ) : !files.length ? (
        <div className="opc-empty">
          <FileText />
          <strong>暂无匹配的任务产出</strong>
          <span>项目任务提交文档或上传附件后，可在这里查看。</span>
        </div>
      ) : (
        <div className="opc-output-grid">
          {files.map((a) => (
            <article key={a.source + a.id}>
              <small>
                {a.issue.identifier} · {a.createdByAgent?.name ?? "项目成员"}
              </small>
              <h3>{a.title}</h3>
              {a.previewText && <p>{a.previewText}</p>}
              <div>
                <Link to={native("/issues/" + a.issue.identifier)}>
                  任务与版本 <ArrowUpRight size={13} />
                </Link>
                {artifactUrl(a.openPath) && (
                  <a href={artifactUrl(a.openPath)} target="_blank" rel="noreferrer">
                    查看原件 <ArrowUpRight size={13} />
                  </a>
                )}
                {artifactUrl(a.downloadPath) && (
                  <a
                    href={artifactUrl(a.downloadPath)}
                    download
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Download size={13} />
                    下载
                  </a>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
      {result.hasNextPage && (
        <div className="opc-padded">
          <Action
            variant="outline"
            onClick={() => result.fetchNextPage()}
            busy={result.isFetchingNextPage}
          >
            加载更多成果
          </Action>
        </div>
      )}
    </section>
  );
}

export function GrowthInsights({ data }: { data: Business }) {
  const confirmed = data.orders.filter((o) =>
      ["confirmed", "delivering", "completed"].includes(o.status),
    ),
    buyers = new Map<string, number>();
  for (const o of confirmed)
    buyers.set(o.customerId, (buyers.get(o.customerId) ?? 0) + 1);
  const channels = new Map<
    string,
    { count: number; buyers: number; orders: number }
  >();
  for (const c of data.customers) {
    const k = c.source?.trim() || "未标注来源";
    const row = channels.get(k) ?? { count: 0, buyers: 0, orders: 0 };
    row.count++;
    const bought = buyers.get(c.id) ?? 0;
    row.buyers += bought ? 1 : 0;
    row.orders += bought;
    channels.set(k, row);
  }
  const marketing = data.entries
    .filter((e) => e.type === "expense" && e.category === "营销费用")
    .reduce((sum, e) => sum + e.amountCents, 0);
  return (
    <section className="opc-panel">
      <div className="opc-panel-head">
        <h2>
          <TrendingUp />
          渠道转化
        </h2>
        <span className="opc-tag">累计已记录数据</span>
      </div>
      <div className="opc-kv">
        {[
          ["已录入客户", data.customers.length + " 位"],
          ["有确认订单的客户", buyers.size + " 位"],
          [
            "确认订单客户占比",
            data.customers.length
              ? ((buyers.size * 100) / data.customers.length).toFixed(1) + "%"
              : "样本不足",
          ],
          [
            "复购客户",
            [...buyers.values()].filter((n) => n > 1).length + " 位",
          ],
          ["已记账营销费用", money(marketing)],
        ].map(([k, v]) => (
          <div key={k}>
            <span>{k}</span>
            <b>{v}</b>
          </div>
        ))}
      </div>
      {channels.size > 0 && (
        <div className="opc-table-wrap">
          <table>
            <thead>
              <tr>
                <th>来源</th>
                <th>客户</th>
                <th>成交客户</th>
                <th>确认订单</th>
              </tr>
            </thead>
            <tbody>
              {[...channels.entries()].map(([k, v]) => (
                <tr key={k}>
                  <td>{k}</td>
                  <td>{v.count}</td>
                  <td>{v.buyers}</td>
                  <td>{v.orders}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
