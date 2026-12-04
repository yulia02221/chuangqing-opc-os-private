import { useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import type { IssueAttachment, IssueDocument, IssueThreadInteraction, RequestConfirmationInteraction, RequestConfirmationTarget } from "@paperclipai/shared";
import { issuesApi } from "@/api/issues";
import { authApi } from "@/api/auth";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/lib/queryKeys";
import { createUuid } from "@/lib/uuid";
import { teamTaskHref } from "../team-routes";
import { isLatestTaskFile } from "./TaskFileVersions";

export type ChatDelivery = { kind: "document"; document: IssueDocument } | { kind: "file"; file: IssueAttachment };

function matchesDelivery(row: IssueThreadInteraction, issueId: string, delivery: ChatDelivery): row is RequestConfirmationInteraction {
  if (row.kind !== "request_confirmation" || row.issueId !== issueId) return false;
  const target = row.payload.target;
  if (!target || target.type === "custom" || (target.issueId && target.issueId !== issueId)) return false;
  if (delivery.kind === "file") return target.type === "issue_attachment" && target.attachmentId === delivery.file.id
    && target.assetId === delivery.file.assetId && target.sha256 === delivery.file.sha256;
  return target.type === "issue_document" && target.key === delivery.document.key
    && target.revisionId === delivery.document.latestRevisionId && (!target.documentId || target.documentId === delivery.document.id);
}

function wouldConflictWithComment(row: IssueThreadInteraction, issueId: string, delivery: ChatDelivery) {
  if (row.issueId !== issueId || row.status !== "pending") return false;
  if ("supersedeOnUserComment" in row.payload && row.payload.supersedeOnUserComment) return true;
  const related = (target?: RequestConfirmationTarget | null) => {
    if (!target || target.type === "custom" || (target.issueId && target.issueId !== issueId)) return false;
    return delivery.kind === "document" ? target.type === "issue_document" && target.key === delivery.document.key
      : target.type === "issue_attachment" && target.attachmentId === delivery.file.id;
  };
  return ("target" in row.payload && related(row.payload.target)) || (row.kind === "request_item_verdicts"
    && row.payload.items.some(item => related(item.target) || (delivery.kind === "file" && item.attachmentId === delivery.file.id)));
}

export function TaskDeliveryReview({ issueId, issueRef, delivery }: { issueId: string; issueRef: string; delivery: ChatDelivery }) {
  const client = useQueryClient();
  const [editing, setEditing] = useState<{ reviewId: string | null } | null>(null);
  const [note, setNote] = useState("");
  const request = useRef<{ body: string; id: string } | null>(null);
  const interactions = useQuery({ queryKey: queryKeys.issues.interactions(issueId), queryFn: () => issuesApi.listInteractions(issueId) });
  const session = useQuery({ queryKey: queryKeys.auth.session, queryFn: () => authApi.getSession() });
  const userId = session.data?.user?.id ?? session.data?.session?.userId;
  const current = interactions.data?.filter(i => matchesDelivery(i, issueId, delivery)) ?? [];
  const pending = current.find(i => i.status === "pending");
  const prior = current.find(i => i.status === "accepted" || i.status === "rejected");
  const otherPending = !pending && interactions.data?.some(i => wouldConflictWithComment(i, issueId, delivery));
  const specialized = pending && (pending.payload.toolAction || pending.payload.secretProposal || pending.payload.connectionAuthorization || pending.payload.qualityReview);
  const restricted = pending && ((pending.addresseeUserId && pending.addresseeUserId !== userId)
    || (pending.effectiveResolverPolicy === "not_creator" && !!userId && pending.createdByUserId === userId));
  const mutate = useMutation({
    mutationFn: async (action: "accept" | "revise") => {
      if (action === "revise" && editing?.reviewId !== (pending?.id ?? null)) throw new Error("验收状态已变化，请重新查看此版本。");
      let latest: boolean;
      if (delivery.kind === "file") {
        latest = isLatestTaskFile(delivery.file, await issuesApi.listAttachments(issueId));
      } else {
        const doc = await issuesApi.getDocument(issueId, delivery.document.key);
        latest = doc.id === delivery.document.id && doc.latestRevisionNumber === delivery.document.latestRevisionNumber
          && doc.latestRevisionId === delivery.document.latestRevisionId;
      }
      if (!latest) throw new Error("成果已更新，请打开最新版本。");
      if (pending) {
        if (action === "accept") {
          const resolved = await issuesApi.acceptInteraction(issueId, pending.id);
          if (resolved.status !== "accepted") throw new Error("此版本的验收状态已变化，请重新查看。");
          return "已验收此版本。";
        }
        const resolved = await issuesApi.rejectInteraction(issueId, pending.id, note.trim());
        if (resolved.status !== "rejected") throw new Error("此版本的验收状态已变化，请重新查看。");
        return "已退回此版本，修改意见已保存到原任务。";
      }
      if (action !== "revise") throw new Error("目前没有待验收的版本。");
      const [checks, task] = await Promise.all([issuesApi.listInteractions(issueId), issuesApi.getCore(issueId)]);
      if (checks.some(i => wouldConflictWithComment(i, issueId, delivery))) throw new Error("验收状态已变化，请重新查看此版本。");
      if (!task.assigneeAgentId || task.status === "cancelled") throw new Error("请先在原任务确认负责人和任务状态。");
      const source = delivery.kind === "document"
        ? `文档「${delivery.document.title || delivery.document.key}」第 ${delivery.document.latestRevisionNumber} 版（文档键 ${delivery.document.key}${delivery.document.latestRevisionId ? `，修订 ${delivery.document.latestRevisionId}` : ""}）`
        : `附件「${delivery.file.originalFilename || "成果"}」（附件 ${delivery.file.id}）`;
      const body = `请在本任务修改${source}。\n\n${note.trim()}`;
      if (request.current?.body !== body) request.current = { body, id: createUuid() };
      await issuesApi.addComment(issueId, body, true, undefined, undefined, request.current.id);
      return "修改要求已发到原任务。";
    },
    onSettled: () => {
      for (const key of [queryKeys.issues.interactions(issueId), queryKeys.issues.detail(issueId), queryKeys.issues.comments(issueId),
        queryKeys.issues.documents(issueId), queryKeys.issues.attachments(issueId)]) void client.invalidateQueries({ queryKey: key });
    },
  });
  const openTask = <Link className="underline" to={teamTaskHref(issueRef)}>查看原任务</Link>;
  if (mutate.isSuccess) return <p role="status">{mutate.data} {openTask}</p>;
  if (interactions.isError) return <Button variant="outline" onClick={() => void interactions.refetch()}>重试加载验收记录</Button>;
  if (session.isError) return <Button variant="outline" onClick={() => void session.refetch()}>重新检查登录状态</Button>;
  if (interactions.isPending || session.isPending) return <p role="status">正在读取验收记录…</p>;
  if (specialized || restricted || otherPending) return <p>请到原任务处理待办事项。 {openTask}</p>;
  return <section className="grid gap-2 border-t pt-3" aria-label="成果处理">
    {prior && !pending && <p className="text-sm text-muted-foreground">{prior.status === "accepted" ? "此版本已验收" : "此版本已退回修改"}</p>}
    {mutate.error && <p role="alert">{mutate.error.message} {openTask}</p>}
    {editing ? <form className="grid gap-2" onSubmit={e => { e.preventDefault(); if (note.trim() && !mutate.isPending) mutate.mutate("revise"); }}>
      <label>修改要求<Textarea maxLength={4000} autoFocus disabled={mutate.isPending} value={note} onChange={e => setNote(e.target.value)} /></label>
      <div className="flex gap-2">
        <Button size="sm" type="submit" disabled={!note.trim() || mutate.isPending}>{mutate.isPending ? "提交中…" : "提交修改要求"}</Button>
        <Button size="sm" variant="ghost" type="button" disabled={mutate.isPending} onClick={() => setEditing(null)}>取消</Button>
      </div>
    </form> : <div className="flex items-center gap-2">
      {pending && <Button size="sm" disabled={mutate.isPending || !!pending.acceptanceBlocker} onClick={() => mutate.mutate("accept")}>
        {pending.acceptanceBlocker ? "等待工作区同步" : "验收通过"}
      </Button>}
      {(!pending || pending.payload.allowDeclineReason !== false) && <Button size="sm" variant="outline" disabled={mutate.isPending}
        onClick={() => setEditing({ reviewId: pending?.id ?? null })}>提出修改</Button>}
    </div>}
  </section>;
}
