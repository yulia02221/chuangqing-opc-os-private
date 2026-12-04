import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, RefreshCw } from "lucide-react";
import { api } from "@/api/client";
import type { ReactNode } from "react";
import { localizeRadar } from "./localize";

const minute = 60_000;
const clock = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false,
});
export const dateTime = (value: string) => clock.format(new Date(value));

export function useRadar<T>(path: string, minutes = 10) {
  return useQuery({
    queryKey: ["opc-radar", path], queryFn: async () => localizeRadar(path, await api.get<T>("/opc/radar/" + path)),
    staleTime: minutes * minute, refetchInterval: minutes * minute,
    retry: false,
  });
}

export function SourceLink({ url, children, className = "radar-link" }: { url: string; children: ReactNode; className?: string }) {
  return <a href={url} target="_blank" rel="noopener noreferrer" className={className}>{children}<ArrowUpRight size={14} aria-hidden="true" /></a>;
}

export function Refresh({ loading, onClick }: { loading: boolean; onClick: () => void }) {
  return <button type="button" className="radar-button" disabled={loading} onClick={onClick}>
    <RefreshCw size={15} aria-hidden="true" />{loading ? "检查中…" : "检查更新"}
  </button>;
}

export function Status({ updatedAt, delayed }: { updatedAt?: string | null; delayed?: boolean }) {
  return <span className="radar-status" role="status">
    {updatedAt && <time dateTime={updatedAt}>{dateTime(updatedAt)} 更新</time>}
    {delayed && <span className="radar-delayed">来源访问延迟</span>}
  </span>;
}

export function Placeholder({ loading, error, empty }: { loading: boolean; error: boolean; empty: string }) {
  return <p className="radar-placeholder" role="status">
    {loading ? "正在读取来源…" : error ? "暂时无法读取来源，请稍后检查更新。" : empty}
  </p>;
}

