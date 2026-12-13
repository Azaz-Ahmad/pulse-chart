import { ema } from "../indicators/ema.js";
import { sma } from "../indicators/sma.js";
import { niceTicks, formatPrice } from "../scales/price-scale.js";
import { intervalMs } from "../types.js";
import type { Bar } from "../types.js";
import type { ChartState, IndicatorConfig } from "../state/chart-state.js";
import type { Line, Polyline, Rect, RenderModel, Text } from "./render-model.js";
import { darkTheme, lightTheme, type ThemeTokens } from "./theme.js";

const AXIS_FONT = "500 12px Inter, 'Segoe UI', system-ui, sans-serif";

/** Builds a bounded display list from the current viewport; renderers never inspect chart state. */
export function buildRenderModel(state: ChartState): RenderModel {
  const width = state.viewport.width; const height = state.viewport.height; const plot: Rect = { x: 0, y: 0, w: Math.max(0, width - 64), h: Math.max(0, height - 24) };
  const theme = state.options.theme === "light" ? lightTheme : darkTheme; const bars = state.visibleBars(); const interval = intervalMs(state.options.interval); const candleWidth = Math.max(1, state.viewport.time.state.barSpacing * 0.7); const values = bars.map((bar) => bar.close);
  const prices = bars.flatMap((bar) => [bar.low, bar.high]); const min = prices.length ? Math.min(...prices) : 0; const max = prices.length ? Math.max(...prices) : 1; const padding = (max - min || 1) * 0.08; const low = min - padding; const high = max + padding;
  const toY = (price: number): number => plot.y + plot.h - ((price - low) / (high - low || 1)) * plot.h;
  const grid: Line[] = []; const axes: Array<Line | Text> = []; const ticks = niceTicks(low, high);
  for (const tick of ticks) { const y = toY(tick); grid.push({ x1: plot.x, y1: y, x2: plot.x + plot.w, y2: y, color: theme.grid, width: 1 }); axes.push({ x: width - 58, y, text: formatPrice(tick, state.options.precision), color: theme.muted, font: AXIS_FONT, align: "left", baseline: "middle" }); }
  const candles: Array<Rect | Line> = []; const gaps: Rect[] = []; const visibleTimes = new Set(bars.map((bar) => bar.time));
  for (let index = 0; index < bars.length; index += 1) { const bar = bars[index]!; const x = state.viewport.time.timeToX(bar.time); if (x < plot.x - candleWidth || x > plot.x + plot.w + candleWidth) continue; const color = bar.close >= bar.open ? theme.up : theme.down; const bodyY = toY(Math.max(bar.open, bar.close)); const bodyH = Math.max(1, Math.abs(toY(bar.open) - toY(bar.close))); const forming = index === bars.length - 1; const body: Rect = { x: x - candleWidth / 2, y: bodyY, w: candleWidth, h: bodyH, fill: forming ? `${color}b3` : color }; if (forming) { body.stroke = color; body.dash = [3, 2]; } candles.push(body); candles.push({ x1: x, y1: toY(bar.high), x2: x, y2: toY(bar.low), color, width: 1 });
    const next = bar.time + interval; if (!visibleTimes.has(next) && next < (bars.at(-1)?.time ?? 0)) { const nextX = state.viewport.time.timeToX(next); if (nextX > plot.x && x < plot.x + plot.w) { const gap: Rect = { x: x + candleWidth / 2, y: plot.y, w: Math.max(0, nextX - x - candleWidth), h: plot.h, fill: theme.gap }; if (gap.w > 0) gaps.push(gap); } }
  }
  const indicators: Polyline[] = []; for (const config of state.indicators) { const calculated = indicatorValues(config, values); let points: number[] = []; for (let index = 0; index < calculated.length; index += 1) { const value = calculated[index]; if (value === null || value === undefined) { if (points.length) indicators.push({ points, color: config.color ?? theme.text, width: 1.5 }); points = []; continue; } const bar = bars[index]; if (!bar) continue; points.push(state.viewport.time.timeToX(bar.time), toY(value)); } if (points.length) indicators.push({ points, color: config.color ?? theme.text, width: 1.5 }); }
  const annotations: Array<Rect | Line | Text> = []; for (const annotation of state.annotations) { const x = state.viewport.time.timeToX(annotation.t); if (annotation.kind === "marker") annotations.push({ x1: x, y1: plot.y, x2: x, y2: plot.y + plot.h, color: annotation.color ?? theme.muted, width: 1, dash: [2, 3] }); else annotations.push({ x, y: plot.y, w: state.viewport.time.state.barSpacing, h: plot.h, fill: annotation.color ?? theme.gap }); if (annotation.label) annotations.push({ x: Math.min(plot.x + plot.w - 4, Math.max(plot.x + 4, x + 4)), y: plot.y + 14, text: annotation.label, color: annotation.color ?? theme.text, font: AXIS_FONT }); }
  let lastLabelX = Number.NEGATIVE_INFINITY;
  for (const bar of bars) { const x = state.viewport.time.timeToX(bar.time); if (x < plot.x || x > plot.x + plot.w || x - lastLabelX < 90) continue; const date = new Date(bar.time); const text = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 ? date.toISOString().slice(5, 10) : date.toISOString().slice(11, 16); axes.push({ x: Math.max(plot.x + 4, x), y: plot.y + plot.h + 18, text, color: theme.muted, font: AXIS_FONT, align: "left" }); lastLabelX = x; }
  if (lastLabelX === Number.NEGATIVE_INFINITY && bars[0]) { axes.push({ x: plot.x + 4, y: plot.y + plot.h + 18, text: new Date(bars[0].time).toISOString().slice(11, 16), color: theme.muted, font: AXIS_FONT, align: "left" }); }
  const last = bars.at(-1); if (last) { const currentColor = last.close >= last.open ? theme.up : theme.down; axes.push({ x: width - 58, y: toY(last.close), text: formatPrice(last.close, state.options.precision), color: currentColor, font: AXIS_FONT, align: "left", baseline: "middle" }); }
  const tagYs: number[] = []; for (const config of state.indicators) { const calculated = indicatorValues(config, values); const value = calculated.at(-1); if (value === null || value === undefined) continue; let y = toY(value); while (tagYs.some((other) => Math.abs(other - y) < 14)) y += 14; tagYs.push(y); axes.push({ x: width - 58, y, text: formatPrice(value, state.options.precision), color: config.color ?? theme.text, font: AXIS_FONT, align: "left", baseline: "middle" }); }
  const overlay: Array<Line | Rect | Text> = []; if (state.crosshair) { overlay.push({ x1: plot.x, y1: state.crosshair.y, x2: plot.x + plot.w, y2: state.crosshair.y, color: theme.crosshair, width: 1, dash: [3, 3] }, { x1: state.crosshair.x, y1: plot.y, x2: state.crosshair.x, y2: plot.y + plot.h, color: theme.crosshair, width: 1, dash: [3, 3] }); }
  return { width, height, plot, layers: { grid, candles, indicators, gaps, annotations, axes, overlay } };
}

function indicatorValues(config: IndicatorConfig, values: number[]): Array<number | null> { return config.type === "sma" ? sma(values, config.period) : ema(values, config.period); }
