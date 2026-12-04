import type { IssueAttachment } from "@paperclipai/shared";
import { Download, FileText } from "lucide-react";
import { TaskAttachmentPanel } from "@/components/task-side-panel/TaskAttachmentPanel";
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { attachmentDownloadPath, isTextAttachment } from "@/lib/issue-attachments";
import { TEXT_PREVIEW_MAX_BYTES } from "@/lib/text-preview";

function versionGroup(file: IssueAttachment) {
  if (!file.createdByAgentId || !file.originalFilename) return file.id;
  return JSON.stringify([file.issueId, file.originalFilename, file.contentType.split(";")[0].trim().toLowerCase()]);
}

export function groupTaskFiles(files: IssueAttachment[]) {
  const groups = new Map<string, IssueAttachment[]>();
  const newestFirst = [...files].sort((a, b) =>
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id.localeCompare(a.id)
  );
  for (const file of newestFirst) {
    const key = versionGroup(file);
    const group = groups.get(key);
    if (group) group.push(file);
    else groups.set(key, [file]);
  }
  return [...groups.values()];
}

export function isLatestTaskFile(file: IssueAttachment, files: IssueAttachment[]) {
  return !!file.createdByAgentId && groupTaskFiles(files).some(group => group[0].id === file.id);
}

type FileAction = (file: IssueAttachment) => void;

function FileRow({ file, label, review }: { file: IssueAttachment; label: string; review?: FileAction }) {
  const name = file.originalFilename || "未命名附件";
  const title = `${name} · ${label}`;
  const preview = isTextAttachment(file) && file.byteSize <= TEXT_PREVIEW_MAX_BYTES;
  return <div className="tm-file-row">
    {preview ? <Dialog>
      <DialogTrigger asChild>
        <button type="button" className="tm-file-name" title={`预览 ${title}`} aria-label={`预览 ${title}`}>
          <FileText size={14} aria-hidden="true" /><span>{name}</span>
        </button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="flex h-[min(75dvh,42rem)] min-h-0 flex-col gap-2 sm:max-w-3xl">
        <DialogTitle className="pr-8 text-base">{title}</DialogTitle>
        <div className="min-h-0 flex-1 overflow-hidden"><TaskAttachmentPanel issueId={file.issueId} attachmentId={file.id} /></div>
      </DialogContent>
    </Dialog> : <span className="tm-file-name" title={name}><FileText size={14} aria-hidden="true" /><span>{name}</span></span>}
    <small>{label}</small>
    <a className="tm-file-download" href={attachmentDownloadPath(file)} download aria-label={`下载 ${title}`} title="下载文件"><Download size={14} aria-hidden="true" /></a>
    {review && <button type="button" className="tm-file-review" onClick={() => review(file)}>处理成果</button>}
  </div>;
}

export function TaskFileVersions({ files, onReviewFile, canReviewFile }: {
  files: IssueAttachment[];
  onReviewFile: FileAction;
  canReviewFile?: (file: IssueAttachment) => boolean;
}) {
  return <div className="tm-file-groups">{groupTaskFiles(files).map(([current, ...history]) =>
    <div key={versionGroup(current)} className="tm-file-group">
      <FileRow file={current} label={current.createdByAgentId ? `第 ${history.length + 1} 版` : "原始附件"}
        review={current.createdByAgentId && (!canReviewFile || canReviewFile(current)) ? onReviewFile : undefined} />
      {history.length > 0 && <details className="tm-file-history">
        <summary>历史版本（{history.length}）</summary>
        {history.map((file, index) => <FileRow key={file.id} file={file} label={`第 ${history.length - index} 版`} />)}
      </details>}
    </div>
  )}</div>;
}
