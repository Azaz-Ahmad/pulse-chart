import { describe, expect, it } from "vitest";
import { ChartState, InteractionController } from "../src/index.js";
import type { Bar } from "../src/index.js";

const bars: Bar[] = [
  { time: 0, open: 10, high: 11, low: 9, close: 10 },
  { time: 60_000, open: 10, high: 12, low: 9, close: 11 },
  { time: 120_000, open: 11, high: 13, low: 10, close: 12 },
];

function makeState(): ChartState {
  const state = new ChartState();
  state.setSeries({ symbol: "TEST", baseInterval: "1m", precision: 2 });
  state.setHistory(bars);
  state.setSize(600, 300);
  return state;
}

describe("interaction controller", () => {
  it("keeps the zoom anchor time fixed", () => {
    const state = makeState();
    const controller = new InteractionController(state);
    const anchorX = 300;
    const before = state.viewport.time.xToTime(anchorX);
    controller.apply({ kind: "wheel", x: anchorX, y: 100, scale: 1.5, time: 10 });
    expect(state.viewport.time.xToTime(anchorX)).toBe(before);
  });

  it("detaches follow-live on pan and reattaches on go-live", () => {
    const state = makeState();
    const controller = new InteractionController(state);
    controller.apply({ kind: "pan-start", x: 200, y: 100, time: 10 });
    controller.apply({ kind: "pan-move", x: 230, y: 100, dx: 30, time: 20 });
    expect(state.viewport.followLive).toBe(false);
    controller.apply({ kind: "key", x: 0, y: 0, key: "l", time: 30 });
    expect(state.viewport.followLive).toBe(true);
  });

  it("snaps the crosshair to the nearest candle", () => {
    const state = makeState();
    const controller = new InteractionController(state);
    const x = state.viewport.time.timeToX(60_000) + 2;
    controller.apply({ kind: "hover", x, y: 40, time: 10 });
    expect(state.crosshair?.time).toBe(60_000);
    expect(state.crosshair?.bar?.close).toBe(11);
  });
});
