import type { Annotation, AskResult, Bar, DataHealthMarker, FeedStatus, IndicatorConfig, Interval, QueryResult, QuerySpec, RangeInsight, Tick, UpdateResult } from "@pulse/core";

export type ChartEvent = "update" | "viewport" | "crosshair" | "stats" | "gap" | "needHistory" | "rangeInsight";
export interface ChartCreationOptions { symbol?: string; baseInterval?: Interval; interval?: Interval; precision?: number; theme?: "dark" | "light"; }
export interface ChartSnapshot { version: number; symbol: string; interval: Interval; bars: readonly Bar[]; }
export interface ChartApi {
  applyOptions(options: Partial<Pick<ChartCreationOptions, "theme" | "precision" | "interval">>): void;
  setFeedStatus(status: FeedStatus): void;
  markDataHealth(marker: DataHealthMarker): void;
  setSeries(options: { symbol: string; baseInterval: Interval; precision: number }): number;
  setHistory(bars: readonly Bar[]): void;
  prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number };
  fillGap(bars: readonly Bar[]): number;
  pushUpdate(update: (Bar | Tick) & { generation?: number }): UpdateResult;
  setTimeframe(interval: Interval): void;
  setIndicators(indicators: IndicatorConfig[]): void;
  setAnnotations(annotations: Annotation[]): void;
  getVisibleRange(): { from: number; to: number };
  getSnapshot(): Readonly<ChartSnapshot>;
  subscribe(event: ChartEvent, callback: (value: unknown) => void): () => void;
  resize(width?: number, height?: number): void;
  goLive(): void;
  setConnectionStatus(connected: boolean): void;
  destroy(): void;
  resourceCount(): number;
  query(spec: QuerySpec, options?: { range?: "visible" | { from: number; to: number }; highlight?: boolean; label?: string }): QueryResult;
  ask(text: string): AskResult;
  clearQuery(): void;
  inspectRange(range: { from: number; to: number }): RangeInsight;
  clearRange(): void;
  focusTime(time: number): void;
  highlight(time: number | null): void;
}
