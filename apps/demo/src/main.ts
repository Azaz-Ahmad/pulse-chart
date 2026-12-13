import { createChart, type ChartApi } from "@pulse/chart";
import type { Bar, Tick, UpdateResult } from "@pulse/chart";
import { FeedSimulator } from "./feed/simulator.js";
import "./styles.css";

const toolbar = document.querySelector<HTMLElement>("#toolbar")!;
const chartHost = document.querySelector<HTMLElement>("#chart-host")!;
const statsTable = document.querySelector<HTMLTableSectionElement>("#stats-table")!;
const chaosLog = document.querySelector<HTMLOListElement>("#chaos-log")!;
const simulator = new FeedSimulator();
let feedTime = Date.now();
let generation = 0;
let symbol = "DEMO";
let disconnectedUntil = 0;
let lastUpdateAt = 0;
let chart = createDemoChart();

function createDemoChart(): ChartApi {
  const instance = createChart(chartHost, { symbol, baseInterval: "1m", precision: 2, theme: "dark" });
  generation = instance.setSeries({ symbol, baseInterval: "1m", precision: 2 });
  instance.setHistory(simulator.history(2_000, feedTime));
  instance.subscribe("stats", (value) => updateStats(value as ReturnType<ChartApi["getSnapshot"]> & { bars: number }));
  instance.subscribe("update", (value) => { const result = value as UpdateResult; if (result.kind !== "duplicate" && result.kind !== "obsolete-rejected" && result.kind !== "stale-rejected") lastUpdateAt = Date.now(); updateStats(); });
  instance.subscribe("needHistory", (value) => { const request = value as { before: number; count: number }; const older = simulator.history(request.count, request.before - 60_000); instance.prependHistory(older); log(`backfilled ${older.length} bars`); });
  return instance;
}

function updateStats(value?: unknown): void {
  const stats = (value && typeof value === "object" ? value : undefined) as { bars?: number; duplicatesDropped?: number; lateFixes?: number; staleRejected?: number; obsoleteRejected?: number; gaps?: unknown[] } | undefined;
  const snapshot = chart.getSnapshot();
  const rows: Array<[string, string]> = [["Bars", String(stats?.bars ?? snapshot.bars.length)], ["Duplicates dropped", String(stats?.duplicatesDropped ?? 0)], ["Late fixes", String(stats?.lateFixes ?? 0)], ["Stale rejected", String(stats?.staleRejected ?? 0)], ["Obsolete rejected", String(stats?.obsoleteRejected ?? 0)], ["Gaps", String(stats?.gaps?.length ?? 0)], ["Last update", lastUpdateAt ? `${Math.floor((Date.now() - lastUpdateAt) / 1000)}s ago` : "—"], ["Resource count", String(chart.resourceCount())], ["Range", `${new Date(chart.getVisibleRange().from).toISOString().slice(11, 16)}–${new Date(chart.getVisibleRange().to).toISOString().slice(11, 16)}`]];
  statsTable.replaceChildren(...rows.map(([label, result]) => { const row = document.createElement("tr"); row.innerHTML = `<td>${label}</td><td>${result}</td>`; return row; }));
}

function log(message: string): void { const item = document.createElement("li"); item.textContent = message; chaosLog.prepend(item); while (chaosLog.children.length > 8) chaosLog.lastElementChild?.remove(); }
function button(group: HTMLElement, label: string, action: () => void): void { const element = document.createElement("button"); element.textContent = label; element.onclick = action; group.append(element); }
function group(label: string): HTMLElement { const element = document.createElement("div"); element.className = "toolbar-group"; element.setAttribute("aria-label", label); toolbar.append(element); return element; }
function pushTick(tick: Tick, selectedGeneration = generation): UpdateResult { return chart.pushUpdate({ ...tick, generation: selectedGeneration }); }
function resultLog(result: UpdateResult, success: string): void { log(result.kind === "duplicate" ? "duplicate dropped" : result.kind === "obsolete-rejected" ? "obsolete update rejected" : success); }

const timeframe = group("Timeframe"); button(timeframe, "1m", () => chart.setTimeframe("1m")); button(timeframe, "5m", () => chart.setTimeframe("5m")); button(timeframe, "15m", () => chart.setTimeframe("15m")); button(timeframe, "1h", () => chart.setTimeframe("1h"));
const indicators = group("Indicators"); button(indicators, "SMA10", () => chart.setIndicators([{ type: "sma", period: 10, color: "#f4c95d" }])); button(indicators, "EMA20", () => chart.setIndicators([{ type: "ema", period: 20, color: "#a78bfa" }]));
const live = group("Live"); button(live, "Go live", () => chart.goLive()); button(live, "Dark / light", () => { const nextTheme = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = nextTheme; chart.applyOptions({ theme: nextTheme }); });
const chaos = group("Chaos");
button(chaos, "Duplicate", () => { const tick = simulator.nextTick(feedTime); const first = pushTick(tick); const second = pushTick(tick); resultLog(second, `first ${first.kind}; duplicate dropped`); });
button(chaos, "Late tick", () => { const result = pushTick(simulator.nextTick(feedTime - 5 * 60_000)); resultLog(result, `late tick ${result.kind}`); });
button(chaos, "Out-of-order burst", () => { let inserted = 0; for (let index = 0; index < 5; index += 1) { const result = pushTick(simulator.nextTick(feedTime - (index + 1) * 60_000)); if (result.kind === "inserted" || result.kind === "updated") inserted += 1; } log(`out-of-order burst ${inserted} fixes`); });
const skipInput = document.createElement("input"); skipInput.type = "number"; skipInput.min = "1"; skipInput.value = "3"; skipInput.title = "Intervals to skip"; chaos.append(skipInput); button(chaos, "Skip N intervals", () => { const count = Math.max(1, Number(skipInput.value) || 1); feedTime += count * 60_000; const result = pushTick(simulator.nextTick(feedTime)); resultLog(result, `gap ${count} bars`); });
button(chaos, "Disconnect 10s", () => { disconnectedUntil = Date.now() + 10_000; chart.setConnectionStatus(false); log("disconnected for 10s"); });
button(chaos, "Reconnect / backfill", () => reconnect());
button(chaos, "Switch symbol", () => { const oldGeneration = generation; const oldTick = simulator.nextTick(feedTime); symbol = symbol === "DEMO" ? "ALT" : "DEMO"; generation = chart.setSeries({ symbol, baseInterval: "1m", precision: 2 }); chart.setHistory(simulator.history(100, feedTime)); const result = pushTick(oldTick, oldGeneration); resultLog(result, "symbol switched; old-generation event rejected"); });
button(chaos, "Burst 50", () => { let accepted = 0; for (let index = 0; index < 50; index += 1) { feedTime += 60_000; const result = pushTick(simulator.nextTick(feedTime)); if (result.kind === "appended" || result.kind === "updated") accepted += 1; } log(`burst 50: ${accepted} accepted`); });
const lifecycle = group("Lifecycle"); button(lifecycle, "Mobile view", () => { chartHost.classList.toggle("mobile-preview"); chart.resize(); }); button(lifecycle, "Destroy ×20", () => { const before = chart.resourceCount(); chart.destroy(); for (let index = 0; index < 20; index += 1) chart = createDemoChart(); const after = chart.resourceCount(); log(`destroy ×20: resources ${before} → ${after}`); });

function reconnect(): void { const count = 10; const backfill = simulator.history(count, feedTime); const added = chart.fillGap(backfill); chart.setConnectionStatus(true); disconnectedUntil = 0; log(`backfilled ${added} bars`); }
setInterval(() => { if (disconnectedUntil > 0) { if (Date.now() >= disconnectedUntil) reconnect(); return; } feedTime += 60_000; pushTick(simulator.nextTick(feedTime)); updateStats(); }, 1_000);
updateStats();
