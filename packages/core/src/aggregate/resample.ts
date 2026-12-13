import { alignTime, intervalMs } from "../types.js";
import type { Bar, Interval } from "../types.js";

/** Resamples aligned source bars into deterministic higher-timeframe OHLCV buckets. */
export function resample(bars: readonly Bar[], from: Interval, to: Interval): Bar[] {
  if (intervalMs(to) < intervalMs(from)) throw new Error("Target interval must be higher than source interval");
  const result: Bar[] = [];
  for (const source of bars) {
    const time = alignTime(source.time, to); const previous = result.at(-1);
    if (previous?.time === time) {
      previous.high = Math.max(previous.high, source.high); previous.low = Math.min(previous.low, source.low); previous.close = source.close;
      if (source.volume !== undefined) previous.volume = (previous.volume ?? 0) + source.volume;
    } else result.push({ ...source, time });
  }
  return result;
}

export function updateLastBucket(bars: readonly Bar[], source: Bar, to: Interval): Bar[] {
  return resample([...bars.filter((bar) => bar.time !== alignTime(source.time, to)), source], "1m", to);
}
