import type { Bar } from "../types.js";

export function autoscale(bars: readonly Bar[]): { min: number; max: number } {
  if (bars.length === 0) return { min: 0, max: 1 };
  const min = Math.min(...bars.map((bar) => bar.low)); const max = Math.max(...bars.map((bar) => bar.high)); const padding = (max - min || Math.abs(max) || 1) * 0.08;
  return { min: min - padding, max: max + padding };
}
export function priceToY(price: number, min: number, max: number, height: number): number { return height - ((price - min) / (max - min)) * height; }
export function yToPrice(y: number, min: number, max: number, height: number): number { return min + ((height - y) / height) * (max - min); }
export function niceTicks(min: number, max: number): number[] {
  const range = max - min || 1; const raw = range / 6; const power = 10 ** Math.floor(Math.log10(raw)); const normalized = raw / power; let step = (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) * power;
  let start = Math.ceil(min / step) * step; let result: number[] = []; for (let value = start; value <= max + step * 0.001; value += step) result.push(Number(value.toPrecision(12)));
  if (result.length < 5) { step /= 2; start = Math.ceil(min / step) * step; result = []; for (let value = start; value <= max + step * 0.001; value += step) result.push(Number(value.toPrecision(12))); }
  return result.slice(0, 8);
}
export function formatPrice(price: number, precision = 2): string { return new Intl.NumberFormat("en-US", { minimumFractionDigits: precision, maximumFractionDigits: precision, useGrouping: true }).format(price); }
