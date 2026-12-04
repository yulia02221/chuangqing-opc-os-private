
import { useState, type RefObject } from "react";
import { ArrowLeft, ArrowRight, BatteryFull, Film, Image as ImageIcon, Signal, Smartphone, Wifi } from "lucide-react";
import { Panel, Status } from "./parts";
import { previewVideoUrl, ratios, useAssetUrl, type MatrixDraft, type MatrixMode, type MatrixRatio } from "./matrixmedia-media";
import douyinIcon from "./matrix-platforms/douyin.svg";
import kuaishouIcon from "./matrix-platforms/kuaishou.svg";
import xiaohongshuIcon from "./matrix-platforms/xiaohongshu.svg";
import tencentIcon from "./matrix-platforms/shipinghao.svg";
import bilibiliIcon from "./matrix-platforms/bilibili.svg";

export const matrixPlatforms = [
  { id: "douyin", name: "抖音", icon: douyinIcon, ratio: "9:16", images: true },
  { id: "kuaishou", name: "快手", icon: kuaishouIcon, ratio: "9:16", images: true },
  { id: "xiaohongshu", name: "小红书", icon: xiaohongshuIcon, ratio: "3:4", images: true },
  { id: "tencent", name: "微信视频号", icon: tencentIcon, ratio: "9:16", images: false },
  { id: "bilibili", name: "哔哩哔哩", icon: bilibiliIcon, ratio: "16:9", images: false },
] as const;

export function matrixTags(tags: string) {
  return tags.trim().split(/[\s,，]+/).map((tag) => tag.replace(/^#/, "")).filter(Boolean);
}

export function MatrixPreview({ id, scope, mode, draft, ratio, selectedPlatforms, previewRef }: {
  id: string;
  scope: string;
  mode: MatrixMode;
  draft: MatrixDraft;
  ratio: MatrixRatio;
  selectedPlatforms: string[];
  previewRef: RefObject<HTMLDivElement | null>;
}) {
  const [active, setActive] = useState<string>();
  const [index, setIndex] = useState(0);
  const [failedVideo, setFailedVideo] = useState<string>();
  const platforms = matrixPlatforms.filter((platform) => mode === "video" || platform.images);
  const platform = platforms.find((entry) => entry.id === active) ?? platforms[0]!;
  const tags = matrixTags(draft.tags);
  const page = Math.min(index, Math.max(0, draft.media.length - 1));
  const asset = useAssetUrl(id, scope, draft.media[mode === "image" ? page : 0]);
  const cover = useAssetUrl(id, scope, draft.cover);
  const video = mode === "video" ? asset?.url || previewVideoUrl(draft.videoUrl) : "";
  const proportion = ratios.find((entry) => entry.id === ratio)?.proportion;
  const title = draft.title.trim() || "作品标题";
  const focalTitle = platform.id === "tencent" && draft.shortTitle?.trim() ? draft.shortTitle : title;
  const matching = platforms.filter((entry) => selectedPlatforms.includes(entry.id));
  const textPlatforms = matching.length ? matching : [platform];

  return <div className="matrix-preview-panel" ref={previewRef} tabIndex={-1}>
    <Panel title="发布前预览" icon={Smartphone} action={<Status>手机模拟</Status>} className="matrix-preview-card">
      <div className="matrix-preview-platforms" role="group" aria-label="手机预览平台">
        {platforms.map((entry) => <button key={entry.id} type="button"
          aria-label={"预览 " + entry.name} aria-pressed={platform.id === entry.id}
          onClick={() => setActive(entry.id)} title={entry.name}>
          <img src={entry.icon} alt="" /><span>{entry.id === "tencent" ? "视频号" : entry.id === "bilibili" ? "B站" : entry.name}</span>
        </button>)}
      </div>
      <div className="matrix-device-stage">
        <div className="matrix-device" data-platform={platform.id} aria-label={platform.name + "手机预览"}>
          <div className="matrix-device-screen">
            <div className="matrix-device-status" aria-hidden="true"><b>9:41</b><i /><span><Signal /><Wifi /><BatteryFull /></span></div>
            <div className="matrix-device-brand"><img src={platform.icon} alt="" /><strong>{platform.name}</strong><span>{mode === "image" ? "图文" : "视频"}</span></div>
            <div className="matrix-device-scroll">
              <div className={"matrix-device-media" + (proportion ? "" : " is-raw")}
                style={proportion ? { aspectRatio: proportion } : {}}>
                {video && video !== failedVideo ? <video key={video} src={video} poster={cover?.url}
                  controls playsInline preload="metadata" aria-label="视频预览" onError={() => setFailedVideo(video)} />
                  : asset?.url && mode === "image" ? <img src={asset.url} alt={"图文素材 " + (page + 1)} />
                  : cover?.url && mode === "video" ? <img src={cover.url} alt="视频封面预览" />
                  : <div className="matrix-device-placeholder">
                    {mode === "image" ? <ImageIcon size={24} /> : <Film size={24} />}
                    <span>{asset?.error || (video && video === failedVideo) ? "素材暂无法播放或读取" : mode === "video" ? "添加视频后预览" : "添加图片后预览"}</span>
                  </div>}
                {mode === "image" && draft.media.length > 1 && <div className="matrix-gallery-controls">
                  <button type="button" aria-label="上一张图" disabled={page === 0} onClick={() => setIndex(page - 1)}><ArrowLeft size={15} /></button>
                  <span aria-live="polite">{page + 1} / {draft.media.length}</span>
                  <button type="button" aria-label="下一张图" disabled={page === draft.media.length - 1} onClick={() => setIndex(page + 1)}><ArrowRight size={15} /></button>
                </div>}
              </div>
              <div className="matrix-device-copy">
                <strong>{focalTitle}</strong>
                {draft.description && <p>{draft.description}</p>}
                {tags.length > 0 && <div className="matrix-device-tags">{tags.map((tag, tagIndex) => <span key={tagIndex}>#{tag}</span>)}</div>}
              </div>
            </div>
            <div className="matrix-device-home" aria-hidden="true"><i /></div>
          </div>
        </div>
      </div>
      <div className="matrix-copy-preview">
        <h3>各平台文案适配</h3>
        {textPlatforms.map((entry) => <article key={entry.id}>
          <header><img src={entry.icon} alt="" /><strong>{entry.name}</strong><small>推荐 {entry.ratio}</small></header>
          <p>{title}{draft.description && ((entry.id === "bilibili" || entry.id === "xiaohongshu") ? "\n\n" : "\n") + draft.description}
            {tags.length > 0 && entry.id !== "bilibili" && "\n" + tags.map((tag) => "#" + tag).join(" ")}</p>
          {entry.id === "tencent" && draft.shortTitle && <small>短标题 · {draft.shortTitle}</small>}
          {entry.id === "bilibili" && tags.length > 0 && <small>投稿标签 · {tags.join("、")}</small>}
        </article>)}
      </div>
    </Panel>
  </div>;
}
