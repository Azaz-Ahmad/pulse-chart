import type { Bar, Tick } from "@pulse/chart";

export class FeedSimulator {
  private seed = 7;
  private prices = new Map<string, number>();
  public constructor(private readonly intervalMs = 60_000) {}
  public history(count: number, end = Date.now(), symbol = "BTC/USD"): Bar[] { const bars: Bar[] = []; for (let index = count - 1; index >= 0; index -= 1) bars.push(this.nextBar(end - index * this.intervalMs, symbol)); return bars; }
  public nextTick(time = Date.now(), symbol = "BTC/USD"): Tick { const price = this.prices.get(symbol) ?? basePrice(symbol); const next = Math.max(1, price + (this.random() - 0.5) * stepForSymbol(symbol)); this.prices.set(symbol, next); return { time, price: roundForSymbol(symbol, next), volume: 1, seq: time }; }
  public nextBar(time: number, symbol = "BTC/USD"): Bar { const open = this.prices.get(symbol) ?? basePrice(symbol); const close = Math.max(1, open + (this.random() - 0.5) * stepForSymbol(symbol) * 2); this.prices.set(symbol, close); const wick = Math.abs(this.random() - 0.5) * stepForSymbol(symbol); return { time, open: roundForSymbol(symbol, open), high: roundForSymbol(symbol, Math.max(open, close) + wick), low: roundForSymbol(symbol, Math.min(open, close) - wick), close: roundForSymbol(symbol, close), volume: 10 }; }
  private random(): number { this.seed = (this.seed * 1_103_515_245 + 12_345) & 0x7fffffff; return this.seed / 0x7fffffff; }
}

function roundForSymbol(symbol: string, value: number): number { return Number(value.toFixed(symbol === "EUR/USD" ? 5 : 2)); }
function basePrice(symbol: string): number { return symbol === "ETH/USD" ? 1_500 : symbol === "SOL/USD" ? 150 : symbol === "EUR/USD" ? 1.08 : 48_000; }
function stepForSymbol(symbol: string): number { return symbol === "EUR/USD" ? 0.001 : symbol === "ETH/USD" ? 2 : symbol === "SOL/USD" ? 0.5 : 20; }
