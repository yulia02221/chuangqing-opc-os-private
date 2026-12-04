import { useQueryView } from "@/components/QueryView";
import { useMemo, useState } from "react";
import { useCoordinatorChatTaskHandoffs } from "./CoordinatorChatTaskHandoffs";
import { CoordinatorCreatedTaskLink } from "./CoordinatorTaskCommitment";
import { ToolbarSearch } from "@/components/ToolbarSearch";
import { NativeSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";

/** The task list is source-conversation scoped, independent of reassignment. */
export function CoordinatorConversationTasksPanel({ conversationIssueId }: { conversationIssueId: string }) {
  const tasks = useCoordinatorChatTaskHandoffs(conversationIssueId);
  const tasksView = useQueryView(tasks);
  const waiting = ["loading", "reconnecting"].includes(tasksView.kind);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("newest");
  const visible = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return tasks.handoffs.filter(task => (!status || task.status === status) && (!needle || `${task.identifier ?? ""} ${task.title}`.toLocaleLowerCase().includes(needle)))
      .sort((a, b) => sort === "title" ? a.title.localeCompare(b.title) : (sort === "oldest" ? 1 : -1) * (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()));
  }, [tasks.handoffs, query, status, sort]);
  return <section className="space-y-4" aria-label="此对话中的任务">
    <div className="space-y-1"><h2 className="text-lg font-medium">任务</h2><p className="text-sm text-muted-foreground">从此对话中创建的。</p></div>
    <ToolbarSearch query={query} onQueryChange={setQuery} label="搜索对话任务" placeholder="搜索任务或ID…" />
    <div className="flex flex-wrap gap-2">
      <NativeSelect value={status} onChange={event => setStatus(event.target.value)} aria-label="按状态过滤对话框任务" className="w-auto"><option value="">所有状态</option><option value="todo">准备开始</option><option value="in_progress">进行中</option><option value="in_review">需求审查</option><option value="blocked">封禁( E)</option><option value="done">已完成</option><option value="cancelled">已取消</option></NativeSelect>
      <NativeSelect value={sort} onChange={event => setSort(event.target.value)} aria-label="排序对话任务" className="w-auto"><option value="newest">最新的第一</option><option value="oldest">旧的第一</option><option value="title">职务</option></NativeSelect>
    </div>
    {waiting && <p role="status" className="text-sm text-muted-foreground">正在加载任务…</p>}
    {(tasksView.kind === "error") && <div role="alert" className="space-y-2"><p className="text-sm">任务无法加载。</p><Button variant="outline" onClick={() => void tasks.refetch()}>重试</Button></div>}
    <div className="space-y-3">{visible.map(task => <div key={task.id} className="overflow-hidden rounded-xl border border-border bg-card"><CoordinatorCreatedTaskLink task={task} /></div>)}</div>
    {!waiting && !(tasksView.kind === "error") && !visible.length && <p className="py-4 text-sm text-muted-foreground">{query || status ? "没有加载的任务与这些过滤器匹配。" : "从此对话中创建的任务将在此出现。"}</p>}
    {tasks.hasNextPage && <Button variant="outline" disabled={tasks.isFetchingNextPage} onClick={() => void tasks.fetchNextPage()}>{tasks.isFetchingNextPage ? "加载中…" : "加载更多任务"}</Button>}
  </section>;
}
