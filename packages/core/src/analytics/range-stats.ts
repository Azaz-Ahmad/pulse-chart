import type { Bar } from "../types.js";

export interface RangeStats { from: number; to: number; firstClose: number; lastClose: number; changeAbs: number; changePct: number; high: { value: number; time: number }; low: { value: number; time: number }; maxDrawdown: { value: number; from: number; to: number }; maxRunup: { value: number; from: number; to: number }; up: number; down: number; flat: number; averageRange: number; volatility: "calmer" | "normal" | "choppier"; gaps: number; lateFixes: number; }

/** Summarizes only closed candles in a range so an in-progress bar cannot change the insight. */
export function rangeStats(bars: readonly Bar[], from: number, to: number, precedingBars: readonly Bar[] = []): RangeStats {
  const closed = bars.slice(0, Math.max(0, bars.length - 1)).filter((bar) => bar.time >= from && bar.time <= to);
  const first = closed[0];
  const last = closed.at(-1);
  if (!first || !last) return { from, to, firstClose: 0, lastClose: 0, changeAbs: 0, changePct: 0, high: { value: 0, time: from }, low: { value: 0, time: from }, maxDrawdown: { value: 0, from, to }, maxRunup: { value: 0, from, to }, up: 0, down: 0, flat: 0, averageRange: 0, volatility: "normal", gaps: 0, lateFixes: 0 };
  const high = closed.reduce((best, bar) => bar.high > best.high ? { high: bar.high, time: bar.time } : best, { high: -Infinity, time: first.time });
  const low = closed.reduce((best, bar) => bar.low < best.low ? { low: bar.low, time: bar.time } : best, { low: Infinity, time: first.time });
  let peak = first.close; let peakTime = first.time; let trough = first.close; let troughTime = first.time; let maxDrawdown = { value: 0, from: first.time, to: first.time }; let maxRunup = { value: 0, from: first.time, to: first.time };
  for (const bar of closed) { if (bar.close > peak) { peak = bar.close; peakTime = bar.time; } const drawdown = peak === 0 ? 0 : ((peak - bar.close) / Math.abs(peak)) * 100; if (drawdown > maxDrawdown.value) maxDrawdown = { value: drawdown, from: peakTime, to: bar.time }; if (bar.close < trough) { trough = bar.close; troughTime = bar.time; } const runup = trough === 0 ? 0 : ((bar.close - trough) / Math.abs(trough)) * 100; if (runup > maxRunup.value) maxRunup = { value: runup, from: troughTime, to: bar.time }; }
  const totalRange = closed.reduce((sum, bar) => sum + bar.high - bar.low, 0); const preceding = precedingBars.slice(-200); const precedingAverage = preceding.length === 0 ? totalRange / closed.length : preceding.reduce((sum, bar) => sum + bar.high - bar.low, 0) / preceding.length; const averageRange = totalRange / closed.length;
  return { from, to, firstClose: first.close, lastClose: last.close, changeAbs: last.close - first.close, changePct: first.close === 0 ? 0 : ((last.close - first.close) / Math.abs(first.close)) * 100, high: { value: high.high, time: high.time }, low: { value: low.low, time: low.time }, maxDrawdown, maxRunup, up: closed.filter((bar) => bar.close > bar.open).length, down: closed.filter((bar) => bar.close < bar.open).length, flat: closed.filter((bar) => bar.close === bar.open).length, averageRange, volatility: averageRange < precedingAverage * 0.8 ? "calmer" : averageRange > precedingAverage * 1.2 ? "choppier" : "normal", gaps: countGaps(closed), lateFixes: 0 };
}

function countGaps(bars: readonly Bar[]): number { let count = 0; for (let index = 1; index < bars.length; index += 1) if (bars[index]!.time - bars[index - 1]!.time > 60_000) count += 1; return count; }
