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
export interface TwelveDataSymbolStatus { symbol: string; live: boolean; reason?: string; }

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
  private failedAttempts = 0;
  private connectionId = 0;
  private stopping = false;
  private lastFailureReason = "upstream connection closed";
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private readonly symbols = new Set<string>();
  private readonly normalizer = new TwelveDataNormalizer();
  public constructor(private readonly config: FeedServerConfig, private readonly onTick: (symbol: string, tick: Tick) => void, private readonly onStatus: (state: "reconnecting" | "stale", reason: string) => void = () => {}, private readonly onSymbolStatus: (status: TwelveDataSymbolStatus) => void = () => {}) {}
  public subscribe(symbol: string): void { this.stopping = false; this.symbols.add(symbol); this.ensureConnected(); this.sendSymbols("subscribe", [...this.symbols]); }
  public unsubscribe(symbol: string): void { this.symbols.delete(symbol); this.sendSymbols("unsubscribe", [symbol]); }
  public close(): void { this.stopping = true; if (this.reconnectTimer) clearTimeout(this.reconnectTimer); if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); this.reconnectTimer = null; this.heartbeatTimer = null; this.socket?.close(); this.socket = null; }
  private ensureConnected(): void { if (this.stopping || this.socket || this.reconnectTimer || this.symbols.size === 0) return; const connectionId = ++this.connectionId; console.log(`upstream #${connectionId} connecting`); const socket = new WebSocket(`wss://ws.twelvedata.com/v1/quotes/price?apikey=${encodeURIComponent(this.config.apiKey ?? "")}`); this.socket = socket; socket.on("open", () => { console.log(`upstream #${connectionId} open`); this.sendSymbols("subscribe", [...this.symbols]); this.heartbeatTimer = setInterval(() => socket.send(JSON.stringify({ action: "heartbeat" })), 10_000); }); socket.on("message", (raw) => this.handleMessage(raw.toString(), connectionId)); socket.on("close", (code, reason) => { this.socket = null; if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; const detail = reason.toString() || "no reason"; console.log(`upstream #${connectionId} closed ${code} ${detail}`); if (this.stopping || this.symbols.size === 0) return; this.failedAttempts += 1; const closeReason = `live unavailable: ${this.lastFailureReason} (close ${code})`; this.onStatus(this.failedAttempts >= 3 ? "stale" : "reconnecting", closeReason); const delay = Math.min(60_000, 2_000 * 2 ** Math.max(0, this.failedAttempts - 1)) * (0.8 + Math.random() * 0.4); this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.ensureConnected(); }, delay); }); socket.on("error", (error) => { this.lastFailureReason = error instanceof Error ? error.message : "upstream connection error"; socket.close(); }); }
  private sendSymbols(action: "subscribe" | "unsubscribe", symbols: string[]): void { if (this.socket?.readyState === WebSocket.OPEN && symbols.length > 0) { const joined = symbols.join(","); this.socket.send(JSON.stringify({ action, params: { symbols: joined } })); if (action === "subscribe") console.log(`upstream #${this.connectionId} subscribed [${joined}]`); } }
  private handleMessage(raw: string, connectionId: number): void { try { const message = JSON.parse(raw) as { event?: string; status?: string; code?: number | string; message?: string; fails?: unknown; success?: unknown; symbol?: string; price?: number; timestamp?: number; volume?: number }; const eventType = message.event ?? message.status ?? "unknown"; const failedPayload = message.fails && typeof message.fails === "object" ? message.fails as { reason?: unknown; message?: unknown } : undefined; const failure = typeof message.fails === "string" ? message.fails : typeof failedPayload?.reason === "string" ? failedPayload.reason : typeof failedPayload?.message === "string" ? failedPayload.message : message.message ?? (message.fails ? "subscription failed" : undefined); if (eventType === "heartbeat") { console.debug(`twelvedata event=${eventType}`); return; } if (message.event !== "price" && message.event !== "subscribe-status" && message.event !== "fails") { console.debug(`twelvedata unknown event=${eventType}`); return; } if (message.event === "subscribe-status") { console.log(`upstream #${connectionId} subscribe-status ${JSON.stringify({ status: message.status, success: message.success ?? [], fails: message.fails ?? [] })}`); for (const item of symbolEntries(message.success)) if (item.symbol) this.onSymbolStatus({ symbol: item.symbol, live: true }); for (const item of symbolEntries(message.fails)) if (item.symbol) this.onSymbolStatus({ symbol: item.symbol, live: false, reason: symbolFailure(item) }); if (message.status === "ok") { this.failedAttempts = 0; this.retry = 0; this.lastFailureReason = "upstream connection closed"; console.log(`upstream #${connectionId} subscribed [${[...this.symbols].join(",")}]`); } return; } console.log(`twelvedata event=${eventType}${message.status ? ` status=${message.status}` : ""}${message.code ? ` code=${message.code}` : ""}${failure ? ` message=${failure}` : ""}`); if (message.event === "price") { const tick = this.normalizer.normalize(message, Date.now()); if (tick) this.onTick(message.symbol!, tick); return; } if (message.event === "fails") this.onStatus("stale", `live unavailable: ${failure ?? "subscription failed"}`); } catch { console.debug("twelvedata message: invalid payload"); } }
}

function symbolEntries(value: unknown): Array<{ symbol?: string; message?: string; reason?: string; code?: string | number }> { return Array.isArray(value) ? value.filter((item): item is { symbol?: string; message?: string; reason?: string; code?: string | number } => typeof item === "object" && item !== null) : []; }
function symbolFailure(item: { message?: string; reason?: string; code?: string | number }): string { return item.reason ?? item.message ?? (item.code === undefined ? "subscription failed" : `subscription failed (${item.code})`); }

let sharedRelay: TwelveDataRelay | null = null;

/** Returns the one upstream relay for this process so API-key connection limits are never exceeded. */
export function getTwelveDataRelay(config: FeedServerConfig, onTick: (symbol: string, tick: Tick) => void, onStatus: (state: "reconnecting" | "stale", reason: string) => void, onSymbolStatus: (status: TwelveDataSymbolStatus) => void): TwelveDataRelay {
  sharedRelay ??= new TwelveDataRelay(config, onTick, onStatus, onSymbolStatus);
  return sharedRelay;
}
