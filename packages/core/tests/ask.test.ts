import { describe, expect, it } from "vitest";
import { ChartState, finishAsk, parseAsk, runQuery, type Bar, type QuerySpec } from "../src/index.js";

const cases: Array<[string, QuerySpec]> = [
  ["biggest green candle", { kind: "extreme", metric: "body_pct", candle: "up", order: "max", limit: 1 }],
  ["largest red candle", { kind: "extreme", metric: "body_pct", candle: "down", order: "max", limit: 1 }],
  ["biggest candle", { kind: "extreme", metric: "body_pct", candle: "any", order: "max", limit: 1 }],
  ["biggest move", { kind: "extreme", metric: "body_pct", candle: "any", order: "max", limit: 1 }],
  ["largest moves", { kind: "extreme", metric: "body_pct", candle: "any", order: "max", limit: 5 }],
  ["largest range", { kind: "extreme", metric: "range_pct", order: "max", limit: 1 }],
  ["highest close", { kind: "extreme", metric: "close", order: "max", limit: 1 }],
  ["lowest high", { kind: "extreme", metric: "high", order: "min", limit: 1 }],
  ["highest low", { kind: "extreme", metric: "low", order: "max", limit: 1 }],
  ["close above sma 10", { kind: "filter", conditions: [{ field: "close", op: ">", ref: { indicator: "sma", period: 10 } }] }],
  ["close below ema20", { kind: "filter", conditions: [{ field: "close", op: "<", ref: { indicator: "ema", period: 20 } }] }],
  ["crossed above sma10", { kind: "filter", conditions: [{ field: "close", op: "crosses_above", ref: { indicator: "sma", period: 10 } }] }],
  ["crossed below ema 5", { kind: "filter", conditions: [{ field: "close", op: "crosses_below", ref: { indicator: "ema", period: 5 } }] }],
  ["drops more than 2%", { kind: "filter", conditions: [{ field: "change_pct", op: "<", ref: -2 }] }],
  ["rises more than 1.5%", { kind: "filter", conditions: [{ field: "change_pct", op: ">", ref: 1.5 }] }],
  ["big drop", { kind: "filter", conditions: [{ field: "change_pct", op: "<", ref: -1 }] }],
  ["3 green candles in a row", { kind: "sequence", first: { type: "up_streak", min: 3 }, then: { type: "up_streak", min: 1 }, rankBy: "then_length", limit: 1 }],
  ["2 red candles in a row", { kind: "sequence", first: { type: "down_streak", min: 2 }, then: { type: "down_streak", min: 1 }, rankBy: "then_length", limit: 1 }],
  ["longest streak", { kind: "sequence", first: { type: "up_streak", min: 1 }, then: { type: "up_streak", min: 1 }, rankBy: "then_length", limit: 1 }],
  ["latest price", { kind: "latest", field: "close" }],
  ["last close", { kind: "latest", field: "close" }],
  ["أكبر شمعة حمراء", { kind: "extreme", metric: "down_move", order: "max", limit: 1 }],
  ["أعلى سعر", { kind: "extreme", metric: "high", order: "max", limit: 1 }],
  ["آخر سعر", { kind: "latest", field: "close" }],
  ["close above sma ١٠", { kind: "filter", conditions: [{ field: "close", op: ">", ref: { indicator: "sma", period: 10 } }] }],
];

describe("Ask the Chart parser", () => {
  it.each(["close above sma 10", "biggest candle"])("resolves the demo example %s deterministically", (text) => {
    expect(parseAsk(text).kind).toBe("answer");
  });

  it("routes a visible-range price change to a range answer", () => {
    expect(parseAsk("how much has the price changed in this visible range?").kind).toBe("range");
  });

  it("uses plural defaults and discloses the requested limit", () => {
    expect(parseAsk("biggest candles")).toMatchObject({ kind: "answer", spec: { kind: "extreme", limit: 5 } });
    expect(parseAsk("top 3 candles")).toMatchObject({ kind: "answer", spec: { kind: "extreme", limit: 3 } });
    const parsed = parseAsk("biggest candles");
    expect(parsed.kind).toBe("answer");
    if (parsed.kind === "answer") {
      const result = finishAsk(parsed, { matches: [{ t: 1, values: {} }, { t: 2, values: {} }, { t: 3, values: {} }, { t: 4, values: {} }, { t: 5, values: {} }], counts: { closed: 137, matched: 5 }, runs: [], longestRun: 0, excludedForming: true });
      expect(result.kind === "answer" ? result.text : "").toContain("Top 5 of 137 closed candles");
    }
  });

  it("resolves every demo example chip to an answer", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([
      { time: 0, open: 10, high: 11, low: 9, close: 10 },
      { time: 60_000, open: 10, high: 11, low: 9, close: 10.5 },
      { time: 120_000, open: 10.5, high: 11, low: 10, close: 10.2 },
      { time: 180_000, open: 10.2, high: 11, low: 10, close: 10.8 },
    ]);
    for (const phrase of ["how much has the price changed in this visible range?", "crossed above sma10", "close above sma 10", "biggest candle"]) expect(state.ask(phrase).kind).toBe("answer");
  });

  it.each(cases)("maps %s to a validated spec", (text, spec) => {
    const result = parseAsk(text);
    expect(result).toMatchObject({ kind: "answer", spec });
  });

  it("clarifies vague questions with ready specs", () => {
    const result = parseAsk("show me the interesting ones");
    expect(result.kind).toBe("clarify");
    if (result.kind === "clarify") expect(result.options.map((option) => option.label)).toEqual(["Largest ranges", "SMA 10 crossovers", "Longest green/red streaks"]);
  });

  it("returns suggestions for unsupported wording", () => {
    const result = parseAsk("predict tomorrow");
    expect(result.kind).toBe("unsupported");
    if (result.kind === "unsupported") expect(result.suggestions).toHaveLength(3);
  });

  it("reports closed-candle evidence and excludes the forming candle", () => {
    const bars: Bar[] = [
      { time: 0, open: 10, high: 11, low: 9, close: 10 },
      { time: 60_000, open: 10, high: 12, low: 10, close: 11 },
      { time: 120_000, open: 11, high: 13, low: 10, close: 12 },
    ];
    const parsed = parseAsk("latest price");
    expect(parsed.kind).toBe("answer");
    if (parsed.kind === "answer") {
      const result = finishAsk(parsed, runQuery(bars, [], parsed.spec));
      expect(result.kind).toBe("answer");
      if (result.kind === "answer") { expect(result.evidence).toEqual([60_000]); expect(result.facts).toContainEqual({ label: "Forming candle", value: "excluded" }); }
    }
  });

  it("explains a zero-match drop filter with one deterministic hint", () => {
    const bars: Bar[] = [
      { time: 0, open: 10, high: 10, low: 10, close: 10 },
      { time: 60_000, open: 10, high: 10, low: 9.8, close: 9.8 },
      { time: 120_000, open: 9.8, high: 9.8, low: 9.7, close: 9.7 },
    ];
    const parsed = parseAsk("drops more than 10%");
    expect(parsed.kind).toBe("answer");
    if (parsed.kind === "answer") {
      const result = finishAsk(parsed, runQuery(bars, [], parsed.spec));
      expect(result.kind).toBe("answer");
      if (result.kind === "answer") {
        expect(result.facts).toContainEqual(expect.objectContaining({ label: "Largest drop in view" }));
        expect(result.evidence).toEqual([60_000]);
        expect(result.suggestions).toEqual(["drops > 3.0%"]);
      }
    }
  });
});
