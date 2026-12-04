import { useEffect, useRef } from "react";
import { useResolvedTheme } from "@/context/ThemeContext";

const maxCanvasPixels = 2_000_000;
const frameInterval = 1000 / 60;
const wrap = (value: number) => value - Math.floor(value);

export function WorkbenchAtmosphere() {
  const layer = useRef<HTMLCanvasElement>(null);
  const theme = useResolvedTheme();

  useEffect(() => {
    const element = layer.current;
    const drawing = element?.getContext("2d");
    if (!element || !drawing) return;
    const canvas = element;
    const context = drawing;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const dark = theme === "dark";
    const particles = Array.from({ length: 80 }, (_, index) => {
      const depth = Math.random();
      return {
        x: (index % 8 + Math.random()) / 8,
        y: (Math.floor(index / 8) + Math.random()) / 10,
        radius: .48 + depth ** 2 * 1.16,
        drift: (Math.random() - .5) * 6,
        rise: dark ? 13 + depth * 28 : 10 + depth * 17,
        phase: Math.random() * Math.PI * 2,
        brightness: (dark ? .34 : .2) + depth * .42,
      };
    });
    const color = getComputedStyle(canvas).getPropertyValue("--opc-particle").trim();

    let width = 0;
    let height = 0;
    let request = 0;
    let previous = 0;
    let nextPaint = 0;
    let elapsed = 0;

    function paint() {
      context.clearRect(0, 0, width, height);
      const count = Math.min(particles.length, Math.ceil(width * height / 13_500));
      for (let index = 0; index < count; index++) {
        const particle = particles[Math.floor(index * particles.length / count)]!;
        const wobble = Math.sin(elapsed * .38 + particle.phase);
        const x = wrap(particle.x + (elapsed * particle.drift + wobble * 6) / width) * width;
        const y = wrap(particle.y - elapsed * particle.rise / height) * height;
        const edge = Math.min(1, y / 72, (height - y) / 72, x / 32, (width - x) / 32);
        context.globalAlpha = edge * particle.brightness * (.84 + wobble * .16);
        context.beginPath();
        context.arc(x, y, particle.radius, 0, Math.PI * 2);
        context.fill();
      }
      context.globalAlpha = 1;
    }

    function tick(now: number) {
      if (previous) elapsed += Math.min(now - previous, 48) / 1000;
      previous = now;
      if (now + 1 >= nextPaint) {
        nextPaint = nextPaint ? Math.max(nextPaint + frameInterval, now + frameInterval / 2) : now + frameInterval;
        paint();
      }
      request = window.requestAnimationFrame(tick);
    }

    function syncMotion() {
      window.cancelAnimationFrame(request);
      previous = 0;
      nextPaint = 0;
      if (!document.hidden && !reduced.matches && width > 0 && height > 0) {
        request = window.requestAnimationFrame(tick);
      }
    }

    function resize() {
      const bounds = canvas.getBoundingClientRect();
      width = bounds.width;
      height = bounds.height;
      const density = Math.min(window.devicePixelRatio || 1, 1.5, Math.sqrt(maxCanvasPixels / (width * height)));
      canvas.width = Math.round(width * density);
      canvas.height = Math.round(height * density);
      context.setTransform(density, 0, 0, density, 0, 0);
      context.fillStyle = color || "white";
      paint();
      syncMotion();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    document.addEventListener("visibilitychange", syncMotion);
    reduced.addEventListener("change", syncMotion);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", syncMotion);
      reduced.removeEventListener("change", syncMotion);
      window.cancelAnimationFrame(request);
    };
  }, [theme]);

  return (
    <div className="opc-atmosphere" data-theme={theme} aria-hidden="true">
      <div className="opc-atmosphere-light-wrap">
        <span className="opc-atmosphere-light" />
      </div>
      <canvas ref={layer} />
    </div>
  );
}
