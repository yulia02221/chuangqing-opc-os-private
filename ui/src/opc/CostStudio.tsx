import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Project } from "@paperclipai/shared";
import { costsApi } from "@/api/costs";
import { useTheme } from "@/context/ThemeContext";
import { queryKeys } from "@/lib/queryKeys";
import type { Business } from "./model";
import "./business-ledger.css";

const tokens = [
  "--background", "--foreground", "--muted-foreground", "--card", "--popover",
  "--border", "--accent", "--primary", "--primary-foreground", "--ring",
  "--font-sans", "--font-mono", "--radius-md", "--chart-1", "--chart-2", "--chart-3",
  "--chart-4", "--chart-5", "--opc-panel-top", "--opc-panel-bottom", "--opc-sheen",
  "--opc-panel-shadow", "--opc-card-radius", "--opc-selection", "--opc-positive",
  "--opc-warning", "--opc-warning-bg", "--opc-negative", "--opc-negative-bg",
  "--opc-scrim", "--opc-overlay-shadow",
];

type Props = {
  companyId: string;
  data?: Business;
  projects?: Project[];
  cashStatus: string;
  reload: () => Promise<unknown>;
};

export function CostStudio({ companyId, data, projects, cashStatus, reload }: Props) {
  const { theme } = useTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const initialTheme = useRef(theme);
  const key = queryKeys.costs(companyId);
  const summary = useQuery({ queryKey: [...key, "summary"], queryFn: () => costsApi.summary(companyId) });
  const usageProjects = useQuery({ queryKey: [...key, "by-project"], queryFn: () => costsApi.byProject(companyId) });
  const providers = useQuery({ queryKey: [...key, "by-provider"], queryFn: () => costsApi.byProvider(companyId) });
  const finance = useQuery({ queryKey: [...key, "finance-summary"], queryFn: () => costsApi.financeSummary(companyId) });
  const refreshing = summary.isFetching || usageProjects.isFetching || providers.isFetching || finance.isFetching;
  const usageError = [summary, usageProjects, providers].some((query) => query.isError || query.fetchStatus === "paused");
  const financeError = finance.isError || finance.fetchStatus === "paused";

  function syncWorkspace() {
    const root = document.documentElement;
    const style = getComputedStyle(root);
    frame.current?.contentWindow?.postMessage({
      type: "opc-cost:context",
      companyId,
      theme: root.classList.contains("dark") ? "dark" : "light",
      palette: Object.fromEntries(tokens.map((token) => [token, style.getPropertyValue(token).trim()])),
      snapshot: {
        cash: data?.entries.filter((row) => row.type === "expense"),
        cashStatus,
        projects: projects?.map(({ id, name, status, urlKey }) => ({ id, name, status, urlKey })),
        summary: summary.data,
        usageProjects: usageProjects.data,
        providers: providers.data,
        finance: finance.data?.currencies,
        usageError, financeError, refreshing,
      },
    }, window.location.origin);
  }

  useEffect(() => {
    let animation = 0;
    function scheduleSync() {
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(syncWorkspace);
    }
    const observer = new MutationObserver(scheduleSync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-opc-theme"] });
    scheduleSync();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(animation);
    };
  }, [companyId, theme, data, projects, cashStatus, summary.data, usageProjects.data, providers.data, finance.data, usageError, financeError, refreshing]);

  useEffect(() => {
    function refresh(event: MessageEvent) {
      if (event.origin !== window.location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type !== "opc-cost:refresh" || event.data.companyId !== companyId) return;
      void reload();
      void summary.refetch();
      void usageProjects.refetch();
      void providers.refetch();
      void finance.refetch();
    }
    window.addEventListener("message", refresh);
    return () => window.removeEventListener("message", refresh);
  }, [companyId, reload, summary.refetch, usageProjects.refetch, providers.refetch, finance.refetch]);

  return (
    <iframe
      title="成本分析工作区"
      ref={frame}
      className="opc-business-ledger"
      src={`/opc-cost-studio/index.html?company=${encodeURIComponent(companyId)}&theme=${initialTheme.current}`}
      onLoad={syncWorkspace}
    />
  );
}

