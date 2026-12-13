import { ChartState, buildRenderModel, type Annotation, type ChartOptions, type IndicatorConfig } from "@pulse/core";
import type { Bar, Interval, Tick, UpdateResult } from "@pulse/core";
import { paint } from "@pulse/renderer-canvas";
import { Disposables } from "./dom/disposables.js";

export type ChartEvent = "update" | "viewport" | "crosshair" | "stats" | "gap";
export interface ChartApi {
  setSeries(options: { symbol: string; baseInterval: Interval; precision: number }): number;
  setHistory(bars: readonly Bar[]): void;
  prependHistory(bars: readonly Bar[]): { added: number; oldestTime?: number };
  pushUpdate(update: (Bar | Tick) & { generation?: number }): UpdateResult;
  setTimeframe(interval: Interval): void;
  setIndicators(indicators: IndicatorConfig[]): void;
  setAnnotations(annotations: Annotation[]): void;
  getVisibleRange(): { from: number; to: number };
  getSnapshot(): Readonly<{ version: number; symbol: string; interval: Interval; bars: readonly Bar[] }>;
  subscribe(event: ChartEvent, callback: (value: unknown) => void): () => void;
  resize(width?: number, height?: number): void;
  goLive(): void;
  destroy(): void;
  resourceCount(): number;
}

const defaultOptions: Partial<ChartOptions> = { symbol: "", baseInterval: "1m", interval: "1m", precision: 2, theme: "dark" };

/** Creates the DOM adapter; all browser effects stay here while core remains portable. */
export function createChart(container: HTMLElement, options: Partial<ChartOptions> = {}): ChartApi {
  const state = new ChartState(); const resolved = { ...defaultOptions, ...options } as ChartOptions; state.setSeries({ symbol: resolved.symbol, baseInterval: resolved.baseInterval, precision: resolved.precision }); state.options.theme = resolved.theme; const disposables = new Disposables();
  const wrapper = document.createElement("div"); wrapper.style.position = "relative"; wrapper.style.width = "100%"; wrapper.style.height = "100%";
  const base = createCanvas(); const overlay = createCanvas(); wrapper.append(base, overlay); container.append(wrapper); const baseContext = base.getContext("2d"); const overlayContext = overlay.getContext("2d"); if (!baseContext || !overlayContext) throw new Error("Canvas 2D context is unavailable");
  const listeners = new Map<ChartEvent, Set<(value: unknown) => void>>(); let frame: number | null = null; let destroyed = false; let dragging = false; let lastX = 0;
  const emit = (event: ChartEvent, value: unknown): void => { listeners.get(event)?.forEach((callback) => callback(value)); };
  const ensureAlive = (): void => { if (destroyed) throw new Error("chart destroyed"); };
  const render = (): void => { frame = null; if (destroyed) return; const dirty = state.takeDirty(); const model = buildRenderModel(state); if (dirty.has("data") || dirty.has("viewport")) paint(baseContext, model, devicePixelRatio, { overlay: false }); if (dirty.has("overlay") || dirty.has("data") || dirty.has("viewport")) paint(overlayContext, model, devicePixelRatio, { grid: false, candles: false, indicators: false, gaps: false, axes: false }); };
  const schedule = (): void => { if (frame !== null) return; frame = requestAnimationFrame(render); disposables.addAnimationFrame(frame, cancelAnimationFrame); };
  const notifyUpdate = (result: UpdateResult): UpdateResult => { emit("update", result); emit("stats", state.store.stats()); if (result.kind === "inserted") emit("gap", state.store.stats().gaps); schedule(); return result; };
  const resize = (width?: number, height?: number): void => { ensureAlive(); const nextWidth = width ?? container.clientWidth; const nextHeight = height ?? container.clientHeight; state.setSize(nextWidth, nextHeight); for (const canvas of [base, overlay]) { canvas.width = Math.max(1, Math.floor(nextWidth * devicePixelRatio)); canvas.height = Math.max(1, Math.floor(nextHeight * devicePixelRatio)); canvas.style.width = `${nextWidth}px`; canvas.style.height = `${nextHeight}px`; } schedule(); };
  const observer = new ResizeObserver(() => resize()); disposables.add(() => observer.disconnect()); observer.observe(container); resize();
  disposables.addEvent(overlay, "wheel", ((event: WheelEvent) => { event.preventDefault(); ensureAlive(); state.viewport.time.zoomAt(event.offsetX, event.deltaY < 0 ? 1.1 : 0.9); state.mark("viewport"); emit("viewport", state.viewport.time.visibleTimeRange()); schedule(); }) as EventListener);
  disposables.addEvent(overlay, "pointerdown", ((event: PointerEvent) => { dragging = true; lastX = event.clientX; overlay.setPointerCapture(event.pointerId); }) as EventListener);
  disposables.addEvent(overlay, "pointermove", ((event: PointerEvent) => { if (dragging) { state.viewport.pan(event.clientX - lastX); lastX = event.clientX; state.mark("viewport"); emit("viewport", state.viewport.time.visibleTimeRange()); schedule(); } state.setCrosshair({ x: event.offsetX, y: event.offsetY }); emit("crosshair", state.crosshair); schedule(); }) as EventListener);
  disposables.addEvent(overlay, "pointerup", (() => { dragging = false; }) as EventListener);
  const api: ChartApi = {
    setSeries(value) { ensureAlive(); const generation = state.setSeries(value); schedule(); return generation; },
    setHistory(value) { ensureAlive(); state.setHistory(value); notifyUpdate({ kind: "updated", index: -1 }); },
    prependHistory(value) { ensureAlive(); const result = state.prependHistory(value); schedule(); return result; },
    pushUpdate(value) { ensureAlive(); const { generation, ...update } = value; return notifyUpdate(state.applyUpdate(update, generation)); },
    setTimeframe(value) { ensureAlive(); state.setTimeframe(value); emit("viewport", state.viewport.time.visibleTimeRange()); schedule(); },
    setIndicators(value) { ensureAlive(); state.setIndicators(value); schedule(); },
    setAnnotations(value) { ensureAlive(); state.setAnnotations(value); schedule(); },
    getVisibleRange() { ensureAlive(); return state.viewport.time.visibleTimeRange(); },
    getSnapshot() { ensureAlive(); return Object.freeze({ version: state.store.version, symbol: state.options.symbol, interval: state.options.interval, bars: Object.freeze(state.visibleBars().map((bar) => Object.freeze({ ...bar }))) }); },
    subscribe(event, callback) { ensureAlive(); const set = listeners.get(event) ?? new Set(); set.add(callback); listeners.set(event, set); return () => set.delete(callback); },
    resize,
    goLive() { ensureAlive(); state.viewport.goLive(); state.mark("viewport"); schedule(); },
    destroy() { if (destroyed) return; destroyed = true; if (frame !== null) cancelAnimationFrame(frame); disposables.clear(); listeners.clear(); wrapper.remove(); state.setSeries({ symbol: "", baseInterval: "1m", precision: 2 }); },
    resourceCount() { return disposables.count() + (frame === null ? 0 : 1); },
  };
  return api;

  function createCanvas(): HTMLCanvasElement { const canvas = document.createElement("canvas"); canvas.style.position = "absolute"; canvas.style.inset = "0"; canvas.style.touchAction = "none"; return canvas; }
}

export type { Bar, Tick, Interval, UpdateResult, Annotation, IndicatorConfig } from "@pulse/core";
