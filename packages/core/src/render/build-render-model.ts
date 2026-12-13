import { ema } from "../indicators/ema.js";
import { sma } from "../indicators/sma.js";
import { niceTicks, formatPrice } from "../scales/price-scale.js";
import { intervalMs } from "../types.js";
import type { Bar } from "../types.js";
import type { ChartState, IndicatorConfig } from "../state/chart-state.js";
import type { Line, Polyline, Rect, RenderModel, Text } from "./render-model.js";
import { darkTheme, lightTheme } from "./theme.js";

const AXIS_FONT = "500 12px Inter, 'Segoe UI', system-ui, sans-serif";
const HEADER_HEIGHT = 44;
const LABEL_BOX_HEIGHT = 18;

/** Builds a bounded display list and reserves a header so overlay text never covers candles. */
export function buildRenderModel(state: ChartState, now = state.lastUpdateTime): RenderModel {
  const width = state.viewport.width;
  const height = state.viewport.height;
  const plot: Rect = { x: 0, y: HEADER_HEIGHT, w: Math.max(0, width - 64), h: Math.max(0, height - HEADER_HEIGHT - 24) };
  const theme = state.options.theme === "light" ? lightTheme : darkTheme;
  const bars = state.visibleBars();
  const interval = intervalMs(state.options.interval);
  const candleWidth = Math.max(1, state.viewport.time.state.barSpacing * 0.7);
  const values = bars.map((bar) => bar.close);
  const prices = bars.flatMap((bar) => [bar.low, bar.high]);
  const min = prices.length ? Math.min(...prices) : 0;
  const max = prices.length ? Math.max(...prices) : 1;
  const padding = (max - min || 1) * 0.08;
  const low = min - padding;
  const high = max + padding;
  const toY = (price: number): number => plot.y + plot.h - ((price - low) / (high - low || 1)) * plot.h;
  const grid: Line[] = [];
  const axes: Array<Line | Text> = [];
  const ticks = niceTicks(low, high);
  const last = bars.at(-1);
  const occupiedLabelYs: number[] = [];
  if (last) occupiedLabelYs.push(toY(last.close));
  for (const config of state.indicators) {
    const value = indicatorValues(config, values).at(-1);
    if (value !== null && value !== undefined) occupiedLabelYs.push(toY(value));
  }
  if (state.crosshair) occupiedLabelYs.push(clampCrosshairY(state.crosshair.y, plot));
  for (const tick of ticks) {
    const y = toY(tick);
    grid.push({ x1: plot.x, y1: y, x2: plot.x + plot.w, y2: y, color: theme.grid, width: 1 });
    if (bars.length > 0 && !occupiedLabelYs.some((occupied) => Math.abs(occupied - y) < LABEL_BOX_HEIGHT)) axes.push({ x: width - 58, y, text: formatPrice(tick, state.options.precision), color: theme.muted, font: AXIS_FONT, align: "left", baseline: "middle" });
  }
  const candles: Array<Rect | Line> = [];
  const gaps: Rect[] = [];
  const visibleTimes = new Set(bars.map((bar) => bar.time));
  for (let index = 0; index < bars.length; index += 1) {
    const bar = bars[index]!;
    const x = state.viewport.time.timeToX(bar.time);
    if (x < plot.x - candleWidth || x > plot.x + plot.w + candleWidth) continue;
    const color = bar.close >= bar.open ? theme.up : theme.down;
    const bodyY = toY(Math.max(bar.open, bar.close));
    const bodyH = Math.max(1, Math.abs(toY(bar.open) - toY(bar.close)));
    const forming = index === bars.length - 1;
    const body: Rect = { x: x - candleWidth / 2, y: bodyY, w: candleWidth, h: bodyH, fill: forming ? `${color}b3` : color };
    if (forming) { body.stroke = color; body.dash = [3, 2]; }
    candles.push(body, { x1: x, y1: toY(bar.high), x2: x, y2: toY(bar.low), color, width: 1 });
    const next = bar.time + interval;
    if (!visibleTimes.has(next) && next < (bars.at(-1)?.time ?? 0)) {
      const nextX = state.viewport.time.timeToX(next);
      if (nextX > plot.x && x < plot.x + plot.w) gaps.push({ x: x + candleWidth / 2, y: plot.y, w: Math.max(0, nextX - x - candleWidth), h: plot.h, fill: theme.gap });
    }
  }
  const indicators: Polyline[] = [];
  for (const config of state.indicators) {
    const calculated = indicatorValues(config, values);
    let points: number[] = [];
    for (let index = 0; index < calculated.length; index += 1) {
      const value = calculated[index];
      if (value === null || value === undefined) { if (points.length) indicators.push({ points, color: config.color ?? theme.text, width: 1.5 }); points = []; continue; }
      const bar = bars[index];
      if (bar) points.push(state.viewport.time.timeToX(bar.time), toY(value));
    }
    if (points.length) indicators.push({ points, color: config.color ?? theme.text, width: 1.5 });
  }
  const annotations: Array<Rect | Line | Text> = [];
  for (const annotation of state.annotations) {
    const x = state.viewport.time.timeToX(annotation.t);
    if (annotation.kind === "marker") annotations.push({ x1: x, y1: plot.y, x2: x, y2: plot.y + plot.h, color: annotation.color ?? theme.muted, width: 1, dash: [2, 3] });
    else annotations.push({ x, y: plot.y, w: state.viewport.time.state.barSpacing, h: plot.h, fill: annotation.color ?? theme.gap });
    if (annotation.label) annotations.push({ x: Math.min(plot.x + plot.w - 4, Math.max(plot.x + 4, x + 4)), y: plot.y + 14, text: annotation.label, color: annotation.color ?? theme.text, font: AXIS_FONT });
  }
  const crosshairTimeX = state.crosshair ? Math.min(plot.x + plot.w - 50, Math.max(plot.x + 4, state.crosshair.x)) : null;
  const crosshairTimeHalfWidth = state.crosshair ? estimateTextWidth(formatTimeLabel(state.crosshair.time ?? 0)) / 2 + 8 : 0;
  let lastLabelX = Number.NEGATIVE_INFINITY;
  for (const bar of bars) {
    const x = state.viewport.time.timeToX(bar.time);
    if (x < plot.x || x > plot.x + plot.w || x - lastLabelX < 90 || (crosshairTimeX !== null && Math.abs(x - crosshairTimeX) < crosshairTimeHalfWidth + 12)) continue;
    const date = new Date(bar.time);
    const text = date.getHours() === 0 && date.getMinutes() === 0 ? `${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}` : formatTimeLabel(bar.time);
    axes.push({ x: Math.max(plot.x + 4, x), y: plot.y + plot.h + 18, text, color: theme.muted, font: AXIS_FONT, align: "left" });
    lastLabelX = x;
  }
  if (lastLabelX === Number.NEGATIVE_INFINITY && bars[0] && (crosshairTimeX === null || Math.abs(plot.x + 4 - crosshairTimeX) >= crosshairTimeHalfWidth + 12)) axes.push({ x: plot.x + 4, y: plot.y + plot.h + 18, text: formatTimeLabel(bars[0].time), color: theme.muted, font: AXIS_FONT, align: "left" });
  if (last) axes.push({ x: width - 58, y: toY(last.close), text: formatPrice(last.close, state.options.precision), color: last.close >= last.open ? theme.up : theme.down, font: AXIS_FONT, align: "left", baseline: "middle" });
  const tagYs: number[] = [];
  for (const config of state.indicators) {
    const value = indicatorValues(config, values).at(-1);
    if (value === null || value === undefined) continue;
    let y = toY(value);
    while (tagYs.some((other) => Math.abs(other - y) < LABEL_BOX_HEIGHT)) y += LABEL_BOX_HEIGHT;
    tagYs.push(y);
    axes.push({ x: width - 58, y, text: formatPrice(value, state.options.precision), color: config.color ?? theme.text, font: AXIS_FONT, align: "left", baseline: "middle" });
  }
  const overlay: Array<Line | Rect | Text> = [];
  if (state.highlightedTime !== null) {
    const highlighted = bars.find((bar) => bar.time === state.highlightedTime);
    if (highlighted) {
      const x = state.viewport.time.timeToX(highlighted.time);
      const bodyY = toY(Math.max(highlighted.open, highlighted.close));
      const bodyH = Math.max(1, Math.abs(toY(highlighted.open) - toY(highlighted.close)));
      overlay.push({ x: x - candleWidth / 2 - 3, y: bodyY - 3, w: candleWidth + 6, h: bodyH + 6, stroke: theme.crosshair, fill: "rgba(141,199,255,0.12)" });
    }
  }
  if (state.crosshair) {
    const crosshairPrice = low + (1 - (state.crosshair.y - plot.y) / plot.h) * (high - low);
    overlay.push({ x1: plot.x, y1: state.crosshair.y, x2: plot.x + plot.w, y2: state.crosshair.y, color: theme.crosshair, width: 1, dash: [3, 3] }, { x1: state.crosshair.x, y1: plot.y, x2: state.crosshair.x, y2: plot.y + plot.h, color: theme.crosshair, width: 1, dash: [3, 3] }, { x: width - 58, y: clampCrosshairY(state.crosshair.y, plot), text: formatPrice(crosshairPrice, state.options.precision), color: theme.text, font: AXIS_FONT, align: "left", baseline: "middle" }, { x: Math.min(plot.x + plot.w - 50, Math.max(plot.x + 4, state.crosshair.x)), y: plot.y + plot.h + 18, text: formatTimeLabel(state.crosshair.time ?? 0), color: theme.text, font: AXIS_FONT, align: "center" });
  }
  if (state.crosshair?.bar) {
    const bar = state.crosshair.bar;
    const change = bar.open === 0 ? 0 : ((bar.close - bar.open) / bar.open) * 100;
    const indicatorText = Object.entries(state.crosshair.indicators ?? {}).map(([name, value]) => `${name.toUpperCase()} ${value === null ? "—" : formatPrice(value, state.options.precision)}`).join("  ");
    const timeText = state.crosshair.time === undefined ? "" : `${formatTimeLabel(state.crosshair.time)} · UTC ${formatUtcTime(state.crosshair.time)}`;
    const legend = `${timeText}  O ${formatPrice(bar.open, state.options.precision)}  H ${formatPrice(bar.high, state.options.precision)}  L ${formatPrice(bar.low, state.options.precision)}  C ${formatPrice(bar.close, state.options.precision)}  ${change >= 0 ? "+" : ""}${change.toFixed(2)}%${indicatorText ? `  ${indicatorText}` : ""}`;
    overlay.push({ x: plot.x + 8, y: 36, text: truncateText(legend, plot.w - 16), color: theme.text, font: AXIS_FONT });
  }
  const age = now > 0 && state.lastUpdateTime > 0 ? Math.max(0, Math.floor((now - state.lastUpdateTime) / 1000)) : 0;
  const statusColor = state.feedStatus.state === "disconnected" ? theme.muted : state.feedStatus.state === "stale" || age > 15 ? theme.down : state.feedStatus.state === "reconnecting" || age >= 5 ? "#e4a73a" : theme.up;
  const sourceLabel = state.feedStatus.source === "twelvedata" ? "Twelve Data" : "Simulated";
  const statusText = state.feedStatus.message === "loading history…"
    ? `${state.options.symbol} · loading history…`
    : `● ${state.options.symbol} · ${state.options.interval} · ${sourceLabel} · updated ${age}s ago`;
  overlay.push({ x: plot.x + 8, y: 16, text: truncateText(statusText, Math.max(0, plot.w - 16)), color: statusColor, font: AXIS_FONT });
  let badgeX = plot.x + 8 + estimateTextWidth(statusText) + 8;
  const addBadge = (text: string, color: string): void => { const badgeWidth = estimateTextWidth(text) + 12; if (badgeX + badgeWidth > plot.x + plot.w - 8) return; overlay.push({ x: badgeX, y: 3, w: badgeWidth, h: 18, fill: "rgba(127,141,161,0.16)" }, { x: badgeX + 6, y: 16, text, color, font: AXIS_FONT }); badgeX += badgeWidth + 8; };
  if (state.feedStatus.live === false) addBadge(`History only — live not available for ${state.feedStatus.symbol ?? state.options.symbol}`, theme.down);
  else if (state.feedStatus.source === "twelvedata" && (state.feedStatus.state === "stale" || state.feedStatus.state === "reconnecting" || state.feedStatus.reason?.startsWith("live unavailable"))) addBadge("Live feed unavailable", theme.down);
  const visibleRange = state.viewport.time.visibleTimeRange();
  const latestBar = state.latestBar();
  const latestIsVisible = latestBar === undefined || (latestBar.time >= visibleRange.from && latestBar.time <= visibleRange.to);
  addBadge(latestIsVisible ? "LIVE" : "DETACHED", latestIsVisible ? theme.up : theme.muted);
  if (last && bars.at(-1)?.time === last.time) addBadge("FORMING", theme.muted);
  if (bars.length === 0) overlay.push({ x: plot.x + plot.w / 2, y: plot.y + plot.h / 2, text: "Waiting for data…", color: theme.muted, font: AXIS_FONT, align: "center", baseline: "middle" });
  for (const marker of state.dataHealth) { const x = state.viewport.time.timeToX(marker.time); if (x >= plot.x && x <= plot.x + plot.w) overlay.push({ x1: x, y1: plot.y + plot.h - 5, x2: x, y2: plot.y + plot.h, color: marker.kind === "gap" ? theme.down : theme.muted, width: 2 }); }
  const compactEvidence = state.queryMarkers.length > 20;
  for (let index = 0; index < state.queryMarkers.length; index += 1) { const marker = state.queryMarkers[index]!; const bar = bars.find((candidate) => candidate.time === marker.t); if (!bar) continue; const x = state.viewport.time.timeToX(bar.time); if (compactEvidence) { overlay.push({ x: x - 2, y: plot.y + plot.h - 5, w: 4, h: 4, fill: theme.text }); continue; } const y = Math.max(plot.y + 4, toY(bar.high) - 8); overlay.push({ x1: x - 5, y1: y, x2: x, y2: y - 6, color: theme.up, width: 2 }, { x1: x, y1: y - 6, x2: x + 5, y2: y, color: theme.up, width: 2 }); const label = marker.label ?? evidenceLabel(marker, index); if (label) overlay.push({ x: x + 7, y, text: label, color: theme.text, font: AXIS_FONT }); }
  if (state.rangeSelection && state.rangeInsight) { const left = state.viewport.time.timeToX(state.rangeSelection.from); const right = state.viewport.time.timeToX(state.rangeSelection.to); overlay.push({ x: Math.min(left, right), y: plot.y, w: Math.abs(right - left), h: plot.h, fill: "rgba(83,145,220,0.12)" }); overlay.push({ x: plot.x + 8, y: plot.y + 8, text: truncateText(`${state.rangeInsight.headline} · high ${formatPrice(state.rangeInsight.stats.high.value, state.options.precision)} · low ${formatPrice(state.rangeInsight.stats.low.value, state.options.precision)}`, plot.w - 16), color: theme.text, font: AXIS_FONT }); }
  return { width, height, plot, layers: { grid, candles, indicators, gaps, annotations, axes, overlay } };
}

function clampCrosshairY(y: number, plot: Rect): number { return Math.min(plot.y + plot.h - 10, Math.max(plot.y + 10, y)); }
function estimateTextWidth(text: string): number { return text.length * 7; }
function truncateText(text: string, maxWidth: number): string { const maxChars = Math.max(0, Math.floor(maxWidth / 7)); return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 1))}…`; }
function formatTimeLabel(time: number): string { return formatTime(time, "local"); }
function formatUtcTime(time: number): string { return formatTime(time, "utc"); }
function formatTime(time: number, zone: "local" | "utc"): string { const date = new Date(time); const hours = zone === "utc" ? date.getUTCHours() : date.getHours(); const minutes = zone === "utc" ? date.getUTCMinutes() : date.getMinutes(); return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`; }
function indicatorValues(config: IndicatorConfig, values: number[]): Array<number | null> { return config.type === "sma" ? sma(values, config.period) : ema(values, config.period); }
function evidenceLabel(marker: { values: Record<string, number> }, index: number): string | undefined { if (marker.values.change_pct !== undefined) return `${marker.values.change_pct >= 0 ? "+" : ""}${marker.values.change_pct.toFixed(1)}%`; if (marker.values.then_length !== undefined) return `streak ${marker.values.then_length}`; if (marker.values.metric !== undefined) return `#${index + 1}`; return undefined; }
