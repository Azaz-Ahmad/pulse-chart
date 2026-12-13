import { Disposables } from "./disposables.js";

export class CanvasHost {
  public readonly wrapper: HTMLDivElement;
  public readonly base: HTMLCanvasElement;
  public readonly overlay: HTMLCanvasElement;
  public readonly baseContext: CanvasRenderingContext2D;
  public readonly overlayContext: CanvasRenderingContext2D;
  public dpr = 1;
  private onResize: (width: number, height: number) => void;
  private removeDprListener: (() => void) | null = null;

  /** Owns canvas pixels and browser resize/DPR observers so the chart API only sees CSS dimensions. */
  public constructor(private readonly container: HTMLElement, private readonly disposables: Disposables, onResize: (width: number, height: number) => void) {
    this.onResize = onResize;
    this.wrapper = document.createElement("div"); this.wrapper.style.position = "relative"; this.wrapper.style.width = "100%"; this.wrapper.style.height = "100%";
    this.base = this.createCanvas(); this.overlay = this.createCanvas(); this.wrapper.append(this.base, this.overlay); container.append(this.wrapper);
    const baseContext = this.base.getContext("2d"); const overlayContext = this.overlay.getContext("2d"); if (!baseContext || !overlayContext) throw new Error("Canvas 2D context is unavailable"); this.baseContext = baseContext; this.overlayContext = overlayContext;
    const observer = new ResizeObserver(() => this.resize()); disposables.add(() => observer.disconnect()); observer.observe(container);
    this.watchDpr(); this.resize();
  }

  public resize(width = this.container.clientWidth, height = this.container.clientHeight): void { this.dpr = window.devicePixelRatio || 1; for (const canvas of [this.base, this.overlay]) { canvas.width = Math.max(1, Math.floor(width * this.dpr)); canvas.height = Math.max(1, Math.floor(height * this.dpr)); canvas.style.width = `${width}px`; canvas.style.height = `${height}px`; } this.onResize(width, height); }
  public destroy(): void { this.wrapper.remove(); }
  private createCanvas(): HTMLCanvasElement { const canvas = document.createElement("canvas"); canvas.style.position = "absolute"; canvas.style.inset = "0"; canvas.style.touchAction = "none"; return canvas; }
  private watchDpr(): void { this.removeDprListener?.(); const media = window.matchMedia(`(resolution: ${this.dpr}dppx)`); const listener = () => { this.resize(); this.watchDpr(); }; this.removeDprListener = this.disposables.addEvent(media, "change", listener); }
}
