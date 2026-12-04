import { ArrowUpRight } from "lucide-react";
import type { Connections } from "./api";
import { SourceLink } from "./parts";

export default function CreationCanvas({ config }: { config?: Connections }) {
  const address = config?.infiniteCanvasUrl;
  if (!address) {
    return <section className="opc-embedded-canvas-fallback" aria-label="无限画布">
      <p>{config ? "无限画布服务尚未连接。" : "正在读取无限画布连接…"}</p>
      <SourceLink href="https://github.com/tigerowo/infinite-canvas">查看原项目 <ArrowUpRight size={14} /></SourceLink>
    </section>;
  }
  return <section className="opc-embedded-canvas" aria-label="无限画布">
    <div className="opc-embedded-canvas-actions"><SourceLink href={address}>在新标签页打开无限画布 <ArrowUpRight size={14} /></SourceLink></div>
    <iframe title="无限画布 · tigerowo/infinite-canvas" src={address} allow="clipboard-read; clipboard-write; fullscreen" allowFullScreen />
  </section>;
}
