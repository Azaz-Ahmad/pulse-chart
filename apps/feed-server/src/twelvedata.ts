import { WebSocket } from "ws";
import type { Interval, Tick } from "@pulse/core";
import type { FeedServerConfig } from "./config.js";

/** Converts the chart's interval vocabulary to Twelve Data's API vocabulary. */
export function twelveDataInterval(interval: Interval): string {
  const names: Record<Interval, string> = { "1m": "1min", "5m": "5min", "15m": "15min", "1h": "1h", "4h": "4h", "1d": "1day" };
  return names[interval];
}

export interface TwelveDataPriceEvent { symbol?: string; timestamp?: number; price?: number; volume?: number; }
export interface NormalizedTwelveDataTick extends Tick { receivedAt: number; upstreamTimestamp: number; }

/** Normalizes minute-granular upstream prices and drops only consecutive identical events. */
export class TwelveDataNormalizer {
  private readonly lastKeys = new Map<string, string>();
  public duplicates = 0;
  public normalize(event: TwelveDataPriceEvent, receivedAt: number): NormalizedTwelveDataTick | null {
    if (!event.symbol || event.timestamp === undefined || event.price === undefined) return null;
    const key = `${event.timestamp}:${event.price}`;
    if (this.lastKeys.get(event.symbol) === key) { this.duplicates += 1; return null; }
    this.lastKeys.set(event.symbol, key);
    return { time: event.timestamp * 1000, price: event.price, receivedAt, upstreamTimestamp: event.timestamp, ...(event.volume === undefined ? {} : { volume: event.volume }) };
  }
}

export class TwelveDataRelay {
  private socket: WebSocket | null = null;
  private retry = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private readonly symbols = new Set<string>();
  private readonly normalizer = new TwelveDataNormalizer();
  public constructor(private readonly config: FeedServerConfig, private readonly onTick: (symbol: string, tick: Tick) => void, private readonly onStatus: (state: "reconnecting" | "stale", reason: string) => void = () => {}) {}
  public subscribe(symbol: string): void { this.symbols.add(symbol); this.ensureConnected(); this.sendSubscribe(symbol, "subscribe"); }
  public unsubscribe(symbol: string): void { this.symbols.delete(symbol); this.sendSubscribe(symbol, "unsubscribe"); }
  public close(): void { if (this.reconnectTimer) clearTimeout(this.reconnectTimer); if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); this.socket?.close(); this.socket = null; }
  private ensureConnected(): void { if (this.socket) return; const socket = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(this.config.apiKey ?? "")}`); this.socket = socket; socket.on("open", () => { this.retry = 0; for (const symbol of this.symbols) this.sendSubscribe(symbol, "subscribe"); this.heartbeatTimer = setInterval(() => socket.send(JSON.stringify({ action: "heartbeat" })), 10_000); }); socket.on("message", (raw) => this.handleMessage(raw.toString())); socket.on("close", (code, reason) => { this.socket = null; if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); if (this.symbols.size > 0) { const detail = reason.toString() || "no reason"; console.log(`twelvedata close code=${code} reason=${detail}`); const closeReason = `live unavailable: upstream connection closed (${code})`; this.onStatus("reconnecting", closeReason); const delay = Math.min(30_000, 1_000 * 2 ** this.retry) * (0.8 + Math.random() * 0.4); this.retry += 1; this.reconnectTimer = setTimeout(() => this.ensureConnected(), delay); } }); socket.on("error", (error) => { const reason = error instanceof Error ? error.message : "upstream connection error"; this.onStatus("stale", `live unavailable: ${reason}`); socket.close(); }); }
  private sendSubscribe(symbol: string, action: "subscribe" | "unsubscribe"): void { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ action, params: { symbols: symbol } })); }
  private handleMessage(raw: string): void { try { const message = JSON.parse(raw) as { event?: string; status?: string; code?: number | string; message?: string; fails?: unknown; symbol?: string; price?: number; timestamp?: number; volume?: number }; const eventType = message.event ?? message.status ?? "unknown"; const failedPayload = message.fails && typeof message.fails === "object" ? message.fails as { reason?: unknown; message?: unknown } : undefined; const failure = typeof message.fails === "string" ? message.fails : typeof failedPayload?.reason === "string" ? failedPayload.reason : typeof failedPayload?.message === "string" ? failedPayload.message : message.message ?? (message.fails ? "subscription failed" : undefined); if (eventType === "heartbeat") { console.debug(`twelvedata event=${eventType}`); return; } if (message.event !== "price" && message.event !== "subscribe-status" && message.event !== "fails") { console.debug(`twelvedata unknown event=${eventType}`); return; } console.log(`twelvedata event=${eventType}${message.status ? ` status=${message.status}` : ""}${message.code ? ` code=${message.code}` : ""}${failure ? ` message=${failure}` : ""}`); if (message.event === "price") { const tick = this.normalizer.normalize(message, Date.now()); if (tick) this.onTick(message.symbol!, tick); return; } if (message.event === "fails" || message.fails || message.code) { this.onStatus("stale", `live unavailable: ${failure ?? "subscription failed"}`); this.socket?.close(); } } catch { console.debug("twelvedata message: invalid payload"); } }
}
