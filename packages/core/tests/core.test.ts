import { describe, expect, it } from "vitest";
import { BarStore, ChartState, Viewport, TimeScale, applyTick, buildRenderModel, fillGap, gaps, niceTicks, resample, upsertBar } from "../src/index.js";
import type { Bar } from "../src/index.js";

const bar = (time: number, close = 10): Bar => ({ time, open: 10, high: Math.max(10, close), low: Math.min(10, close), close });

describe("BarStore and merge rules", () => {
  it("appends, updates, deduplicates, inserts late data, and rejects stale data", () => {
    const store = new BarStore({ staleHorizon: 1 });
    expect(upsertBar(store, bar(2))).toMatchObject({ kind: "appended" });
    expect(upsertBar(store, bar(2, 11))).toMatchObject({ kind: "updated" });
    expect(upsertBar(store, bar(2, 11))).toMatchObject({ kind: "duplicate" });
    expect(upsertBar(store, bar(1))).toMatchObject({ kind: "inserted" });
    expect(upsertBar(store, bar(-200))).toMatchObject({ kind: "stale-rejected" });
  });

  it("handles generation, invalid bars, max bars, gaps, and prepend", () => {
    const store = new BarStore({ maxBars: 2 });
    const generation = store.setSeries([bar(0), bar(60_000)]);
    expect(upsertBar(store, bar(120_000), generation - 1)).toMatchObject({ kind: "obsolete-rejected" });
    expect(upsertBar(store, { ...bar(180_000), high: 1 })).toMatchObject({ kind: "stale-rejected" });
    expect(gaps([bar(0), bar(120_000)], "1m")).toHaveLength(1);
    expect(fillGap(store, [bar(120_000)], "1m")).toBe(1);
    expect(store.prependHistory([bar(-60_000)]).oldestTime).toBe(60_000);
  });

  it("does not count repeated history bars as live duplicates", () => {
    const store = new BarStore();
    store.setHistory([bar(0), bar(0)]);
    expect(store.stats().duplicatesDropped).toBe(0);
    expect(fillGap(store, [bar(0)], "1m")).toBe(0);
    expect(store.stats().duplicatesDropped).toBe(0);
    applyTick(store, { time: 0, price: 11, seq: 1 }, "1m");
    applyTick(store, { time: 0, price: 11, seq: 1 }, "1m");
    expect(store.stats().duplicatesDropped).toBe(1);
  });
});

describe("ticks and aggregation", () => {
  it("rolls ticks into buckets and accepts out-of-order updates", () => {
    const store = new BarStore();
    applyTick(store, { time: 1_000, price: 10, seq: 1 }, "1m");
    applyTick(store, { time: 2_000, price: 12, seq: 2 }, "1m");
    applyTick(store, { time: 61_000, price: 9, seq: 3 }, "1m");
    applyTick(store, { time: 3_000, price: 8, seq: 4 }, "1m");
    expect(store.read()[0]).toMatchObject({ open: 10, high: 12, low: 8, close: 8 });
    expect(store.read()).toHaveLength(2);
  });

  it("resamples partial five-minute buckets", () => {
    const result = resample([bar(0, 10), bar(60_000, 11), bar(300_000, 12)], "1m", "5m");
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ time: 0, high: 11, close: 11 });
  });
});

describe("scales", () => {
  it("round trips time and preserves zoom anchor", () => {
    const scale = new TimeScale("1m", { barSpacing: 10, rightOffset: 0, width: 1000 });
    const time = 60_000 * 5;
    const x = scale.timeToX(time);
    expect(scale.xToTime(x)).toBe(time);
    scale.zoomAt(x, 2);
    expect(scale.timeToX(time)).toBeCloseTo(x);
    scale.shiftForPrepend(3);
    expect(scale.xToTime(x)).toBe(time);
  });

  it("creates a readable set of price ticks", () => {
    expect(niceTicks(10.2, 99.3).length).toBeGreaterThanOrEqual(5);
    expect(niceTicks(10.2, 99.3).length).toBeLessThanOrEqual(8);
  });

  it("keeps detached viewport state while going live", () => {
    const viewport = new Viewport("1m", { barSpacing: 8, rightOffset: 0, width: 800 }, 800, 400);
    viewport.pan(20);
    expect(viewport.followLive).toBe(false);
    viewport.goLive();
    expect(viewport.followLive).toBe(true);
  });
});

describe("chart state series ownership", () => {
  it("includes an edge candle when the viewport cuts through its slot", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    const history = Array.from({ length: 20 }, (_, index) => bar(index * 60_000, 10 + index));
    state.setHistory(history);
    state.setSize(120, 400);
    state.viewport.time.state.barSpacing = 10;
    state.viewport.time.state.rightOffset = 5.5;
    const edgeTime = history[12]!.time;
    expect(state.visibleBars().some((value) => value.time === edgeTime)).toBe(true);
    const model = buildRenderModel(state);
    expect(model.layers.candles.length).toBeGreaterThan(0);
    expect(() => buildRenderModel(new ChartState())).not.toThrow();
    const single = new ChartState();
    single.setHistory([bar(0)]);
    expect(() => buildRenderModel(single)).not.toThrow();
  });

  it("draws a gap band for a missing interval", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([...Array.from({ length: 11 }, (_, index) => bar(index * 60_000)), bar(720_000), bar(840_000)]);
    const model = buildRenderModel(state);
    expect(model.layers.gaps.length).toBeGreaterThan(0);
    expect(model.layers.gaps[0]!.w).toBeGreaterThan(0);
  });

  it("reapplies the live edge after history arrives before the first resize", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    const history = Array.from({ length: 20 }, (_, index) => bar(index * 60_000, 10 + index));
    state.setHistory(history);
    state.setSize(1, 400);
    state.setSize(800, 400);
    const last = history.at(-1)!;
    expect(state.viewport.time.timeToX(last.time)).toBeCloseTo(800 - state.viewport.time.state.rightOffset * state.viewport.time.state.barSpacing);
  });

  it("keeps bars when setting the same symbol and base interval", () => {
    const state = new ChartState();
    const generation = state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([bar(0), bar(60_000)]);
    expect(state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 5 })).toBe(generation);
    expect(state.store.read()).toHaveLength(2);
    expect(state.options.precision).toBe(5);
  });

  it("keeps bars when applying precision options", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([bar(0)]);
    state.applyOptions({ precision: 5 });
    expect(state.store.read()).toHaveLength(1);
    expect(state.options.precision).toBe(5);
  });

  it("clears bars and bumps generation for a new symbol", () => {
    const state = new ChartState();
    const generation = state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([bar(0)]);
    const nextGeneration = state.setSeries({ symbol: "ETH/USD", baseInterval: "1m", precision: 2 });
    expect(nextGeneration).toBeGreaterThan(generation);
    expect(state.store.read()).toHaveLength(0);
  });

  it("reports a history rejection when most bars are invalid", () => {
    const state = new ChartState();
    state.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
    state.setHistory([bar(0), { ...bar(60_000), high: 1 }, { ...bar(120_000), low: 20 }]);
    expect(state.store.stats().invalidDropped).toBe(2);
    expect(state.feedStatus.message).toBe("history rejected: invalid bar");
  });
});
