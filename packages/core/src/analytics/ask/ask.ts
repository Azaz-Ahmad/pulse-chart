import type { QueryResult, QuerySpec } from "../query.js";
import type { RangeInsight } from "../interpret.js";

export interface AskFact { label: string; value: string | number; }
export type AskAnswer =
  | { kind: "answer"; text: string; spec: QuerySpec; facts: AskFact[]; evidence: number[]; suggestions?: string[] }
  | { kind: "answer"; text: string; range: RangeInsight; facts: AskFact[]; evidence: number[]; suggestions?: string[] };
export type AskResult =
  | AskAnswer
  | { kind: "clarify"; question: string; options: Array<{ label: string; spec: QuerySpec }> }
  | { kind: "unsupported"; text: string; suggestions: string[] };

interface ParsedAnswer { kind: "answer"; spec: QuerySpec; text: string; assumption?: string; allHistory: boolean; }
interface ParsedRange { kind: "range"; text: string; }
interface ParsedClarify { kind: "clarify"; question: string; options: Array<{ label: string; spec: QuerySpec }> }
interface ParsedUnsupported { kind: "unsupported"; text: string; suggestions: string[] }
export type ParsedAsk = ParsedAnswer | ParsedRange | ParsedClarify | ParsedUnsupported;

const suggestions = ["close above sma 10", "biggest candles", "longest streak"];
const arabicDigits: Record<string, string> = { "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4", "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9", "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4", "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9" };

/** Parses deterministic chart questions so the same wording is portable and testable. */
export function parseAsk(input: string): ParsedAsk {
  const normalized = input.trim().toLowerCase().replace(/[٠-٩۰-۹]/g, (value) => arabicDigits[value] ?? value).replace(/\s+/g, " ");
  const allHistory = /\ball history\b|\beverything loaded\b/.test(normalized);
  const text = normalized.replace(/\ball history\b|\beverything loaded\b/g, "").trim();
  if (!text) return unsupported(input);
  if (/how much has the price changed|price change|performance|net change|what'?s the range|high and low of this view|volatility in view|كم تغير السعر/.test(text)) return { kind: "range", text };
  if (text === "show me the interesting ones" || text === "interesting ones") return { kind: "clarify", question: "What would you like to see?", options: [
    { label: "Largest ranges", spec: { kind: "extreme", metric: "range", order: "max", limit: 3 } },
    { label: "SMA 10 crossovers", spec: { kind: "filter", conditions: [{ field: "close", op: "crosses_above", ref: { indicator: "sma", period: 10 } }] } },
    { label: "Longest green/red streaks", spec: { kind: "sequence", first: { type: "up_streak", min: 1 }, then: { type: "up_streak", min: 1 }, rankBy: "then_length", limit: 3 } },
  ] };
  if (/^(?:latest price|last price|last close|current price|آخر سعر|السعر الأخير)$/.test(text)) return answer({ kind: "latest", field: "close" }, "Latest closed price", allHistory);
  const highest = text.match(/^(highest|lowest) (close|high|low)$|^(أعلى|أدنى) (?:سعر|إغلاق)$/);
  if (highest) { const order = /highest|أعلى/.test(highest[1] ?? highest[3] ?? "") ? "max" : "min"; const metric = highest[2] === "high" ? "high" : highest[2] === "low" ? "low" : highest[3] ? order === "max" ? "high" : "low" : "close"; return answer({ kind: "extreme", metric, order, limit: 1 }, `${order === "max" ? "Highest" : "Lowest"} ${metric}`, allHistory); }
  const directionMatch = text.match(/(?:close|price) (above|below)|cross(?:ed|es)? (above|below)/);
  const indicator = text.match(/\b(sma|ema)\s*(\d+)\b/);
  if (directionMatch && indicator) { const direction = directionMatch[1] ?? directionMatch[2]!; const indicatorName = indicator[1]!; const indicatorPeriod = indicator[2]!; const op = text.includes("cross") ? direction === "above" ? "crosses_above" : "crosses_below" : direction === "above" ? ">" : "<"; return answer({ kind: "filter", conditions: [{ field: "close", op, ref: { indicator: indicatorName as "sma" | "ema", period: Number(indicatorPeriod) } }] }, `Closed ${direction} ${indicatorName.toUpperCase()}${indicatorPeriod}`, allHistory); }
  const movement = text.match(/\b(drop|drops|fall|falls|rise|rises|increase|increases)\s+(?:more than\s+)?([\d.]+)\s*%/);
  if (movement) { const amount = Number(movement[2]); const movementWord = movement[1]!; const rising = /rise|increase/.test(movementWord); return answer({ kind: "filter", conditions: [{ field: "change_pct", op: rising ? ">" : "<", ref: rising ? amount : -amount }] }, `${rising ? "Rises" : "Drops"} more than ${amount}%`, allHistory); }
  if (/\bbig (?:drop|fall)\b/.test(text)) return answer({ kind: "filter", conditions: [{ field: "change_pct", op: "<", ref: -1 }] }, "Big drops, assuming > 1%", allHistory, "Drop means greater than 1%.");
  if (text === "أكبر شمعة حمراء") return answer({ kind: "extreme", metric: "down_move", order: "max", limit: 1 }, "Largest red candle", allHistory);
  const streak = text.match(/^(\d+)\s+(green|red) candles? in a row$/);
  if (streak) { const up = streak[2] === "green"; return answer({ kind: "sequence", first: { type: up ? "up_streak" : "down_streak", min: Number(streak[1]) }, then: { type: up ? "up_streak" : "down_streak", min: 1 }, rankBy: "then_length", limit: 1 }, `${streak[1]} ${streak[2]} candles in a row`, allHistory); }
  if (text === "longest streak" || text === "longest green streak" || text === "longest red streak") { const up = !text.includes("red"); return answer({ kind: "sequence", first: { type: up ? "up_streak" : "down_streak", min: 1 }, then: { type: up ? "up_streak" : "down_streak", min: 1 }, rankBy: "then_length", limit: 1 }, "Longest streak", allHistory); }
  const range = text.match(/^(?:biggest|largest)\s+ranges?$|^(?:high to low|wick)/);
  if (range) return answer({ kind: "extreme", metric: "range_pct", order: "max", limit: 1 }, "Largest high–low range", allHistory);
  const top = text.match(/^top(?:\s+(\d+))?\s+(?:(green|red)\s+)?(candles?|moves?|bodies?|ranges?)$/);
  if (top) { const limit = Math.min(20, Math.max(1, Number(top[1] ?? 5))); const direction = top[2] === "green" ? "up" : top[2] === "red" ? "down" : "any"; const rangeMetric = /range/.test(top[3]!) ? "range_pct" : "body_pct"; return answer({ kind: "extreme", metric: rangeMetric, candle: direction, order: "max", limit }, `Top ${limit} ${rangeMetric === "range_pct" ? "high–low ranges" : "body moves"}`, allHistory); }
  const candle = text.match(/^(?:biggest|largest)\s+(green|red)?\s*candles?$/);
  if (candle) { const plural = text.endsWith("s"); const limit = plural ? 5 : 1; const direction = candle[1] === "green" ? "up" : candle[1] === "red" ? "down" : "any"; return answer({ kind: "extreme", metric: "body_pct", candle: direction, order: "max", limit }, plural ? `Top ${limit} body moves` : "Largest body move", allHistory); }
  if (/^(?:biggest|largest)\s+(?:move|body)s?$/.test(text)) return answer({ kind: "extreme", metric: "body_pct", candle: "any", order: "max", limit: text.endsWith("s") ? 5 : 1 }, text.endsWith("s") ? "Top 5 body moves" : "Largest body move", allHistory);
  return unsupported(input);
}

function answer(spec: QuerySpec, text: string, allHistory: boolean, assumption?: string): ParsedAnswer { return { kind: "answer", spec, text, ...(assumption ? { assumption } : {}), allHistory }; }
function unsupported(input: string): ParsedUnsupported { return { kind: "unsupported", text: `I can only answer questions about the loaded chart. Try one of these:`, suggestions }; }

/** Combines parsed intent with closed-candle evidence for chart.ask(). */
export function finishAsk(parsed: ParsedAnswer, result?: QueryResult): AskResult {
  const query = result ?? { matches: [], counts: { closed: 0, matched: 0 }, runs: [], longestRun: 0, excludedForming: true };
  return finishQuery(parsed.spec, query, parsed.text, parsed.allHistory ? "all loaded history" : "the visible range", parsed.assumption);
}

/** Formats a visible-range answer from measured closed-candle statistics, without inventing a QuerySpec. */
export function finishRangeAsk(insight: RangeInsight, firstTime: number, lastTime: number): AskAnswer {
  const stats = insight.stats;
  const direction = stats.changePct >= 0 ? "Up" : "Down";
  const signedPct = `${stats.changePct >= 0 ? "+" : ""}${stats.changePct.toFixed(2)}%`;
  const signedAbs = `${stats.changeAbs >= 0 ? "+" : ""}${stats.changeAbs.toFixed(2)}`;
  const text = `${direction} ${signedPct} (${signedAbs}) from ${clock(firstTime)} to ${clock(lastTime)} · high ${stats.high.value.toFixed(2)} · low ${stats.low.value.toFixed(2)}`;
  const facts: AskFact[] = [
    { label: "Closed candles", value: stats.up + stats.down + stats.flat },
    { label: "Change", value: `${signedPct} (${signedAbs})` },
    { label: "High", value: stats.high.value.toFixed(2) },
    { label: "Low", value: stats.low.value.toFixed(2) },
    { label: "Forming candle", value: "excluded" },
  ];
  const evidence = [...new Set([firstTime, lastTime, stats.high.time, stats.low.time])];
  return { kind: "answer", text, range: insight, facts, evidence };
}

/** Formats query evidence in core so server planners cannot invent chart values. */
export function finishQuery(spec: QuerySpec, query: QueryResult, title = "Query result", scope = "the visible range", assumption?: string): AskResult {
  const facts: AskFact[] = [{ label: "Closed candles", value: query.counts.closed }, { label: "Matches", value: query.counts.matched }, { label: "Forming candle", value: "excluded" }];
  if (assumption) facts.push({ label: "Assumption", value: assumption });
  if (query.hint) facts.push({ label: query.hint.label, value: query.hint.value });
  const share = query.counts.closed === 0 ? 0 : Math.round((query.counts.matched / query.counts.closed) * 100);
  const evidence = [...query.matches.map((match) => match.t), ...(query.hint?.time === undefined ? [] : [query.hint.time])];
  const text = query.counts.matched === 1 ? `${title}: 1 matching closed candle in ${scope}. The forming candle was excluded.` : spec.kind === "extreme" ? `${title}: Top ${query.counts.matched} of ${query.counts.closed} closed candles in ${scope}. The forming candle was excluded.` : `${title}: ${query.counts.matched} of ${query.counts.closed} closed candles (${share}%) in ${scope}. The forming candle was excluded.`;
  return { kind: "answer", text, spec, facts, evidence, ...(query.hint?.suggestion ? { suggestions: [query.hint.suggestion] } : {}) };
}

function clock(time: number): string { const date = new Date(time); return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`; }
