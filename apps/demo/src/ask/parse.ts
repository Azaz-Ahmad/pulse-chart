import type { QuerySpec } from "@pulse/chart";

export interface ParsedAsk { spec?: QuerySpec; explanation: string; supported: string[]; }

const supported = ["close above sma 10", "closed below ema20", "crossed above sma10", "top 3 red candles", "biggest candles", "longest recovery after a drop", "green candles above sma10"];

/** Maps a small, explicit phrase set to structured queries so the demo stays deterministic. */
export function parseAsk(input: string): ParsedAsk {
  const text = input.trim().toLowerCase().replace(/\s+/g, " ");
  const indicator = text.match(/(sma|ema)\s*(\d+)/);
  if (indicator && /crossed? above/.test(text)) return { spec: { kind: "filter", conditions: [{ field: "close", op: "crosses_above", ref: { indicator: indicator[1] as "sma" | "ema", period: Number(indicator[2]) } }] }, explanation: "Close crossed above the requested indicator.", supported };
  if (indicator && /closed? below/.test(text)) return { spec: { kind: "filter", conditions: [{ field: "close", op: "<", ref: { indicator: indicator[1] as "sma" | "ema", period: Number(indicator[2]) } }] }, explanation: "Closed below the requested indicator.", supported };
  if (indicator && /close above|green candles above/.test(text)) return { spec: { kind: "filter", conditions: [{ field: "close", op: ">", ref: { indicator: indicator[1] as "sma" | "ema", period: Number(indicator[2]) } }], candle: text.startsWith("green") ? "up" : "any" }, explanation: "Close is above the requested indicator.", supported };
  if (/top \d+ red candles/.test(text)) return { spec: { kind: "extreme", metric: "down_move", order: "max", limit: Math.min(20, Number(text.match(/top (\d+)/)?.[1] ?? 3)) }, explanation: "Largest down candle bodies.", supported };
  if (/biggest candles/.test(text)) return { spec: { kind: "extreme", metric: "range", order: "max", limit: 3 }, explanation: "Largest candle ranges.", supported };
  if (/longest recovery after a drop/.test(text)) return { spec: { kind: "sequence", first: { type: "down_streak", min: 2 }, then: { type: "up_streak", min: 2 }, rankBy: "then_length", limit: 5 }, explanation: "Longest upward streaks after downward streaks.", supported };
  return { explanation: "Try one of the supported deterministic patterns.", supported };
}
