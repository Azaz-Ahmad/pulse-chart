import type { Bar, Tick } from "@pulse/core";

export interface FeedStatus { state: "live" | "reconnecting" | "disconnected" | "stale"; source: "twelvedata" | "sim"; symbol?: string | undefined; live?: boolean | undefined; reason?: string | undefined; lastEventTime?: number | undefined; stats?: Record<string, number>; message?: string | undefined; }
export interface FeedTick extends Tick { symbol: string; }
export interface FeedHistoryMeta { source: "memory" | "upstream"; lastBar?: number | undefined; cached?: boolean | undefined; }
export interface FeedOptions {
  url: string;
  symbol: string;
  onTick: (tick: FeedTick) => void;
  onStatus?: (status: FeedStatus) => void;
  onBackfill?: (bars: readonly Bar[], meta?: FeedHistoryMeta) => void;
  now?: () => number;
  WebSocket?: WebSocketConstructor;
  fetch?: typeof fetch;
  clientId?: string;
}
export interface FeedHandle { setSymbol(symbol: string): void; dispose(): void; resourceCount(): number; clientId(): string; }
export interface FeedSocket { readyState: number; onopen: (() => void) | null; onmessage: ((event: { data: string }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void; }
export interface WebSocketConstructor { new (url: string): FeedSocket; OPEN?: number; }

const OPEN = 1;

/** Creates a reconnect-safe feed client; transport is injected so ordering and failure modes are testable. */
export function createFeed(options: FeedOptions): FeedHandle {
  const now = options.now ?? (() => Date.now()); const WebSocketImpl = options.WebSocket ?? globalThis.WebSocket as unknown as WebSocketConstructor; const fetchImpl = options.fetch ?? globalThis.fetch; const clientId = options.clientId ?? `feed-${Math.random().toString(36).slice(2)}-${Date.now()}`;
  let symbol = options.symbol; let generation = 0; let socket: FeedSocket | null = null; let reconnectTimer: ReturnType<typeof setTimeout> | null = null; let watchdogTimer: ReturnType<typeof setTimeout> | null = null; let historyRetryTimer: ReturnType<typeof setTimeout> | null = null; let disposed = false; let attempts = 0; let lastSeq: number | undefined; let lastBarTime: number | undefined; let lastHistoryTime: number | undefined; let activeSource: FeedStatus["source"] = "sim"; let sourceLocked = false; let historyLoaded = false; let loadingHistory = false; let pendingTicks: FeedTick[] = []; let resourceCount = 0; const historyCache = new Map<string, Bar[]>(); const cacheKey = (value: string): string => `${value}:1m`;
  const status = (value: FeedStatus): void => options.onStatus?.(value);
  const setActiveSource = (source: FeedStatus["source"]): void => { if (sourceLocked && source === "twelvedata") return; if (activeSource !== source) pendingTicks = []; activeSource = source; };
  const clearWatchdog = (): void => { if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; resourceCount = Math.max(0, resourceCount - 1); } };
  const armWatchdog = (): void => { clearWatchdog(); watchdogTimer = setTimeout(() => { status({ state: "stale", source: "sim", lastEventTime: lastBarTime }); socket?.close(); }, 12_000); resourceCount += 1; };
  const historyUrl = (before?: number, range?: { start: number; end: number }): string => { const url = new URL(options.url); url.protocol = url.protocol === "wss:" ? "https:" : "http:"; url.pathname = "/history"; const params = new URLSearchParams({ symbol, interval: "1m" }); if (range) { params.set("start_date", formatUtcDate(range.start)); params.set("end_date", formatUtcDate(range.end)); } else { params.set("count", "2000"); if (before !== undefined) params.set("before", String(before)); } url.search = params.toString(); return url.toString(); };
  const flushPending = (requestGeneration: number): void => { if (requestGeneration !== generation) return; loadingHistory = false; const buffered = pendingTicks; pendingTicks = []; for (const tick of buffered) options.onTick(tick); };
  const requestBackfill = async (requestGeneration: number, retry = 0, before?: number, range?: { start: number; end: number }): Promise<void> => { if (disposed || requestGeneration !== generation) return; if (!fetchImpl) { flushPending(requestGeneration); return; } let retrying = false; try { const response = await fetchHistory(fetchImpl, historyUrl(before, range)); const payload = await response.json() as unknown; if (requestGeneration !== generation || disposed) return; if (!response.ok) throw new Error(historyReason(payload, `HTTP ${response.status}`)); if (!Array.isArray(payload)) throw new Error(historyReason(payload, "history response was not an array")); const bars = payload as Bar[]; const filtered = historyLoaded && lastHistoryTime !== undefined ? bars.filter((bar) => bar.time > lastHistoryTime!) : bars; if (filtered.length === 0 && (range || historyLoaded)) { status({ state: "live", source: activeSource, symbol, lastEventTime: lastBarTime }); return; } if (filtered.length === 0) throw new Error("empty response"); const prior = historyCache.get(cacheKey(symbol)) ?? []; const merged = [...prior, ...bars].sort((left, right) => left.time - right.time).filter((bar, index, all) => index === 0 || bar.time !== all[index - 1]!.time).slice(-2_000); historyCache.set(cacheKey(symbol), merged); while (historyCache.size > 3) historyCache.delete(historyCache.keys().next().value!); const sourceHeader = response.headers?.get?.("X-History-Source"); options.onBackfill?.(filtered, { source: sourceHeader === "memory" ? "memory" : "upstream", lastBar: bars.at(-1)?.time }); lastHistoryTime = bars.at(-1)?.time ?? lastHistoryTime; historyLoaded = true; status({ state: "live", source: activeSource, symbol, lastEventTime: lastBarTime }); } catch (error) { if (range) { const reason = error instanceof Error ? error.message : "request failed"; status({ state: "live", source: activeSource, symbol, reason: `gap backfill unavailable: ${reason}`, lastEventTime: lastBarTime }); } else if (retry < 1 && !disposed) { retrying = true; historyRetryTimer = setTimeout(() => { historyRetryTimer = null; void requestBackfill(requestGeneration, retry + 1, before, range); }, 2_000); } else { const reason = error instanceof Error ? error.message : "request failed"; const message = reason.startsWith("history unavailable:") ? reason : `history unavailable: ${reason}`; sourceLocked = true; setActiveSource("sim"); pendingTicks = []; status({ state: "stale", source: "sim", symbol, reason: message, lastEventTime: lastBarTime, message }); options.onBackfill?.([]); } } finally { if (!retrying) flushPending(requestGeneration); } };
  const connect = (): void => {
    if (disposed) return;
    if (socket && (socket.readyState === OPEN || socket.readyState === 0)) return;
    status({ state: attempts ? "reconnecting" : "live", source: "sim", lastEventTime: lastBarTime });
    const connection = new WebSocketImpl(options.url);
    socket = connection;
    resourceCount += 1;
    connection.onopen = () => {
      if (socket !== connection) return;
      const openedGeneration = generation;
      attempts = 0;
      loadingHistory = true;
      pendingTicks = [];
      connection.send(JSON.stringify({ type: "subscribe", symbol, clientId, generation: openedGeneration }));
      status({ state: "live", source: "sim", lastEventTime: lastBarTime });
      status({ state: "live", source: activeSource, symbol, message: "loading history…", lastEventTime: lastBarTime });
      void requestBackfill(openedGeneration, 0, historyLoaded ? now() : undefined);
      armWatchdog();
    };
    connection.onmessage = (event) => {
      if (socket !== connection) return;
      armWatchdog();
      try {
        const message = JSON.parse(event.data) as { type: string; symbol?: string; time?: number; price?: number; volume?: number; seq?: number; generation?: number; state?: FeedStatus["state"]; source?: FeedStatus["source"]; live?: boolean; reason?: string; t?: number };
        if (message.generation !== undefined && message.generation !== generation) return;
        if (message.type === "symbol-status" && message.symbol !== undefined) { if (message.symbol === symbol) setActiveSource("twelvedata"); status({ state: message.live === false ? "stale" : "live", source: message.symbol === symbol ? activeSource : "twelvedata", symbol: message.symbol, live: message.live, reason: message.reason, message: message.symbol === symbol && loadingHistory ? "loading history…" : message.reason, lastEventTime: lastBarTime }); return; }
        if (message.type === "status") { setActiveSource(message.source ?? "sim"); status({ state: message.state ?? "live", source: activeSource, symbol: message.symbol, live: message.live, reason: message.reason, message: loadingHistory ? "loading history…" : message.reason, lastEventTime: lastBarTime }); return; }
        if (message.type !== "tick" || message.symbol !== symbol || message.time === undefined || message.price === undefined) return;
        if (message.source !== undefined && message.source !== activeSource) { status({ state: "live", source: activeSource, symbol, reason: `source mismatch: dropped ${message.source} tick`, stats: { sourceMismatch: 1 }, lastEventTime: lastBarTime }); return; }
        if (message.seq !== undefined && lastSeq !== undefined) {
          if (message.seq === lastSeq) { status({ state: "live", source: "sim", lastEventTime: lastBarTime, stats: { duplicate: 1 } }); return; }
          if (message.seq < lastSeq) status({ state: "live", source: "sim", lastEventTime: lastBarTime, stats: { reordered: 1 } });
          lastSeq = message.seq;
        } else if (message.seq !== undefined) lastSeq = message.seq;
        lastBarTime = message.time;
        const tick: FeedTick = { symbol, time: message.time, price: message.price, ...(message.volume === undefined ? {} : { volume: message.volume }), ...(message.seq === undefined ? {} : { seq: message.seq }) };
        if (loadingHistory) pendingTicks.push(tick);
        else if (historyLoaded && lastHistoryTime !== undefined && message.time > lastHistoryTime + 60_000) { loadingHistory = true; pendingTicks.push(tick); void requestBackfill(generation, 0, undefined, { start: lastHistoryTime, end: message.time }); }
        else options.onTick(tick);
      } catch { status({ state: "reconnecting", source: "sim", lastEventTime: lastBarTime }); }
    };
    connection.onclose = () => {
      resourceCount = Math.max(0, resourceCount - 1);
      if (socket !== connection) return;
      clearWatchdog();
      socket = null;
      if (disposed) return;
      loadingHistory = false;
      pendingTicks = [];
      status({ state: "reconnecting", source: "sim", lastEventTime: lastBarTime });
      const delay = Math.min(30_000, 1_000 * 2 ** attempts) * (0.8 + Math.random() * 0.4);
      attempts += 1;
      reconnectTimer = setTimeout(connect, delay);
      resourceCount += 1;
    };
    connection.onerror = () => { if (socket === connection) connection.close(); };
  };
  const setSymbol = (nextSymbol: string): void => { if (nextSymbol === symbol) return; generation += 1; symbol = nextSymbol; lastSeq = undefined; lastHistoryTime = undefined; sourceLocked = false; activeSource = "sim"; historyLoaded = false; loadingHistory = true; pendingTicks = []; clearWatchdog(); if (historyRetryTimer) clearTimeout(historyRetryTimer); historyRetryTimer = null; const cached = historyCache.get(cacheKey(symbol)); if (cached?.length) { lastHistoryTime = cached.at(-1)?.time; historyLoaded = true; options.onBackfill?.(cached, { source: "memory", cached: true, lastBar: lastHistoryTime }); } if (socket?.readyState === OPEN) { socket.send(JSON.stringify({ type: "subscribe", symbol, clientId, generation })); void requestBackfill(generation, 0, historyLoaded ? now() : undefined); } else connect(); };
  const dispose = (): void => { if (disposed) return; disposed = true; if (reconnectTimer) clearTimeout(reconnectTimer); if (historyRetryTimer) clearTimeout(historyRetryTimer); clearWatchdog(); socket?.close(); socket = null; resourceCount = 0; };
  connect(); return { setSymbol, dispose, resourceCount: () => resourceCount, clientId: () => clientId };
}

function formatUtcDate(time: number): string { return new Date(time).toISOString().replace("T", " ").slice(0, 19); }

function historyReason(payload: unknown, fallback: string): string {
  if (typeof payload === "object" && payload !== null) {
    const value = payload as { reason?: unknown; message?: unknown; error?: unknown };
    if (typeof value.reason === "string") return value.reason;
    if (typeof value.message === "string") return value.message;
    if (typeof value.error === "string") return value.error;
  }
  return fallback;
}

async function fetchHistory(fetchImpl: typeof fetch, url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    return await fetchImpl(url, { signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new Error("history request timed out after 15s");
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
