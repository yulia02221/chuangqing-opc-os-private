import { api, apiFetch } from "@/api/client";
import { opcPath } from "../model";
import type { CreativeStatement } from "./matrixmedia-media";

export type PublishPlatform = { id: string; name: string; images: boolean; login: boolean };
export type PublishAccount = { id: string; label: string; platform: string; connected: boolean };
export type PublishTarget = Omit<PublishAccount, "connected"> & {
  status: "waiting" | "sending" | "submitted" | "failed" | "expired" | "uncertain";
};
export type PublishJob = {
  id: string;
  title: string;
  kind: "images" | "video";
  createdAt: number;
  publishAt: number;
  status: "queued" | "running" | "finished" | "cancelled";
  targets: PublishTarget[];
  draft?: boolean;
  creativeStatement?: CreativeStatement;
};
export type LoginSession = { id: string; state: "waiting" | "connected" | "failed"; expiresAt: number; image?: string };
type Overview = { available: boolean; platforms: PublishPlatform[]; accounts: PublishAccount[]; jobs: PublishJob[] };

const base = (id: string) => opcPath(id) + "/growth/matrixmedia";
const key = (id: string) => encodeURIComponent(id);

export const matrixMediaApi = {
  overview: (id: string) => api.get<Overview>(base(id)),
  connect: (id: string, input: { platform: string; label: string; accountId?: string; purpose?: "analytics" }) =>
    api.post<LoginSession>(base(id) + "/logins", input),
  loginStatus: (id: string, loginId: string) => api.get<LoginSession>(base(id) + "/logins/" + key(loginId)),
  closeLogin: (id: string, loginId: string) => api.delete<void>(base(id) + "/logins/" + key(loginId)),
  removeAccount: (id: string, accountId: string) => api.delete<void>(base(id) + "/accounts/" + key(accountId)),
  cancel: (id: string, jobId: string) => api.post<PublishJob>(base(id) + "/jobs/" + key(jobId) + "/cancel", {}),
  async publish(id: string, details: {
    id: string; title: string; description: string; tags: string; accounts: string[]; publishAt?: string;
    shortTitle?: string; draft?: boolean; creativeStatement?: CreativeStatement;
  }, files: { name: string; blob: Blob }[], cover?: Blob) {
    const form = new FormData();
    form.set("details", JSON.stringify({ ...details, confirmed: true }));
    files.forEach(({ name, blob }) => form.append("media", blob, name));
    if (cover) form.set("cover", cover, "cover");
    const response = await apiFetch("/api" + base(id) + "/jobs", { method: "POST", body: form });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.error ?? "提交未获确认，请先刷新发布记录。");
    return data as PublishJob;
  },
};
