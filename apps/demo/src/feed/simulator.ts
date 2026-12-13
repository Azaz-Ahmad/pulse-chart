import type { Bar, Tick } from "@pulse/chart";

export class FeedSimulator {
  private seed = 7;
  private price = 100;
  public constructor(private readonly intervalMs = 60_000) {}
  public history(count: number, end = Date.now()): Bar[] { const bars: Bar[] = []; for (let index = count - 1; index >= 0; index -= 1) bars.push(this.nextBar(end - index * this.intervalMs)); return bars; }
  public nextTick(time = Date.now()): Tick { this.price = Math.max(1, this.price + (this.random() - 0.5) * 0.8); return { time, price: this.price, volume: 1, seq: time }; }
  public nextBar(time: number): Bar { const open = this.price; const close = Math.max(1, open + (this.random() - 0.5) * 1.8); this.price = close; return { time, open, high: Math.max(open, close) + 0.2, low: Math.min(open, close) - 0.2, close, volume: 10 }; }
  private random(): number { this.seed = (this.seed * 1_103_515_245 + 12_345) & 0x7fffffff; return this.seed / 0x7fffffff; }
}
