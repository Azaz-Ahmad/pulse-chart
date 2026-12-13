import type { RangeStats } from "./range-stats.js";
import type { SwingAnalysis } from "./swings.js";
import type { Conflict } from "./conflicts.js";

export interface RangeInsight { stats: RangeStats; swings: SwingAnalysis; conflicts: Conflict[]; headline: string; lines: string[]; }

/** Builds a rule-based explanation from measured facts only; it never predicts future prices. */
export function interpretRange(stats: RangeStats, swings: SwingAnalysis, conflicts: Conflict[]): RangeInsight { const direction = stats.changePct > 0 ? "up" : stats.changePct < 0 ? "down" : "flat"; const headline = `${direction} ${stats.changePct.toFixed(2)}% across ${stats.up + stats.down + stats.flat} closed bars`; const lines = [`Change: ${stats.changeAbs.toFixed(2)} (${stats.changePct.toFixed(2)}%).`, `Structure: ${swings.structure} from ${swings.confirmed.length} confirmed pivots.`, `High ${stats.high.value.toFixed(2)} and low ${stats.low.value.toFixed(2)}; max drawdown ${stats.maxDrawdown.value.toFixed(2)}%.`, `Data quality: ${stats.gaps} gaps; volatility ${stats.volatility}.`]; if (conflicts.length) lines.push(`${conflicts.length} rule-based signal conflict${conflicts.length === 1 ? "" : "s"} detected.`); return { stats, swings, conflicts, headline, lines }; }
