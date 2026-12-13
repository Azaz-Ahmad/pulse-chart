import { mkdirSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { buildRenderModel, ChartState, resample, type Bar } from "../packages/core/src/index.js";
import { describe, expect, it } from "vitest";

function makeBars(count: number): Bar[] {
  const bars: Bar[] = [];
  let close = 100;
  for (let index = 0; index < count; index += 1) {
    const time = index * 60_000;
    const open = close;
    close += Math.sin(index / 9) * 0.1;
    bars.push({ time, open, high: Math.max(open, close) + 0.05, low: Math.min(open, close) - 0.05, close });
  }
  return bars;
}

function elapsed(operation: () => void): number {
  const start = performance.now();
  operation();
  return performance.now() - start;
}

function percentile(values: number[], fraction: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
}

describe("core benchmark", () => {
  it("measures the requested operations and writes the Node table", () => {
    const bars10k = makeBars(10_000);
    const bars100k = makeBars(100_000);
    const set10k = elapsed(() => new ChartState({ maxBars: 100_000 }).setHistory(bars10k));
    const set100k = elapsed(() => new ChartState({ maxBars: 100_000 }).setHistory(bars100k));
    const updateState = new ChartState({ maxBars: 100_000 });
    updateState.setHistory(bars10k);
    const updateTimes: number[] = [];
    for (let index = 0; index < 10_000; index += 1) {
      updateTimes.push(elapsed(() => updateState.applyUpdate({ time: (10_000 + index) * 60_000, open: 100, high: 101, low: 99, close: 100.5 })));
    }
    const renderTimes = [1_000, 100_000].map((count) => {
      const state = new ChartState({ maxBars: count });
      state.setHistory(bars100k.slice(0, count));
      return { count, milliseconds: elapsed(() => buildRenderModel(state)) };
    });
    const resampleTime = elapsed(() => resample(bars100k, "1m", "1h"));
    const rows = [
      ["setHistory 10k", set10k.toFixed(2)],
      ["setHistory 100k", set100k.toFixed(2)],
      ["applyUpdate p50 (10k)", percentile(updateTimes, 0.5).toFixed(4)],
      ["applyUpdate p95 (10k)", percentile(updateTimes, 0.95).toFixed(4)],
      ["buildRenderModel 1k stored", renderTimes[0]!.milliseconds.toFixed(2)],
      ["buildRenderModel 100k stored", renderTimes[1]!.milliseconds.toFixed(2)],
      ["resample 1m to 1h (100k)", resampleTime.toFixed(2)],
    ];
    mkdirSync("docs", { recursive: true });
    writeFileSync("docs/BENCHMARKS.md", `# Benchmarks\n\n## Method\n\nNode benchmark run through Vitest. Each operation was measured once in this run; update percentiles use 10,000 individual update timings.\n\n## Node results\n\n| Operation | Milliseconds |\n| --- | ---: |\n${rows.map(([name, value]) => `| ${name} | ${value} |`).join("\n")}\n\nMachine and Node version should be recorded alongside future runs. These measurements cover core data and render-model work only; they do not measure browser painting, DOM events, device-pixel-ratio changes, network latency, or renderer-canvas throughput.\n\n## Browser method\n\nOpen [browser.html](../benchmarks/browser.html), let the scripted five-second pan and zoom complete, and paste the printed p50/p95/max frame times and dropped-frame count here.\n`);
    expect(rows).toHaveLength(7);
  });
});
