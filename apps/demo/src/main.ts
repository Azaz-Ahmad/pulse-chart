import { createChart, type ChartApi, type FeedStatus, type Tick, type UpdateResult } from "@pulse/chart";
import { createFeed, type FeedHandle } from "@pulse/feed";
import { FeedSimulator } from "./feed/simulator.js";
import "./styles.css";

const toolbar = document.querySelector<HTMLElement>("#toolbar")!;
const chartHost = document.querySelector<HTMLElement>("#chart-host")!;
const statsTable = document.querySelector<HTMLTableSectionElement>("#stats-table")!;
const chaosLog = document.querySelector<HTMLOListElement>("#chaos-log")!;
const simulator = new FeedSimulator();
const offline = new URLSearchParams(location.search).has("offline");
const feedUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/stream`;
let symbol = "BTC/USD";
let generation = 0;
let feed: FeedHandle | null = null;
let chart: ChartApi;
let lastUpdateAt = 0;

function startChart(): void {
  chart = createChart(chartHost, { symbol, baseInterval: "1m", precision: 2, theme: "dark" });
  generation = chart.setSeries({ symbol, baseInterval: "1m", precision: 2 });
  chart.subscribe("stats", (value) => updateStats(value));
  chart.subscribe("update", (value) => { const result = value as UpdateResult; if (!isRejected(result)) lastUpdateAt = Date.now(); updateStats(); });
  chart.subscribe("gap", () => chart.markDataHealth({ time: Date.now(), kind: "gap", detail: "missing interval" }));
  if (offline) { chart.setHistory(simulator.history(2_000)); chart.setFeedStatus({ state: "live", source: "sim", lastEventTime: Date.now() }); }
  else connectFeed();
}

function connectFeed(): void {
  feed?.dispose();
  feed = createFeed({ url: feedUrl, symbol, onTick: (tick) => { chart.pushUpdate(tick); }, onStatus: (status) => { chart.setFeedStatus(status); updateStats(); }, onBackfill: (bars, backfillGeneration) => { if (backfillGeneration === generation) { const added = chart.fillGap(bars); chart.markDataHealth({ time: Date.now(), kind: "backfill", detail: `${added} bars` }); log(`backfilled ${added} bars`); } } });
}

function updateStats(value?: unknown): void {
  const stats = value as { bars?: number; duplicatesDropped?: number; lateFixes?: number; staleRejected?: number; obsoleteRejected?: number; gaps?: unknown[] } | undefined;
  const snapshot = chart.getSnapshot(); const range = chart.getVisibleRange();
  const rows: Array<[string, string]> = [["Bars", String(stats?.bars ?? snapshot.bars.length)], ["Duplicates dropped", String(stats?.duplicatesDropped ?? 0)], ["Late fixes", String(stats?.lateFixes ?? 0)], ["Stale rejected", String(stats?.staleRejected ?? 0)], ["Obsolete rejected", String(stats?.obsoleteRejected ?? 0)], ["Gaps", String(stats?.gaps?.length ?? 0)], ["Last update", lastUpdateAt ? `${Math.floor((Date.now() - lastUpdateAt) / 1000)}s ago` : "—"], ["Resource count", String(chart.resourceCount())], ["Visible range", `${new Date(range.from).toISOString().slice(11, 16)}–${new Date(range.to).toISOString().slice(11, 16)}`]];
  statsTable.replaceChildren(...rows.map(([label, result]) => { const row = document.createElement("tr"); const name = document.createElement("td"); const valueCell = document.createElement("td"); name.textContent = label; valueCell.textContent = result; row.append(name, valueCell); return row; }));
}

function log(message: string): void { const item = document.createElement("li"); item.textContent = message; chaosLog.prepend(item); while (chaosLog.children.length > 8) chaosLog.lastElementChild?.remove(); }
function group(label: string): HTMLElement { const element = document.createElement("div"); element.className = "toolbar-group"; element.setAttribute("aria-label", label); toolbar.append(element); return element; }
function button(parent: HTMLElement, label: string, action: () => void): void { const element = document.createElement("button"); element.textContent = label; element.onclick = action; parent.append(element); }
function isRejected(result: UpdateResult): boolean { return result.kind === "duplicate" || result.kind === "obsolete-rejected" || result.kind === "stale-rejected"; }
async function chaos(action: string, n?: number): Promise<void> { if (offline) { log(`${action} queued in offline mode`); return; } try { await fetch("/chaos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, symbol, n }) }); log(`${action} queued`); } catch { log(`${action} unavailable`); } }

const timeframe = group("Timeframe"); button(timeframe, "1m", () => chart.setTimeframe("1m")); button(timeframe, "5m", () => chart.setTimeframe("5m")); button(timeframe, "15m", () => chart.setTimeframe("15m")); button(timeframe, "1h", () => chart.setTimeframe("1h"));
const indicators = group("Indicators"); button(indicators, "SMA10", () => chart.setIndicators([{ type: "sma", period: 10, color: "#f4c95d" }])); button(indicators, "EMA20", () => chart.setIndicators([{ type: "ema", period: 20, color: "#a78bfa" }]));
const live = group("Live"); button(live, "Go live", () => chart.goLive()); button(live, "Dark / light", () => { const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = next; chart.applyOptions({ theme: next }); });
const chaosGroup = group("Chaos"); button(chaosGroup, "Duplicate", () => void chaos("duplicate")); button(chaosGroup, "Late tick", () => void chaos("out-of-order", 1)); button(chaosGroup, "Out-of-order burst", () => void chaos("out-of-order", 5)); const skip = document.createElement("input"); skip.type = "number"; skip.min = "1"; skip.value = "3"; skip.title = "Skipped intervals"; chaosGroup.append(skip); button(chaosGroup, "Skip N intervals", () => void chaos("gap", Number(skip.value) || 3)); button(chaosGroup, "Disconnect 10s → reconnect", () => void chaos("disconnect", 10)); button(chaosGroup, "Burst 50", () => void chaos("burst", 50));
const lifecycle = group("Lifecycle"); button(lifecycle, "Switch symbol", () => { symbol = symbol === "BTC/USD" ? "ETH/USD" : "BTC/USD"; generation = chart.setSeries({ symbol, baseInterval: "1m", precision: 2 }); feed?.setSymbol(symbol); chart.markDataHealth({ time: Date.now(), kind: "reconnect", detail: `switched to ${symbol}` }); log(`switched symbol to ${symbol}`); }); button(lifecycle, "Mobile view", () => { chartHost.classList.toggle("mobile-preview"); chart.resize(); }); button(lifecycle, "Destroy ×20", () => { const before = chart.resourceCount(); feed?.dispose(); chart.destroy(); for (let index = 0; index < 20; index += 1) { chart = createChart(chartHost, { symbol, baseInterval: "1m", precision: 2 }); chart.destroy(); } startChart(); log(`destroy ×20: resources ${before} → ${chart.resourceCount()}`); });

startChart();
