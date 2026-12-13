import type { Bar, Tick } from "@pulse/core";

export class ServerSimulator {
  private seed = 19;
  private readonly prices = new Map<string, number>();
  public tick(symbol: string, time = Date.now(), seq = 0): Tick { const price = Math.max(1, (this.prices.get(symbol) ?? 100) + (this.random() - 0.5) * 0.8); this.prices.set(symbol, price); return { time, price, volume: 1, seq }; }
  public history(symbol: string, count: number, before = Date.now(), intervalMs = 60_000): Bar[] { const bars: Bar[] = []; for (let index = count; index > 0; index -= 1) { const tick = this.tick(symbol, before - index * intervalMs, index); bars.push({ time: tick.time, open: tick.price - 0.2, high: tick.price + 0.3, low: tick.price - 0.3, close: tick.price, ...(tick.volume === undefined ? {} : { volume: tick.volume }) }); } return bars; }
  private random(): number { this.seed = (this.seed * 1_103_515_245 + 12_345) & 0x7fffffff; return this.seed / 0x7fffffff; }
}
