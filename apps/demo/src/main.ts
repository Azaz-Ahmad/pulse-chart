import { createChart, type Bar, type ChartApi, type FeedStatus, type Tick, type UpdateResult } from "@pulse/chart";
import { createFeed, type FeedHandle } from "@pulse/feed";
import { FeedSimulator } from "./feed/simulator.js";
import { parseAsk } from "./ask/parse.js";
import "./styles.css";

const toolbar = document.querySelector<HTMLElement>("#toolbar")!;
const chartHost = document.querySelector<HTMLElement>("#chart-host")!;
const statsTable = document.querySelector<HTMLTableSectionElement>("#stats-table")!;
const chaosLog = document.querySelector<HTMLOListElement>("#chaos-log")!;
const askInput = document.querySelector<HTMLInputElement>("#ask-input")!;
const askButton = document.querySelector<HTMLButtonElement>("#ask-button")!;
const askHelp = document.querySelector<HTMLParagraphElement>("#ask-help")!;
const askSpec = document.querySelector<HTMLElement>("#ask-spec")!;
const askResults = document.querySelector<HTMLElement>("#ask-results")!;
const rangeButton = document.querySelector<HTMLButtonElement>("#range-button")!;
const rangeInsight = document.querySelector<HTMLElement>("#range-insight")!;
const testLabToolbar = document.querySelector<HTMLElement>("#test-lab-toolbar")!;
const simulator = new FeedSimulator();
const offline = new URLSearchParams(location.search).has("offline");
const development = location.hostname === "localhost" || location.hostname === "127.0.0.1";
const feedUrl = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/stream`;
let symbol = "BTC/USD";
let generation = 0;
let feed: FeedHandle | null = null;
let chart: ChartApi;
let lastUpdateAt = 0;
let currentStatus: FeedStatus = { state: "disconnected", source: "sim" };
let loadedBars: Bar[] = [];
const symbolAvailability = new Map<string, { live: boolean; reason?: string | undefined }>();
const symbolButtons = new Map<string, HTMLButtonElement>();

function startChart(): void {
  chart = createChart(chartHost, { theme: "dark" });
  generation = -1;
  chart.subscribe("stats", (value) => updateStats(value));
  chart.subscribe("update", (value) => { const result = value as UpdateResult; if (!isRejected(result)) lastUpdateAt = Date.now(); updateStats(); });
  chart.subscribe("gap", () => chart.markDataHealth({ time: Date.now(), kind: "gap", detail: "missing interval" }));
  if (offline) { const bars = loadedBars.length ? loadedBars : simulator.history(2_000, Date.now(), symbol); loadedBars = bars.slice(); generation = chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(bars) }); chart.setHistory(bars); currentStatus = { state: "live", source: "sim", reason: "offline mode", lastEventTime: Date.now() }; chart.setFeedStatus(currentStatus); }
  else { if (loadedBars.length) { generation = chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(loadedBars) }); chart.setHistory(loadedBars); } connectFeed(); }
}

function connectFeed(): void {
  feed?.dispose();
  let fallbackGeneration = -1;
  let historyLoaded = loadedBars.length > 0;
  let fallbackUsed = false;
  feed = createFeed({
    url: feedUrl,
    symbol,
    onTick: (event) => { const { symbol: _eventSymbol, ...tick } = event; chart.pushUpdate(tick); },
    onStatus: (status) => {
      if (status.symbol && status.live !== undefined) { symbolAvailability.set(status.symbol, { live: status.live, reason: status.reason }); updateSymbolButtons(); }
      if (status.symbol && status.symbol !== symbol) return;
      if (historyLoaded && currentStatus.source === "twelvedata" && status.source === "sim") return;
      currentStatus = status;
      chart.setFeedStatus(status);
      if (status.message?.startsWith("history unavailable") && development && fallbackGeneration !== generation) {
        fallbackGeneration = generation;
        fallbackUsed = true;
        const fallbackBars = simulator.history(2_000, Date.now(), symbol);
        loadedBars = fallbackBars.slice();
        generation = chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(fallbackBars) });
        chart.setHistory(fallbackBars);
        historyLoaded = true;
        const fallbackStatus = { ...status, source: "sim" as const, reason: status.reason ?? status.message };
        currentStatus = fallbackStatus;
        chart.setFeedStatus(fallbackStatus);
        log(`history unavailable: ${status.message.replace("history unavailable: ", "")}; simulator fallback ${fallbackBars.length} bars`);
      }
      updateStats();
    },
    onBackfill: (bars) => {
      if (!bars.length) return;
      if (!historyLoaded || fallbackUsed) {
        generation = chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(bars) });
        chart.setHistory(bars);
        loadedBars = bars.slice();
        historyLoaded = true;
        currentStatus = { ...currentStatus, state: "live", source: "twelvedata", symbol, reason: undefined, message: undefined };
        chart.setFeedStatus(currentStatus);
        fallbackUsed = false;
        log(`backfilled ${bars.length} bars`);
      } else {
        chart.applyOptions({ precision: precisionForBars(bars) });
        const added = chart.fillGap(bars);
        if (added > 0) loadedBars = [...loadedBars, ...bars].sort((left, right) => left.time - right.time);
        log(`backfilled ${added} bars`);
      }
    },
  });
}

function precisionForBars(bars: readonly { open: number; high: number; low: number; close: number }[]): number { let precision = 0; for (const bar of bars) for (const value of [bar.open, bar.high, bar.low, bar.close]) { const text = String(value); const decimal = text.indexOf("."); if (decimal >= 0) precision = Math.max(precision, text.length - decimal - 1); } return Math.min(5, precision); }

function updateStats(value?: unknown): void {
  const stats = value as { bars?: number; duplicatesDropped?: number; lateFixes?: number; staleRejected?: number; obsoleteRejected?: number; invalidDropped?: number; gaps?: unknown[] } | undefined;
  const snapshot = chart.getSnapshot(); const range = chart.getVisibleRange();
  const source = currentStatus.source === "twelvedata" ? "Twelve Data" : `Simulated${currentStatus.reason ? ` (${currentStatus.reason})` : ""}`;
  const rows: Array<[string, string]> = [["Source", source], ["Bars", String(stats?.bars ?? snapshot.bars.length)], ["Duplicates dropped", String(stats?.duplicatesDropped ?? 0)], ["Late fixes", String(stats?.lateFixes ?? 0)], ["Stale rejected", String(stats?.staleRejected ?? 0)], ["Invalid dropped", String(stats?.invalidDropped ?? 0)], ["Obsolete rejected", String(stats?.obsoleteRejected ?? 0)], ["Gaps", String(stats?.gaps?.length ?? 0)], ["Last update", lastUpdateAt ? `${Math.floor((Date.now() - lastUpdateAt) / 1000)}s ago` : "—"], ["Status", currentStatus.message ?? currentStatus.state], ["Resource count", String(chart.resourceCount())], ["Visible range", snapshot.bars.length ? `${formatLocalTime(range.from)}–${formatLocalTime(range.to)}` : "—"]];
  statsTable.replaceChildren(...rows.map(([label, result]) => { const row = document.createElement("tr"); const name = document.createElement("td"); const valueCell = document.createElement("td"); name.textContent = label; valueCell.textContent = result; row.append(name, valueCell); return row; }));
}

function runAsk(): void { const parsed = parseAsk(askInput.value); askHelp.textContent = parsed.spec ? parsed.explanation : `${parsed.explanation} Supported: ${parsed.supported.join("; ")}`; askSpec.textContent = parsed.spec ? JSON.stringify(parsed.spec, null, 2) : ""; askResults.replaceChildren(); if (!parsed.spec) return; const result = chart.query(parsed.spec, { range: "visible", highlight: true, label: "Q" }); const count = document.createElement("span"); count.textContent = `${result.counts.matched}/${result.counts.closed} matches`; askResults.append(count); for (const match of result.matches) { const chip = document.createElement("button"); chip.textContent = formatLocalTime(match.t); chip.title = JSON.stringify(match.values); chip.onclick = () => chart.focusTime(match.t); askResults.append(chip); } }
function showRangeInsight(): void { const insight = chart.inspectRange(chart.getVisibleRange()); const verified = document.createElement("div"); verified.textContent = `Verified: change ${insight.stats.changePct.toFixed(2)}%, high ${insight.stats.high.value.toFixed(2)}, low ${insight.stats.low.value.toFixed(2)}, drawdown ${insight.stats.maxDrawdown.value.toFixed(2)}%, up/down ${insight.stats.up}/${insight.stats.down}`; const structure = document.createElement("div"); structure.textContent = `Structure: ${insight.swings.structure}; ${insight.swings.confirmed.length} confirmed swings`; const conflicts = document.createElement("div"); conflicts.textContent = insight.conflicts.length ? `Conflicts: ${insight.conflicts.map((conflict) => `${conflict.kind} (${conflict.count})`).join(", ")}` : "Conflicts: none detected"; const details = document.createElement("div"); details.textContent = insight.lines.join(" "); const high = document.createElement("button"); high.textContent = "High"; high.onclick = () => chart.focusTime(insight.stats.high.time); const low = document.createElement("button"); low.textContent = "Low"; low.onclick = () => chart.focusTime(insight.stats.low.time); rangeInsight.replaceChildren(Object.assign(document.createElement("strong"), { textContent: insight.headline }), verified, structure, conflicts, details, high, low); }

function log(message: string): void { const item = document.createElement("li"); item.textContent = message; chaosLog.prepend(item); while (chaosLog.children.length > 8) chaosLog.lastElementChild?.remove(); }
function formatLocalTime(time: number): string { return new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
function group(label: string, parent: HTMLElement = toolbar): HTMLElement { const element = document.createElement("div"); element.className = "toolbar-group"; element.setAttribute("aria-label", label); parent.append(element); return element; }
function button(parent: HTMLElement, label: string, action: () => void): void { const element = document.createElement("button"); element.textContent = label; element.onclick = action; parent.append(element); }
function isRejected(result: UpdateResult): boolean { return result.kind === "duplicate" || result.kind === "obsolete-rejected" || result.kind === "stale-rejected"; }
async function chaos(action: string, n?: number): Promise<void> { if (offline) { log(`${action} queued in offline mode`); return; } try { await fetch("/chaos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, symbol, n, clientId: feed?.clientId() }) }); log(`${action} queued`); } catch { log(`${action} unavailable`); } }

const timeframe = group("Timeframe"); button(timeframe, "1m", () => chart.setTimeframe("1m")); button(timeframe, "5m", () => chart.setTimeframe("5m")); button(timeframe, "15m", () => chart.setTimeframe("15m")); button(timeframe, "1h", () => chart.setTimeframe("1h"));
const indicators = group("Indicators"); button(indicators, "SMA10", () => chart.setIndicators([{ type: "sma", period: 10, color: "#f4c95d" }])); button(indicators, "EMA20", () => chart.setIndicators([{ type: "ema", period: 20, color: "#a78bfa" }]));
const live = group("Live"); button(live, "Go live", () => chart.goLive()); button(live, "Dark / light", () => { const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = next; chart.applyOptions({ theme: next }); });
const chaosGroup = group("Chaos", testLabToolbar); button(chaosGroup, "Duplicate", () => void chaos("duplicate")); button(chaosGroup, "Late tick", () => void chaos("out-of-order", 1)); button(chaosGroup, "Out-of-order burst", () => void chaos("out-of-order", 5)); const skip = document.createElement("input"); skip.type = "number"; skip.min = "1"; skip.value = "3"; skip.title = "Skipped intervals"; chaosGroup.append(skip); button(chaosGroup, "Skip N intervals", () => void chaos("gap", Number(skip.value) || 3)); button(chaosGroup, "Disconnect 10s → reconnect", () => void chaos("disconnect", 10)); button(chaosGroup, "Burst 50", () => void chaos("burst", 50));
const lifecycle = group("Lifecycle", testLabToolbar); button(lifecycle, "Mobile view", () => { chartHost.classList.toggle("mobile-preview"); chart.resize(); }); button(lifecycle, "Destroy ×20", () => { const before = chart.resourceCount(); const preservedBars = loadedBars.slice(); feed?.dispose(); chart.destroy(); for (let index = 0; index < 20; index += 1) { chart = createChart(chartHost, { symbol, baseInterval: "1m", precision: precisionForBars(preservedBars) }); if (preservedBars.length) { chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(preservedBars) }); chart.setHistory(preservedBars); } chart.destroy(); } startChart(); requestAnimationFrame(() => log(`destroy ×20: resources ${before} → ${chart.resourceCount()}`)); });

const symbolGroup = group("Symbols");
for (const availableSymbol of ["BTC/USD", "ETH/USD", "SOL/USD"]) { const element = document.createElement("button"); element.onclick = () => selectSymbol(availableSymbol); symbolButtons.set(availableSymbol, element); symbolGroup.append(element); }
updateSymbolButtons();
function selectSymbol(nextSymbol: string): void { if (nextSymbol === symbol) return; symbol = nextSymbol; loadedBars = []; generation = chart.setSeries({ symbol, baseInterval: "1m", precision: 2 }); feed?.setSymbol(symbol); chart.markDataHealth({ time: Date.now(), kind: "reconnect", detail: `switched to ${symbol}` }); log(`switched symbol to ${symbol}`); }
function updateSymbolButtons(): void { for (const [availableSymbol, element] of symbolButtons) { const status = symbolAvailability.get(availableSymbol); const label = status?.reason === "market closed" ? "market closed" : status?.live === false ? "unavailable" : status?.live === true ? "live" : currentStatus.source === "sim" ? "sim" : "pending"; element.textContent = `${availableSymbol} · ${label}`; element.title = status?.reason ?? "Live availability pending"; element.classList.toggle("active", availableSymbol === symbol); } }
askButton.onclick = runAsk;
askInput.onkeydown = (event) => { if (event.key === "Enter") runAsk(); };
rangeButton.onclick = showRangeInsight;
startChart();
