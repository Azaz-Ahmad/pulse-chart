import { BarStore } from "../series/bar-store.js";
import { applyTick, fillGap as fillGapBars, upsertBar } from "../updates/merge-rules.js";
import { resample } from "../aggregate/resample.js";
import { intervalMs } from "../types.js";
import type { Bar, Interval, Tick, UpdateResult } from "../types.js";
import { Viewport } from "../viewport/viewport.js";
import { interpretRange, rangeStats, findConflicts, analyzeSwings, runQuery, parseAsk, finishAsk, finishRangeAsk, type AskResult, type QueryResult, type QuerySpec, type RangeInsight } from "../analytics/index.js";

export interface ChartOptions { symbol: string; baseInterval: Interval; interval: Interval; precision: number; theme: "dark" | "light"; }
export interface IndicatorConfig { type: "sma" | "ema"; period: number; color?: string; }
export interface Annotation { t: number; kind: "marker" | "band"; label?: string; color?: string; }
export interface CrosshairState { x: number; y: number; time?: number; bar?: Bar; indicators?: Record<string, number | null>; }
export interface FeedStatus { state: "live" | "reconnecting" | "disconnected" | "stale"; source: "twelvedata" | "sim"; symbol?: string | undefined; live?: boolean | undefined; reason?: string | undefined; lastEventTime?: number | undefined; stats?: Record<string, number>; message?: string | undefined; }
export interface DataHealthMarker { time: number; kind: "reconnect" | "backfill" | "gap"; detail?: string; }
export interface QueryMarker { t: number; label?: string | undefined; values: Record<string, number>; }
export type DirtyFlags = Set<"data" | "viewport" | "overlay">;

/** Owns chart data and presentation state so renderers remain stateless and portable. */
export class ChartState {
  public options: ChartOptions = { symbol: "", baseInterval: "1m", interval: "1m", precision: 2, theme: "dark" };
  public readonly store: BarStore;
  public readonly viewport = new Viewport("1m", { barSpacing: 8, rightOffset: 8, width: 800 }, 800, 400);
  public indicators: IndicatorConfig[] = [];
  public annotations: Annotation[] = [];
  public crosshair: CrosshairState | null = null;
  public highlightedTime: number | null = null;
  public lastUpdateTime = 0;
  public disconnected = false;
  public feedStatus: FeedStatus = { state: "disconnected", source: "sim" };
  public dataHealth: DataHealthMarker[] = [];
  public queryMarkers: QueryMarker[] = [];
  public rangeSelection: { from: number; to: number } | null = null;
  public rangeInsight: RangeInsight | null = null;
  public detachedAppended = 0;
  private historyPending = false;
  public readonly dirty: DirtyFlags = new Set(["data", "viewport", "overlay"]);
  private cache = new Map<Interval, Bar[]>();

  public constructor(options: { maxBars?: number } = {}) {
    this.store = new BarStore(options);
  }

  /** Changes the data identity only when symbol or base interval changes, preserving loaded bars during option updates. */
  public setSeries(options: { symbol: string; baseInterval: Interval; precision: number }): number {
    const sameSeries = this.options.symbol === options.symbol && this.options.baseInterval === options.baseInterval;
    if (sameSeries) { this.options.precision = options.precision; this.mark("overlay"); return this.store.generation; }
    this.options = { ...this.options, ...options, interval: options.baseInterval };
    this.cache.clear(); this.historyPending = false; this.detachedAppended = 0; this.clearQuery(); this.highlightedTime = null; this.viewport.setInterval(options.baseInterval); this.viewport.goLive(); this.store.setSeries([]); this.mark("data", "viewport"); return this.store.generation;
  }
  public applyOptions(options: Partial<Pick<ChartOptions, "theme" | "precision" | "interval">>): void { if (options.theme) this.options.theme = options.theme; if (options.precision !== undefined) this.options.precision = options.precision; if (options.interval && options.interval !== this.options.interval) this.setTimeframe(options.interval); this.mark("data", "overlay"); }
  public setHistory(bars: readonly Bar[]): void { const before = this.store.stats(); this.store.setHistory(bars); const after = this.store.stats(); if (bars.length > 0 && after.bars < bars.length / 2) { const reason = after.invalidDropped > before.invalidDropped ? "invalid bar" : after.duplicatesDropped > before.duplicatesDropped ? "duplicate bars" : "bar limit"; this.setFeedStatus({ ...this.feedStatus, state: "stale", message: `history rejected: ${reason}` }); } this.cache.clear(); this.historyPending = false; this.refreshRightEdge(); this.mark("data", "viewport"); }
  public prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number } { const result = this.store.prependHistory(bars); this.viewport.shiftForPrepend(result.added); this.cache.clear(); this.historyPending = false; this.mark("data", "viewport"); return result; }
  public fillGap(bars: readonly Bar[]): number { const added = fillGapBars(this.store, bars, this.options.baseInterval); this.cache.clear(); if (this.viewport.followLive) { this.viewport.goLive(); this.refreshRightEdge(); } this.mark("data", "viewport"); return added; }
  public applyUpdate(update: Bar | Tick, generation = this.store.generation): UpdateResult {
    const result = "price" in update ? applyTick(this.store, update, this.options.baseInterval, generation) : upsertBar(this.store, update, generation, this.options.baseInterval);
    if (result.kind !== "duplicate" && result.kind !== "obsolete-rejected" && result.kind !== "stale-rejected") { this.cache.clear(); if (this.viewport.followLive) this.refreshRightEdge(); else if (result.kind === "appended") this.detachedAppended += 1; this.mark("data", "viewport"); }
    return result;
  }
  public setTimeframe(interval: Interval): void { const followingLive = this.viewport.followLive; const center = this.viewport.time.xToTime(this.viewport.width / 2); const offset = this.viewport.time.state.rightOffset; this.clearQuery(); this.options.interval = interval; this.viewport.setInterval(interval); if (followingLive) { this.viewport.goLive(); this.refreshRightEdge(); } else this.viewport.setRightTime(center + ((this.viewport.width / 2) / this.viewport.time.state.barSpacing - offset) * intervalMs(interval)); this.mark("data", "viewport"); }
  public setIndicators(indicators: IndicatorConfig[]): void { this.indicators = indicators.map((indicator) => ({ ...indicator })); this.mark("overlay"); }
  public setAnnotations(annotations: Annotation[]): void { this.annotations = annotations.map((annotation) => ({ ...annotation })); this.mark("overlay"); }
  public setSize(width: number, height: number): void { this.viewport.resize(width, height); if (this.viewport.followLive) this.refreshRightEdge(); this.mark("viewport"); }
  public setCrosshair(position: CrosshairState | null): void { this.crosshair = position && { ...position }; this.mark("overlay"); }
  public setHighlightedTime(time: number | null): void { this.highlightedTime = time; this.mark("overlay"); }
  public setLastUpdateTime(time: number, connected = true): void { this.lastUpdateTime = time; this.disconnected = !connected; this.mark("overlay"); }
  public setFeedStatus(status: FeedStatus): void { this.feedStatus = { ...status }; this.lastUpdateTime = status.lastEventTime ?? this.lastUpdateTime; this.disconnected = status.state === "disconnected" || status.state === "stale"; this.mark("overlay"); }
  public addDataHealth(marker: DataHealthMarker): void { this.dataHealth.push({ ...marker }); if (this.dataHealth.length > 100) this.dataHealth.shift(); this.mark("overlay"); }
  public query(spec: QuerySpec, range?: { from: number; to: number }): QueryResult { return runQuery(this.currentBars(), this.indicators, spec, range); }
  public ask(text: string): AskResult { this.clearQuery(); const parsed = parseAsk(text); if (parsed.kind === "range") { const range = this.viewport.time.visibleTimeRange(); const insight = this.inspectRange(range); const bars = this.currentBars().slice(0, -1).filter((bar) => bar.time >= range.from && bar.time <= range.to); const first = bars[0]?.time ?? range.from; const last = bars.at(-1)?.time ?? range.to; const result = finishRangeAsk(insight, first, last); this.setQueryMarkers(result.evidence.map((time) => ({ t: time, values: {} }))); return result; } if (parsed.kind !== "answer") return parsed; const range = parsed.allHistory ? undefined : this.viewport.time.visibleTimeRange(); const result = runQuery(this.currentBars(), this.indicators, parsed.spec, range); this.setQueryMarkers([...result.matches.map((match) => ({ t: match.t, values: match.values })), ...(result.hint?.time === undefined ? [] : [{ t: result.hint.time, values: {} }])]); return finishAsk(parsed, result); }
  public setQueryMarkers(markers: QueryMarker[]): void { this.queryMarkers = markers.map((marker) => ({ ...marker, values: { ...marker.values } })); this.mark("overlay"); }
  public clearQuery(): void { this.queryMarkers = []; this.highlightedTime = null; this.mark("overlay"); }
  public inspectRange(range: { from: number; to: number }): RangeInsight { const bars = this.store.read(); const stats = rangeStats(bars, range.from, range.to, bars.filter((bar) => bar.time < range.from)); const insight = interpretRange(stats, analyzeSwings(bars.filter((bar) => bar.time >= range.from && bar.time <= range.to)), findConflicts(bars)); this.rangeSelection = { ...range }; this.rangeInsight = insight; this.mark("overlay"); return insight; }
  public clearRange(): void { this.rangeSelection = null; this.rangeInsight = null; this.mark("overlay"); }
  public focusTime(time: number): void { this.viewport.setRightTime(time); this.mark("viewport"); }
  public goLive(): void { this.viewport.goLive(); this.refreshRightEdge(); this.detachedAppended = 0; this.mark("viewport", "overlay"); }
  public historyRequest(count = 200): { before: number; count: number } | null { const oldest = this.store.read()[0]; const range = this.viewport.time.visibleTimeRange(); if (!oldest || this.historyPending || range.from > oldest.time + 50 * intervalMs(this.options.interval)) return null; this.historyPending = true; return { before: oldest.time, count }; }
  public clearHistoryRequest(): void { this.historyPending = false; }
  public visibleBars(): readonly Bar[] {
    const range = this.viewport.time.visibleTimeRange();
    const padding = intervalMs(this.options.interval);
    if (this.options.interval === this.options.baseInterval) return this.store.readRange(range.from - padding, range.to + padding);
    const bars = this.currentBars();
    const from = lowerBound(bars, range.from - padding);
    const to = upperBound(bars, range.to + padding);
    return bars.slice(from, to);
  }
  public currentBars(): readonly Bar[] { if (this.options.interval === this.options.baseInterval) return this.store.read(); const cached = this.cache.get(this.options.interval); if (cached) return cached; const value = resample(this.store.read(), this.options.baseInterval, this.options.interval); this.cache.set(this.options.interval, value); return value; }
  public latestBar(): Bar | undefined { return this.options.interval === this.options.baseInterval ? this.store.latest() : this.currentBars().at(-1); }
  public takeDirty(): DirtyFlags { const value = new Set(this.dirty); this.dirty.clear(); return value; }
  public mark(...flags: Array<"data" | "viewport" | "overlay">): void { for (const flag of flags) this.dirty.add(flag); }
  private refreshRightEdge(): void { const last = this.store.read().at(-1); if (last) this.viewport.setRightTime(last.time); }
}

function lowerBound(bars: readonly Bar[], time: number): number { let low = 0; let high = bars.length; while (low < high) { const middle = (low + high) >>> 1; if (bars[middle]!.time < time) low = middle + 1; else high = middle; } return low; }
function upperBound(bars: readonly Bar[], time: number): number { let low = 0; let high = bars.length; while (low < high) { const middle = (low + high) >>> 1; if (bars[middle]!.time <= time) low = middle + 1; else high = middle; } return low; }
