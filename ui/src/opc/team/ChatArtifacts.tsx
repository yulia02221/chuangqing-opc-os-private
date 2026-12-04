import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  FileAudio, FileCode, FileImage, FileSpreadsheet, FileText, FileVideo, FileType2,
  Maximize2, X,
} from "lucide-react";
import { MarkdownBody } from "@/components/MarkdownBody";
import "../opc.css";

/**
 * 群聊消息里的员工产物：服务端会把成果文件以下载链接的形式追加在消息正文后，
 * 这里把这些链接剥离出来渲染成卡片，支持浏览器内联预览（docx 由服务端转换为 HTML）。
 */

export type ChatFile = { id: string; name: string; href: string };

const hostPart = String.raw`(?:https?://[^/\s)]+)?`;
const internalFileUrl = String.raw`${hostPart}/api/(?:companies/[^/\s)]+/opc/teams/replies/[^/\s)]+/files/[^\s)<>]+|attachments/[^/\s)]+/content[^\s)<>]*)`;
const linkPattern = new RegExp(String.raw`!?\[([^\]\n]*)\]\(\s*(${internalFileUrl})(?:\s+"[^"\n]*")?\s*\)`, "gi");
const bareUrlPattern = new RegExp(internalFileUrl, "gi");

/** 从消息正文中剥离内部文件链接，返回干净正文与文件列表。 */
export function splitChatFileLinks(body: string): { body: string; files: ChatFile[] } {
  if (!body) return { body, files: [] };
  const files: ChatFile[] = [];
  const seen = new Set<string>();
  let cleaned = body.replace(linkPattern, (match, label: string, href: string) => {
    const url = href.trim();
    if (seen.has(url)) return "";
    seen.add(url);
    const name = decodeURIComponent(url.split("/").filter(Boolean).pop()!.split("?")[0]!)
      || String(label || "").trim() || "附件";
    const labelName = String(label || "").replace(/^下载\s*/u, "").trim();
    files.push({ id: url, name: labelName || name, href: url });
    return "";
  }).replace(bareUrlPattern, match => seen.has(match.trim()) ? "" : (seen.add(match.trim()), match));
  // 清理剥离后残留的空列表行（如 "- "）与多余空行，保留段落间单个空行
  cleaned = cleaned
    .split("\n")
    .filter(line => !/^\s*[-*+]\s*$/u.test(line))
    .join("\n")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
  return { body: cleaned, files };
}

function extensionOf(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name.trim());
  return match?.[1]!.toLowerCase() ?? "";
}

type Kind = { icon: ReactNode; preview: "image" | "video" | "audio" | "pdf" | "html" | "text" | "none"; label: string };

const extensionKinds: Record<string, Kind> = {
  png: { icon: <FileImage />, preview: "image", label: "图片" },
  jpg: { icon: <FileImage />, preview: "image", label: "图片" },
  jpeg: { icon: <FileImage />, preview: "image", label: "图片" },
  gif: { icon: <FileImage />, preview: "image", label: "图片" },
  webp: { icon: <FileImage />, preview: "image", label: "图片" },
  svg: { icon: <FileImage />, preview: "image", label: "图片" },
  mp4: { icon: <FileVideo />, preview: "video", label: "视频" },
  webm: { icon: <FileVideo />, preview: "video", label: "视频" },
  mp3: { icon: <FileAudio />, preview: "audio", label: "音频" },
  wav: { icon: <FileAudio />, preview: "audio", label: "音频" },
  pdf: { icon: <FileText />, preview: "pdf", label: "PDF" },
  docx: { icon: <FileText />, preview: "html", label: "Word 文档" },
  doc: { icon: <FileText />, preview: "none", label: "文档" },
  xlsx: { icon: <FileSpreadsheet />, preview: "none", label: "表格" },
  xls: { icon: <FileSpreadsheet />, preview: "none", label: "表格" },
  csv: { icon: <FileSpreadsheet />, preview: "text", label: "表格" },
  html: { icon: <FileCode />, preview: "html", label: "网页" },
  md: { icon: <FileText />, preview: "text", label: "Markdown" },
  txt: { icon: <FileText />, preview: "text", label: "文本" },
  json: { icon: <FileCode />, preview: "text", label: "JSON" },
};

function kindOf(file: ChatFile): Kind {
  const byExtension = extensionKinds[extensionOf(file.name)];
  if (byExtension) return byExtension;
  if (/\/content/.test(file.href)) return { icon: <FileText />, preview: "text", label: "附件" };
  return { icon: <FileType2 />, preview: "none", label: "文件" };
}

function previewUrl(file: ChatFile) {
  return file.href + (file.href.includes("?") ? "&" : "?") + "preview=1";
}

function TextPreview({ path }: { path: string }) {
  const [content, setContent] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let alive = true;
    setContent(null);
    setError("");
    fetch(path)
      .then(response => response.ok ? response.text() : Promise.reject(new Error("HTTP " + response.status)))
      .then(text => { if (alive) setContent(text); })
      .catch(err => { if (alive) setError(String(err)); });
    return () => { alive = false; };
  }, [path]);
  if (error) return <pre className="opc-output-body">预览失败：{error}</pre>;
  return <pre className="opc-output-body">{content ?? "读取中…"}</pre>;
}

function PreviewModal({ file, onClose }: { file: ChatFile; onClose: () => void }) {
  const kind = kindOf(file);
  const source = previewUrl(file);
  return <div className="opc-artifact-modal" role="dialog" aria-label="产物预览"
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="opc-artifact-view">
      <div className="opc-artifact-view-head">
        <b>{file.name}</b>
        <div>
          <a className="opc-artifact-dl" href={file.href}>下载</a>
          <button type="button" onClick={onClose} title="关闭" aria-label="关闭预览"><X size={15} /></button>
        </div>
      </div>
      <div className="opc-artifact-view-body">
        {kind.preview === "image" ? <img src={source} alt={file.name} /> : null}
        {kind.preview === "video" ? <video src={source} controls /> : null}
        {kind.preview === "audio" ? <audio src={source} controls /> : null}
        {kind.preview === "pdf" || kind.preview === "html" ? <iframe src={source} title={file.name} sandbox={kind.preview === "html" ? "" : undefined} /> : null}
        {kind.preview === "text" ? <TextPreview path={source} /> : null}
        {kind.preview === "none" ? <p style={{ alignSelf: "center", fontSize: 13 }}>该格式暂不支持在线预览，请下载后查看。</p> : null}
      </div>
    </div>
  </div>;
}

export function ChatArtifactList({ files }: { files: readonly ChatFile[] }) {
  const [open, setOpen] = useState<ChatFile | null>(null);
  if (!files.length) return null;
  return <div className="opc-artifacts tm-chat-artifacts" style={{ padding: 0 }}>
    <div className="opc-artifact-grid" style={{ padding: "10px 0 2px" }}>
      {files.map(file => {
        const kind = kindOf(file);
        return <div className="opc-artifact-card" key={file.href}>
          <span className="opc-artifact-icon">{kind.icon}</span>
          <div className="opc-artifact-meta">
            <b title={file.name}>{file.name}</b>
            <small>{kind.label}</small>
          </div>
          <div className="opc-artifact-actions">
            {kind.preview !== "none" ? (
              <button type="button" onClick={() => setOpen(file)} title="在浏览器中预览">
                <Maximize2 size={13} />预览
              </button>
            ) : null}
            <a className="opc-artifact-dl" href={file.href}>下载</a>
          </div>
        </div>;
      })}
    </div>
    {open ? <PreviewModal file={open} onClose={() => setOpen(null)} /> : null}
  </div>;
}

/** 员工消息正文：剥离文件链接，正文走 Markdown，文件渲染成卡片。 */
export function ChatMessageBody({ body }: { body: string }) {
  const { body: cleaned, files } = useMemo(() => splitChatFileLinks(body), [body]);
  return <>
    {cleaned ? <MarkdownBody>{cleaned}</MarkdownBody> : null}
    <ChatArtifactList files={files} />
  </>;
}
