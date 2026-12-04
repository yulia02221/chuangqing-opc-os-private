import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ArrowUpRight, Save } from "lucide-react";
import { Action, Field, Problem } from "./Forms";
import { queryKeys } from "@/lib/queryKeys";
import {
  errorText,
  ventureApi,
  type CompletedRun,
  type RunDraftSource,
} from "./model";

type Props = {
  companyId: string;
  issueId: string;
  runs: CompletedRun[];
  busy: boolean;
  setBusy: (value: boolean) => void;
  native: (path: string) => string;
};

export function RunDraft({
  companyId,
  issueId,
  runs,
  busy,
  setBusy,
  native,
}: Props) {
  const client = useQueryClient();
  const [selection, setSelection] = useState(""),
    [source, setSource] = useState<RunDraftSource>("workspace_result"),
    [error, setError] = useState(""),
    [saved, setSaved] = useState("");
  const linked = runs.filter((r) => r.issueId === issueId);
  const selected = linked.find((r) => r.id === selection) ?? linked[0];
  const reset = () => {
    setError("");
    setSaved("");
  };
  async function save() {
    if (!selected || busy) return;
    reset();
    setBusy(true);
    try {
      const doc = await ventureApi.saveRunDraft(
        companyId,
        issueId,
        selected.id,
        source,
      );
      setSaved(
        "已保存「" + (doc.title || doc.key) + "」，可在阶段任务中核对。",
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: ["opc", companyId, "artifacts"] }),
        client.invalidateQueries({ queryKey: ["opc-output", issueId] }),
        client.invalidateQueries({
          queryKey: queryKeys.issues.documents(issueId),
        }),
        client.invalidateQueries({
          queryKey: queryKeys.issues.document(issueId, doc.key),
        }),
        client.invalidateQueries({ queryKey: ["artifacts", companyId] }),
      ]);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="opc-form opc-draft">
      <h3>从员工运行保存草稿</h3>
      {selected ? (
        <>
          <div className="opc-form-grid">
            <Field label="成功运行">
              <select
                value={selected.id}
                disabled={busy}
                onChange={(e) => {
                  setSelection(e.target.value);
                  reset();
                }}
              >
                {linked.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.finishedAt
                      ? new Date(r.finishedAt).toLocaleString("zh-CN", {
                          month: "numeric",
                          day: "numeric",
                          hour: "2-digit",
                          minute: "2-digit",
                        }) + " · "
                      : ""}
                    {r.id.slice(0, 8)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="草稿来源">
              <select
                value={source}
                disabled={busy}
                onChange={(e) => {
                  setSource(e.target.value as RunDraftSource);
                  reset();
                }}
              >
                <option value="workspace_result">
                  工作区成果文件 result.md
                </option>
                <option value="summary">仅保存运行摘要</option>
              </select>
            </Field>
          </div>
          <div className="opc-toolbar">
            <Action
              type="button"
              variant="outline"
              disabled={!!saved || busy}
              onClick={save}
            >
              <Save />
              保存运行草稿
            </Action>
            <Link
              to={native(
                "/agents/" + selected.agentId + "/runs/" + selected.id,
              )}
            >
              查看此次运行 <ArrowUpRight size={13} />
            </Link>
          </div>
          {saved && (
            <span role="status" className="opc-note">
              {saved}
            </span>
          )}
          <Problem text={error} />
        </>
      ) : (
        <p className="opc-note">近期成功运行中暂无与此阶段主任务关联的记录。</p>
      )}
    </section>
  );
}
