// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createChart } from "../src/index.js";

const context = {
  save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), clearRect: vi.fn(), setLineDash: vi.fn(),
  beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
  fillRect: vi.fn(), strokeRect: vi.fn(), fillText: vi.fn(),
} as unknown as CanvasRenderingContext2D;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe(): void {} disconnect(): void {} });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => setTimeout(() => callback(Date.now()), 0));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => clearTimeout(id));
  vi.stubGlobal("matchMedia", () => ({ addEventListener(): void {}, removeEventListener(): void {} }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context);
});

function bars(): Array<{ time: number; open: number; high: number; low: number; close: number }> {
  const start = Math.floor(Date.now() / 60_000) * 60_000 - 60_000;
  return [{ time: start, open: 10, high: 12, low: 9, close: 11 }, { time: start + 60_000, open: 11, high: 13, low: 10, close: 12 }];
}

describe("chart lifecycle", () => {
  it("releases resources and rejects calls after destroy", () => {
    const container = document.createElement("div");
    const chart = createChart(container);
    chart.destroy();
    expect(chart.resourceCount()).toBe(0);
    expect(container.querySelectorAll("canvas")).toHaveLength(0);
    expect(() => chart.getSnapshot()).toThrow("chart destroyed");
  });

  it("keeps repeated create and destroy cycles isolated", () => {
    const container = document.createElement("div");
    const originalAdd = EventTarget.prototype.addEventListener;
    const originalRemove = EventTarget.prototype.removeEventListener;
    let activeListeners = 0;
    EventTarget.prototype.addEventListener = function (...args): void {
      activeListeners += 1;
      originalAdd.apply(this, args);
    };
    EventTarget.prototype.removeEventListener = function (...args): void {
      activeListeners -= 1;
      originalRemove.apply(this, args);
    };
    for (let index = 0; index < 50; index += 1) {
      const chart = createChart(container);
      chart.destroy();
      expect(chart.resourceCount()).toBe(0);
    }
    EventTarget.prototype.addEventListener = originalAdd;
    EventTarget.prototype.removeEventListener = originalRemove;
    expect(activeListeners).toBe(0);
  });

  it("returns to the baseline resource count after 20 cycles", () => {
    const container = document.createElement("div");
    const baselineChart = createChart(container);
    baselineChart.destroy();
    const baseline = baselineChart.resourceCount();
    for (let index = 0; index < 20; index += 1) {
      const chart = createChart(container);
      chart.destroy();
      expect(chart.resourceCount()).toBe(baseline);
    }
  });

  it("does not affect a second instance", () => {
    const first = createChart(document.createElement("div"));
    const secondContainer = document.createElement("div");
    const second = createChart(secondContainer);
    second.resize(800, 400);
    first.destroy();
    second.setHistory(bars());
    expect(second.getSnapshot().bars.length).toBeGreaterThan(0);
    second.destroy();
  });

  it("keeps bars private and freezes the visible snapshot", () => {
    const container = document.createElement("div");
    const chart = createChart(container);
    const source = bars();
    chart.setHistory(source);
    const snapshot = chart.getSnapshot();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.bars)).toBe(true);
    expect(snapshot.bars[0]).not.toBe(source[0]);
    const dataAttributes = [...container.querySelectorAll<HTMLElement>("*")].flatMap((element) => [...element.attributes].filter((attribute) => attribute.name.startsWith("data-")));
    expect(dataAttributes.some((attribute) => /10|11|12/.test(attribute.value))).toBe(false);
    expect(Object.values(window)).not.toContain(source);
    chart.destroy();
  });
});
