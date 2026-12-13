import { createChart, finishQuery, type AskResult, type Bar, type ChartApi, type FeedStatus, type QuerySpec, type Tick, type UpdateResult } from "@pulse/chart";
import { createFeed, type FeedHandle } from "@pulse/feed";
import { FeedSimulator } from "./feed/simulator.js";
import "./styles.css";

const toolbar = document.querySelector<HTMLElement>("#toolbar")!;
const chartHost = document.querySelector<HTMLElement>("#chart-host")!;
const statsTable = document.querySelector<HTMLTableSectionElement>("#stats-table")!;
const detailsTable = document.querySelector<HTMLTableSectionElement>("#details-table")!;
const labResource = document.querySelector<HTMLElement>("#lab-resource")!;
const chaosLog = document.querySelector<HTMLOListElement>("#chaos-log")!;
const askInput = document.querySelector<HTMLInputElement>("#ask-input")!;
const askButton = document.querySelector<HTMLButtonElement>("#ask-button")!;
const askClearButton = document.querySelector<HTMLButtonElement>("#ask-clear")!;
const askExamples = document.querySelector<HTMLElement>("#ask-examples")!;
const askHistory = document.querySelector<HTMLElement>("#ask-history")!;
const askHelp = document.querySelector<HTMLParagraphElement>("#ask-help")!;
const askResults = document.querySelector<HTMLElement>("#ask-results")!;
const rangeButton = document.querySelector<HTMLButtonElement>("#range-button")!;
const rangeInsight = document.querySelector<HTMLElement>("#range-insight")!;
const testLabToolbar = document.querySelector<HTMLElement>("#test-lab-toolbar")!;
const testLabResults = document.querySelector<HTMLElement>("#test-lab-results")!;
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
const seriesCache = new Map<string, Bar[]>();
const loadStartedAt = new Map<string, number>();
let prefetched = false;
type DemoStats = { bars: number; duplicatesDropped: number; lateFixes: number; staleRejected: number; obsoleteRejected: number; invalidDropped: number; gaps: number };
let latestStats: DemoStats = { bars: 0, duplicatesDropped: 0, lateFixes: 0, staleRejected: 0, obsoleteRejected: 0, invalidDropped: 0, gaps: 0 };
let logEntries: Array<{ time: string; message: string; count: number }> = [];
const symbolAvailability = new Map<string, { live: boolean; reason?: string | undefined }>();
const symbolButtons = new Map<string, HTMLButtonElement>();
const askExampleChips = [{ label: "Trend", phrase: "how much has the price changed in this visible range?" }, { label: "Crossovers", phrase: "crossed above sma10" }, { label: "Above SMA", phrase: "close above sma 10" }, { label: "Largest candle", phrase: "biggest candle" }];
const askExamplePhrases = askExampleChips.map((example) => example.phrase);
type SpecAnswer = Extract<AskResult, { kind: "answer"; spec: QuerySpec }>;
type RangeAnswer = Extract<AskResult, { kind: "answer"; range: unknown }>;
const recentQuestions: string[] = [];
let evidenceButtons = new Map<number, HTMLElement>();

function startChart(): void {
  chart = createChart(chartHost, { theme: "dark" });
  generation = -1;
  chart.subscribe("stats", (value) => updateStats(value));
  chart.subscribe("update", (value) => { const result = value as UpdateResult; if (!isRejected(result)) lastUpdateAt = Date.now(); updateStats(); });
  chart.subscribe("gap", () => chart.markDataHealth({ time: Date.now(), kind: "gap", detail: "missing interval" }));
  chart.subscribe("crosshair", (value) => { const time = (value as { time?: number } | null)?.time; for (const [matchTime, element] of evidenceButtons) element.classList.toggle("active", matchTime === time); });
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
    onBackfill: (bars, meta) => {
      if (!bars.length) return;
      const readyMs = loadStartedAt.has(symbol) ? Date.now() - loadStartedAt.get(symbol)! : undefined;
      if (!historyLoaded || fallbackUsed || meta?.cached) {
        generation = chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(bars) });
        chart.setHistory(bars);
        loadedBars = bars.slice();
        seriesCache.set(symbol, bars.slice());
        historyLoaded = true;
        currentStatus = { ...currentStatus, state: "live", source: "twelvedata", symbol, reason: undefined, message: undefined };
        chart.setFeedStatus(currentStatus);
        fallbackUsed = false;
        if (readyMs !== undefined) log(`${symbol} ready in ${readyMs} ms (${meta?.source ?? "upstream"})`);
        else log(`backfilled ${bars.length} bars`);
      } else {
        chart.applyOptions({ precision: precisionForBars(bars) });
        const added = chart.fillGap(bars);
        if (added > 0) loadedBars = [...loadedBars, ...bars].sort((left, right) => left.time - right.time);
        if (added > 0) log(`backfilled ${added} bars`);
      }
      if (!prefetched) { prefetched = true; void prefetchSymbols(); }
    },
  });
}

function precisionForBars(bars: readonly { open: number; high: number; low: number; close: number }[]): number { let precision = 0; for (const bar of bars) for (const value of [bar.open, bar.high, bar.low, bar.close]) { const text = String(value); const decimal = text.indexOf("."); if (decimal >= 0) precision = Math.max(precision, text.length - decimal - 1); } return Math.min(5, precision); }

async function prefetchSymbols(): Promise<void> { for (const nextSymbol of ["BTC/USD", "ETH/USD", "SOL/USD"]) { if (nextSymbol === symbol || seriesCache.has(nextSymbol)) continue; try { const response = await fetch(`/history?symbol=${encodeURIComponent(nextSymbol)}&interval=1m&count=2000`); if (!response.ok) continue; const bars = await response.json() as Bar[]; if (bars.length) seriesCache.set(nextSymbol, bars.slice()); } catch { /* The active feed remains the source of truth if prefetch is unavailable. */ } } }

function updateStats(value?: unknown): void {
  const stats = value as { bars?: number; duplicatesDropped?: number; lateFixes?: number; staleRejected?: number; obsoleteRejected?: number; invalidDropped?: number; gaps?: unknown[] } | undefined;
  if (stats) latestStats = { bars: stats.bars ?? latestStats.bars, duplicatesDropped: stats.duplicatesDropped ?? latestStats.duplicatesDropped, lateFixes: stats.lateFixes ?? latestStats.lateFixes, staleRejected: stats.staleRejected ?? latestStats.staleRejected, obsoleteRejected: stats.obsoleteRejected ?? latestStats.obsoleteRejected, invalidDropped: stats.invalidDropped ?? latestStats.invalidDropped, gaps: stats.gaps?.length ?? latestStats.gaps };
  const snapshot = chart.getSnapshot(); const range = chart.getVisibleRange();
  const source = currentStatus.source === "twelvedata" ? "Twelve Data" : `Simulated${currentStatus.reason ? ` (${currentStatus.reason})` : ""}`;
  const displayStats = stats ?? latestStats;
  const freshness = lastUpdateAt ? `${Math.floor((Date.now() - lastUpdateAt) / 1000)}s ago` : "—";
  const visibleRows: Array<[string, string]> = [["Status", currentStatus.message ?? currentStatus.state], ["Bars", String(displayStats.bars ?? snapshot.bars.length)], ["Gaps", String(latestStats.gaps)], ["Freshness", freshness]];
  const detailRows: Array<[string, string]> = [["Source", source], ["Duplicates dropped", String(displayStats.duplicatesDropped)], ["Late fixes", String(displayStats.lateFixes)], ["Stale rejected", String(displayStats.staleRejected)], ["Invalid dropped", String(displayStats.invalidDropped)], ["Obsolete rejected", String(displayStats.obsoleteRejected)]];
  statsTable.replaceChildren(...renderStatRows(visibleRows)); detailsTable.replaceChildren(...renderStatRows(detailRows)); labResource.textContent = `Resource count: ${chart.resourceCount()}`; labResource.title = "Live listeners, timers and observers. Returns to baseline after Destroy ×20.";
  checkLabAction(); return;
  const rows: Array<[string, string]> = [["Source", source], ["Bars", String(displayStats.bars ?? snapshot.bars.length)], ["Duplicates dropped", String(displayStats.duplicatesDropped)], ["Late fixes", String(displayStats.lateFixes)], ["Stale rejected", String(displayStats.staleRejected)], ["Invalid dropped", String(displayStats.invalidDropped)], ["Obsolete rejected", String(displayStats.obsoleteRejected)], ["Gaps", String(latestStats.gaps)], ["Last update", lastUpdateAt ? `${Math.floor((Date.now() - lastUpdateAt) / 1000)}s ago` : "—"], ["Status", currentStatus.message ?? currentStatus.state], ["Resource count", String(chart.resourceCount())], ["Visible range", snapshot.bars.length ? `${formatLocalTime(range.from)}–${formatLocalTime(range.to)}` : "—"]];
  statsTable.replaceChildren(...rows.map(([label, result]) => { const row = document.createElement("tr"); const name = document.createElement("td"); const valueCell = document.createElement("td"); name.textContent = label; valueCell.textContent = result; valueCell.className = statTone(label, result); if (label === "Resource count") valueCell.title = "Live listeners, timers and observers. Returns to baseline after Destroy ×20."; row.append(name, valueCell); return row; }));
  checkLabAction();
}
function renderStatRows(rows: Array<[string, string]>): HTMLTableRowElement[] { return rows.map(([label, result]) => { const row = document.createElement("tr"); const name = document.createElement("td"); const valueCell = document.createElement("td"); name.textContent = label; valueCell.textContent = result; valueCell.className = statTone(label, result); row.append(name, valueCell); return row; }); }

function renderAskPipeline(completed: number, planningSkipped = false, model?: string): void {
  if (completed >= 4) { const summary = document.createElement("div"); summary.className = "ask-pipeline-summary"; summary.textContent = `✓ Understood · ${planningSkipped ? "Plan skipped" : `✓ Planned (${model ?? "model"})`} · ✓ Validated · ✓ Computed`; askResults.replaceChildren(summary); return; }
  const pipeline = document.createElement("ol"); pipeline.className = "ask-pipeline"; pipeline.setAttribute("aria-label", "Ask progress");
  for (const [index, label] of ["Understand", "Plan", "Validate", "Compute"].entries()) { const done = index < completed && !(planningSkipped && index === 1); const item = document.createElement("li"); item.className = done ? "complete" : index === completed ? "current" : planningSkipped && index === 1 ? "skipped" : ""; item.textContent = done ? `${label} ✓` : index === 1 && planningSkipped ? `${label} skipped` : label; pipeline.append(item); }
  askResults.replaceChildren(pipeline);
}

function renderAskAnswer(result: Extract<AskResult, { kind: "answer" }>, origin: string, question: string): void {
  if ("range" in result) { renderRangeAskAnswer(result, origin); return; }
  if (!("spec" in result)) return;
  renderAskPipeline(4, origin === "Rule-based", origin.match(/Planned by LLM · (.+?) · validated/)?.[1]);
  const query = chart.query(result.spec, { range: "visible", highlight: true });
  const valuesByTime = new Map(query.matches.map((match) => [match.t, match.values]));
  const matchCount = Number(result.facts.find((fact) => fact.label === "Matches")?.value ?? query.counts.matched);
  const multiResult = matchCount > 1;
  const hero = document.createElement("div"); hero.className = "ask-hero";
  const heading = document.createElement("strong"); if (matchCount === 0) heading.textContent = zeroMatchTitle(result); else appendHeroHeading(heading, result, valuesByTime); if (result.spec.assumption) { const approximate = document.createElement("span"); approximate.className = "ask-approximate"; approximate.textContent = "≈ approximate"; heading.append(" ", approximate); }
  const sentence = document.createElement("p"); sentence.textContent = result.text;
  hero.append(heading, sentence);
  const kpis = document.createElement("div"); kpis.className = "ask-kpis";
  const share = result.facts.find((fact) => fact.label === "Closed candles");
  const closedCount = Number(share?.value ?? 0);
  for (const [label, value] of ([["Closed", closedCount], ["Matches", result.facts.find((fact) => fact.label === "Matches")?.value ?? matchCount], ["Share", `${closedCount ? Math.round((matchCount / closedCount) * 100) : 0}%`]] as Array<[string, string | number]>)) { const tile = document.createElement("div"); tile.className = "ask-kpi"; tile.innerHTML = `<span>${label}</span><strong>${value}</strong>`; kpis.append(tile); }
  const matches = result.evidence.slice(); evidenceButtons = new Map();
  const strip = document.createElement("div"); strip.className = "ask-match-strip"; strip.setAttribute("aria-label", `${matches.length} evidence matches across the visible range`);
  const range = chart.getVisibleRange(); const span = Math.max(1, range.to - range.from);
  for (const time of matches) { const tick = document.createElement("button"); tick.type = "button"; tick.className = "ask-match-tick"; tick.style.left = `${Math.max(0, Math.min(100, ((time - range.from) / span) * 100))}%`; tick.title = `Jump to ${formatLocalTime(time)}`; tick.setAttribute("aria-label", `Evidence at ${formatLocalTime(time)}`); tick.onclick = () => chart.focusTime(time); strip.append(tick); evidenceButtons.set(time, tick); }
  const evidence = document.createElement("div"); evidence.className = "ask-evidence-list";
  for (const [index, time] of matches.slice(0, 5).entries()) { const item = document.createElement("button"); item.type = "button"; item.className = "ask-evidence-item"; item.textContent = `${formatLocalTime(time)} · ${matchValue(result, index, valuesByTime)}`; item.onclick = () => chart.focusTime(time); item.onmouseenter = () => chart.highlight(time); item.onmouseleave = () => chart.highlight(null); item.onfocus = () => chart.highlight(time); item.onblur = () => chart.highlight(null); evidence.append(item); evidenceButtons.set(time, item); }
  if (matches.length > 5) { const more = document.createElement("span"); more.className = "ask-more-evidence"; more.textContent = `+${matches.length - 5} more`; evidence.append(more); }
  const actions = document.createElement("div"); actions.className = "ask-action-row";
  const jump = document.createElement("button"); jump.type = "button"; jump.textContent = "Jump to candle"; jump.disabled = matches.length === 0; jump.onclick = () => { if (matches[0] !== undefined) chart.focusTime(matches[0]); };
  const view = document.createElement("button"); view.type = "button"; view.textContent = "View spec ↗"; view.onclick = () => openSpecModal(result.spec, origin, question, view);
  const copy = document.createElement("button"); copy.type = "button"; copy.textContent = "Copy spec"; copy.onclick = () => { void copySpec(JSON.stringify(result.spec, null, 2), copy); }; actions.append(jump, view, copy);
  const technical = document.createElement("details"); technical.className = "ask-technical-details"; const technicalSummary = document.createElement("summary"); technicalSummary.textContent = "Technical details"; const technicalOrigin = chip(origin); const technicalSpec = document.createElement("p"); technicalSpec.className = "muted"; technicalSpec.textContent = summarizeSpec(result.spec); const forming = document.createElement("p"); forming.textContent = "Forming candle excluded"; const assumption = result.spec.assumption ? Object.assign(document.createElement("p"), { textContent: `Assumption: ${result.spec.assumption}` }) : null; technical.append(technicalSummary, technicalOrigin, technicalSpec, forming); if (assumption) technical.append(assumption); technical.append(actions);
  const footer = document.createElement("div"); footer.className = "ask-footer-chips";
  const nodes: Node[] = [hero]; if (multiResult) nodes.push(kpis, strip); nodes.push(evidence, technical, footer); askResults.replaceChildren(...nodes); if (result.suggestions?.length) appendSuggestions(result.suggestions);
  updateAskClear();
}

function renderRangeAskAnswer(result: RangeAnswer, origin: string): void {
  renderAskPipeline(4, origin === "Rule-based");
  const hero = document.createElement("div"); hero.className = "ask-hero";
  const heading = document.createElement("strong"); heading.textContent = `${result.range.stats.changePct >= 0 ? "Up" : "Down"} ${result.range.stats.changePct >= 0 ? "+" : ""}${result.range.stats.changePct.toFixed(2)}%`;
  const sentence = document.createElement("p"); sentence.textContent = result.text; hero.append(heading, sentence);
  const kpis = document.createElement("div"); kpis.className = "ask-kpis";
  for (const [label, value] of [["Change %", `${result.range.stats.changePct >= 0 ? "+" : ""}${result.range.stats.changePct.toFixed(2)}%`], ["Change", `${result.range.stats.changeAbs >= 0 ? "+" : ""}${result.range.stats.changeAbs.toFixed(2)}`], ["High / low", `${result.range.stats.high.value.toFixed(2)} / ${result.range.stats.low.value.toFixed(2)}`]] as Array<[string, string | number]>) { const tile = document.createElement("div"); tile.className = "ask-kpi"; tile.innerHTML = `<span>${label}</span><strong>${value}</strong>`; kpis.append(tile); }
  const technical = document.createElement("details"); technical.className = "ask-technical-details"; const technicalSummary = document.createElement("summary"); technicalSummary.textContent = "Technical details"; const forming = document.createElement("p"); forming.textContent = "Forming candle excluded"; technical.append(technicalSummary, chip(origin), chip("Range stats · closed candles only"), forming);
  const footer = document.createElement("div"); footer.className = "ask-footer-chips";
  askResults.replaceChildren(hero, kpis, technical, footer); updateAskClear();
}

function chip(text: string): HTMLSpanElement { const element = document.createElement("span"); element.className = "ask-chip"; element.textContent = text; return element; }
function appendHeroHeading(heading: HTMLElement, result: SpecAnswer, valuesByTime: Map<number, Record<string, number>>): void { const match = result.evidence[0]; if (match === undefined) { heading.textContent = result.text.split(":")[0] ?? "Result"; return; } const values = valuesByTime.get(match); const value = matchValue(result, 0, valuesByTime); heading.append(document.createTextNode(`${heroLabel(result)}  `)); const number = document.createElement("span"); number.textContent = value; number.className = values?.change_pct !== undefined ? values.change_pct < 0 ? "ask-number-negative" : values.change_pct > 0 ? "ask-number-positive" : "" : result.spec.kind === "extreme" && (result.spec.metric === "down_move" || result.spec.candle === "down") ? "ask-number-negative" : result.spec.kind === "extreme" && result.spec.candle === "up" ? "ask-number-positive" : ""; heading.append(number, document.createTextNode(` · ${formatLocalTime(match)}`)); }
function heroLabel(result: SpecAnswer): string { if (result.spec.kind === "extreme") { const prefix = result.spec.limit > 1 ? `Top ${result.spec.limit} ` : "Largest "; const suffix = result.spec.limit > 1 ? "s" : ""; if (result.spec.candle === "down" || result.spec.metric === "down_move") return `${prefix}red candle${suffix}`; if (result.spec.candle === "up" || result.spec.metric === "up_move") return `${prefix}green candle${suffix}`; if (result.spec.metric === "range_pct") return `${prefix}high–low range${suffix}`; if (result.spec.metric === "body_pct") return `${prefix}body move${suffix}`; } return result.text.split(":")[0] ?? "Result"; }
function zeroMatchTitle(result: SpecAnswer): string { if (result.spec.kind === "filter") { const condition = result.spec.conditions[0]; if (condition?.field === "change_pct") return `No ${condition.op === "<" ? "drops" : "rises"} ${Math.abs(Number(condition.ref))}%`; } return "No matches in view"; }
function matchValue(result: SpecAnswer, index: number, valuesByTime: Map<number, Record<string, number>>): string { const time = result.evidence[index]; const fact = result.spec.kind === "sequence" ? `streak ${result.spec.then.min}` : undefined; if (fact) return fact; const values = time === undefined ? undefined : valuesByTime.get(time); if (values?.change_pct !== undefined) return `${values.change_pct >= 0 ? "+" : ""}${values.change_pct.toFixed(2)}%`; if (values?.metric !== undefined) return values.metric.toLocaleString(undefined, { maximumFractionDigits: 5 }); if (values?.close !== undefined) return values.close.toLocaleString(undefined, { maximumFractionDigits: 5 }); return `#${index + 1}`; }

function renderAskClarification(result: Extract<AskResult, { kind: "clarify" }>): void {
  askHelp.textContent = result.question;
  const options = result.options.map((option) => { const optionButton = document.createElement("button"); optionButton.textContent = option.label; optionButton.onclick = () => { const query = chart.query(option.spec, { range: "visible", highlight: true, label: option.label }); askHelp.textContent = `${option.label}: ${query.counts.matched} matches`; }; return optionButton; }); askResults.replaceChildren(...options);
}

function rememberQuestion(question: string): void {
  const value = question.trim(); if (!value) return;
  const existing = recentQuestions.indexOf(value); if (existing >= 0) recentQuestions.splice(existing, 1);
  recentQuestions.unshift(value); recentQuestions.splice(3);
  askHistory.replaceChildren(...recentQuestions.map((recent) => { const button = document.createElement("button"); button.type = "button"; button.textContent = recent; button.title = `Ask again: ${recent}`; button.onclick = () => { askInput.value = recent; void runAsk(); }; return button; }));
}

function updateAskClear(): void { askClearButton.hidden = askInput.value.trim().length === 0 && evidenceButtons.size === 0; }
function clearAsk(): void { chart.clearQuery(); chart.highlight(null); askInput.value = ""; askHelp.textContent = ""; askResults.replaceChildren(); evidenceButtons = new Map(); updateAskClear(); askInput.focus(); }
function unsupportedMessage(text: string, reason?: string): string { return reason ? `Out of scope: ${reason}. I can analyse what the chart shows — try:` : text; }

function renderSuggestions(suggestions: string[]): void {
  const uniqueSuggestions = [...new Set(suggestions)].filter((suggestion) => !askExamplePhrases.includes(suggestion));
  const chips = uniqueSuggestions.map((suggestion) => { const chip = document.createElement("button"); chip.textContent = suggestion; chip.title = `Ask: ${suggestion}`; chip.onclick = () => { askInput.value = suggestion; void runAsk(); }; return chip; });
  askResults.replaceChildren(...chips);
}

function appendSuggestions(suggestions: string[]): void { const uniqueSuggestions = [...new Set(suggestions)].filter((suggestion) => !askExamplePhrases.includes(suggestion)); if (uniqueSuggestions.length === 0) return; const chips = document.createElement("div"); chips.className = "result-chips ask-suggestions"; for (const suggestion of uniqueSuggestions) { const chip = document.createElement("button"); chip.textContent = suggestion; chip.title = `Ask: ${suggestion}`; chip.onclick = () => { askInput.value = suggestion; void runAsk(); }; chips.append(chip); } askResults.append(chips); }
function summarizeSpec(spec: QuerySpec): string {
  if (spec.kind === "filter") { const condition = spec.conditions[0]; if (condition) { const reference = typeof condition.ref === "object" ? `${condition.ref.indicator.toUpperCase()}(${condition.ref.period})` : String(condition.ref); return `filter · ${condition.field} ${condition.op} ${reference}`; } return "filter"; }
  if (spec.kind === "extreme") return `extreme · ${spec.order} ${spec.metric} (#${spec.limit})`;
  if (spec.kind === "sequence") return `sequence · ${spec.first.type} → ${spec.then.type}`;
  return "latest · close";
}
async function copySpec(value: string, button: HTMLButtonElement): Promise<void> { try { if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value); else copyWithSelection(value); } catch { copyWithSelection(value); } button.textContent = "Copied ✓"; window.setTimeout(() => { button.textContent = "Copy"; }, 1_500); }
function copyWithSelection(value: string): void { const textarea = document.createElement("textarea"); textarea.value = value; textarea.style.position = "fixed"; textarea.style.opacity = "0"; document.body.append(textarea); textarea.select(); document.execCommand("copy"); textarea.remove(); }

function highlightJson(value: string): string {
  const escaped = value.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[character] ?? character));
  return escaped.replace(/("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g, (match, quoted: string | undefined, colon: string | undefined) => {
    if (quoted) return colon ? `<span class="spec-key">${quoted}</span>${colon}` : `<span class="spec-string">${quoted}</span>`;
    if (/^(true|false|null)$/.test(match)) return `<span class="spec-literal">${match}</span>`;
    return `<span class="spec-number">${match}</span>`;
  });
}

function openSpecModal(spec: QuerySpec, origin: string, question: string, trigger: HTMLElement): void {
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : trigger;
  const backdrop = document.createElement("div"); backdrop.className = "spec-modal-backdrop"; backdrop.setAttribute("role", "presentation");
  const dialog = document.createElement("section"); dialog.className = "spec-modal-dialog"; dialog.setAttribute("role", "dialog"); dialog.setAttribute("aria-modal", "true"); dialog.setAttribute("aria-labelledby", "spec-modal-title");
  const title = document.createElement("h2"); title.id = "spec-modal-title"; title.textContent = "How I answered";
  const close = document.createElement("button"); close.type = "button"; close.className = "spec-modal-close"; close.textContent = "Close";
  const header = document.createElement("header"); header.className = "spec-modal-header"; header.append(title, close);
  const badge = document.createElement("span"); badge.className = "ask-origin-badge"; badge.textContent = origin;
  const original = document.createElement("p"); original.className = "spec-modal-question"; original.textContent = `Question: ${question}`;
  const assumption = spec.assumption ? Object.assign(document.createElement("p"), { className: "spec-modal-assumption", textContent: `Assumption: ${spec.assumption}` }) : null;
  const code = document.createElement("pre"); code.className = "spec-modal-json"; code.innerHTML = highlightJson(JSON.stringify(spec, null, 2));
  const copy = document.createElement("button"); copy.type = "button"; copy.textContent = "Copy"; copy.onclick = () => { void copySpec(JSON.stringify(spec, null, 2), copy); };
  const open = document.createElement("button"); open.type = "button"; open.textContent = "Open in new tab"; open.onclick = () => { const url = URL.createObjectURL(new Blob([JSON.stringify(spec, null, 2)], { type: "application/json" })); window.open(url, "_blank", "noopener,noreferrer"); window.setTimeout(() => URL.revokeObjectURL(url), 60_000); };
  const run = document.createElement("button"); run.type = "button"; run.textContent = "Run again"; run.onclick = () => { const result = chart.query(spec, { range: "visible", highlight: true }); askHelp.textContent = `Ran again: ${result.counts.matched} matches`; closeModal(); };
  const actions = document.createElement("footer"); actions.className = "spec-modal-actions"; actions.append(copy, open, run, close.cloneNode(true));
  const footerClose = actions.lastElementChild as HTMLButtonElement; footerClose.onclick = () => closeModal(); close.onclick = () => closeModal();
  dialog.append(header, badge, original); if (assumption) dialog.append(assumption); dialog.append(code, actions); backdrop.append(dialog); document.body.append(backdrop);
  const focusables = () => Array.from(dialog.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'));
  const onKeydown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); closeModal(); return; } if (event.key !== "Tab") return; const items = focusables(); if (!items.length) return; const first = items[0]!; const last = items[items.length - 1]!; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } };
  const closeModal = () => { document.removeEventListener("keydown", onKeydown); backdrop.remove(); previousFocus.focus(); };
  backdrop.onclick = (event) => { if (event.target === backdrop) closeModal(); };
  document.addEventListener("keydown", onKeydown); close.focus();
}

async function runAsk(): Promise<void> {
  evidenceButtons = new Map();
  updateAskClear();
  renderAskPipeline(0);
  const result = chart.ask(askInput.value);
  if (result.kind === "answer") {
    rememberQuestion(askInput.value);
    renderAskAnswer(result, "Rule-based", askInput.value);
    return;
  }
  if (result.kind === "clarify") {
    rememberQuestion(askInput.value);
    renderAskClarification(result);
    return;
  }
  renderAskPipeline(1); askHelp.textContent = "thinking…";
  try {
    const range = chart.getVisibleRange();
    const response = await fetch("/ask/plan", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ question: askInput.value, symbol, interval: "1m", visibleRange: range }) });
    const contentType = response.headers.get("content-type") ?? "";
    const rawBody = await response.text();
    if (!response.ok) {
      if (!contentType.toLowerCase().includes("application/json") || rawBody.trim().length === 0) throw new Error(`planner unreachable (HTTP ${response.status})`);
      let errorBody: { reason?: string };
      try { errorBody = JSON.parse(rawBody) as { reason?: string }; } catch { throw new Error(`planner unreachable (HTTP ${response.status})`); }
      const reason = response.status === 422 || response.status === 501 || response.status === 429 ? "couldn't plan a valid query" : errorBody.reason ?? `HTTP ${response.status}`;
      throw new Error(reason);
    }
    if (!contentType.toLowerCase().includes("application/json") || rawBody.trim().length === 0) throw new Error(`planner unreachable (HTTP ${response.status})`);
    let body: { kind?: string; spec?: QuerySpec; assumption?: string; model?: string; question?: string; options?: Array<{ label: string; spec: QuerySpec }>; reason?: string };
    try { body = JSON.parse(rawBody) as typeof body; } catch { throw new Error(`planner unreachable (HTTP ${response.status})`); }
    const origin = `Planned by LLM · ${body.model ?? "model"} · validated spec`;
    renderAskPipeline(3);
    if (body.kind === "spec" && body.spec) { const query = chart.query(body.spec, { range: "visible", highlight: true }); const planned = finishQuery(body.spec, query, "Planned query", "the visible range", body.assumption ?? body.spec.assumption); if (planned.kind === "answer") { rememberQuestion(askInput.value); renderAskAnswer(planned, origin, askInput.value); } return; }
    if (body.kind === "clarify" && body.question && body.options) { rememberQuestion(askInput.value); renderAskClarification({ kind: "clarify", question: body.question, options: body.options }); return; }
    const reason = body.reason ?? "The planner did not find a supported plan.";
    askHelp.textContent = unsupportedMessage(result.text, reason);
    renderSuggestions(result.suggestions);
  } catch (error) {
    const reason = error instanceof Error ? error.message : "planner unavailable";
    askHelp.textContent = unsupportedMessage(result.text, reason);
    renderSuggestions(result.suggestions);
  }
}
function showRangeInsight(): void { const insight = chart.inspectRange(chart.getVisibleRange()); const visible = chart.getVisibleRange(); const verified = document.createElement("div"); verified.textContent = `Visible range: ${formatLocalTime(visible.from)}–${formatLocalTime(visible.to)} · change ${insight.stats.changePct.toFixed(2)}%, high ${insight.stats.high.value.toFixed(2)}, low ${insight.stats.low.value.toFixed(2)}, drawdown ${insight.stats.maxDrawdown.value.toFixed(2)}%, up/down ${insight.stats.up}/${insight.stats.down}`; const structure = document.createElement("div"); structure.textContent = `Structure: ${insight.swings.structure}; ${insight.swings.confirmed.length} confirmed swings`; const conflicts = document.createElement("div"); conflicts.textContent = insight.conflicts.length ? `Conflicts: ${insight.conflicts.map((conflict) => `${conflict.kind} (${conflict.count})`).join(", ")}` : "Conflicts: none detected"; const details = document.createElement("div"); details.textContent = insight.lines.join(" "); const high = document.createElement("button"); high.textContent = "High"; high.onclick = () => chart.focusTime(insight.stats.high.time); const low = document.createElement("button"); low.textContent = "Low"; low.onclick = () => chart.focusTime(insight.stats.low.time); rangeInsight.replaceChildren(Object.assign(document.createElement("strong"), { textContent: insight.headline }), verified, structure, conflicts, details, high, low); }

function log(message: string): void { if (message === "backfilled 0 bars") return; const previous = logEntries[0]; if (previous?.message === message) previous.count += 1; else logEntries.unshift({ time: logTime(), message, count: 1 }); logEntries = logEntries.slice(0, 8); chaosLog.replaceChildren(...logEntries.map((entry) => { const item = document.createElement("li"); item.textContent = `${entry.time} ${entry.message}${entry.count > 1 ? ` ×${entry.count}` : ""}`; return item; })); }
function formatLocalTime(time: number): string { return new Date(time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
function logTime(): string { const now = new Date(); return [now.getHours(), now.getMinutes(), now.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":"); }
function statTone(label: string, value: string): string { const amount = Number(value); if (label === "Status") return currentStatus.state === "live" ? "stat-good" : /error|fail|unavailable|rejected/i.test(value) ? "stat-error" : "stat-warn"; if (label === "Source") return currentStatus.source === "twelvedata" ? "stat-good" : "stat-neutral"; if (["Duplicates dropped", "Late fixes", "Stale rejected", "Obsolete rejected", "Gaps"].includes(label)) return amount > 0 ? "stat-warn" : "stat-neutral"; if (label === "Invalid dropped") return amount > 0 ? "stat-error" : "stat-neutral"; if (label === "Bars" || label === "Freshness") return amount > 0 || label === "Freshness" && lastUpdateAt > 0 ? "stat-good" : "stat-neutral"; return "stat-neutral"; }
function addLabResult(message: string): void { const item = document.createElement("p"); item.textContent = message; testLabResults.prepend(item); while (testLabResults.children.length > 5) testLabResults.lastElementChild?.remove(); }
function checkLabAction(): void { if (!pendingLabAction || pendingLabAction.completed) return; const before = pendingLabAction.before; const changes = (["duplicatesDropped", "lateFixes", "staleRejected", "obsoleteRejected", "invalidDropped", "gaps", "bars"] as const).map((key) => ({ key, delta: latestStats[key] - before[key] })).filter((item) => item.delta !== 0); if (changes.length === 0 && Date.now() < pendingLabAction.deadline) return; const result = changes.length ? changes.map((item) => `${item.key} ${item.delta > 0 ? "+" : ""}${item.delta}`).join(", ") : "no counter delta observed"; const candleNote = latestStats.bars === before.bars ? ", candles unchanged" : `, bars ${latestStats.bars - before.bars > 0 ? "+" : ""}${latestStats.bars - before.bars}`; addLabResult(`✓ ${pendingLabAction.label} — ${result}${pendingLabAction.label === "Duplicate rejected" ? candleNote : ""}`); pendingLabAction.completed = true; pendingLabAction = null; }
function group(label: string, parent: HTMLElement = toolbar): HTMLElement { const element = document.createElement("div"); element.className = "toolbar-group"; element.setAttribute("aria-label", label); parent.append(element); return element; }
function button(parent: HTMLElement, label: string, action: () => void, title?: string): void { const element = document.createElement("button"); element.textContent = label; if (title) element.title = title; element.onclick = action; parent.append(element); }
function isRejected(result: UpdateResult): boolean { return result.kind === "duplicate" || result.kind === "obsolete-rejected" || result.kind === "stale-rejected"; }
let pendingLabAction: { label: string; before: DemoStats; deadline: number; completed: boolean } | null = null;
async function chaos(action: string, n?: number, label = action): Promise<void> { if (offline) { log(`${action} queued in offline mode`); addLabResult(`✓ ${label} — offline mode; no network stat delta`); return; } pendingLabAction = { label, before: { ...latestStats }, deadline: Date.now() + 2_500, completed: false }; try { const response = await fetch("/chaos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, symbol, n, clientId: feed?.clientId() }) }); if (!response.ok) throw new Error(`HTTP ${response.status}`); log(`${action} queued`); window.setTimeout(checkLabAction, 2_500); } catch (error) { pendingLabAction = null; addLabResult(`✕ ${label} — request failed: ${error instanceof Error ? error.message : "unknown error"}`); } }

const timeframe = group("Timeframe"); button(timeframe, "1m", () => chart.setTimeframe("1m")); button(timeframe, "5m", () => chart.setTimeframe("5m")); button(timeframe, "15m", () => chart.setTimeframe("15m")); button(timeframe, "1h", () => chart.setTimeframe("1h"));
const indicators = group("Indicators"); button(indicators, "SMA10", () => chart.setIndicators([{ type: "sma", period: 10, color: "#f4c95d" }])); button(indicators, "EMA20", () => chart.setIndicators([{ type: "ema", period: 20, color: "#a78bfa" }]));
const live = group("Live"); button(live, "Go live", () => chart.goLive()); button(live, "Dark / light", () => { const next = document.documentElement.dataset.theme === "light" ? "dark" : "light"; document.documentElement.dataset.theme = next; chart.applyOptions({ theme: next }); });
const chaosGroup = group("Chaos", testLabToolbar); button(chaosGroup, "Duplicate", () => void chaos("duplicate", undefined, "Duplicate rejected"), "Send the same event twice; watch Duplicates dropped."); button(chaosGroup, "Late tick", () => void chaos("out-of-order", 1, "Late tick merged"), "Send a late event; watch Late fixes."); button(chaosGroup, "Out-of-order burst", () => void chaos("out-of-order", 5, "Out-of-order burst"), "Send a burst out of order; watch Late fixes and candles."); const skip = document.createElement("input"); skip.type = "number"; skip.min = "1"; skip.value = "3"; skip.title = "Skipped intervals"; chaosGroup.append(skip); button(chaosGroup, "Skip N intervals", () => void chaos("gap", Number(skip.value) || 3, `Gap ${Number(skip.value) || 3} intervals`), "Skip intervals; watch Gaps and the gap band."); button(chaosGroup, "Disconnect 10s → reconnect", () => void chaos("disconnect", 10, "Reconnect"), "Disconnect this feed; watch Status and Last update."); button(chaosGroup, "Burst 50", () => void chaos("burst", 50, "Burst 50"), "Send 50 updates; watch Bars and rejects.");
const lifecycle = group("Lifecycle", testLabToolbar); button(lifecycle, "Mobile view", () => { chartHost.classList.toggle("mobile-preview"); chart.resize(); }); button(lifecycle, "Destroy ×20", () => { const before = chart.resourceCount(); const preservedBars = loadedBars.slice(); feed?.dispose(); chart.destroy(); for (let index = 0; index < 20; index += 1) { chart = createChart(chartHost, { symbol, baseInterval: "1m", precision: precisionForBars(preservedBars) }); if (preservedBars.length) { chart.setSeries({ symbol, baseInterval: "1m", precision: precisionForBars(preservedBars) }); chart.setHistory(preservedBars); } chart.destroy(); } startChart(); requestAnimationFrame(() => log(`destroy ×20: resources ${before} → ${chart.resourceCount()}`)); });

const symbolGroup = group("Symbols");
for (const availableSymbol of ["BTC/USD", "ETH/USD", "SOL/USD"]) { const element = document.createElement("button"); element.onclick = () => selectSymbol(availableSymbol); symbolButtons.set(availableSymbol, element); symbolGroup.append(element); }
updateSymbolButtons();
function selectSymbol(nextSymbol: string): void { if (nextSymbol === symbol) return; symbol = nextSymbol; loadStartedAt.set(symbol, Date.now()); const cached = seriesCache.get(symbol); loadedBars = cached?.slice() ?? []; generation = chart.setSeries({ symbol, baseInterval: "1m", precision: cached ? precisionForBars(cached) : 2 }); if (cached?.length) chart.setHistory(cached); feed?.setSymbol(symbol); chart.markDataHealth({ time: Date.now(), kind: "reconnect", detail: `switched to ${symbol}` }); log(`switched symbol to ${symbol}${cached?.length ? " (cached)" : ""}`); }
function updateSymbolButtons(): void { for (const [availableSymbol, element] of symbolButtons) { const status = symbolAvailability.get(availableSymbol); const label = status?.reason === "market closed" ? "market closed" : status?.live === false ? "unavailable" : status?.live === true ? "live" : currentStatus.source === "sim" ? "sim" : "pending"; element.textContent = `${availableSymbol} · ${label}`; element.title = status?.reason ?? "Live availability pending"; element.classList.toggle("active", availableSymbol === symbol); } }
askButton.onclick = () => { void runAsk(); };
askInput.oninput = updateAskClear;
askInput.onkeydown = (event) => { if (event.key === "Enter") void runAsk(); if (event.key === "Escape") { event.preventDefault(); clearAsk(); } };
askClearButton.onclick = clearAsk;
rangeButton.onclick = showRangeInsight;
for (const examplePhrase of askExampleChips) { const example = document.createElement("button"); example.textContent = examplePhrase.label; example.title = `Run: ${examplePhrase.phrase}`; example.onclick = () => { askInput.value = examplePhrase.phrase; void runAsk(); }; askExamples.append(example); }
loadStartedAt.set(symbol, Date.now());
startChart();
updateAskClear();
