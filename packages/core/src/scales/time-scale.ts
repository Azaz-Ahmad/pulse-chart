import { alignTime, intervalMs } from "../types.js";
import type { Interval } from "../types.js";

export interface TimeScaleState { barSpacing: number; rightOffset: number; width: number; }

export class TimeScale {
  public constructor(public readonly interval: Interval, public state: TimeScaleState) { this.state = { ...state, barSpacing: clamp(state.barSpacing, 1, 60) }; }
  public timeToX(time: number): number { return this.state.width - (time / intervalMs(this.interval) + this.state.rightOffset) * this.state.barSpacing; }
  public xToTime(x: number): number { return alignTime(((this.state.width - x) / this.state.barSpacing - this.state.rightOffset) * intervalMs(this.interval), this.interval); }
  public visibleTimeRange(): { from: number; to: number } { const from = this.xToTime(0); return { from, to: this.xToTime(this.state.width) }; }
  public zoomAt(anchorX: number, factor: number): void { const time = this.xToTime(anchorX); const spacing = clamp(this.state.barSpacing * factor, 1, 60); this.state.barSpacing = spacing; this.state.rightOffset = (this.state.width - anchorX) / spacing - time / intervalMs(this.interval); }
  public pan(dx: number): void { this.state.rightOffset -= dx / this.state.barSpacing; }
  public shiftForPrepend(addedBars: number): void { this.state.rightOffset += addedBars; }
}
function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
