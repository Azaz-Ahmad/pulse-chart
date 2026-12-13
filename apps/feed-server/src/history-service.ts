import { intervalMs, type Bar, type Interval } from "@pulse/core";
import type { FeedServerConfig } from "./config.js";
import { ServerSimulator } from "./simulator.js";
import { twelveDataInterval } from "./twelvedata.js";

export interface HistoryRequest { symbol: string; count: number; interval: Interval; before: number; latestPage?: boolean; start?: number; end?: number; }
export interface HistoryResult { bars: Bar[]; cache: "hit" | "miss" | "in-flight-shared"; }
export type HistorySource = (symbol: string) => "twelvedata" | "sim";
export type HistoryLogger = (message: string) => void;

interface CacheEntry { bars?: Bar[]; error?: string; expiresAt: number; }
interface HistoryFailure extends Error { cache: HistoryResult["cache"]; }

/** Shares identical history work so simultaneous page loads cannot observe a placeholder. */
export class HistoryService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<Bar[]>>();

  public constructor(
    private readonly config: Pick<FeedServerConfig, "apiKey" | "mode">,
    private readonly simulator: ServerSimulator,
    private readonly sourceFor: HistorySource,
    private readonly onUpstreamError: (symbol: string, reason: string) => void,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly log: HistoryLogger = console.log,
  ) {}

  public async get(request: HistoryRequest): Promise<HistoryResult> {
    const latestPage = request.latestPage ?? (request.start === undefined && request.end === undefined && request.before >= Date.now() - intervalMs(request.interval));
    const key = this.cacheKey(request, latestPage);
    const cached = this.cached(key);
    if (cached && (!latestPage || cached.error)) {
      if (cached.error) throw this.failure(cached.error, "hit");
      return { bars: cached.bars ?? [], cache: "hit" };
    }
    const shared = this.inFlight.get(key);
    if (shared) {
      try { return { bars: await shared, cache: "in-flight-shared" }; }
      catch (error) { throw this.failure(error instanceof Error ? error.message : "history unavailable", "in-flight-shared"); }
    }
    const work = this.load(request, latestPage, key);
    this.inFlight.set(key, work);
    try { return { bars: await work, cache: "miss" }; }
    catch (error) { throw this.failure(error instanceof Error ? error.message : "history unavailable", "miss"); }
    finally { this.inFlight.delete(key); }
  }

  private async load(request: HistoryRequest, latestPage: boolean, key: string): Promise<Bar[]> {
    if (this.sourceFor(request.symbol) === "sim") {
      const end = request.end ?? request.before;
      const bars = this.simulator.history(request.symbol, request.count, end, intervalMs(request.interval));
      this.cache.set(key, { bars, expiresAt: Date.now() + (latestPage ? intervalMs(request.interval) : 60_000) });
      return bars;
    }
    try {
      const bars = await this.fetchTwelveData(request, latestPage);
      this.cache.set(key, { bars, expiresAt: Date.now() + (latestPage ? intervalMs(request.interval) : 60_000) });
      return bars;
    } catch (error) {
      const reason = error instanceof Error ? error.message : "request failed";
      this.cache.set(key, { error: reason, expiresAt: Date.now() + 30_000 });
      this.onUpstreamError(request.symbol, `upstream error ${reason}`);
      throw error;
    }
  }

  private async fetchTwelveData(request: HistoryRequest, latestPage: boolean): Promise<Bar[]> {
    const endpoint = new URL("https://api.twelvedata.com/time_series");
    const params = new URLSearchParams({ symbol: request.symbol, interval: twelveDataInterval(request.interval), timezone: "UTC", order: "ASC", apikey: this.config.apiKey! });
    if (request.start === undefined && request.end === undefined) params.set("outputsize", String(request.count));
    if (request.start !== undefined) params.set("start_date", formatUtcDate(request.start));
    if (request.end !== undefined) params.set("end_date", formatUtcDate(request.end));
    else if (!latestPage) params.set("end_date", formatUtcDate(request.before));
    endpoint.search = params.toString();
    const loggedEndpoint = new URL(endpoint);
    loggedEndpoint.searchParams.set("apikey", "<redacted>");
    this.log(`twelvedata history request ${loggedEndpoint.toString()}`);
    const response = await this.fetchImpl(endpoint);
    this.log(`twelvedata history status=${response.status} symbol=${request.symbol}`);
    const body = await response.json() as { status?: string; values?: Array<{ datetime: string; open: string; high: string; low: string; close: string; volume?: string }>; code?: number | string; message?: string };
    if (body.status === "error" || body.code !== undefined || body.message !== undefined || !body.values?.length) {
      if (body.status === "error" || !body.values?.length) this.log(`twelvedata history response${body.code === undefined ? "" : ` code=${body.code}`}${body.message === undefined ? "" : ` message=${body.message}`}`);
      throw new Error(body.message ?? (body.code === undefined ? "empty response" : `HTTP ${response.status}`));
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return body.values.map((value) => ({ time: Date.parse(value.datetime.endsWith("Z") ? value.datetime : `${value.datetime.replace(" ", "T")}Z`), open: Number(value.open), high: Number(value.high), low: Number(value.low), close: Number(value.close), ...(value.volume === undefined ? {} : { volume: Number(value.volume) }) }));
  }

  private cacheKey(request: HistoryRequest, latestPage: boolean): string { return `${request.symbol}:${request.interval}:${request.count}:${latestPage ? "latest" : `${request.before}:${request.start ?? ""}:${request.end ?? ""}`}`; }
  private cached(key: string): CacheEntry | undefined { const entry = this.cache.get(key); if (!entry || entry.expiresAt <= Date.now()) { this.cache.delete(key); return undefined; } return entry; }
  private failure(message: string, cache: HistoryResult["cache"]): HistoryFailure { const error = new Error(message) as HistoryFailure; error.cache = cache; return error; }
}

function formatUtcDate(time: number): string { return new Date(time).toISOString().replace("T", " ").slice(0, 19); }
