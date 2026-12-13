import { describe, expect, it, vi } from "vitest";
import { createFeed, type FeedSocket } from "../src/index.js";

class FakeSocket implements FeedSocket {
  public static instances: FakeSocket[] = [];
  public readyState = 0; public onopen: (() => void) | null = null; public onmessage: ((event: { data: string }) => void) | null = null; public onclose: (() => void) | null = null; public onerror: (() => void) | null = null;
  public constructor(public readonly url: string) { FakeSocket.instances.push(this); }
  public send(_data: string): void { /* Test harness records messages through the fake instance. */ }
  public close(): void { this.readyState = 3; this.onclose?.(); }
  public open(): void { this.readyState = 1; this.onopen?.(); }
  public message(value: unknown): void { this.onmessage?.({ data: JSON.stringify(value) }); }
}

describe("createFeed", () => {
  it("drops duplicate sequence numbers and old-generation events", async () => {
    const ticks: unknown[] = []; const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => [{ time: 1, open: 1, high: 2, low: 1, close: 2 }] })) as unknown as typeof globalThis.fetch; const feed = createFeed({ url: "ws://test/stream", symbol: "BTC/USD", WebSocket: FakeSocket, onTick: (tick) => ticks.push(tick), fetch }); const first = FakeSocket.instances.at(-1)!; first.open(); await new Promise((resolve) => setTimeout(resolve, 10)); first.message({ type: "tick", symbol: "BTC/USD", time: 1, price: 2, seq: 1 }); first.message({ type: "tick", symbol: "BTC/USD", time: 2, price: 3, seq: 1 }); feed.setSymbol("ETH/USD"); const second = FakeSocket.instances.at(-1)!; second.open(); second.message({ type: "tick", symbol: "BTC/USD", time: 3, price: 4, seq: 2 }); expect(ticks).toHaveLength(1); feed.dispose();
  });
  it("clears timers on dispose", () => { const feed = createFeed({ url: "ws://test/stream", symbol: "BTC/USD", WebSocket: FakeSocket, onTick: () => {} }); feed.dispose(); expect(feed.resourceCount()).toBe(0); });
  it("requests backfill after reconnect", async () => { vi.useFakeTimers(); FakeSocket.instances = []; const backfills: unknown[] = []; const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => [{ time: 2, open: 1, high: 2, low: 1, close: 2 }] })) as unknown as typeof globalThis.fetch; const feed = createFeed({ url: "ws://test/stream", symbol: "BTC/USD", WebSocket: FakeSocket, onTick: () => {}, onBackfill: (bars) => backfills.push(bars), fetch }); const first = FakeSocket.instances[0]!; first.open(); first.close(); await vi.advanceTimersByTimeAsync(2_000); const second = FakeSocket.instances.at(-1)!; second.open(); await vi.advanceTimersByTimeAsync(0); expect(backfills.length).toBeGreaterThan(0); feed.dispose(); vi.useRealTimers(); });
  it("drops ticks whose source differs from the active series source", async () => { const ticks: unknown[] = []; const statuses: unknown[] = []; const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => [{ time: 1, open: 1, high: 2, low: 1, close: 2 }] })) as unknown as typeof globalThis.fetch; const feed = createFeed({ url: "ws://test/stream", symbol: "BTC/USD", WebSocket: FakeSocket, onTick: (tick) => ticks.push(tick), onStatus: (value) => statuses.push(value), fetch }); const socket = FakeSocket.instances.at(-1)!; socket.open(); await Promise.resolve(); await Promise.resolve(); socket.message({ type: "status", source: "twelvedata", state: "live" }); socket.message({ type: "status", source: "sim", state: "stale" }); socket.message({ type: "tick", source: "twelvedata", symbol: "BTC/USD", time: 2, price: 3, seq: 1 }); expect(ticks).toHaveLength(0); expect(statuses).toContainEqual(expect.objectContaining({ stats: { sourceMismatch: 1 } })); feed.dispose(); });
});
