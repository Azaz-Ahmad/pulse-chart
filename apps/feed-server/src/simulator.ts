import type { Bar, Tick } from "@pulse/core";

export class ServerSimulator {
  private readonly states = new Map<string, { seed: number; close: number; time: number }>();
  public tick(symbol: string, time = Date.now(), seq = 0): Tick {
    const state = this.states.get(symbol) ?? this.createState(symbol);
    const bar = this.nextBar(state, time);
    this.states.set(symbol, state);
    return { time: bar.time, price: roundForSymbol(symbol, bar.close), volume: 1, seq };
  }

  public history(symbol: string, count: number, before = Date.now(), intervalMs = 60_000): Bar[] {
    const state = this.createState(symbol);
    const start = before - Math.max(0, count - 1) * intervalMs;
    const bars: Bar[] = [];
    for (let time = start; time <= before; time += intervalMs) bars.push(this.nextBar(state, time));
    this.states.set(symbol, state);
    return bars.map((bar) => roundBar(symbol, bar));
  }

  private createState(symbol: string): { seed: number; close: number; time: number } {
    let seed = 19;
    for (const character of symbol) seed = (seed * 31 + character.charCodeAt(0)) & 0x7fffffff;
    return { seed, close: basePrice(symbol), time: 0 };
  }

  private nextBar(state: { seed: number; close: number; time: number }, time: number): Bar {
    const open = Math.max(1, state.close + (this.random(state) - 0.5) * 0.08);
    const close = Math.max(1, open + (this.random(state) - 0.5) * 1.2);
    const wick = Math.abs(this.random(state) - 0.5) * 0.35 + 0.04;
    state.close = close;
    state.time = time;
    return { time, open, high: Math.max(open, close) + wick, low: Math.min(open, close) - wick, close, volume: 1 };
  }

  private random(state: { seed: number }): number { state.seed = (state.seed * 1_103_515_245 + 12_345) & 0x7fffffff; return state.seed / 0x7fffffff; }
}

function precisionForSymbol(symbol: string): number { return symbol === "EUR/USD" ? 5 : 2; }
function basePrice(symbol: string): number { return symbol === "ETH/USD" ? 1_500 : symbol === "SOL/USD" ? 150 : symbol === "EUR/USD" ? 1.08 : 48_000; }
function roundForSymbol(symbol: string, value: number): number { return Number(value.toFixed(precisionForSymbol(symbol))); }
function roundBar(symbol: string, bar: Bar): Bar { const open = roundForSymbol(symbol, bar.open); const close = roundForSymbol(symbol, bar.close); const high = Math.max(open, close, roundForSymbol(symbol, bar.high)); const low = Math.min(open, close, roundForSymbol(symbol, bar.low)); return { ...bar, open, high, low, close }; }
