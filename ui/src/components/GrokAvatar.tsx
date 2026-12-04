import { useEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import type { CharacterState } from "@paperclipai/shared";
import type { GrokCharacter, GrokColor, GrokShape, GrokState } from "./grok-avatar/engine.js";
import presetFrames from "./grok-avatar/presets.json";
import "./grok-avatar/avatar.css";

export interface GrokAvatarAnimation {
  followCursor: boolean;
  trackingScope: "region" | "page";
  trackingRegion?: RefObject<HTMLElement | null>;
}

const grokStates: Record<CharacterState, GrokState> = {
  rest: "idle",
  idle: "idle",
  listening: "listening",
  thinking: "thinking",
  working: "working",
  success: "happy",
  confused: "confused",
  sleepy: "sleeping",
  loading: "loading",
};

type AvatarPreset = {
  shape: GrokShape;
  color: GrokColor;
  signature: GrokState;
  ink: string;
  scale: number;
  body: string;
  eyes: string[];
};

const presets = presetFrames as AvatarPreset[];

function presetFor(identityKey: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < identityKey.length; index++) {
    hash = Math.imul(hash ^ identityKey.charCodeAt(index), 0x01000193);
  }
  return presets[(hash >>> 0) % presets.length]!;
}

export function GrokAvatar({ identityKey, pose, animation }: {
  identityKey: string;
  pose: CharacterState;
  animation?: GrokAvatarAnimation | false;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const stage = useRef<SVGSVGElement>(null);
  const player = useRef<GrokCharacter | null>(null);
  const preset = presetFor(identityKey);
  const useSignature = pose === "idle" || pose === "rest" || (pose === "working" && animation === undefined);
  const state = useSignature ? preset.signature : grokStates[pose];
  const latestState = useRef(state);
  const [hovered, setHovered] = useState(false);
  const [ready, setReady] = useState(false);
  const active = Boolean(animation) || (animation === undefined && hovered);
  const followPointer = animation === false ? false : animation?.followCursor ?? true;
  const trackingScope = animation === false ? "region" : animation?.trackingScope ?? "region";
  const trackingRegion = animation === false ? undefined : animation?.trackingRegion;

  useEffect(() => {
    latestState.current = state;
    player.current?.setState(state);
  }, [state]);

  useEffect(() => {
    if (!hovered) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const pauseHover = () => { if (document.hidden || preference.matches) setHovered(false); };
    document.addEventListener("visibilitychange", pauseHover);
    preference.addEventListener("change", pauseHover);
    return () => {
      preference.removeEventListener("change", pauseHover);
      document.removeEventListener("visibilitychange", pauseHover);
    };
  }, [hovered]);

  useEffect(() => {
    const svg = stage.current;
    if (!active || !svg) return;
    let cancelled = false;
    void import("./grok-avatar/engine.js").then(({ GrokCharacter }) => {
      if (cancelled) return;
      const state = latestState.current;
      player.current = new GrokCharacter(svg, {
        shape: preset.shape,
        color: preset.color,
        scheme: "light",
        mode: "hold",
        state,
        loginWrap: true,
        followPointer,
        pointerTarget: trackingScope === "page" ? undefined : trackingRegion?.current ?? root.current ?? undefined,
        eyeColor: "var(--grok-avatar-eye)",
      });
      setReady(true);
    }).catch(() => { if (!cancelled) setReady(false); });

    return () => {
      cancelled = true;
      player.current?.destroy();
      player.current = null;
      svg.replaceChildren();
      setReady(false);
    };
  }, [active, followPointer, trackingScope, trackingRegion, preset]);

  return (
    <span ref={root} className="grok-avatar" data-grok-avatar="" data-grok-shape={preset.shape} data-grok-color={preset.color}
      data-grok-signature={preset.signature} data-grok-live={active && ready ? "" : undefined}
      style={{ "--grok-avatar-ink": preset.ink, "--grok-avatar-scale": preset.scale } as CSSProperties}
      onPointerEnter={animation === undefined ? (event) => {
        if (event.pointerType !== "touch" && !matchMedia("(prefers-reduced-motion: reduce)").matches) setHovered(true);
      } : undefined}
      onPointerLeave={animation === undefined ? () => setHovered(false) : undefined}>
      <svg className="grok-avatar-still" viewBox="-15 -15 259 259" aria-hidden="true">
        <path d={preset.body} fill="var(--grok-avatar-ink)" />
        <path d={preset.eyes[0]} fill="var(--grok-avatar-eye)" />
        <path d={preset.eyes[1]} fill="var(--grok-avatar-eye)" />
      </svg>
      {active && <svg className="grok-avatar-stage" ref={stage} aria-hidden="true" />}
    </span>
  );
}
