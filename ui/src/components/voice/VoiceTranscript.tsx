import type { VoiceTranscriptEntry } from "@/lib/voice-transcript";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export interface VoiceTranscriptProps {
  entries: readonly VoiceTranscriptEntry[];
  agentName: string;
  unavailable?: boolean;
}

/** Announcements belong to the session controller, once per final segment. */
export function VoiceTranscript({ entries, agentName, unavailable = false }: VoiceTranscriptProps) {
  if (unavailable) return <p className="text-sm text-muted-foreground">笔录没有，你的任务记录还没有</p>;
  if (!entries.length) return <p className="text-sm text-muted-foreground">你的谈话会在这里出现</p>;
  return (
    <ol aria-label="谈话记录" aria-live="off" className={cn("flex min-w-0 flex-col gap-4", ANALYTICS_MASK_CLASS)}>
      {entries.map((entry) => (
        <li key={entry.id} className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-muted-foreground break-words">
            {entry.source === "user" ? "你个" : entry.source === "application" ? "Paperclip" : agentName}
            {!entry.final && !entry.interrupted && <span> · 说话</span>}
            {entry.interrupted && <span> 中断</span>}
          </span>
          <p className="whitespace-pre-wrap break-words text-sm">{entry.text}</p>
        </li>
      ))}
    </ol>
  );
}
