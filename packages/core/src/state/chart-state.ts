import { BarStore } from "../series/bar-store.js";
import { applyTick, upsertBar } from "../updates/merge-rules.js";
import { resample } from "../aggregate/resample.js";
import { intervalMs } from "../types.js";
import type { Bar, Interval, Tick, UpdateResult } from "../types.js";
import { Viewport } from "../viewport/viewport.js";

export interface ChartOptions { symbol: string; baseInterval: Interval; interval: Interval; precision: number; theme: "dark" | "light"; }
export interface IndicatorConfig { type: "sma" | "ema"; period: number; color?: string; }
export interface Annotation { t: number; kind: "marker" | "band"; label?: string; color?: string; }
export type DirtyFlags = Set<"data" | "viewport" | "overlay">;

/** Owns chart data and presentation state so renderers remain stateless and portable. */
export class ChartState {
  public options: ChartOptions = { symbol: "", baseInterval: "1m", interval: "1m", precision: 2, theme: "dark" };
  public readonly store = new BarStore();
  public readonly viewport = new Viewport("1m", { barSpacing: 8, rightOffset: 0, width: 800 }, 800, 400);
  public indicators: IndicatorConfig[] = [];
  public annotations: Annotation[] = [];
  public crosshair: { x: number; y: number } | null = null;
  public readonly dirty: DirtyFlags = new Set(["data", "viewport", "overlay"]);
  private cache = new Map<Interval, Bar[]>();

  public setSeries(options: { symbol: string; baseInterval: Interval; precision: number }): number {
    this.options = { ...this.options, ...options, interval: options.baseInterval };
    this.cache.clear(); this.viewport.setInterval(options.baseInterval); this.store.setSeries([]); this.mark("data", "viewport"); return this.store.generation;
  }
  public setHistory(bars: readonly Bar[]): void { this.store.setHistory(bars); this.cache.clear(); this.refreshRightEdge(); this.mark("data", "viewport"); }
  public prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number } { const result = this.store.prependHistory(bars); this.viewport.shiftForPrepend(result.added); this.cache.clear(); this.mark("data", "viewport"); return result; }
  public applyUpdate(update: Bar | Tick, generation = this.store.generation): UpdateResult {
    const result = "price" in update ? applyTick(this.store, update, this.options.baseInterval, generation) : upsertBar(this.store, update, generation, this.options.baseInterval);
    if (result.kind !== "duplicate" && result.kind !== "obsolete-rejected" && result.kind !== "stale-rejected") { this.cache.clear(); if (this.viewport.followLive) this.refreshRightEdge(); this.mark("data", "viewport"); }
    return result;
  }
  public setTimeframe(interval: Interval): void { const center = this.viewport.time.xToTime(this.viewport.width / 2); const offset = this.viewport.time.state.rightOffset; this.options.interval = interval; this.viewport.setInterval(interval); this.viewport.setRightTime(center + ((this.viewport.width / 2) / this.viewport.time.state.barSpacing - offset) * intervalMs(interval)); this.mark("data", "viewport"); }
  public setIndicators(indicators: IndicatorConfig[]): void { this.indicators = indicators.map((indicator) => ({ ...indicator })); this.mark("overlay"); }
  public setAnnotations(annotations: Annotation[]): void { this.annotations = annotations.map((annotation) => ({ ...annotation })); this.mark("overlay"); }
  public setSize(width: number, height: number): void { this.viewport.resize(width, height); this.mark("viewport"); }
  public setCrosshair(position: { x: number; y: number } | null): void { this.crosshair = position && { ...position }; this.mark("overlay"); }
  public visibleBars(): readonly Bar[] { const range = this.viewport.time.visibleTimeRange(); const bars = this.currentBars(); return bars.filter((bar) => bar.time >= range.from - intervalMs(this.options.interval) && bar.time <= range.to + intervalMs(this.options.interval)); }
  public currentBars(): readonly Bar[] { if (this.options.interval === this.options.baseInterval) return this.store.read(); const cached = this.cache.get(this.options.interval); if (cached) return cached; const value = resample(this.store.read(), this.options.baseInterval, this.options.interval); this.cache.set(this.options.interval, value); return value; }
  public takeDirty(): DirtyFlags { const value = new Set(this.dirty); this.dirty.clear(); return value; }
  public mark(...flags: Array<"data" | "viewport" | "overlay">): void { for (const flag of flags) this.dirty.add(flag); }
  private refreshRightEdge(): void { const last = this.store.read().at(-1); if (last) this.viewport.setRightTime(last.time); }
}
