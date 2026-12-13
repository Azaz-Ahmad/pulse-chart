import { WebSocket } from "ws";
import type { Tick } from "@pulse/core";
import type { FeedServerConfig } from "./config.js";

export class TwelveDataRelay {
  private socket: WebSocket | null = null;
  private retry = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private readonly symbols = new Set<string>();
  public constructor(private readonly config: FeedServerConfig, private readonly onTick: (symbol: string, tick: Tick) => void) {}
  public subscribe(symbol: string): void { this.symbols.add(symbol); this.ensureConnected(); this.sendSubscribe(symbol, "subscribe"); }
  public unsubscribe(symbol: string): void { this.symbols.delete(symbol); this.sendSubscribe(symbol, "unsubscribe"); }
  public close(): void { if (this.reconnectTimer) clearTimeout(this.reconnectTimer); if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); this.socket?.close(); this.socket = null; }
  private ensureConnected(): void { if (this.socket) return; const socket = new WebSocket("wss://ws.twelvedata.com/v1/quotes/price"); this.socket = socket; socket.on("open", () => { this.retry = 0; for (const symbol of this.symbols) this.sendSubscribe(symbol, "subscribe"); this.heartbeatTimer = setInterval(() => socket.send(JSON.stringify({ action: "heartbeat" })), 10_000); }); socket.on("message", (raw) => this.handleMessage(raw.toString())); socket.on("close", () => { this.socket = null; if (this.heartbeatTimer) clearInterval(this.heartbeatTimer); if (this.symbols.size > 0) { const delay = Math.min(30_000, 1_000 * 2 ** this.retry) * (0.8 + Math.random() * 0.4); this.retry += 1; this.reconnectTimer = setTimeout(() => this.ensureConnected(), delay); } }); socket.on("error", () => socket.close()); }
  private sendSubscribe(symbol: string, action: "subscribe" | "unsubscribe"): void { if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ action, params: { symbols: symbol }, authorization: this.config.apiKey })); }
  private handleMessage(raw: string): void { try { const message = JSON.parse(raw) as { event?: string; status?: string; code?: number | string; message?: string; symbol?: string; price?: number; timestamp?: number; volume?: number }; if (message.event === "price" && message.symbol && message.price !== undefined) this.onTick(message.symbol, { time: (message.timestamp ?? Date.now()) * (message.timestamp && message.timestamp < 10_000_000_000 ? 1000 : 1), price: message.price, ...(message.volume === undefined ? {} : { volume: message.volume }) }); else if (message.event || message.status || message.code || message.message) console.log(`twelvedata ${message.event ?? "status"}: ${message.status ?? "received"}${message.code ? ` code=${message.code}` : ""}${message.message ? ` message=${message.message}` : ""}`); } catch { console.log("twelvedata message: invalid payload"); } }
}
