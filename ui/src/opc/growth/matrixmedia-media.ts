
import { useEffect, useState } from "react";
import { getMedia, type Media } from "./storage";

export const ratios = [
  { id: "9:16", proportion: 9 / 16, label: "9:16", hint: "短视频竖屏" },
  { id: "3:4", proportion: 3 / 4, label: "3:4", hint: "图文竖版" },
  { id: "1:1", proportion: 1, label: "1:1", hint: "方形" },
  { id: "4:3", proportion: 4 / 3, label: "4:3", hint: "经典横版" },
  { id: "16:9", proportion: 16 / 9, label: "16:9", hint: "宽屏横版" },
  { id: "raw", proportion: 0, label: "原始", hint: "素材比例" },
] as const;

export type MatrixRatio = (typeof ratios)[number]["id"];
export type MatrixMode = "video" | "image";

export const imageTypes = "image/png,image/jpeg,image/webp";
export const videoTypes = "video/mp4,video/quicktime,video/webm";
export const creativeStatements = {
  none: "无标注",
  ai_generated: "AI 生成",
  fiction: "虚构演绎",
  marketing: "营销推广",
  personal_opinion: "个人观点",
  repost: "转载",
  self_made_no_repost: "自制禁转载（B站）",
} as const;
export type CreativeStatement = keyof typeof creativeStatements;

export type MatrixDraft = {
  title: string;
  description: string;
  tags: string;
  date: string;
  publishLater?: boolean;
  media: Media[];
  videoUrl?: string;
  cover?: Media;
  shortTitle?: string;
  statement?: CreativeStatement;
  draftOnly?: boolean;
};

export const emptyDraft: MatrixDraft = { title: "", description: "", tags: "", date: "", media: [] };

export async function readAsset(id: string, scope: string, asset: Media) {
  return getMedia(asset.url ? id : scope, asset);
}

export function useAssetUrl(id: string, scope: string, asset?: Media) {
  const [result, setResult] = useState<{ asset: Media; url?: string; error?: boolean }>();
  useEffect(() => {
    if (!asset) return;
    let current = true;
    let url: string | undefined;
    void readAsset(id, scope, asset).then((blob) => {
      if (!current) return;
      url = URL.createObjectURL(blob);
      setResult({ asset, url });
    }).catch(() => {
      if (current) setResult({ asset, error: true });
    });
    return () => {
      current = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [asset, id, scope]);
  return result?.asset === asset ? result : undefined;
}

export function previewVideoUrl(value?: string) {
  if (!value) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" && !url.username && !url.password) return url.href;
  } catch {
    // The field is validated as the user enters the address.
  }
  return "";
}

export async function cropForPublication(file: Blob, proportion: number) {
  if (!proportion) return file;
  const image = await createImageBitmap(file);
  try {
    if (Math.abs(image.width / image.height - proportion) < 0.001) return file;
    const width = Math.min(image.width, image.height * proportion);
    const height = width / proportion;
    const scale = Math.min(1, 2160 / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d")!.drawImage(image, (image.width - width) / 2, (image.height - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height);
    return await encode(canvas, file.type === "image/png" ? "image/png" : "image/jpeg");
  } finally {
    image.close();
  }
}

function encode(canvas: HTMLCanvasElement, type: string) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => {
    if (blob) resolve(blob);
    else reject(new Error("无法处理图片，请重新选择素材。"));
  }, type, 0.92));
}

export async function videoCover(file: Blob) {
  const src = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  try {
    await new Promise<void>((resolve, reject) => {
      const fail = () => reject(new Error("无法提取首帧，请确认视频可在当前浏览器播放，或上传封面。"));
      const timeout = window.setTimeout(fail, 8000);
      const finish = () => { window.clearTimeout(timeout); resolve(); };
      video.onerror = () => { window.clearTimeout(timeout); fail(); };
      video.onloadeddata = () => {
        const time = Math.min(0.05, video.duration / 10);
        if (Number.isFinite(time) && time > 0) video.currentTime = time;
        else finish();
      };
      video.onseeked = finish;
      video.src = src;
    });
    const canvas = document.createElement("canvas");
    canvas.width = 720;
    canvas.height = 960;
    const width = Math.min(video.videoWidth, video.videoHeight * 3 / 4);
    const height = width * 4 / 3;
    canvas.getContext("2d")!.drawImage(video, (video.videoWidth - width) / 2, (video.videoHeight - height) / 2,
      width, height, 0, 0, canvas.width, canvas.height);
    return await encode(canvas, "image/jpeg");
  } finally {
    video.onerror = null;
    video.onseeked = null;
    video.onloadeddata = null;
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(src);
  }
}
