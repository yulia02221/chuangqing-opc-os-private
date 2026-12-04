import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Copy,
  Download,
  FileText,
  Pencil,
  Save,
} from "lucide-react";
import { issuesApi } from "@/api/issues";
import { activityApi } from "@/api/activity";
import { queryKeys } from "@/lib/queryKeys";
import { Action, Field, Problem } from "./Forms";
import { errorText, type Task } from "./model";
import { AgentRunTimeline } from "./team/AgentRunTimeline";
import { ArtifactPanel } from "./ArtifactPanel";

export function TaskOutput({
  tasks,
  native,
  notify,
}: {
  tasks: Task[];
  native: (s: string) => string;
  notify: (s: string) => void;
}) {
  const [selected, setSelected] = useState(""),
    [key, setKey] = useState(""),
    [draft, setDraft] = useState<{ body: string; base: string | null } | null>(
      null,
    ),
    [err, setErr] = useState(""),
    [busy, setBusy] = useState(false);
  const target = tasks.find((t) => t.id === selected) ?? tasks[0];
  const docs = useQuery({
    queryKey: ["opc-output", target?.id],
    enabled: !!target,
    queryFn: () => issuesApi.listDocuments(target!.id),
    refetchInterval: 30000,
  });
  const runs = useQuery({
    queryKey: queryKeys.issues.runs(target?.id ?? ""),
    enabled: !!target,
    queryFn: () => activityApi.runsForIssue(target!.id),
    refetchInterval: 15000,
  });
  const latestRun = [...(runs.data ?? [])].sort((a, b) =>
    Date.parse(b.startedAt ?? b.createdAt) - Date.parse(a.startedAt ?? a.createdAt))[0];
  const document =
    docs.data?.find((x) => x.key === key) ??
    docs.data?.find((x) => x.key === "result") ??
    docs.data?.[0];
  if (!target) return null;
  async function save() {
    if (!draft || !document) return;
    setBusy(true);
    setErr("");
    try {
      await issuesApi.upsertDocument(target.id, document.key, {
        title: document.title,
        format: document.format,
        body: draft.body,
        baseRevisionId: draft.base,
        changeSummary: "人工补充创业成果",
      });
      await docs.refetch();
      setDraft(null);
      notify("成果新版本已保存");
    } catch (e) {
      setErr(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  function download() {
    if (!document) return;
    const href = URL.createObjectURL(
        new Blob([document.body], { type: "text/markdown;charset=utf-8" }),
      ),
      a = window.document.createElement("a");
    a.href = href;
    a.download =
      (document.title ?? "任务成果").replace(/[\\/:*?"<>|]/g, "-") + ".md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }
  return (
    <section className="opc-panel">
      <div className="opc-panel-head">
        <h2>
          <FileText />
          任务成果
        </h2>
        <Link to={native("/issues/" + (target.identifier ?? target.id))}>
          任务详情与历史 <ArrowUpRight size={14} />
        </Link>
      </div>
      {latestRun && (
        <div className="opc-padded">
          <AgentRunTimeline
            key={latestRun.runId}
            runId={latestRun.runId}
            adapterType={latestRun.adapterType}
            live={["queued", "running", "scheduled_retry"].includes(latestRun.status)}
            defaultOpen={true}
          />
        </div>
      )}
      <ArtifactPanel issueId={target.id} />
      <div className="opc-filters">
        <Field label="关联任务">
          <select
            value={target.id}
            disabled={!!draft}
            onChange={(e) => {
              setSelected(e.target.value);
              setKey("");
              setErr("");
            }}
          >
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.identifier} · {t.title}
              </option>
            ))}
          </select>
        </Field>
        {!!docs.data?.length && (
          <Field label="成果文档">
            <select
              disabled={!!draft}
              value={document?.key ?? ""}
              onChange={(e) => {
                setKey(e.target.value);
                setErr("");
              }}
            >
              {docs.data.map((d) => (
                <option key={d.key} value={d.key}>
                  {d.title ?? d.key}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <Problem text={err || (docs.error ? errorText(docs.error) : "")} />
      {document ? (
        <div className="opc-padded opc-form">
          {draft ? (
            <Field label="编辑成果">
              <textarea
                rows={10}
                value={draft.body}
                onChange={(e) => setDraft({ ...draft, body: e.target.value })}
              />
            </Field>
          ) : (
            <pre className="opc-output-body">{document.body}</pre>
          )}
          <div className="opc-tools">
            {draft ? (
              <>
                <Action busy={busy} onClick={save}>
                  <Save />
                  保存新版本
                </Action>
                <button disabled={busy} onClick={() => setDraft(null)}>
                  取消
                </button>
              </>
            ) : (
              <>
                {!document.lockedAt && (
                  <button
                    onClick={() =>
                      setDraft({
                        body: document.body,
                        base: document.latestRevisionId,
                      })
                    }
                  >
                    <Pencil />
                    编辑
                  </button>
                )}
                <button
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(document.body);
                      notify("成果已复制");
                    } catch (e) {
                      setErr(errorText(e));
                    }
                  }}
                >
                  <Copy />
                  复制
                </button>
                <button onClick={download}>
                  <Download />
                  下载 Markdown
                </button>
                <span className="opc-tag">
                  版本 {document.latestRevisionNumber}
                </span>
              </>
            )}
          </div>
        </div>
      ) : (
        !docs.isError && (
          <div className="opc-empty">
            <FileText />
            <strong>
              {docs.isPending ? "读取成果中…" : "此任务尚未提交成果文档"}
            </strong>
          </div>
        )
      )}
    </section>
  );
}
