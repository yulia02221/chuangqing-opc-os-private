import { useState } from "react";
import { useInfiniteQuery, useMutation, useQuery } from "@tanstack/react-query";
import type { AgentInstructionsFileDetail } from "@paperclipai/shared";
import { agentsApi } from "../api/agents";
import { describeError } from "../api/errors";
import { Button } from "./ui/button";
import { QueryErrorState, useQueryView } from "./QueryView";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export function InstructionHistory({
  agentId,
  companyId,
  path,
  currentRevisionId,
  disabled,
  onRestored,
}: {
  agentId: string;
  companyId?: string;
  path: string;
  currentRevisionId: string;
  disabled: boolean;
  onRestored: (file: AgentInstructionsFileDetail) => void;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const history = useInfiniteQuery({
    queryKey: ["instruction-history", agentId, path, currentRevisionId],
    queryFn: ({ pageParam }) =>
      agentsApi.instructionHistory(agentId, path, companyId, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: open,
  });
  const diff = useQuery({
    queryKey: ["instruction-diff", agentId, path, selected, currentRevisionId],
    queryFn: () =>
      agentsApi.instructionDiff(
        agentId,
        path,
        selected!,
        currentRevisionId,
        companyId,
      ),
    enabled: open && Boolean(selected),
  });
  const restore = useMutation({
    mutationFn: () =>
      agentsApi.restoreInstructions(
        agentId,
        { path, revisionId: selected!, baseRevisionId: currentRevisionId },
        companyId,
      ),
    onSuccess: (file) => {
      setSelected(null);
      onRestored(file);
    },
  });
  // Read the two reads through the shared view so cached history stays visible
  // while a transient refetch fails;a no-data failure shows copy with Retry.

  const historyView = useQueryView(history);
  const diffView = useQueryView(diff);
  return (
    <div className="space-y-3">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        版本历史
      </Button>
      {open && (
        <div className="space-y-3">
          {historyView.kind === "error" && (
            <QueryErrorState
              size="panel"
              error={historyView.error}
              action="加载版本历史"
              onRetry={historyView.retry}
              retrying={historyView.isFetching}
            />
          )}
          {diffView.kind === "error" && (
            <QueryErrorState
              size="panel"
              error={diffView.error}
              action="加载版本差异"
              onRetry={diffView.retry}
              retrying={diffView.isFetching}
            />
          )}
{restore.isError && ( // query-error-ok: mutation result
            <p role="alert" className="text-sm text-destructive">{describeError(restore.error).body}</p>
          )}
          {(historyView.kind === "loading" || historyView.kind === "reconnecting") && (
            <p role="status" className="text-sm text-muted-foreground">正在加载版本…</p>
          )}
          {history.data?.pages
            .flatMap((page) => page.revisions)
            .map((revision) => (
              <div key={revision.id} className="flex items-center gap-3">
                <Button
                  type="button"
                  size="sm"
                  variant={selected === revision.id ? "secondary" : "ghost"}
                  onClick={() => setSelected(revision.id)}
                >
                  <span className="font-mono">{revision.id.slice(0, 8)}</span>
                </Button>
                <span className="text-sm text-muted-foreground">
                  {revision.source} ·{" "}
                  {new Date(revision.createdAt).toLocaleString("zh-CN")}
                  {revision.id === currentRevisionId ? " · 当前版本" : ""}
                </span>
              </div>
            ))}
          {history.hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
            >
              更早的版本
            </Button>
          )}
          {diff.data && (
            <>
              <p className="text-sm text-muted-foreground">所选版本</p>
              <pre className={cn("whitespace-pre-wrap break-words rounded-md border border-border p-3 font-mono text-sm", ANALYTICS_MASK_CLASS)}>
                {diff.data.from.content}
              </pre>
              <p className="text-sm text-muted-foreground">
                所选版本与当前版本的差异
              </p>
              <pre className={cn("whitespace-pre-wrap break-words rounded-md border border-border p-3 font-mono text-sm", ANALYTICS_MASK_CLASS)}>
                {diff.data.removed && `移除：\n${diff.data.removed}\n`}
                {diff.data.added && `新增：\n${diff.data.added}`}
                {!diff.data.removed &&
                  !diff.data.added &&
                  "内容没有变化。"}
              </pre>
              <Button
                type="button"
                disabled={
                  disabled ||
                  restore.isPending ||
                  selected === currentRevisionId
                }
                onClick={() => restore.mutate()}
              >
                恢复为新版本
              </Button>
              {disabled && (
                <p className="text-sm text-muted-foreground">
                  恢复前请保存或取消当前修改。
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
