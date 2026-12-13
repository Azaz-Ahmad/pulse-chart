import { buildRenderModel, type ChartState, InteractionController } from "@pulse/core";
import { paint } from "@pulse/renderer-canvas";
import { Disposables } from "./disposables.js";
import { CanvasHost } from "./canvas-host.js";

export class Scheduler {
  private frame: number | null = null;
  private removeFrameCleanup: (() => void) | null = null;
  public constructor(private readonly state: ChartState, private readonly controller: InteractionController, private readonly host: CanvasHost, private readonly disposables: Disposables, private readonly onRender?: () => void) {}
  public schedule(): void { if (this.frame !== null) return; const frame = requestAnimationFrame((time) => { this.frame = null; this.removeFrameCleanup?.(); this.removeFrameCleanup = null; const dirty = this.state.takeDirty(); const model = buildRenderModel(this.state, Date.now()); if (dirty.has("data") || dirty.has("viewport")) paint(this.host.baseContext, model, this.host.dpr, { overlay: false }); if (dirty.has("overlay") || dirty.has("data") || dirty.has("viewport")) paint(this.host.overlayContext, model, this.host.dpr, { grid: false, candles: false, indicators: false, gaps: false, axes: false }); const moving = this.controller.tick(time); this.onRender?.(); if (this.state.dirty.size > 0 || moving) this.schedule(); }); this.frame = frame; this.removeFrameCleanup = this.disposables.addAnimationFrame(frame, cancelAnimationFrame); }
  public cancel(): void { if (this.frame !== null) { cancelAnimationFrame(this.frame); this.frame = null; this.removeFrameCleanup?.(); this.removeFrameCleanup = null; } }
}
