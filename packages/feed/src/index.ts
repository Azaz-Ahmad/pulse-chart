import type { Bar, Tick } from "@pulse/core";

export interface FeedStatus { state: "live" | "reconnecting" | "disconnected" | "stale"; source: "twelvedata" | "sim"; reason?: string | undefined; lastEventTime?: number | undefined; stats?: Record<string, number>; message?: string | undefined; }
export interface FeedTick extends Tick { symbol: string; }
export interface FeedOptions {
  url: string;
  symbol: string;
  onTick: (tick: FeedTick) => void;
  onStatus?: (status: FeedStatus) => void;
  onBackfill?: (bars: readonly Bar[]) => void;
  now?: () => number;
  WebSocket?: WebSocketConstructor;
  fetch?: typeof fetch;
}
export interface FeedHandle { setSymbol(symbol: string): void; dispose(): void; resourceCount(): number; }
export interface FeedSocket { readyState: number; onopen: (() => void) | null; onmessage: ((event: { data: string }) => void) | null; onclose: (() => void) | null; onerror: (() => void) | null; send(data: string): void; close(): void; }
export interface WebSocketConstructor { new (url: string): FeedSocket; OPEN?: number; }

const OPEN = 1;

/** Creates a reconnect-safe feed client; transport is injected so ordering and failure modes are testable. */
export function createFeed(options: FeedOptions): FeedHandle {
  const now = options.now ?? (() => Date.now()); const WebSocketImpl = options.WebSocket ?? globalThis.WebSocket as unknown as WebSocketConstructor; const fetchImpl = options.fetch ?? globalThis.fetch;
  let symbol = options.symbol; let generation = 0; let socket: FeedSocket | null = null; let reconnectTimer: ReturnType<typeof setTimeout> | null = null; let watchdogTimer: ReturnType<typeof setTimeout> | null = null; let historyRetryTimer: ReturnType<typeof setTimeout> | null = null; let disposed = false; let attempts = 0; let lastSeq: number | undefined; let lastBarTime: number | undefined; let loadingHistory = false; let pendingTicks: FeedTick[] = []; let resourceCount = 0;
  const status = (value: FeedStatus): void => options.onStatus?.(value);
  const clearWatchdog = (): void => { if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; resourceCount = Math.max(0, resourceCount - 1); } };
  const armWatchdog = (): void => { clearWatchdog(); watchdogTimer = setTimeout(() => { status({ state: "stale", source: "sim", lastEventTime: lastBarTime }); socket?.close(); }, 12_000); resourceCount += 1; };
  const historyUrl = (): string => { const url = new URL(options.url); url.protocol = url.protocol === "wss:" ? "https:" : "http:"; url.pathname = "/history"; url.search = new URLSearchParams({ symbol, interval: "1m", before: String(now()), count: "2000" }).toString(); return url.toString(); };
  const flushPending = (requestGeneration: number): void => { if (requestGeneration !== generation) return; loadingHistory = false; const buffered = pendingTicks; pendingTicks = []; for (const tick of buffered) options.onTick(tick); };
  const requestBackfill = async (requestGeneration: number, retry = 0): Promise<void> => { if (disposed || requestGeneration !== generation) return; if (!fetchImpl) { flushPending(requestGeneration); return; } try { const response = await fetchImpl(historyUrl()); if (!response.ok) throw new Error(`HTTP ${response.status}`); const bars = await response.json() as Bar[]; const filtered = lastBarTime === undefined ? bars : bars.filter((bar) => bar.time > lastBarTime!); if (filtered.length === 0) throw new Error("history unavailable: empty response"); options.onBackfill?.(filtered); } catch (error) { const reason = error instanceof Error ? error.message : "request failed"; const message = `history unavailable: ${reason}`; status({ state: "stale", source: "sim", reason: message, lastEventTime: lastBarTime, message }); options.onBackfill?.([]); if (retry < 2 && !disposed) { const delays = [5_000, 60_000]; historyRetryTimer = setTimeout(() => { historyRetryTimer = null; void requestBackfill(requestGeneration, retry + 1); }, delays[retry] ?? 60_000); } } finally { flushPending(requestGeneration); } };
  const connect = (): void => { if (disposed) return; status({ state: attempts ? "reconnecting" : "live", source: "sim", lastEventTime: lastBarTime }); socket = new WebSocketImpl(options.url); resourceCount += 1; const currentGeneration = generation; socket.onopen = () => { attempts = 0; loadingHistory = true; pendingTicks = []; socket?.send(JSON.stringify({ type: "subscribe", symbol })); status({ state: "live", source: "sim", lastEventTime: lastBarTime }); void requestBackfill(currentGeneration); armWatchdog(); }; socket.onmessage = (event) => { armWatchdog(); try { const message = JSON.parse(event.data) as { type: string; symbol?: string; time?: number; price?: number; volume?: number; seq?: number; state?: FeedStatus["state"]; source?: FeedStatus["source"]; reason?: string; t?: number }; if (message.type === "status") { status({ state: message.state ?? "live", source: message.source ?? "sim", reason: message.reason, message: message.reason, lastEventTime: lastBarTime }); return; } if (message.type !== "tick" || message.symbol !== symbol || message.time === undefined || message.price === undefined) return; if (message.seq !== undefined && lastSeq !== undefined) { if (message.seq === lastSeq) { status({ state: "live", source: "sim", lastEventTime: lastBarTime, stats: { duplicate: 1 } }); return; } if (message.seq < lastSeq) status({ state: "live", source: "sim", lastEventTime: lastBarTime, stats: { reordered: 1 } }); lastSeq = message.seq; } else if (message.seq !== undefined) lastSeq = message.seq; lastBarTime = message.time; const tick: FeedTick = { symbol, time: message.time, price: message.price, ...(message.volume === undefined ? {} : { volume: message.volume }), ...(message.seq === undefined ? {} : { seq: message.seq }) }; if (loadingHistory) pendingTicks.push(tick); else options.onTick(tick); } catch { status({ state: "reconnecting", source: "sim", lastEventTime: lastBarTime }); } }; socket.onclose = () => { clearWatchdog(); resourceCount = Math.max(0, resourceCount - 1); socket = null; if (disposed) return; loadingHistory = false; pendingTicks = []; status({ state: "reconnecting", source: "sim", lastEventTime: lastBarTime }); const delay = Math.min(30_000, 1_000 * 2 ** attempts) * (0.8 + Math.random() * 0.4); attempts += 1; reconnectTimer = setTimeout(connect, delay); resourceCount += 1; }; socket.onerror = () => socket?.close(); };
  const setSymbol = (nextSymbol: string): void => { if (nextSymbol === symbol) return; generation += 1; symbol = nextSymbol; lastSeq = undefined; if (historyRetryTimer) clearTimeout(historyRetryTimer); historyRetryTimer = null; socket?.close(); connect(); };
  const dispose = (): void => { if (disposed) return; disposed = true; if (reconnectTimer) clearTimeout(reconnectTimer); if (historyRetryTimer) clearTimeout(historyRetryTimer); clearWatchdog(); socket?.close(); socket = null; resourceCount = 0; };
  connect(); return { setSymbol, dispose, resourceCount: () => resourceCount };
}
