import { useEffect, useRef, useState } from "react";
import { useTheme } from "@/context/ThemeContext";
import "./task-flow.css";

const themeTokens = [
  "--background", "--foreground", "--muted", "--muted-foreground", "--card", "--popover",
  "--primary", "--primary-foreground", "--border", "--input", "--ring",
  "--font-sans", "--text-xs", "--text-sm", "--text-base", "--text-lg", "--text-xl", "--spacing", "--radius-md",
  "--opc-work-top", "--opc-sheen", "--opc-panel-surface", "--opc-card-radius", "--opc-selection",
  "--opc-positive", "--opc-positive-bg", "--opc-warning", "--opc-warning-bg", "--opc-negative", "--opc-negative-bg",
  "--opc-scrim", "--opc-overlay-shadow", "--opc-nav-ease", "--opc-nav-fade-time", "--opc-nav-layout-time",
];

export function TaskFlow({ companyId, founder, demo }: { companyId: string; founder: string; demo: boolean }) {
  const { theme } = useTheme();
  const frame = useRef<HTMLIFrameElement>(null);
  const [frameDocument, setFrameDocument] = useState<Document | null>(null);

  useEffect(() => {
    if (!frameDocument) return;
    const root = frameDocument.documentElement;
    root.dataset.founder = founder;
    const sync = requestAnimationFrame(() => {
      const source = frame.current;
      if (!source) return;
      const style = getComputedStyle(source);
      for (const token of themeTokens) root.style.setProperty(token, style.getPropertyValue(token).trim());
      root.classList.toggle("dark", theme === "dark");
      root.style.colorScheme = theme;
    });
    return () => cancelAnimationFrame(sync);
  }, [frameDocument, founder, theme]);

  useEffect(() => {
    const element = frame.current;
    const app = frameDocument?.querySelector(".app");
    if (!element || !frameDocument || !app) return;
    const scrollArea = element.closest(".opc-main");
    let animation = 0;

    function positionOverlay() {
      if (!element || !frameDocument) return;
      const bounds = element.getBoundingClientRect();
      const visible = scrollArea?.getBoundingClientRect();
      const start = Math.max(0, bounds.top, visible?.top ?? 0);
      const end = Math.min(window.innerHeight, bounds.bottom, visible?.bottom ?? window.innerHeight);
      frameDocument.body.style.setProperty("--cadence-visible-top", Math.max(0, start - bounds.top) + "px");
      frameDocument.body.style.setProperty("--cadence-visible-height", Math.max(0, end - start) + "px");
    }
    function schedulePosition() {
      cancelAnimationFrame(animation);
      animation = requestAnimationFrame(positionOverlay);
    }
    const resize = new ResizeObserver(([entry]) => {
      const height = Math.ceil(entry.borderBoxSize[0]?.blockSize ?? app.getBoundingClientRect().height);
      element.style.height = height + "px";
      schedulePosition();
    });
    resize.observe(app);
    scrollArea?.addEventListener("scroll", schedulePosition, { passive: true });
    window.addEventListener("resize", schedulePosition);
    schedulePosition();
    return () => {
      resize.disconnect();
      cancelAnimationFrame(animation);
      scrollArea?.removeEventListener("scroll", schedulePosition);
      window.removeEventListener("resize", schedulePosition);
    };
  }, [frameDocument]);

  const query = new URLSearchParams({ company: companyId, demo: demo ? "1" : "0" });
  return (
    <iframe
      className="opc-taskflow-frame"
      ref={frame}
      title="周期任务与年度目标"
      src={"/opc-taskflow/index.html?" + query}
      onLoad={(event) => setFrameDocument(event.currentTarget.contentDocument)}
    />
  );
}
