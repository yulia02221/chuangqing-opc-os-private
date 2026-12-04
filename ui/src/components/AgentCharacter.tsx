import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { resolveAgentAppearance, type CharacterState } from "@paperclipai/shared";
import { cn } from "@/lib/utils";
import { characterSlot, orgChartCharacterSlots } from "@/lib/agent-character-slot";
import { AgentAvatar, avatarSizeClasses, type AgentAvatarProps } from "./AgentAvatar";
export interface AgentCharacterProps extends Omit<AgentAvatarProps, "pose" | "animation"> {
  state?: CharacterState;
  motion?: "auto" | "still";
  trackingRegion?: RefObject<HTMLElement | null>;
  trackingScope?: "region" | "page";
  followCursor?: boolean;
  /** Org leadership cards can animate together within a bounded budget. */
  animationGroup?: "hero" | "org-chart";
}
export function AgentCharacter({ agent, appearance, size = 256, state = "idle", motion = "auto", trackingRegion, trackingScope = "region", followCursor = true, animationGroup = "hero", className, label, name }: AgentCharacterProps) {
  const identity = resolveAgentAppearance(appearance ?? agent?.appearance, agent?.id);
  const root = useRef<HTMLSpanElement>(null);
  const slotId = useRef(Symbol("agent-character"));
  const slots = animationGroup === "org-chart" ? orgChartCharacterSlots : characterSlot;
  const owners = useSyncExternalStore(slots.subscribe, slots.getSnapshot, slots.getSnapshot);
  const ownsSlot = owners.has(slotId.current);
  const [visible, setVisible] = useState(false);
  const [pageVisible, setPageVisible] = useState(true);
  const [reduced, setReduced] = useState(true);
  const canAnimate = !identity.customAvatarAssetId && motion === "auto" && state !== "rest";
  const active = canAnimate && visible && pageVisible && !reduced;
  useEffect(() => {
    if (!canAnimate || typeof matchMedia !== "function" || typeof IntersectionObserver !== "function") return;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(media.matches); change(); media.addEventListener("change", change);
    const observer = new IntersectionObserver(entries => setVisible(entries[0]?.isIntersecting ?? false));
    const updateVisibility = () => setPageVisible(!document.hidden);
    updateVisibility();
    document.addEventListener("visibilitychange", updateVisibility);
    if (root.current) observer.observe(root.current);
    return () => {
      observer.disconnect();
      media.removeEventListener("change", change);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, [canAnimate]);
  useEffect(() => {
    if (active && !ownsSlot) slots.acquire(slotId.current);
    if (!active) slots.release(slotId.current);
  }, [active, owners, ownsSlot, slots]);
  useEffect(() => () => slots.release(slotId.current), [slots]);
  return <span ref={root} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    className={cn("relative inline-block shrink-0", avatarSizeClasses[size], className)}>
    <AgentAvatar agent={agent} appearance={identity} size={size} name={name} pose={state} className="size-full"
      animation={active && ownsSlot ? { followCursor, trackingScope, trackingRegion } : false} />
  </span>;
}
