import { useEffect, useRef } from "react";
import { useTheme } from "@/context/ThemeContext";
import "./business-ledger.css";

const pages = ["customers", "orders", "finance"] as const;
const captions = ["客户管理", "订单管理", "财务收支"];
const palette = {
  background: "--background",
  foreground: "--foreground",
  muted: "--muted-foreground",
  card: "--card",
  border: "--border",
  input: "--input",
  surface: "--opc-panel-surface",
  accent: "--accent",
  selection: "--opc-selection",
  sheen: "--opc-sheen",
  primary: "--primary",
  "primary-ink": "--primary-foreground",
  link: "--opc-link",
  success: "--opc-positive",
  "success-bg": "--opc-positive-bg",
  danger: "--opc-negative",
  "danger-bg": "--opc-negative-bg",
  warning: "--opc-warning",
  "warning-bg": "--opc-warning-bg",
  focus: "--ring",
  scrim: "--opc-scrim",
  shadow: "--opc-overlay-shadow",
  "card-radius": "--opc-card-radius",
  "control-radius": "--radius-md",
  font: "--font-sans",
};

export function BusinessLedger({ companyId, tab, projects, projectId, customerId, onSaved }: {
  companyId: string; tab: number; projects?: { id: string; name: string }[]; projectId?: string; customerId?: string | null; onSaved: () => void;
}) {
  const { theme } = useTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const initialTheme = useRef(theme);
  const page = pages[tab] ?? pages[0];

  function syncWorkspace() {
    const target = frame.current?.contentWindow;
    if (!target) return;
    const style = getComputedStyle(document.documentElement);
    target.postMessage({
      type: "opc-business:context",
      companyId,
      page,
      theme,
      palette: Object.fromEntries(Object.entries(palette).map(([name, token]) => [
        "--workspace-" + name, style.getPropertyValue(token).trim(),
      ])),
      projects: projects?.map(({ id, name }) => ({ id, name })),
      projectId,
      customerId,
    }, window.location.origin);
  }

  useEffect(() => {
    const animation = requestAnimationFrame(syncWorkspace);
    return () => cancelAnimationFrame(animation);
  }, [companyId, page, theme, projects, projectId, customerId]);

  useEffect(() => {
    function saved(event: MessageEvent) {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow &&
          event.data?.type === "opc-business:saved" && event.data.companyId === companyId) onSaved();
    }
    window.addEventListener("message", saved);
    return () => window.removeEventListener("message", saved);
  }, [companyId, onSaved]);

  return (
    <iframe
      ref={frame}
      title={captions[tab] ?? captions[0]}
      className="opc-business-ledger"
      src={`/opc-business/index.html?company=${encodeURIComponent(companyId)}&theme=${initialTheme.current}`}
      onLoad={syncWorkspace}
    />
  );
}
