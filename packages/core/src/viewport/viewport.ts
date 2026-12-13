import type { Bar, Interval } from "../types.js";
import { TimeScale, type TimeScaleState } from "../scales/time-scale.js";
import { autoscale, priceToY, yToPrice } from "../scales/price-scale.js";

export class Viewport {
  public readonly time: TimeScale;
  public followLive = true;
  private manualPriceRange: { min: number; max: number } | null = null;
  public constructor(interval: Interval, state: TimeScaleState, public width: number, public height: number, public inset = { top: 0, right: 0, bottom: 0, left: 0 }) { this.time = new TimeScale(interval, state); }
  public pan(dx: number): void { this.time.pan(dx); this.followLive = false; }
  public setInterval(interval: Interval): void { this.time.setInterval(interval); }
  public setRightTime(time: number): void { this.time.setRightTime(time); }
  public resize(width: number, height: number): void { this.width = width; this.height = height; this.time.state.width = width; }
  public goLive(): void { this.followLive = true; this.time.state.rightOffset = 8; }
  public shiftForPrepend(_addedBars: number): void { /* Absolute timestamps keep the visible view stable while older bars are inserted. */ }
  public priceRange(bars: readonly Bar[]): { min: number; max: number } { return this.manualPriceRange ?? autoscale(bars); }
  public setManualPriceRange(range: { min: number; max: number }): void { this.manualPriceRange = { ...range }; }
  public restoreAutoScale(): void { this.manualPriceRange = null; }
  public priceToY(price: number, bars: readonly Bar[]): number { const range = this.priceRange(bars); return priceToY(price, range.min, range.max, this.height - this.inset.top - this.inset.bottom) + this.inset.top; }
  public yToPrice(y: number, bars: readonly Bar[]): number { const range = this.priceRange(bars); return yToPrice(y - this.inset.top, range.min, range.max, this.height - this.inset.top - this.inset.bottom); }
}
