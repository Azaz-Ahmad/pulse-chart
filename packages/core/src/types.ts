export interface Bar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface Tick {
  time: number;
  price: number;
  volume?: number;
  seq?: number;
}

export type Interval = "1m" | "5m" | "15m" | "1h" | "4h" | "1d";

const INTERVAL_MS: Record<Interval, number> = {
  "1m": 60_000,
  "5m": 300_000,
  "15m": 900_000,
  "1h": 3_600_000,
  "4h": 14_400_000,
  "1d": 86_400_000,
};

export function intervalMs(interval: Interval): number {
  return INTERVAL_MS[interval];
}

export function alignTime(time: number, interval: Interval): number {
  return Math.floor(time / intervalMs(interval)) * intervalMs(interval);
}

export type UpdateKind = "appended" | "updated" | "inserted" | "duplicate" | "stale-rejected" | "obsolete-rejected";

export interface UpdateResult {
  kind: UpdateKind;
  index: number;
  bar?: Bar;
}
