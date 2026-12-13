import type { Bar } from "../types.js";
import { ema } from "../indicators/ema.js";
import { sma } from "../indicators/sma.js";
import type { ChartState, CrosshairState } from "../state/chart-state.js";
import type { Gesture } from "./gestures.js";

export interface ControllerOptions { priceAxisWidth?: number; getBars?: () => readonly Bar[]; }

/** Reduces normalized gestures into portable chart state, so non-DOM clients can reuse interactions. */
export class InteractionController {
  private readonly priceAxisWidth: number;
  private readonly getBars: () => readonly Bar[];
  private dragging = false;
  private priceDragging = false;
  private longPressing = false;
  private velocity = 0;
  private lastGestureTime = 0;

  public constructor(private readonly state: ChartState, options: ControllerOptions = {}) {
    this.priceAxisWidth = options.priceAxisWidth ?? 64;
    this.getBars = options.getBars ?? (() => state.visibleBars());
  }

  public apply(gesture: Gesture): void {
    const bars = this.getBars();
    switch (gesture.kind) {
      case "pan-start":
        if (gesture.y < 24 && gesture.x > this.state.viewport.width - 150) { this.state.goLive(); return; }
        this.dragging = true;
        this.priceDragging = gesture.x >= this.state.viewport.width - this.priceAxisWidth;
        this.lastGestureTime = gesture.time;
        break;
      case "pan-move":
        if (this.longPressing) this.updateCrosshair(gesture.x, gesture.y, bars);
        else if (this.dragging && this.priceDragging) this.scalePrice(gesture.dy ?? 0, bars);
        else if (this.dragging) this.pan(gesture.dx ?? 0, gesture.time);
        break;
      case "pan-end":
        this.dragging = false;
        this.priceDragging = false;
        this.longPressing = false;
        break;
      case "wheel":
        if (gesture.scale && gesture.scale !== 1) this.state.viewport.time.zoomAt(gesture.x, gesture.scale);
        else this.pan(gesture.dx ?? 0, gesture.time);
        this.state.mark("viewport");
        break;
      case "pinch":
        this.state.viewport.time.zoomAt(gesture.x, gesture.scale ?? 1);
        this.state.mark("viewport");
        break;
      case "hover":
        this.updateCrosshair(gesture.x, gesture.y, bars);
        break;
      case "leave":
        this.state.setCrosshair(null);
        break;
      case "long-press":
        this.longPressing = true;
        this.updateCrosshair(gesture.x, gesture.y, bars);
        break;
      case "double-tap":
        if (gesture.x >= this.state.viewport.width - this.priceAxisWidth) {
          this.state.viewport.restoreAutoScale();
          this.state.mark("viewport");
        }
        break;
      case "key":
        this.applyKey(gesture.key ?? "", bars);
        break;
    }
  }

  public tick(time: number): boolean {
    if (Math.abs(this.velocity) < 0.01 || this.dragging) { this.velocity = 0; return false; }
    const elapsed = Math.max(0, time - this.lastGestureTime);
    this.state.viewport.pan(this.velocity * elapsed);
    this.velocity *= Math.pow(0.001, elapsed / 1000);
    this.lastGestureTime = time;
    this.state.mark("viewport");
    return true;
  }

  private pan(dx: number, time: number): void {
    const elapsed = Math.max(1, time - this.lastGestureTime);
    this.state.viewport.pan(dx);
    this.velocity = dx / elapsed;
    this.lastGestureTime = time;
    this.state.mark("viewport");
  }

  private scalePrice(dy: number, bars: readonly Bar[]): void {
    const range = this.state.viewport.priceRange(bars);
    const factor = Math.max(0.1, 1 + dy / Math.max(1, this.state.viewport.height));
    const centre = (range.min + range.max) / 2;
    const half = (range.max - range.min) * factor / 2;
    this.state.viewport.setManualPriceRange({ min: centre - half, max: centre + half });
    this.state.mark("viewport");
  }

  private updateCrosshair(x: number, y: number, bars: readonly Bar[]): void {
    if (bars.length === 0) return;
    const target = this.state.viewport.time.xToTime(x);
    let nearest = bars[0]!;
    for (const bar of bars) if (Math.abs(bar.time - target) < Math.abs(nearest.time - target)) nearest = bar;
    const index = bars.indexOf(nearest); const indicators: Record<string, number | null> = {};
    for (const config of this.state.indicators) { const values = bars.slice(0, index + 1).map((bar) => bar.close); const series = config.type === "sma" ? sma(values, config.period) : ema(values, config.period); indicators[`${config.type}${config.period}`] = series.at(-1) ?? null; }
    const crosshair: CrosshairState = { x, y, time: nearest.time, bar: { ...nearest }, indicators };
    this.state.setCrosshair(crosshair);
  }

  private applyKey(key: string, bars: readonly Bar[]): void {
    if (key === "Escape") { this.state.clearQuery(); this.state.setCrosshair(null); return; }
    if (key === "Home" && bars[0]) this.state.viewport.time.setRightTime(bars[0].time);
    else if (key === "End" || key.toLowerCase() === "l") this.state.goLive();
    else if (key === "+" || key === "=") this.state.viewport.time.zoomAt(this.state.viewport.width / 2, 1.1);
    else if (key === "-") this.state.viewport.time.zoomAt(this.state.viewport.width / 2, 0.9);
    else if (key === "ArrowLeft" || key === "ArrowRight") this.stepCrosshair(key === "ArrowRight" ? 1 : -1, bars);
    this.state.mark("viewport", "overlay");
  }

  private stepCrosshair(direction: number, bars: readonly Bar[]): void {
    const current = this.state.crosshair?.time ?? bars[0]?.time;
    if (current === undefined) return;
    const index = Math.max(0, bars.findIndex((bar) => bar.time === current) + direction);
    const bar = bars[Math.min(bars.length - 1, index)];
    if (bar) this.state.setCrosshair({ x: this.state.viewport.time.timeToX(bar.time), y: 0, time: bar.time, bar: { ...bar } });
  }
}
