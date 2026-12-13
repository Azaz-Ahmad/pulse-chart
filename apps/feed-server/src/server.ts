import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createReadStream, existsSync, statSync } from "node:fs";
import { dirname, extname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, WebSocket } from "ws";
import type { Interval, Tick } from "@pulse/core";
import { readConfig } from "./config.js";
import { ServerSimulator } from "./simulator.js";
import { HistoryService } from "./history-service.js";
import { getTwelveDataRelay, type TwelveDataRelay, type TwelveDataSymbolStatus } from "./twelvedata.js";
import { Planner, PlannerDisabledError, PlannerProviderError, PlannerRateLimiter, PlannerValidationError } from "./planner.js";

const config = readConfig();
const simulator = new ServerSimulator();
const simulatorSymbols = new Map<string, string>();
const clients = new Map<WebSocket, { symbol: string; clientId: string; generation: number }>();
const symbolWatchers = new Map<string, number>();
const symbolLiveStatus = new Map<string, TwelveDataSymbolStatus>();
const sequences = new Map<string, number>();
const chaos = new Map<string, { action: string; n?: number; symbol?: string }>();
const historyRates = new Map<string, { startedAt: number; count: number }>();
const plannerRates = new PlannerRateLimiter();
const planner = new Planner({ provider: process.env.PLANNER_PROVIDER === "openai" ? "openai" : "groq", ...(process.env.PLANNER_BASE_URL ? { baseUrl: process.env.PLANNER_BASE_URL } : {}), ...(process.env.PLANNER_MODEL ? { model: process.env.PLANNER_MODEL } : {}), ...(process.env.PLANNER_FALLBACK_MODEL ? { fallbackModel: process.env.PLANNER_FALLBACK_MODEL } : {}), ...(process.env.PLANNER_PROVIDER === "openai" ? process.env.OPENAI_API_KEY ? { apiKey: process.env.OPENAI_API_KEY } : {} : process.env.GROQ_API_KEY ? { apiKey: process.env.GROQ_API_KEY } : {}) });
let plannerDaily = { date: "", count: 0 };
const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const mimeTypes: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".md": "text/plain; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };

const sourceFor = (symbol: string): "twelvedata" | "sim" => config.mode === "sim" || simulatorSymbols.has(symbol) ? "sim" : "twelvedata";
const sourceReason = (symbol: string): string | undefined => simulatorSymbols.get(symbol) ?? config.sourceReason;
const json = (response: ServerResponse, value: unknown, status = 200, headers: Record<string, string> = {}): void => { response.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", ...headers }); response.end(JSON.stringify(value)); };
const nextSequence = (symbol: string): number => { const next = (sequences.get(symbol) ?? 0) + 1; sequences.set(symbol, next); return next; };

function broadcast(message: unknown, symbol?: string): void { const encoded = JSON.stringify(message); for (const [client, subscription] of clients) if (!symbol || subscription.symbol === symbol) client.send(encoded); }
function addWatcher(symbol: string): void { symbolWatchers.set(symbol, (symbolWatchers.get(symbol) ?? 0) + 1); }
function removeWatcher(symbol: string): boolean { const count = Math.max(0, (symbolWatchers.get(symbol) ?? 1) - 1); if (count === 0) symbolWatchers.delete(symbol); else symbolWatchers.set(symbol, count); return count === 0; }
function broadcastTick(symbol: string, sourceTick: Tick): void { if (config.mode === "twelvedata" && sourceFor(symbol) !== "twelvedata") return; historyService.applyTick(symbol, sourceTick); const sequence = nextSequence(symbol); for (const [client, subscription] of clients) { if (subscription.symbol !== symbol) continue; const plan = chaos.get(subscription.clientId); if (plan && (plan.symbol === undefined || plan.symbol === symbol)) chaos.delete(subscription.clientId); if (plan?.action === "disconnect") { client.close(); continue; } const tick = { type: "tick", symbol, source: sourceFor(symbol), generation: subscription.generation, ...sourceTick, seq: sequence }; if (plan?.action === "gap") tick.time += (plan.n ?? 3) * 60_000; if (plan?.action === "out-of-order") tick.time -= (plan.n ?? 3) * 60_000; const count = plan?.action === "burst" ? Math.max(1, plan.n ?? 50) : plan?.action === "duplicate" ? 2 : 1; for (let index = 0; index < count; index += 1) client.send(JSON.stringify(tick)); } }
function switchSymbolToSimulator(symbol: string, reason: string): void { simulatorSymbols.set(symbol, reason); relay?.unsubscribe(symbol); broadcast({ type: "status", state: "stale", source: "sim", reason }, symbol); }
const relay: TwelveDataRelay | null = config.mode === "twelvedata" ? getTwelveDataRelay(config, (symbol, tick) => broadcastTick(symbol, tick), (state, reason) => { if (state === "reconnecting") void historyService.refreshLatest(symbolWatchers.keys()); for (const symbol of symbolWatchers.keys()) if (sourceFor(symbol) === "twelvedata") { const liveStatus = symbolLiveStatus.get(symbol); broadcast({ type: "status", state, source: "twelvedata", symbol, live: liveStatus?.live, reason: liveStatus?.live === false ? liveStatus.reason : reason }, symbol); } }, (status) => { const adjusted = isForexMarketClosed(status.symbol) ? { ...status, live: false, reason: "market closed" } : status; symbolLiveStatus.set(adjusted.symbol, adjusted); broadcast({ type: "symbol-status", ...adjusted }, adjusted.symbol); }) : null;

const historyService = new HistoryService(config, simulator, sourceFor, (symbol, reason) => switchSymbolToSimulator(symbol, reason));

async function handleHttp(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
  if (request.method === "GET" && url.pathname === "/health") { json(response, { ok: true, source: config.mode, planner: planner.healthLabel() }); return; }
  if (request.method === "POST" && url.pathname === "/ask/plan") { await handlePlannerRequest(request, response); return; }
  if (request.method === "GET" && url.pathname === "/history") {
    if (!allowHistory(request, response)) return;
    const symbol = url.searchParams.get("symbol") ?? config.symbols[0] ?? "BTC/USD";
    const interval = (url.searchParams.get("interval") ?? "1m") as Interval;
    const count = Math.min(5_000, Math.max(1, Number(url.searchParams.get("count") ?? 2_000)));
    const beforeParam = url.searchParams.get("before");
    const start = parseUtcDate(url.searchParams.get("start_date"));
    const end = parseUtcDate(url.searchParams.get("end_date"));
    const before = Number(beforeParam ?? Date.now());
    const latestPage = beforeParam === null && start === undefined && end === undefined;
    try {
      const result = await historyService.get({ symbol, count, interval, before, latestPage, ...(start === undefined ? {} : { start }), ...(end === undefined ? {} : { end }) });
      console.log(`history response symbol=${symbol} bars=${result.bars.length} cache=${result.cache} source=${result.source}`);
      json(response, result.bars, 200, { "X-History-Source": result.source, "X-Last-Bar": String(result.bars.at(-1)?.time ?? "") });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "history unavailable";
      const cache = typeof error === "object" && error !== null && "cache" in error ? String((error as { cache: unknown }).cache) : "miss";
      console.log(`history response symbol=${symbol} bars=0 cache=${cache}`);
      json(response, { error: "history unavailable", reason }, 502);
    }
    return;
  }
  if (request.method === "POST" && url.pathname === "/chaos" && process.env.NODE_ENV !== "production") {
    let body = ""; request.on("data", (chunk) => { body += chunk; }); request.on("end", () => { try { const value = JSON.parse(body) as { action: string; symbol?: string; n?: number; clientId?: string }; if (!value.clientId) { json(response, { error: "clientId is required" }, 400); return; } const symbol = value.symbol ?? config.symbols[0] ?? "BTC/USD"; chaos.set(value.clientId, value.n === undefined ? { action: value.action, symbol } : { action: value.action, n: value.n, symbol }); json(response, { ok: true, action: value.action, symbol }); } catch { json(response, { error: "invalid chaos request" }, 400); } }); return;
  }
  if (request.method === "GET") { const filePath = staticPath(url.pathname); if (filePath) { serveStatic(response, filePath); return; } }
  json(response, { error: "not found" }, 404);
}

const server = createServer((request, response) => { void handleHttp(request, response); });
const sockets = new WebSocketServer({ server, path: "/stream" });
sockets.on("connection", (client) => {
  if (clients.size >= 50) { client.close(1013, "too many clients"); return; }
  clients.set(client, { symbol: "", clientId: `server-${Date.now()}-${Math.random().toString(36).slice(2)}`, generation: 0 });
  client.on("message", (raw) => {
    try {
      const message = JSON.parse(raw.toString()) as { type: string; symbol: string; clientId?: string; generation?: number };
      if (message.type !== "subscribe") return;
      const previous = clients.get(client)?.symbol;
      if (previous && previous !== message.symbol && removeWatcher(previous) && relay && !config.symbols.includes(previous)) relay.unsubscribe(previous);
      if (!previous || previous !== message.symbol) addWatcher(message.symbol);
      const current = clients.get(client);
      clients.set(client, { symbol: message.symbol, clientId: message.clientId ?? current?.clientId ?? `server-${Date.now()}`, generation: message.generation ?? (current?.generation ?? 0) });
      if (relay && sourceFor(message.symbol) === "twelvedata" && !config.symbols.includes(message.symbol) && (symbolWatchers.get(message.symbol) ?? 0) === 1) relay.subscribe(message.symbol);
      const marketClosed = isForexMarketClosed(message.symbol);
      client.send(JSON.stringify({ type: "status", state: marketClosed ? "stale" : "live", source: sourceFor(message.symbol), generation: message.generation ?? current?.generation ?? 0, ...(marketClosed ? { reason: "market closed" } : sourceReason(message.symbol) ? { reason: sourceReason(message.symbol) } : {}) }));
      const liveStatus = symbolLiveStatus.get(message.symbol);
      if (liveStatus) client.send(JSON.stringify({ type: "symbol-status", ...liveStatus }));
      for (const configuredSymbol of config.symbols) { const configuredStatus = symbolLiveStatus.get(configuredSymbol); if (configuredStatus && configuredSymbol !== message.symbol) client.send(JSON.stringify({ type: "symbol-status", ...configuredStatus })); }
    } catch { /* Ignore malformed client messages. */ }
  });
  client.on("close", () => { const subscription = clients.get(client); if (subscription?.symbol && removeWatcher(subscription.symbol) && relay && !config.symbols.includes(subscription.symbol)) relay.unsubscribe(subscription.symbol); clients.delete(client); });
});
setInterval(() => { for (const symbol of config.symbols) if (sourceFor(symbol) === "sim") broadcastTick(symbol, simulator.tick(symbol)); }, 1_000);
setInterval(() => broadcast({ type: "heartbeat", t: Date.now() }), 5_000);
void historyService.seed(config.symbols).finally(() => { if (relay) for (const symbol of config.symbols) relay.subscribe(symbol); server.listen(config.port, "0.0.0.0", () => { console.log(config.mode === "twelvedata" ? "feed source: twelvedata" : `feed source: sim (reason: ${config.sourceReason})`); console.log(`feed-server listening on ${config.port} (${config.mode})`); }); });
void planner.initialize();
const shutdown = (): void => { relay?.close(); server.close(() => process.exit(0)); };
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("exit", () => relay?.close());

function parseUtcDate(value: string | null): number | undefined {
  if (value === null) return undefined;
  const parsed = Date.parse(`${value.replace(" ", "T")}Z`);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isForexMarketClosed(symbol: string): boolean {
  if (symbol !== "EUR/USD") return false;
  const day = new Date().getUTCDay();
  return day === 0 || day === 6;
}

function allowHistory(request: IncomingMessage, response: ServerResponse): boolean {
  const address = request.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ?? request.socket.remoteAddress ?? "unknown";
  const now = Date.now();
  const entry = historyRates.get(address);
  if (!entry || now - entry.startedAt >= 60_000) { historyRates.set(address, { startedAt: now, count: 1 }); return true; }
  if (entry.count >= 30) { json(response, { error: "rate limit exceeded", reason: "history limit is 30 requests per minute" }, 429); return false; }
  entry.count += 1;
  return true;
}

async function handlePlannerRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const address = request.headers["x-forwarded-for"]?.toString().split(",")[0]?.trim() ?? request.socket.remoteAddress ?? "unknown";
  const now = Date.now();
  if (!plannerRates.allow(address, now)) { json(response, { reason: "planner rate limit exceeded" }, 429); return; }
  const date = new Date(now).toISOString().slice(0, 10);
  if (plannerDaily.date !== date) plannerDaily = { date, count: 0 };
  const dailyCap = Math.max(1, Number(process.env.PLANNER_DAILY_CAP ?? 500));
  if (plannerDaily.count >= dailyCap) { json(response, { reason: "daily planner limit reached, rule-based answers still work" }, 429); return; }
  const body = await readBody(request);
  let value: unknown;
  try { value = JSON.parse(body); } catch { json(response, { reason: "invalid JSON" }, 400); return; }
  if (!isRecord(value) || typeof value.question !== "string" || value.question.length > 300 || typeof value.symbol !== "string" || typeof value.interval !== "string" || !isRecord(value.visibleRange) || typeof value.visibleRange.from !== "number" || typeof value.visibleRange.to !== "number") { json(response, { reason: "question, symbol, interval and visibleRange are required; question must be at most 300 characters" }, 400); return; }
  if (planner.healthLabel() === "disabled") { json(response, { reason: "planner disabled" }, 501); return; }
  plannerDaily.count += 1;
  const started = Date.now();
  try {
    const result = await planner.plan({ question: value.question, symbol: value.symbol, interval: value.interval as Interval, visibleRange: { from: value.visibleRange.from, to: value.visibleRange.to } });
    console.log(`planner request question_length=${value.question.length} model=${result.plan.model} latency_ms=${result.latencyMs} validation=ok tokens=${result.tokens}`);
    json(response, result.plan);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "planner error";
    const status = error instanceof PlannerValidationError ? 422 : error instanceof PlannerDisabledError ? 501 : error instanceof PlannerProviderError ? 503 : 500;
    console.log(`planner request question_length=${value.question.length} model=${planner.modelName()} latency_ms=${Date.now() - started} validation=${status === 422 ? "failed" : "provider-error"} tokens=0 reason=${reason}`);
    json(response, { reason }, status);
  }
}

function readBody(request: IncomingMessage): Promise<string> { return new Promise((resolveBody) => { let body = ""; request.on("data", (chunk) => { body += chunk; }); request.on("end", () => resolveBody(body)); }); }
function isRecord(value: unknown): value is Record<string, any> { return typeof value === "object" && value !== null && !Array.isArray(value); }

function staticPath(pathname: string): string | undefined {
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return undefined; }
  const segments = decoded.split("/").filter(Boolean);
  if (segments.some((segment) => segment === "." || segment === ".." || segment.startsWith("."))) return undefined;
  let root: string;
  let relativePath: string;
  if (decoded === "/" || decoded === "") return resolve(repositoryRoot, "apps/demo/dist/index.html");
  if (decoded === "/examples/" || decoded === "/examples") { root = resolve(repositoryRoot, "examples"); relativePath = "README.md"; }
  else if (decoded.startsWith("/examples/")) { root = resolve(repositoryRoot, "examples"); relativePath = decoded.slice("/examples/".length); }
  else if (decoded === "/benchmarks/browser.html") { root = resolve(repositoryRoot, "benchmarks"); relativePath = "browser.html"; }
  else if (decoded.startsWith("/lib/")) { root = resolve(repositoryRoot, "packages/chart/dist"); relativePath = decoded.slice("/lib/".length); }
  else if (decoded.startsWith("/assets/")) { root = resolve(repositoryRoot, "apps/demo/dist"); relativePath = decoded.slice(1); }
  else return undefined;
  const candidate = resolve(root, relativePath);
  const withinRoot = candidate === root || !relative(root, candidate).startsWith("..");
  return withinRoot && existsSync(candidate) && statSync(candidate).isFile() ? candidate : undefined;
}

function serveStatic(response: ServerResponse, filePath: string): void {
  response.writeHead(200, { "content-type": mimeTypes[extname(filePath).toLowerCase()] ?? "application/octet-stream", "cache-control": "no-store" });
  createReadStream(filePath).pipe(response);
}
