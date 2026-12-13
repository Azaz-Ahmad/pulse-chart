import { describe, expect, it } from "vitest";
import { analyzeSwings, findConflicts, rangeStats, runQuery } from "../src/index.js";
import type { Bar } from "../src/index.js";

const fixture: Bar[] = [
  { time: 0, open: 10, high: 11, low: 9, close: 10 },
  { time: 60_000, open: 10, high: 12, low: 9.5, close: 11 },
  { time: 120_000, open: 11, high: 11.5, low: 8, close: 8.5 },
  { time: 180_000, open: 8.5, high: 10, low: 8, close: 9.5 },
  { time: 240_000, open: 9.5, high: 10, low: 9, close: 9.75 },
];

describe("analytics", () => {
  it("queries closes above an SMA and excludes the forming bar", () => {
    const result = runQuery(fixture, [{ type: "sma", period: 2 }], { kind: "filter", conditions: [{ field: "close", op: ">", ref: { indicator: "sma", period: 2 } }] });
    expect(result.excludedForming).toBe(true);
    expect(result.counts.closed).toBe(4);
    expect(result.matches.map((match) => match.t)).toContain(180_000);
  });

  it("detects crossings and extreme down candles", () => {
    const crossing = runQuery(fixture, [{ type: "sma", period: 2 }], { kind: "filter", conditions: [{ field: "close", op: "crosses_below", ref: { indicator: "sma", period: 2 } }] });
    const extreme = runQuery(fixture, [], { kind: "extreme", metric: "down_move", order: "max", limit: 3 });
    expect(crossing.matches.length).toBeGreaterThan(0);
    expect(extreme.matches).toHaveLength(3);
  });

  it("summarizes range change and drawdown", () => {
    const result = rangeStats(fixture, 0, 180_000);
    expect(result.changeAbs).toBeCloseTo(-0.5);
    expect(result.down).toBe(1);
    expect(result.maxDrawdown.value).toBeGreaterThan(20);
  });

  it("classifies clear higher highs and higher lows", () => {
    const bars: Bar[] = [
      { time: 0, open: 10, high: 11, low: 9, close: 10 },
      { time: 60_000, open: 10, high: 13, low: 9.8, close: 12 },
      { time: 120_000, open: 12, high: 12.2, low: 9, close: 11 },
      { time: 180_000, open: 11, high: 15, low: 10.8, close: 14 },
      { time: 240_000, open: 14, high: 14.2, low: 10, close: 13 },
      { time: 300_000, open: 13, high: 17, low: 12.8, close: 16 },
      { time: 360_000, open: 16, high: 16.1, low: 14, close: 15 },
    ];
    expect(analyzeSwings(bars).structure).toBe("uptrend");
  });

  it("reports candle/SMA conflicts", () => {
    expect(findConflicts(fixture, 2).some((conflict) => conflict.kind === "bearish-above-sma" || conflict.kind === "bullish-below-sma" || conflict.kind === "frequent-crossings")).toBe(true);
  });
});
