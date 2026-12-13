import { alignTime, intervalMs } from "../types.js";
import type { Bar, Interval, Tick, UpdateResult } from "../types.js";
import { BarStore, isValidBar } from "../series/bar-store.js";

function search(bars: readonly Bar[], time: number): number {
  let low = 0; let high = bars.length;
  while (low < high) { const mid = (low + high) >>> 1; if (bars[mid]!.time < time) low = mid + 1; else high = mid; }
  return low;
}

/** Applies an explicit bar update policy so late data cannot silently corrupt a series. */
export function upsertBar(store: BarStore, bar: Bar, generation = store.generation, interval?: Interval): UpdateResult {
  if (generation !== store.generation) { store.recordObsolete(); return { kind: "obsolete-rejected", index: -1 }; }
  if (!isValidBar(bar)) { store.recordInvalid(); return { kind: "stale-rejected", index: -1 }; }
  const bars = store.read(); const index = search(bars, bar.time);
  if (index < bars.length && bars[index]!.time === bar.time) {
    if (JSON.stringify(bars[index]) === JSON.stringify(bar)) { store.recordDuplicate(); return { kind: "duplicate", index, bar: bars[index]! }; }
    if (index < bars.length - 1) store.recordLateFix();
    store.replaceAt(index, bar); return { kind: index === bars.length - 1 ? "updated" : "inserted", index, bar };
  }
  if (store.isOlderThanStaleHorizon(bar.time)) { store.recordStale(); return { kind: "stale-rejected", index: -1 }; }
  const next = [...bars, bar].sort((a, b) => a.time - b.time);
  store.setHistory(next);
  if (interval && index > 0 && bar.time > bars[bars.length - 1]!.time + intervalMs(interval)) {
    const last = bars[bars.length - 1]!.time; const count = Math.floor((bar.time - last) / intervalMs(interval)) - 1;
    if (count > 0) store.addGap({ from: last + intervalMs(interval), to: bar.time - intervalMs(interval), count });
  }
  return { kind: bar.time > (bars.at(-1)?.time ?? -Infinity) ? "appended" : "inserted", index: search(store.read(), bar.time), bar };
}

/** Folds a tick into its aligned bucket while retaining open/high/low/close semantics. */
export function applyTick(store: BarStore, tick: Tick, interval: Interval, generation = store.generation): UpdateResult {
  const seen = seenTicks.get(store) ?? new Set<string>();
  const key = tick.seq === undefined ? `${tick.time}:${tick.price}:${tick.volume ?? ""}` : `seq:${tick.seq}`;
  if (seen.has(key)) { store.recordDuplicate(); const index = store.read().findIndex((bar) => bar.time === alignTime(tick.time, interval)); return { kind: "duplicate", index }; }
  seen.add(key); seenTicks.set(store, seen);
  const time = alignTime(tick.time, interval); const existing = store.read().find((bar) => bar.time === time);
  if (existing) {
    const next: Bar = { ...existing, high: Math.max(existing.high, tick.price), low: Math.min(existing.low, tick.price), close: tick.price };
    if (tick.volume !== undefined) next.volume = (existing.volume ?? 0) + tick.volume;
    return upsertBar(store, next, generation, interval);
  }
  return upsertBar(store, { time, open: tick.price, high: tick.price, low: tick.price, close: tick.price, ...(tick.volume === undefined ? {} : { volume: tick.volume }) }, generation, interval);
}

const seenTicks = new WeakMap<BarStore, Set<string>>();

export function gaps(bars: readonly Bar[], interval: Interval): StoreStatsLike["gaps"] {
  const result: Array<{ from: number; to: number; count: number }> = [];
  for (let i = 1; i < bars.length; i += 1) { const previous = bars[i - 1]!.time; const current = bars[i]!.time; const count = Math.round((current - previous) / intervalMs(interval)) - 1; if (count > 0) result.push({ from: previous + intervalMs(interval), to: current - intervalMs(interval), count }); }
  return result;
}

type StoreStatsLike = { gaps: Array<{ from: number; to: number; count: number }> };
export function fillGap(store: BarStore, backfill: readonly Bar[], interval: Interval): number { let added = 0; const existing = new Map(store.read().map((bar) => [bar.time, JSON.stringify(bar)])); for (const bar of backfill) { if (existing.get(bar.time) === JSON.stringify(bar)) continue; const result = upsertBar(store, bar, store.generation, interval); if (result.kind === "appended" || result.kind === "inserted") added += 1; existing.set(bar.time, JSON.stringify(bar)); } return added; }
