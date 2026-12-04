import { AiRadar } from "./AiRadar";
import { GithubRadar } from "./GithubRadar";
import { WorldRadar } from "./WorldRadar";
import "./radar.css";

export function RadarWorkspace({ tab }: { tab: number }) {
  if (tab === 1) return <AiRadar />;
  if (tab === 2) return <GithubRadar />;
  return <WorldRadar />;
}

