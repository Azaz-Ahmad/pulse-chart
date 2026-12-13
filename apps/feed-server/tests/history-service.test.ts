import { describe, expect, it, vi } from "vitest";
import { HistoryService } from "../src/history-service.js";
import { ServerSimulator } from "../src/simulator.js";

describe("HistoryService", () => {
  it("shares one in-flight request with concurrent callers", async () => {
    let resolveResponse: ((response: { status: number; ok: boolean; json: () => Promise<unknown> }) => void) | undefined;
    const fetch = vi.fn(() => new Promise<{ status: number; ok: boolean; json: () => Promise<unknown> }>((resolve) => { resolveResponse = resolve; }));
    const service = new HistoryService({ apiKey: "test", mode: "twelvedata" }, new ServerSimulator(), () => "twelvedata", () => {}, fetch as unknown as typeof globalThis.fetch);
    const request = { symbol: "BTC/USD", count: 2, interval: "1m" as const, before: Date.now(), latestPage: true };
    const first = service.get(request);
    const second = service.get(request);
    resolveResponse?.({ status: 200, ok: true, json: async () => ({ values: [{ datetime: "2026-01-01 00:00:00", open: "1", high: "2", low: "1", close: "2" }] }) });
    const [one, two] = await Promise.all([first, second]);
    expect(one.bars).toHaveLength(1);
    expect(two.bars).toEqual(one.bars);
    expect(two.cache).toBe("in-flight-shared");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("serves seeded 1m history from memory", async () => {
    const service = new HistoryService({ apiKey: "test", mode: "sim", symbols: ["BTC/USD"] }, new ServerSimulator(), () => "sim", () => {});
    await service.seed();
    const result = await service.get({ symbol: "BTC/USD", count: 2, interval: "1m", before: Date.now(), latestPage: true });
    expect(result.source).toBe("memory");
    expect(result.bars).toHaveLength(2);
  });
});
