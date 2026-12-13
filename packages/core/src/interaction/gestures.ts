export type GestureKind = "pan-start" | "pan-move" | "pan-end" | "pinch" | "wheel" | "hover" | "leave" | "long-press" | "key" | "double-tap";

export interface Gesture {
  kind: GestureKind;
  x: number;
  y: number;
  dx?: number;
  dy?: number;
  scale?: number;
  key?: string;
  time: number;
}
