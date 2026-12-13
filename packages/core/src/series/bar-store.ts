import type { Bar } from "../types.js";

export interface StoreStats {
  bars: number;
  duplicatesDropped: number;
  lateFixes: number;
  staleRejected: number;
  obsoleteRejected: number;
  invalidDropped: number;
  gaps: Array<{ from: number; to: number; count: number }>;
}

export function isValidBar(bar: Bar): boolean {
  return [bar.time, bar.open, bar.high, bar.low, bar.close].every(Number.isFinite) &&
    bar.high >= Math.max(bar.open, bar.close) && bar.low <= Math.min(bar.open, bar.close) &&
    (bar.volume === undefined || Number.isFinite(bar.volume));
}

export class BarStore {
  private bars: Bar[] = [];
  private _version = 0;
  private _generation = 0;
  private readonly staleHorizon: number;
  private readonly maxBars: number;
  private counters = { duplicatesDropped: 0, lateFixes: 0, staleRejected: 0, obsoleteRejected: 0, invalidDropped: 0 };
  private missingGaps: StoreStats["gaps"] = [];

  public constructor(options: { maxBars?: number; staleHorizon?: number } = {}) {
    this.maxBars = options.maxBars ?? 50_000;
    this.staleHorizon = options.staleHorizon ?? 1000;
  }

  public get version(): number { return this._version; }
  public get generation(): number { return this._generation; }
  /** Returns the latest bar without copying or scanning the stored series. */
  public latest(): Bar | undefined { const bar = this.bars.at(-1); return bar ? { ...bar } : undefined; }
  public read(): readonly Bar[] { return this.bars.slice(); }
  /** Returns only the requested range so renderers do not scan the whole series. */
  public readRange(from: number, to: number): readonly Bar[] {
    let start = 0;
    let end = this.bars.length;
    while (start < end) {
      const middle = (start + end) >>> 1;
      if (this.bars[middle]!.time < from) start = middle + 1;
      else end = middle;
    }
    const first = start;
    start = first;
    end = this.bars.length;
    while (start < end) {
      const middle = (start + end) >>> 1;
      if (this.bars[middle]!.time <= to) start = middle + 1;
      else end = middle;
    }
    return this.bars.slice(first, start);
  }

  /** Replaces the series so consumers can switch symbols without accepting old in-flight updates. */
  public setSeries(bars: readonly Bar[]): number {
    this._generation += 1;
    this.setHistory(bars);
    return this._generation;
  }

  /** Loads sorted, valid history and increments version once for the replacement. */
  public setHistory(bars: readonly Bar[]): void {
    const byTime = new Map<number, Bar>();
    for (const bar of bars) {
      if (!isValidBar(bar)) { this.counters.invalidDropped += 1; continue; }
      if (byTime.has(bar.time)) this.counters.duplicatesDropped += 1;
      byTime.set(bar.time, { ...bar });
    }
    this.bars = [...byTime.values()].sort((a, b) => a.time - b.time).slice(-this.maxBars);
    this._version += 1;
  }

  /** Merges older history and reports its new oldest time for viewport compensation. */
  public prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number } {
    const before = this.bars.length;
    this.setHistory([...bars, ...this.bars]);
    const oldestTime = this.bars[0]?.time;
    return oldestTime === undefined
      ? { added: this.bars.length - Math.min(before, this.maxBars) }
      : { added: this.bars.length - Math.min(before, this.maxBars), oldestTime };
  }

  public replaceAt(index: number, bar: Bar): void {
    if (!isValidBar(bar) || index < 0 || index >= this.bars.length) return;
    this.bars[index] = { ...bar };
    this._version += 1;
  }

  public addGap(gap: { from: number; to: number; count: number }): void { this.missingGaps.push(gap); }
  public stats(): StoreStats {
    return { bars: this.bars.length, ...this.counters, gaps: this.missingGaps.slice() };
  }
  public clearGaps(): void { this.missingGaps = []; }
  public recordDuplicate(): void { this.counters.duplicatesDropped += 1; }
  public recordLateFix(): void { this.counters.lateFixes += 1; }
  public recordStale(): void { this.counters.staleRejected += 1; }
  public recordObsolete(): void { this.counters.obsoleteRejected += 1; }
  public recordInvalid(): void { this.counters.invalidDropped += 1; }
  public isOlderThanStaleHorizon(time: number): boolean { return this.bars.length > 0 && time < this.bars[0]!.time - this.staleHorizon; }
}
