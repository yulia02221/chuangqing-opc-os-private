import { api, apiFetch } from "@/api/client";
import { opcPath } from "../model";

export type Workflow = {
  id: string;
  name: string;
  kind: "image" | "video";
  needsImage?: boolean;
};
export type Connections = {
  trendRadar: boolean;
  openOutreach: boolean;
  domestic: Channel[];
  postiz: boolean;
  chatwoot: boolean;
  twenty: boolean;
  postizDashboard?: string;
  infiniteCanvasUrl?: string;
  workflows: Workflow[];
};
export type Trend = {
  title: string;
  source: string;
  url: string;
  rank: number;
};
export type Channel = { id: string; name: string; identifier: string };
export type PostizMedia = { id: string; path: string };
export type ComfyAsset = { name: string; mediaType: string; url: string };
export type Generation = {
  state: "pending" | "done" | "empty" | "error";
  assets: ComfyAsset[];
};
export type InboxConversation = {
  id: number;
  name: string;
  channel: string;
  url: string;
};
export type ChannelMetric = {
  label: string;
  data: { total: string; date: string }[];
  percentageChange?: number;
};

const base = (id: string) => opcPath(id) + "/growth";
export const growthApi = {
  connections: (id: string) => api.get<Connections>(base(id) + "/connections"),
  trends: (id: string, keyword: string) =>
    api.get<Trend[]>(base(id) + "/trends?" + new URLSearchParams({ keyword })),
  refreshTrends: (id: string) =>
    api.post<{ refreshed: true }>(base(id) + "/trends/refresh", {}),
  discover: (id: string) =>
    api.post<{ csv: string }>(base(id) + "/discover", { count: 5 }),
  channels: (id: string) => api.get<Channel[]>(base(id) + "/channels"),
  traffic: (id: string, channel: string, days: number) =>
    api.get<ChannelMetric[]>(
      base(id) +
        "/traffic?" +
        new URLSearchParams({ channel, days: String(days) }),
    ),
  inbox: (id: string) => api.get<InboxConversation[]>(base(id) + "/inbox"),
  pipeline: (id: string) =>
    api.get<{ stages: { name: string; count: number }[]; partial: boolean }>(
      base(id) + "/pipeline",
    ),
  async upload(id: string, file: Blob) {
    const response = await apiFetch("/api" + base(id) + "/upload", {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-OPC-Media-Type": file.type,
      },
      body: file,
    });
    if (!response.ok)
      throw new Error("素材上传失败（" + response.status + "），草稿已保留。");
    return (await response.json()) as PostizMedia;
  },
  schedule: (
    id: string,
    data: {
      channels: string[];
      date: string;
      content: string;
      media: PostizMedia[];
    },
  ) =>
    api.post<{ result: unknown }>(base(id) + "/schedule", {
      ...data,
      confirmed: true,
    }),
  async scheduleDomestic(
    id: string,
    data: {
      channel: string;
      date: string;
      title: string;
      content: string;
      file: Blob;
    },
  ) {
    const form = new FormData();
    form.set("channel", data.channel);
    form.set("date", data.date);
    form.set("title", data.title);
    form.set("content", data.content);
    form.set("confirmed", "true");
    form.set("file", data.file);
    const response = await apiFetch("/api" + base(id) + "/domestic/schedule", {
      method: "POST",
      body: form,
    });
    if (!response.ok) {
      const data = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(
        data?.error || "国内渠道排期失败（" + response.status + "）。",
      );
    }
  },
  async generate(id: string, model: string, prompt: string, reference?: Blob) {
    type Result = { job: string; kind: Workflow["kind"] };
    if (!reference)
      return api.post<Result>(base(id) + "/generate", { model, prompt });
    const body = new FormData();
    body.set("model", model);
    body.set("prompt", prompt);
    body.set("reference", reference);
    const response = await apiFetch("/api" + base(id) + "/generate", {
      method: "POST",
      body,
    });
    if (!response.ok) {
      const result = (await response.json().catch(() => null)) as {
        error?: string;
      } | null;
      throw new Error(result?.error || "提交参考图失败。");
    }
    return (await response.json()) as Result;
  },
  generation: (id: string, job: string) =>
    api.get<Generation>(base(id) + "/generation/" + encodeURIComponent(job)),
};
