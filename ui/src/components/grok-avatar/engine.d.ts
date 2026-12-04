export type GrokState = "idle" | "listening" | "thinking" | "working" | "happy" | "confused" | "sleeping" | "loading"
  | "searching" | "shy" | "playful" | "excited" | "bored" | "suspicious" | "proud";
export type GrokShape = "leaf" | "pebble" | "cloud" | "bean" | "wedge" | "shield" | "hex" | "squircle" | "crystal" | "blob" | "dome";
export type GrokColor = "cyan" | "brown" | "magenta" | "orange" | "red" | "gray" | "blue" | "green" | "violet" | "black" | "yellow";

export class GrokCharacter {
  constructor(svg: SVGSVGElement, options: {
    shape: GrokShape;
    color: GrokColor;
    scheme: "light";
    mode: "onboarding" | "hold";
    state: GrokState;
    loginWrap: true;
    followPointer: boolean;
    pointerTarget?: HTMLElement;
    eyeColor?: string;
  });
  setMode(mode: "onboarding" | "hold"): void;
  setState(state: GrokState, options?: { resetEyes?: boolean }): void;
  destroy(): void;
}
