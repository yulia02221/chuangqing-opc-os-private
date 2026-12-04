import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { IssueAttachment } from "@paperclipai/shared";
import { issuesApi } from "@/api/issues";
import {
  FileAudio,
  FileCode,
  FileImage,
  FileText,
  FileVideo,
  FileType2,
  Inbox,
  LoaderCircle,
  Maximize2,
  X,
} from "lucide-react";

/** 按 contentType 选卡片图标。 */
function iconFor(a: IssueAttachment) {
  const t = a.contentType;
  if (t.startsWith("image/")) return <FileImage />;
  if (t.startsWith("video/")) return <FileVideo />;
  if (t.startsWith("audio/")) return <FileAudio />;
  if (t.includes("html") || t.includes("json") || t.includes("javascript"))
    return <FileCode />;
  if (t.includes("pdf") || t.startsWith("text/")) return <FileText />;
  return <FileType2 />;
}

function sizeText(bytes: number) {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + " MB";
  if (bytes >= 1024) return (bytes / 1024).toFixed(0) + " KB";
  return bytes + " B";
}

/** 该类型能否内联预览（与服务端 inline disposition 对应）。 */
function previewable(t: string) {
  return (
    t.startsWith("image/") ||
    t.startsWith("video/") ||
    t.startsWith("audio/") ||
    t.includes("pdf") ||
    t.includes("html") ||
    t.startsWith("text/") ||
    t.includes("json")
  );
}

/**
 * 员工产物区：把任务交付的附件摆成卡片，支持浏览器内联预览。
 * 预览直接复用服务端 /attachments/:id/content 的 inline 行为，无需下载。
 */
export function ArtifactPanel({ issueId }: { issueId: string }) {
  const [open, setOpen] = useState<IssueAttachment | null>(null);
  const list = useQuery({
    queryKey: ["opc-artifacts", issueId],
    queryFn: () => issuesApi.listAttachments(issueId),
    refetchInterval: 20000,
  });

  const items = list.data ?? [];
  if (list.isPending && !items.length)
    return (
      <div className="opc-artifacts-empty">
        <LoaderCircle className="spin" size={16} /> 读取产物中…
      </div>
    );
  if (!items.length)
    return (
      <div className="opc-artifacts-empty">
        <Inbox size={16} />
        <span>员工交付的文件会出现在这里，点击即可在浏览器里直接预览。</span>
      </div>
    );

  return (
    <div className="opc-artifacts">
      <div className="opc-artifact-grid">
        {items.map((a) => (
          <div className="opc-artifact-card" key={a.id}>
            <span className="opc-artifact-icon">{iconFor(a)}</span>
            <div className="opc-artifact-meta">
              <b title={a.originalFilename ?? a.contentType}>
                {a.originalFilename ?? "未命名产物"}
              </b>
              <small>
                {sizeText(a.byteSize)} · {a.contentType.split(";")[0]}
              </small>
            </div>
            <div className="opc-artifact-actions">
              {previewable(a.contentType) && (
                <button
                  onClick={() => setOpen(a)}
                  title="在浏览器中预览"
                >
                  <Maximize2 size={13} />
                  预览
                </button>
              )}
              <a
                className="opc-artifact-dl"
                href={a.downloadPath ?? a.contentPath + "?download=true"}
              >
                下载
              </a>
            </div>
          </div>
        ))}
      </div>

      {open && (
        <div
          className="opc-artifact-modal"
          role="dialog"
          aria-label="产物预览"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(null);
          }}
        >
          <div className="opc-artifact-view">
            <div className="opc-artifact-view-head">
              <b>{open.originalFilename ?? open.contentType}</b>
              <div>
                <a
                  className="opc-artifact-dl"
                  href={open.downloadPath ?? open.contentPath + "?download=true"}
                >
                  下载
                </a>
                <button onClick={() => setOpen(null)} title="关闭">
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="opc-artifact-view-body">
              {open.contentType.startsWith("image/") && (
                <img src={open.contentPath} alt={open.originalFilename ?? ""} />
              )}
              {(open.contentType.includes("pdf") ||
                open.contentType.includes("html")) && (
                <iframe
                  src={open.contentPath}
                  title={open.originalFilename ?? "预览"}
                  sandbox={open.contentType.includes("html") ? "" : undefined}
                />
              )}
              {open.contentType.startsWith("video/") && (
                <video src={open.contentPath} controls />
              )}
              {open.contentType.startsWith("audio/") && (
                <audio src={open.contentPath} controls />
              )}
              {(open.contentType.startsWith("text/") ||
                open.contentType.includes("json")) &&
                !open.contentType.includes("html") && (
                  <ArtifactText path={open.contentPath} />
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** 文本类产物：拉取内容直接展示。 */
function ArtifactText({ path }: { path: string }) {
  const [body, setBody] = useState<string | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    setBody(null);
    setErr("");
    fetch(path)
      .then((r) =>
        r.ok ? r.text() : Promise.reject(new Error("HTTP " + r.status)),
      )
      .then((t) => alive && setBody(t))
      .catch((e) => alive && setErr(String(e)));
    return () => {
      alive = false;
    };
  }, [path]);
  if (err) return <pre className="opc-output-body">预览失败：{err}</pre>;
  return <pre className="opc-output-body">{body ?? "读取中…"}</pre>;
}
