import { ema } from "../indicators/ema.js";
import { sma } from "../indicators/sma.js";
import type { Bar } from "../types.js";
import type { IndicatorConfig } from "../state/chart-state.js";

export type QueryField = "close" | "open" | "high" | "low" | "body_pct" | "range" | "change_pct";
export type QueryOperator = ">" | "<" | ">=" | "<=" | "crosses_above" | "crosses_below";
export type QueryReference = number | "open" | "close" | { indicator: "sma" | "ema"; period: number };
export type QuerySpec = (
  | { kind: "filter"; conditions: Array<{ field: QueryField; op: QueryOperator; ref: QueryReference }>; candle?: "up" | "down" | "any" }
  | { kind: "extreme"; metric: "range" | "body" | "body_pct" | "range_pct" | "up_move" | "down_move" | "close" | "high" | "low"; order: "max" | "min"; limit: number; candle?: "up" | "down" | "any" }
  | { kind: "latest"; field: "close" }
  | { kind: "sequence"; first: { type: "down_streak" | "up_streak"; min: number }; then: { type: "up_streak" | "down_streak"; min: number }; rankBy: "then_length" | "recovery_pct"; limit: number }) & { assumption?: string };

export interface QueryMatch { t: number; values: Record<string, number>; }
export interface QueryHint { label: string; value: string; time?: number; suggestion?: string; }
export interface QueryResult { matches: QueryMatch[]; counts: { closed: number; matched: number }; runs: Array<{ from: number; to: number; length: number }>; longestRun: number; excludedForming: boolean; errors?: string[]; hint?: QueryHint; }

interface EvaluatedBar { bar: Bar; values: Record<string, number>; index: number; }

/** Runs deterministic candle queries so callers can show both the result and its evidence. */
export function runQuery(bars: readonly Bar[], indicators: readonly IndicatorConfig[], spec: QuerySpec, range?: { from: number; to: number }): QueryResult {
  const errors = validateQuery(spec);
  if (errors.length > 0) return { matches: [], counts: { closed: 0, matched: 0 }, runs: [], longestRun: 0, excludedForming: bars.length > 0, errors };
  const closed = bars.slice(0, Math.max(0, bars.length - 1)).filter((bar) => !range || (bar.time >= range.from && bar.time <= range.to));
  const evaluated = evaluateBars(closed, requiredIndicators(indicators, spec));
  const result = spec.kind === "latest" ? latestQuery(evaluated, bars.length > closed.length) : spec.kind === "filter" ? filterQuery(evaluated, spec, bars.length > closed.length) : spec.kind === "extreme" ? extremeQuery(evaluated, spec, bars.length > closed.length) : sequenceQuery(evaluated, spec, bars.length > closed.length);
  return addZeroMatchHint(result, evaluated, spec);
}

function latestQuery(bars: EvaluatedBar[], excludedForming: boolean): QueryResult {
  const item = bars.at(-1);
  const matches = item ? [{ t: item.bar.time, values: { close: item.bar.close } }] : [];
  return { matches, counts: { closed: bars.length, matched: matches.length }, runs: [], longestRun: 0, excludedForming };
}

function filterQuery(bars: EvaluatedBar[], spec: Extract<QuerySpec, { kind: "filter" }>, excludedForming: boolean): QueryResult {
  const matches: QueryMatch[] = [];
  const matching: boolean[] = [];
  for (const item of bars) { const passed = (spec.candle === undefined || spec.candle === "any" || (spec.candle === "up" ? item.bar.close >= item.bar.open : item.bar.close < item.bar.open)) && spec.conditions.every((condition) => compare(item, bars, condition)); matching.push(passed); if (passed) matches.push({ t: item.bar.time, values: evidenceValues(item, spec.conditions) }); }
  const runs = contiguousRuns(bars, matching);
  return { matches, counts: { closed: bars.length, matched: matches.length }, runs, longestRun: Math.max(0, ...runs.map((run) => run.length)), excludedForming };
}

function extremeQuery(bars: EvaluatedBar[], spec: Extract<QuerySpec, { kind: "extreme" }>, excludedForming: boolean): QueryResult {
  const candidates = bars.filter((item) => spec.candle === undefined || spec.candle === "any" || (spec.candle === "up" ? item.bar.close >= item.bar.open : item.bar.close < item.bar.open));
  const ranked = candidates.map((item) => ({ item, value: metric(item.bar, spec.metric) })).sort((a, b) => spec.order === "max" ? b.value - a.value : a.value - b.value).slice(0, spec.limit);
  const matches = ranked.map(({ item, value }) => ({ t: item.bar.time, values: { metric: value, ...item.values } }));
  return { matches, counts: { closed: bars.length, matched: matches.length }, runs: [], longestRun: 0, excludedForming };
}

function sequenceQuery(bars: EvaluatedBar[], spec: Extract<QuerySpec, { kind: "sequence" }>, excludedForming: boolean): QueryResult {
  const matches: QueryMatch[] = [];
  const runs: Array<{ from: number; to: number; length: number }> = [];
  for (let index = 0; index < bars.length; index += 1) {
    const firstLength = streakEndingAt(bars, index, spec.first.type === "up_streak");
    if (firstLength < spec.first.min) continue;
    const thenStart = index + 1;
    const thenLength = streakStartingAt(bars, thenStart, spec.then.type === "up_streak");
    if (thenLength < spec.then.min) continue;
    const start = bars[index - firstLength + 1]!.bar;
    const end = bars[thenStart + thenLength - 1]!.bar;
    const recovery = start.close === 0 ? 0 : ((end.close - start.close) / Math.abs(start.close)) * 100;
    runs.push({ from: start.time, to: end.time, length: thenLength });
    matches.push({ t: end.time, values: { first_length: firstLength, then_length: thenLength, recovery_pct: recovery } });
  }
  matches.sort((a, b) => spec.rankBy === "then_length" ? (b.values.then_length ?? 0) - (a.values.then_length ?? 0) : (b.values.recovery_pct ?? 0) - (a.values.recovery_pct ?? 0));
  const limited = matches.slice(0, spec.limit);
  return { matches: limited, counts: { closed: bars.length, matched: limited.length }, runs, longestRun: Math.max(0, ...runs.map((run) => run.length)), excludedForming };
}

function evaluateBars(bars: readonly Bar[], indicators: readonly IndicatorConfig[]): EvaluatedBar[] {
  const closes = bars.map((bar) => bar.close);
  const values = new Map<string, Array<number | null>>();
  for (const indicator of indicators) values.set(`${indicator.type}${indicator.period}`, indicator.type === "sma" ? sma(closes, indicator.period) : ema(closes, indicator.period));
  return bars.map((bar, index) => { const item: Record<string, number> = { open: bar.open, close: bar.close, high: bar.high, low: bar.low, body_pct: bar.open === 0 ? 0 : Math.abs((bar.close - bar.open) / bar.open) * 100, range: bar.high - bar.low, change_pct: index === 0 || bars[index - 1]!.close === 0 ? 0 : ((bar.close - bars[index - 1]!.close) / Math.abs(bars[index - 1]!.close)) * 100 }; for (const [key, valuesForIndicator] of values) { const value = valuesForIndicator[index]; if (value !== null && value !== undefined) item[key] = value; } return { bar, values: item, index }; });
}

function requiredIndicators(indicators: readonly IndicatorConfig[], spec: QuerySpec): IndicatorConfig[] { const result = indicators.map((indicator) => ({ ...indicator })); if (spec.kind === "filter") for (const condition of spec.conditions) { const ref = condition.ref; if (typeof ref === "object" && ref !== null && "indicator" in ref && !result.some((indicator) => indicator.type === ref.indicator && indicator.period === ref.period)) result.push({ type: ref.indicator, period: ref.period }); } return result; }

function compare(item: EvaluatedBar, bars: EvaluatedBar[], condition: { field: QueryField; op: QueryOperator; ref: QueryReference }): boolean { const value = item.values[condition.field]; const reference = referenceValue(item, condition.ref); if (value === undefined || reference === undefined) return false; if (condition.op === ">") return value > reference; if (condition.op === "<") return value < reference; if (condition.op === ">=") return value >= reference; if (condition.op === "<=") return value <= reference; const previous = bars[item.index - 1]; if (!previous) return false; const previousValue = previous.values[condition.field]; const previousReference = referenceValue(previous, condition.ref); if (previousValue === undefined || previousReference === undefined) return false; return condition.op === "crosses_above" ? previousValue <= previousReference && value > reference : previousValue >= previousReference && value < reference; }
function referenceValue(item: EvaluatedBar, ref: QueryReference): number | undefined { if (typeof ref === "number") return ref; if (ref === "open" || ref === "close") return item.values[ref]; return item.values[`${ref.indicator}${ref.period}`]; }
function evidenceValues(item: EvaluatedBar, conditions: Array<{ field: QueryField; op: QueryOperator; ref: QueryReference }>): Record<string, number> { const values: Record<string, number> = { close: item.bar.close }; for (const condition of conditions) { const value = item.values[condition.field]; const ref = referenceValue(item, condition.ref); if (value !== undefined) values[condition.field] = value; if (ref !== undefined) values.ref = ref; } return values; }
function metric(bar: Bar, name: Extract<QuerySpec, { kind: "extreme" }>['metric']): number { if (name === "range" || name === "body") return name === "range" ? bar.high - bar.low : Math.abs(bar.close - bar.open); if (name === "range_pct") return bar.low === 0 ? 0 : ((bar.high - bar.low) / Math.abs(bar.low)) * 100; if (name === "body_pct") return bar.open === 0 ? 0 : (Math.abs(bar.close - bar.open) / Math.abs(bar.open)) * 100; if (name === "up_move") return Math.max(0, bar.close - bar.open); if (name === "down_move") return Math.max(0, bar.open - bar.close); return bar[name]; }
function contiguousRuns(bars: EvaluatedBar[], matching: boolean[]): Array<{ from: number; to: number; length: number }> { const runs: Array<{ from: number; to: number; length: number }> = []; let start = -1; for (let index = 0; index <= matching.length; index += 1) { if (matching[index] && start < 0) start = index; if ((!matching[index] || index === matching.length) && start >= 0) { runs.push({ from: bars[start]!.bar.time, to: bars[index - 1]!.bar.time, length: index - start }); start = -1; } } return runs; }
function streakEndingAt(bars: EvaluatedBar[], index: number, up: boolean): number { let length = 0; for (let cursor = index; cursor >= 0 && (up ? bars[cursor]!.bar.close >= bars[cursor]!.bar.open : bars[cursor]!.bar.close < bars[cursor]!.bar.open); cursor -= 1) length += 1; return length; }
function streakStartingAt(bars: EvaluatedBar[], index: number, up: boolean): number { let length = 0; for (let cursor = index; cursor < bars.length && (up ? bars[cursor]!.bar.close >= bars[cursor]!.bar.open : bars[cursor]!.bar.close < bars[cursor]!.bar.open); cursor += 1) length += 1; return length; }
function validateQuery(spec: QuerySpec): string[] { const errors: string[] = []; if (spec.kind === "filter" && spec.conditions.length === 0) errors.push("filter requires at least one condition"); if (spec.kind === "extreme" && (!Number.isInteger(spec.limit) || spec.limit < 1 || spec.limit > 20)) errors.push("extreme limit must be an integer from 1 to 20"); if (spec.kind === "sequence" && (!Number.isInteger(spec.limit) || spec.limit < 1)) errors.push("sequence limit must be a positive integer"); if (spec.kind === "sequence" && (spec.first.min < 1 || spec.then.min < 1)) errors.push("streak minimums must be positive"); if (spec.kind === "latest" && spec.field !== "close") errors.push("latest supports close only"); return errors; }

function addZeroMatchHint(result: QueryResult, bars: EvaluatedBar[], spec: QuerySpec): QueryResult {
  if (result.counts.matched !== 0 || spec.kind !== "filter" || !spec.conditions.some((condition) => condition.field === "change_pct")) return result;
  const drops = bars.map((item) => ({ value: item.values.change_pct, time: item.bar.time })).filter((item): item is { value: number; time: number } => item.value !== undefined && item.value < 0);
  const largest = drops.sort((left, right) => left.value - right.value)[0];
  if (!largest) return result;
  const threshold = spec.conditions.find((condition) => condition.field === "change_pct" && typeof condition.ref === "number")?.ref;
  const suggestion = typeof threshold === "number" && threshold < 0 ? "drops > " + Math.max(0.1, Math.abs(threshold) * 0.3).toFixed(1) + "%" : undefined;
  return { ...result, hint: { label: "Largest drop in view", value: largest.value.toFixed(2) + "% at " + formatLocalTime(largest.time), time: largest.time, ...(suggestion ? { suggestion } : {}) } };
}

function formatLocalTime(time: number): string { const date = new Date(time); return String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0"); }
