import type { Annotation, Bar, IndicatorConfig, Interval, Tick, UpdateResult } from "@pulse/core";

export type ChartEvent = "update" | "viewport" | "crosshair" | "stats" | "gap" | "needHistory";
export interface ChartCreationOptions { symbol?: string; baseInterval?: Interval; interval?: Interval; precision?: number; theme?: "dark" | "light"; }
export interface ChartSnapshot { version: number; symbol: string; interval: Interval; bars: readonly Bar[]; }
export interface ChartApi {
  setSeries(options: { symbol: string; baseInterval: Interval; precision: number }): number;
  setHistory(bars: readonly Bar[]): void;
  prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number };
  pushUpdate(update: (Bar | Tick) & { generation?: number }): UpdateResult;
  setTimeframe(interval: Interval): void;
  setIndicators(indicators: IndicatorConfig[]): void;
  setAnnotations(annotations: Annotation[]): void;
  getVisibleRange(): { from: number; to: number };
  getSnapshot(): Readonly<ChartSnapshot>;
  subscribe(event: ChartEvent, callback: (value: unknown) => void): () => void;
  resize(width?: number, height?: number): void;
  goLive(): void;
  destroy(): void;
  resourceCount(): number;
}
