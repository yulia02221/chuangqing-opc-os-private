import { agentAvatarUrl } from "@/lib/agent-avatar-url";
import { useState } from "react";
import { characterStateForAgent, resolveAgentAppearance, type AgentAppearance, type AgentAvatarSize, type AgentAvatarView, type CharacterState } from "@paperclipai/shared";
import { cn } from "@/lib/utils";
import { deriveInitials } from "./Identity";
import { useAvatarInitials } from "./ui/avatar-initials";
import { GrokAvatar, type GrokAvatarAnimation } from "./GrokAvatar";

export type AvatarAgent = { id?: string; name?: string; status?: string; appearance?: AgentAppearance | null; avatarUrl?: string | null };
export const avatarSizeClasses: Record<AgentAvatarSize, string> = {
  16: "size-4", 20: "size-5", 24: "size-6", 32: "size-8", 40: "size-10", 48: "size-12",
  64: "size-16", 96: "size-24", 128: "size-32", 256: "size-64", 512: "size-128",
};
export interface AgentAvatarProps {
  agent?: AvatarAgent | null;
  appearance?: AgentAppearance | null;
  size?: AgentAvatarSize;
  name?: string;
  label?: string;
  pose?: CharacterState;
  view?: AgentAvatarView;
  muted?: boolean;
  className?: string;
  animation?: GrokAvatarAnimation | false;
}
export function AgentAvatar({ agent, appearance, size = 24, name, label, pose, className, animation }: AgentAvatarProps) {
  const identity = resolveAgentAppearance(appearance ?? agent?.appearance, agent?.id);
  const state = pose ?? (agent?.status ? characterStateForAgent(agent.status) : "rest");
  const src = identity.customAvatarAssetId ? agentAvatarUrl(identity, size) : null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const initials = useAvatarInitials(deriveInitials(name ?? agent?.name ?? "Agent"));
  return (
    <span data-slot="agent-avatar" className={cn("relative inline-flex shrink-0 items-center justify-center align-middle", avatarSizeClasses[size], className)}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {src ? (failedUrl === src
        ? <span className="text-xs text-muted-foreground">{initials}</span>
        : <img src={src} alt="" width={size} height={size} decoding="async" loading="lazy"
            className="size-full object-contain" onError={() => setFailedUrl(src)} />
      ) : <GrokAvatar identityKey={agent?.id ?? agent?.name ?? name ?? identity.paletteId} pose={state} animation={animation} />}
    </span>
  );
}
