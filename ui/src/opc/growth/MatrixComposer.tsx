
import { useState, type FormEvent, type RefObject } from "react";
import { CalendarClock, Clapperboard, Eye, FileText, Film, ImagePlus, RotateCcw, ScanLine, Send, Upload, X } from "lucide-react";
import { Action, Field, Problem } from "../Forms";
import { Panel, Status } from "./parts";
import { creativeStatements, imageTypes, previewVideoUrl, ratios, useAssetUrl, videoTypes,
  type CreativeStatement, type MatrixDraft, type MatrixMode, type MatrixRatio } from "./matrixmedia-media";
import type { Media } from "./storage";

function Asset({ id, scope, asset, onRemove }: { id: string; scope: string; asset: Media; onRemove: () => void }) {
  const preview = useAssetUrl(id, scope, asset);
  return <div className="matrix-asset">
    <div className="matrix-asset-preview">{preview?.url ? (asset.kind === "video"
      ? <video src={preview.url} muted preload="metadata" />
      : <img src={preview.url} alt="" />) : <FileText size={20} />}</div>
    <small title={asset.name}>{asset.name}</small>
    <button className="growth-icon-button" aria-label={"移除 " + asset.name} type="button" onClick={onRemove}><X size={14} /></button>
  </div>;
}

export function MatrixComposer({ id, scope, mode, draft, ratio, previewRef, connected, canSend, scheduled, busy, offline, error,
  onMode, onEdit, onRatio, onAttach, onExtract, onPublish, onReset }: {
  id: string;
  scope: string;
  mode: MatrixMode;
  draft: MatrixDraft;
  ratio: MatrixRatio;
  previewRef: RefObject<HTMLDivElement | null>;
  connected: number;
  canSend: boolean;
  scheduled: boolean;
  busy: boolean;
  offline: boolean;
  error: string;
  onMode: (mode: MatrixMode) => void;
  onEdit: (draft: MatrixDraft) => void;
  onRatio: (ratio: MatrixRatio) => void;
  onAttach: (files: File[], cover?: boolean) => void;
  onExtract: () => void;
  onPublish: (event: FormEvent) => void;
  onReset: () => void;
}) {
  const [dragging, setDragging] = useState(false);
  const cover = useAssetUrl(id, scope, draft.cover);
  const isVideo = mode === "video";
  return <Panel title="创作内容" icon={Clapperboard} action={<Status active={!offline}>{offline ? "草稿保存失败" : "本机自动保存"}</Status>}
    className="matrix-composer">
    <form onSubmit={onPublish}>
      <fieldset disabled={busy} className="matrix-form">
        <div className="matrix-controls" role="group" aria-label="发布类型">
          <button type="button" aria-pressed={isVideo} onClick={() => onMode("video")}><Film size={15} />视频发布</button>
          <button type="button" aria-pressed={!isVideo} onClick={() => onMode("image")}><ImagePlus size={15} />图文发布</button>
        </div>
        <div className="matrix-field-group">
          <div className="matrix-field-title"><strong>{isVideo ? "视频素材" : "图文素材"}</strong>
            {!isVideo && <small>{draft.media.length} / 9 张</small>}</div>
          <label className={"matrix-upload growth-file-button" + (dragging ? " is-dragging" : "")}
            onDragOver={(event) => { event.preventDefault(); if (!busy) setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) onAttach(Array.from(event.dataTransfer.files)); }}>
            <span className="matrix-upload-icon"><Upload size={18} /></span>
            <span><strong>{isVideo && draft.media.length ? "替换视频" : isVideo ? "选择视频或拖到这里" : "选择多张图片或拖到这里"}</strong>
              <small>{isVideo ? "MP4、MOV、WebM · 单份最多 60 MB" : "JPG、PNG、WebP · 最多 9 张"}</small></span>
            <input type="file" multiple={!isVideo} aria-label="添加发布素材" accept={isVideo ? videoTypes : imageTypes}
              onChange={(event) => { onAttach(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
          </label>
          {!!draft.media.length && <div className="matrix-assets">
            {draft.media.map((asset, index) => <Asset key={asset.fileId ?? asset.url} id={id} scope={scope} asset={asset}
              onRemove={() => onEdit({ ...draft, media: draft.media.filter((_, i) => i !== index) })} />)}
          </div>}
          {isVideo && <details className="matrix-video-url" open={Boolean(draft.videoUrl) || undefined}>
            <summary>使用视频链接预览</summary>
            <Field label="视频地址"><input type="url" value={draft.videoUrl ?? ""} placeholder="https://example.com/video.mp4"
              onChange={(event) => onEdit({ ...draft, videoUrl: event.target.value })} /></Field>
            <small>{draft.videoUrl && !previewVideoUrl(draft.videoUrl) ? "请输入有效的 HTTPS 视频直链。" : "添加本地视频后，以本地视频为准。发布时需上传文件。"}</small>
          </details>}
        </div>

        {isVideo && <div className="matrix-field-group matrix-cover">
          <div className="matrix-field-title"><strong>视频封面</strong><small>可选 · 推荐 3:4</small></div>
          <div className="matrix-cover-row">
            <div className="matrix-cover-thumb">{cover?.url ? <img src={cover.url} alt="封面缩略图" /> : <ImagePlus size={20} />}</div>
            <div className="matrix-cover-actions">
              <label className="matrix-secondary growth-file-button"><Upload size={14} />上传封面
                <input type="file" aria-label="上传封面" accept={imageTypes}
                  onChange={(event) => { onAttach(Array.from(event.target.files ?? []), true); event.target.value = ""; }} />
              </label>
              <button type="button" className="matrix-secondary" onClick={onExtract} disabled={!draft.media.length}><ScanLine size={14} />从视频提取首帧</button>
              {draft.cover && <button type="button" className="growth-icon-button" aria-label="移除封面" onClick={() => onEdit({ ...draft, cover: undefined })}><X size={16} /></button>}
            </div>
          </div>
        </div>}

        <div className="matrix-field-group opc-form">
          <Field label="作品标题"><input required={!draft.draftOnly || canSend} maxLength={100} placeholder={isVideo ? "输入视频标题" : "输入图文标题"} value={draft.title} onChange={(event) => onEdit({ ...draft, title: event.target.value })} /></Field>
          <Field label={isVideo ? "视频简介" : "图文正文"}><textarea rows={4} maxLength={5000} placeholder="写下要随作品发布的内容" value={draft.description}
            onChange={(event) => onEdit({ ...draft, description: event.target.value })} /></Field>
          <Field label="话题标签"><input maxLength={300} placeholder="用空格或逗号分隔" value={draft.tags} onChange={(event) => onEdit({ ...draft, tags: event.target.value })} /></Field>
        </div>

        <div className="matrix-field-group">
          <div className="matrix-field-title"><strong>画面比例</strong><small>{isVideo ? "视频预览构图" : "预览及发布裁剪"}</small></div>
          <div className="matrix-ratios" role="group" aria-label="画面比例">
            {ratios.map((entry) => <button key={entry.id} type="button" aria-pressed={ratio === entry.id}
              onClick={() => onRatio(entry.id)} title={entry.hint}>
              <span className="matrix-ratio-icon" style={entry.proportion ? { aspectRatio: entry.proportion, width: Math.min(24, 16 * entry.proportion) } : { width: 20 }} />
              <strong>{entry.label}</strong>
            </button>)}
          </div>
          <small>{isVideo ? "视频发布保留原文件，由各平台决定最终呈现。" : "上传前按所选比例居中裁剪。选择「原始」可保留素材画面。"}</small>
        </div>

        {isVideo && <details className="matrix-advanced">
          <summary>高级选项{draft.draftOnly && <span>仅存草稿</span>}</summary>
          <div className="matrix-advanced-fields opc-form">
            <Field label="视频号短标题"><input maxLength={32} value={draft.shortTitle ?? ""} placeholder="建议 6–16 字"
              onChange={(event) => onEdit({ ...draft, shortTitle: event.target.value })} /></Field>
            <Field label="创作声明"><select value={draft.statement ?? "none"} onChange={(event) =>
              onEdit({ ...draft, statement: event.target.value as CreativeStatement })}>
              {Object.entries(creativeStatements).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></Field>
            {draft.statement && draft.statement !== "none" && <small>此项会随作品记录保存。请到平台创作者中心设置对外显示的声明。</small>}
            <label className="matrix-draft-option"><input type="checkbox" checked={Boolean(draft.draftOnly)}
              onChange={(event) => onEdit({ ...draft, draftOnly: event.target.checked })} />先存草稿，不直接发布</label>
            {draft.draftOnly && <small>{canSend ? "提交到微信视频号草稿箱，不会公开发布。" : "其他平台的草稿保存在本机。选择已连接的微信视频号可提交至平台草稿箱。"}</small>}
          </div>
        </details>}

        {!draft.draftOnly && <div className="matrix-field-group matrix-schedule">
          <strong>发布时间</strong>
          <div className="matrix-controls" role="group" aria-label="发布时间">
            <button type="button" aria-pressed={!scheduled} onClick={() => onEdit({ ...draft, publishLater: false })}>立即发布</button>
            <button type="button" aria-pressed={scheduled} onClick={() => onEdit({ ...draft, publishLater: true })}>
              <CalendarClock size={15} />定时发布
            </button>
          </div>
          {scheduled && <Field label="定时发布（本地时间）"><input type="datetime-local" value={draft.date}
            onChange={(event) => onEdit({ ...draft, date: event.target.value })} /></Field>}
        </div>}

        <Problem text={error} />
        {!draft.draftOnly && !connected && <small>请在「账号与设置」勾选发布账号。</small>}
        <div className="matrix-form-actions">
          <button type="button" className="matrix-secondary" onClick={() => {
            previewRef.current?.focus({ preventScroll: true });
            previewRef.current?.scrollIntoView({ block: "nearest" });
          }}><Eye size={15} />生成预览</button>
          <button type="button" className="growth-link" onClick={onReset}><RotateCcw size={14} />重置</button>
          <Action type="submit" busy={busy} disabled={draft.draftOnly && !canSend ? offline : !canSend || !draft.media.length || !draft.title.trim()}>
            {scheduled ? <CalendarClock size={15} /> : <Send size={15} />}
            {draft.draftOnly ? (canSend ? "存至视频号草稿" : "保存本机草稿") : scheduled ? "检查并排期" : isVideo ? "一键发布视频" : "一键发布图文"}
            {!draft.draftOnly && connected > 0 && " · " + connected + " 个账号"}
          </Action>
        </div>
      </fieldset>
    </form>
  </Panel>;
}
