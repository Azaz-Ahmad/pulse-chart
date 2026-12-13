import { ChartState, InteractionController, type Annotation, type AskResult, type IndicatorConfig, type QuerySpec } from "@pulse/core";
import type { Bar, Interval, Tick, UpdateResult } from "@pulse/core";
import { Disposables } from "../dom/disposables.js";
import { CanvasHost } from "../dom/canvas-host.js";
import { InputHandlers } from "../dom/input.js";
import { Scheduler } from "../dom/scheduler.js";
import type { ChartApi, ChartCreationOptions, ChartEvent, ChartSnapshot } from "./types.js";

const defaults: Required<ChartCreationOptions> = { symbol: "", baseInterval: "1m", interval: "1m", precision: 2, theme: "dark" };

/** Creates the public chart façade while keeping browser effects isolated in DOM modules. */
export function createChart(container: HTMLElement, options: ChartCreationOptions = {}): ChartApi {
  const state = new ChartState(); const resolved = { ...defaults, ...options }; state.setSeries({ symbol: resolved.symbol, baseInterval: resolved.baseInterval, precision: resolved.precision }); state.options.theme = resolved.theme; if (resolved.interval !== resolved.baseInterval) state.setTimeframe(resolved.interval);
  const disposables = new Disposables(); let destroyed = false; const listeners = new Map<ChartEvent, Set<(value: unknown) => void>>();
  const emit = (event: ChartEvent, value: unknown): void => { listeners.get(event)?.forEach((callback) => callback(value)); };
  const ensureAlive = (): void => { if (destroyed) throw new Error("chart destroyed"); };
  let host: CanvasHost; let scheduler: Scheduler;
  const controller = new InteractionController(state, { getBars: () => state.visibleBars() });
  const checkHistory = (): void => { const request = state.historyRequest(); if (request) emit("needHistory", request); };
  const onGesture = (gesture: import("@pulse/core").Gesture): void => { ensureAlive(); controller.apply(gesture); if (gesture.kind === "hover" || gesture.kind === "leave" || gesture.kind === "long-press") emit("crosshair", state.crosshair); if (gesture.kind === "pan-move" || gesture.kind === "wheel" || gesture.kind === "pinch" || gesture.kind === "key") emit("viewport", state.viewport.time.visibleTimeRange()); checkHistory(); scheduler.schedule(); };
  host = new CanvasHost(container, disposables, (width, height) => { state.setSize(width, height); scheduler?.schedule(); }); scheduler = new Scheduler(state, controller, host, disposables, checkHistory); new InputHandlers(host.overlay, disposables, onGesture); scheduler.schedule();
  const notifyUpdate = (result: UpdateResult): UpdateResult => { emit("update", result); emit("stats", state.store.stats()); if (result.kind === "inserted") emit("gap", state.store.stats().gaps); checkHistory(); scheduler.schedule(); return result; };
  const api: ChartApi = {
    setSeries(value) { ensureAlive(); const generation = state.setSeries(value); scheduler.schedule(); return generation; },
    applyOptions(value) { ensureAlive(); state.applyOptions(value); scheduler.schedule(); },
    setFeedStatus(value) { ensureAlive(); state.setFeedStatus(value); scheduler.schedule(); },
    markDataHealth(value) { ensureAlive(); state.addDataHealth(value); scheduler.schedule(); },
    setHistory(value) { ensureAlive(); state.setHistory(value); state.setLastUpdateTime(Date.now()); notifyUpdate({ kind: "updated", index: -1 }); },
    prependHistory(value) { ensureAlive(); const result = state.prependHistory(value); scheduler.schedule(); return result; },
    fillGap(value) { ensureAlive(); const added = state.fillGap(value); state.setLastUpdateTime(Date.now()); emit("stats", state.store.stats()); scheduler.schedule(); return added; },
    pushUpdate(value) { ensureAlive(); const { generation, ...update } = value; const result = state.applyUpdate(update, generation); if (result.kind !== "duplicate" && result.kind !== "obsolete-rejected" && result.kind !== "stale-rejected") state.setLastUpdateTime(Date.now()); return notifyUpdate(result); },
    setTimeframe(value) { ensureAlive(); state.setTimeframe(value); emit("viewport", state.viewport.time.visibleTimeRange()); scheduler.schedule(); },
    setIndicators(value: IndicatorConfig[]) { ensureAlive(); state.setIndicators(value); scheduler.schedule(); },
    setAnnotations(value: Annotation[]) { ensureAlive(); state.setAnnotations(value); scheduler.schedule(); },
    getVisibleRange() { ensureAlive(); return state.viewport.time.visibleTimeRange(); },
    getSnapshot() { ensureAlive(); const snapshot: ChartSnapshot = { version: state.store.version, symbol: state.options.symbol, interval: state.options.interval, bars: Object.freeze(state.visibleBars().map((bar) => Object.freeze({ ...bar }))) }; return Object.freeze(snapshot); },
    subscribe(event, callback) { ensureAlive(); const callbacks = listeners.get(event) ?? new Set(); callbacks.add(callback); listeners.set(event, callbacks); return () => callbacks.delete(callback); },
    resize(width, height) { ensureAlive(); host.resize(width, height); },
    goLive() { ensureAlive(); state.goLive(); scheduler.schedule(); },
    setConnectionStatus(connected) { ensureAlive(); state.setLastUpdateTime(state.lastUpdateTime, connected); scheduler.schedule(); },
    destroy() { if (destroyed) return; destroyed = true; scheduler.cancel(); host.destroy(); disposables.clear(); listeners.clear(); state.setSeries({ symbol: "", baseInterval: "1m", precision: 2 }); },
    resourceCount() { return disposables.count(); },
    query(spec: QuerySpec, options = {}) { ensureAlive(); state.clearQuery(); const range = options.range === "visible" || options.range === undefined ? state.viewport.time.visibleTimeRange() : options.range; const result = state.query(spec, range); if (options.highlight) state.setQueryMarkers([...result.matches.map((match) => ({ ...match, ...(options.label === "Ask" ? {} : { label: options.label }) })), ...(result.hint?.time === undefined ? [] : [{ t: result.hint.time, values: {} }])]); scheduler.schedule(); return result; },
    ask(text: string): AskResult { ensureAlive(); const result = state.ask(text); scheduler.schedule(); return result; },
    clearQuery() { ensureAlive(); state.clearQuery(); scheduler.schedule(); },
    inspectRange(range) { ensureAlive(); const insight = state.inspectRange(range); emit("rangeInsight", insight); scheduler.schedule(); return insight; },
    clearRange() { ensureAlive(); state.clearRange(); scheduler.schedule(); },
    focusTime(time) { ensureAlive(); state.focusTime(time); scheduler.schedule(); },
    highlight(time) { ensureAlive(); state.setHighlightedTime(time); scheduler.schedule(); },
  };
  return api;
}

export type { Bar, Interval, Tick, UpdateResult } from "@pulse/core";
