import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { intervalMs, type Bar, type Interval, type Tick } from "@pulse/core";
import { readConfig } from "./config.js";
import { ServerSimulator } from "./simulator.js";
import { getTwelveDataRelay, twelveDataInterval, type TwelveDataRelay, type TwelveDataSymbolStatus } from "./twelvedata.js";

interface HistoryCacheEntry { bars?: Bar[]; error?: string; expiresAt: number; }

const config = readConfig();
const simulator = new ServerSimulator();
const historyCache = new Map<string, HistoryCacheEntry>();
const simulatorSymbols = new Map<string, string>();
const clients = new Map<WebSocket, { symbol: string }>();
const symbolWatchers = new Map<string, number>();
const symbolLiveStatus = new Map<string, TwelveDataSymbolStatus>();
const sequences = new Map<string, number>();
const chaos = new Map<string, { action: string; n?: number }>();

const sourceFor = (symbol: string): "twelvedata" | "sim" => config.mode === "sim" || simulatorSymbols.has(symbol) ? "sim" : "twelvedata";
const sourceReason = (symbol: string): string | undefined => simulatorSymbols.get(symbol) ?? config.sourceReason;
const json = (response: ServerResponse, value: unknown, status = 200): void => { response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*" }); response.end(JSON.stringify(value)); };
const nextSequence = (symbol: string): number => { const next = (sequences.get(symbol) ?? 0) + 1; sequences.set(symbol, next); return next; };

function broadcast(message: unknown, symbol?: string): void { const encoded = JSON.stringify(message); for (const [client, subscription] of clients) if (!symbol || subscription.symbol === symbol) client.send(encoded); }
function addWatcher(symbol: string): void { symbolWatchers.set(symbol, (symbolWatchers.get(symbol) ?? 0) + 1); }
function removeWatcher(symbol: string): boolean { const count = Math.max(0, (symbolWatchers.get(symbol) ?? 1) - 1); if (count === 0) symbolWatchers.delete(symbol); else symbolWatchers.set(symbol, count); return count === 0; }
function broadcastTick(symbol: string, sourceTick: Tick): void { if (config.mode === "twelvedata" && sourceFor(symbol) !== "twelvedata") return; const plan = chaos.get(symbol); if (plan) chaos.delete(symbol); const tick = { type: "tick", symbol, source: sourceFor(symbol), ...sourceTick, seq: nextSequence(symbol) }; if (plan?.action === "disconnect") { for (const [client, subscription] of clients) if (subscription.symbol === symbol) client.close(); return; } if (plan?.action === "gap") tick.time += (plan.n ?? 3) * 60_000; if (plan?.action === "out-of-order") tick.time -= (plan.n ?? 3) * 60_000; const count = plan?.action === "burst" ? Math.max(1, plan.n ?? 50) : plan?.action === "duplicate" ? 2 : 1; for (let index = 0; index < count; index += 1) broadcast(tick, symbol); }
function cacheKey(symbol: string, interval: Interval, before: number, count: number): string { return `${symbol}:${interval}:${before}:${count}`; }
function cacheResult(key: string, entry: HistoryCacheEntry): void { historyCache.set(key, entry); }
function cachedHistory(key: string): HistoryCacheEntry | undefined { const entry = historyCache.get(key); if (!entry || entry.expiresAt <= Date.now()) { historyCache.delete(key); return undefined; } return entry; }
function simulatedHistory(symbol: string, count: number, before: number, interval: Interval): Bar[] { return simulator.history(symbol, count, before, intervalMs(interval)); }
function switchSymbolToSimulator(symbol: string, reason: string): void { simulatorSymbols.set(symbol, reason); relay?.unsubscribe(symbol); broadcast({ type: "status", state: "stale", source: "sim", reason }, symbol); }
const relay: TwelveDataRelay | null = config.mode === "twelvedata" ? getTwelveDataRelay(config, (symbol, tick) => broadcastTick(symbol, tick), (state, reason) => { for (const symbol of symbolWatchers.keys()) if (sourceFor(symbol) === "twelvedata") { const liveStatus = symbolLiveStatus.get(symbol); broadcast({ type: "status", state, source: "twelvedata", symbol, live: liveStatus?.live, reason: liveStatus?.live === false ? liveStatus.reason : reason }, symbol); } }, (status) => { symbolLiveStatus.set(status.symbol, status); broadcast({ type: "symbol-status", ...status }, status.symbol); }) : null;

async function twelveDataHistory(symbol: string, count: number, interval: Interval, before?: number): Promise<Bar[]> {
  const endpoint = new URL("https://api.twelvedata.com/time_series");
  const params = new URLSearchParams({ symbol, interval: twelveDataInterval(interval), outputsize: String(count), timezone: "UTC", order: "ASC", apikey: config.apiKey! });
  if (before !== undefined) params.set("end_date", new Date(before).toISOString().replace("T", " ").slice(0, 19));
  endpoint.search = params.toString();
  const loggedEndpoint = new URL(endpoint);
  loggedEndpoint.searchParams.set("apikey", "<redacted>");
  console.log(`twelvedata history request ${loggedEndpoint.toString()}`);
  const upstream = await fetch(endpoint);
  console.log(`twelvedata history status=${upstream.status} symbol=${symbol}`);
  const result = await upstream.json() as { values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>; code?: number | string; message?: string };
  if (result.code || result.message) console.log(`twelvedata history response${result.code ? ` code=${result.code}` : ""}${result.message ? ` message=${result.message}` : ""}`);
  if (!upstream.ok || result.code || result.message || !result.values?.length) throw new Error(result.message ?? `HTTP ${upstream.status}`);
  return result.values.map((value) => ({ time: Date.parse(value.datetime.endsWith("Z") ? value.datetime : `${value.datetime.replace(" ", "T")}Z`), open: Number(value.open), high: Number(value.high), low: Number(value.low), close: Number(value.close), ...(value.volume === undefined ? {} : { volume: Number(value.volume) }) }));
}

async function history(symbol: string, count: number, before: number, interval: Interval, latestPage = before >= Date.now() - intervalMs(interval)): Promise<Bar[]> {
  const key = cacheKey(symbol, interval, before, count);
  if (sourceFor(symbol) === "sim") { const bars = simulatedHistory(symbol, count, before, interval); cacheResult(key, { bars, expiresAt: Date.now() + (latestPage ? intervalMs(interval) : 60_000) }); return bars; }
  const cached = cachedHistory(key);
  if (cached && (!latestPage || cached.error)) { if (cached.error) throw new Error(cached.error); return cached.bars ?? []; }
  try { const bars = await twelveDataHistory(symbol, count, interval, latestPage ? undefined : before); cacheResult(key, { bars, expiresAt: Date.now() + (latestPage ? intervalMs(interval) : 60_000) }); return bars; } catch (error) { const reason = error instanceof Error ? error.message : "request failed"; cacheResult(key, { error: reason, expiresAt: Date.now() + 30_000 }); switchSymbolToSimulator(symbol, `upstream error ${reason}`); throw error; }
}

async function handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (request.method === "GET" && url.pathname === "/history") {
    const symbol = url.searchParams.get("symbol") ?? config.symbols[0] ?? "BTC/USD";
    const interval = (url.searchParams.get("interval") ?? "1m") as Interval;
    const count = Math.min(5_000, Math.max(1, Number(url.searchParams.get("count") ?? 2_000)));
    const beforeParam = url.searchParams.get("before");
    const before = Number(beforeParam ?? Date.now());
    try { json(response, await history(symbol, count, before, interval, beforeParam === null)); } catch (error) { const reason = error instanceof Error ? error.message : "history unavailable"; console.log(`twelvedata history error: ${reason}`); json(response, { error: "history unavailable", reason }, 502); }
    return;
  }
  if (request.method === "POST" && url.pathname === "/chaos" && process.env.NODE_ENV !== "production") {
    let body = ""; request.on("data", (chunk) => { body += chunk; }); request.on("end", () => { try { const value = JSON.parse(body) as { action: string; symbol?: string; n?: number }; const symbol = value.symbol ?? config.symbols[0] ?? "BTC/USD"; chaos.set(symbol, value.n === undefined ? { action: value.action } : { action: value.action, n: value.n }); json(response, { ok: true, action: value.action, symbol }); } catch { json(response, { error: "invalid chaos request" }, 400); } }); return;
  }
  json(response, { error: "not found" }, 404);
}

const server = createServer((request, response) => { void handleHttp(request, response); });
const sockets = new WebSocketServer({ server, path: "/stream" });
sockets.on("connection", (client) => {
  clients.set(client, { symbol: "" });
  client.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString()) as { type: string; symbol: string };
      if (message.type !== "subscribe") return;
      const previous = clients.get(client)?.symbol;
      if (previous && previous !== message.symbol && removeWatcher(previous) && relay) relay.unsubscribe(previous);
      if (!previous || previous !== message.symbol) addWatcher(message.symbol);
      clients.set(client, { symbol: message.symbol });
      if (relay && sourceFor(message.symbol) === "twelvedata" && (symbolWatchers.get(message.symbol) ?? 0) === 1) relay.subscribe(message.symbol);
      client.send(JSON.stringify({ type: "status", state: "live", source: sourceFor(message.symbol), ...(sourceReason(message.symbol) ? { reason: sourceReason(message.symbol) } : {}) }));
      const liveStatus = symbolLiveStatus.get(message.symbol);
      if (liveStatus) client.send(JSON.stringify({ type: "symbol-status", ...liveStatus }));
    } catch { /* Ignore malformed client messages. */ }
  });
  client.on("close", () => { const subscription = clients.get(client); if (subscription?.symbol && removeWatcher(subscription.symbol) && relay) relay.unsubscribe(subscription.symbol); clients.delete(client); });
});
setInterval(() => { for (const symbol of config.symbols) if (sourceFor(symbol) === "sim") broadcastTick(symbol, simulator.tick(symbol)); }, 1_000);
setInterval(() => broadcast({ type: "heartbeat", t: Date.now() }), 5_000);
server.listen(config.port, () => { console.log(config.mode === "twelvedata" ? "feed source: twelvedata" : `feed source: sim (reason: ${config.sourceReason})`); console.log(`feed-server listening on ${config.port} (${config.mode})`); });
const shutdown = (): void => { relay?.close(); server.close(() => process.exit(0)); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => relay?.close());
