import type { Gesture } from "@pulse/core";
import { Disposables } from "./disposables.js";

export class InputHandlers {
  private pointers = new Map<number, { x: number; y: number }>();
  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private longPressTimer: number | null = null;
  private removeLongPressCleanup: (() => void) | null = null;
  private lastTap = 0;

  /** Normalizes Pointer Events and wheel/keyboard input into pure gestures for the controller. */
  public constructor(private readonly target: HTMLElement, private readonly disposables: Disposables, private readonly emit: (gesture: Gesture) => void) {
    disposables.addEvent(target, "wheel", this.wheel as EventListener, { passive: false }); disposables.addEvent(target, "pointerdown", this.pointerDown as EventListener); disposables.addEvent(target, "pointermove", this.pointerMove as EventListener); disposables.addEvent(target, "pointerup", this.pointerUp as EventListener); disposables.addEvent(target, "pointercancel", this.pointerUp as EventListener); disposables.addEvent(target, "pointerleave", this.leave as EventListener); disposables.addEvent(target, "keydown", this.key as EventListener);
  }
  private wheel = (event: WheelEvent): void => { event.preventDefault(); const scale = event.ctrlKey ? Math.max(0.5, Math.min(2, 1 - event.deltaY / 500)) : undefined; const gesture = { kind: "wheel" as const, x: event.offsetX, y: event.offsetY, dx: event.deltaX || event.deltaY, time: event.timeStamp }; this.emit(scale === undefined ? gesture : { ...gesture, scale }); };
  private pointerDown = (event: PointerEvent): void => { this.pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY }); this.target.setPointerCapture(event.pointerId); const now = event.timeStamp; if (now - this.lastTap < 300) this.emit({ kind: "double-tap", x: event.offsetX, y: event.offsetY, time: now }); this.lastTap = now; if (this.pointers.size === 1) { this.dragging = true; this.lastX = event.offsetX; this.lastY = event.offsetY; this.emit({ kind: "pan-start", x: event.offsetX, y: event.offsetY, time: now }); this.longPressTimer = window.setTimeout(() => this.emit({ kind: "long-press", x: this.lastX, y: this.lastY, time: performance.now() }), 350); this.removeLongPressCleanup = this.disposables.add(() => { if (this.longPressTimer !== null) window.clearTimeout(this.longPressTimer); }); } };
  private pointerMove = (event: PointerEvent): void => { const previous = this.pointers.get(event.pointerId); this.pointers.set(event.pointerId, { x: event.offsetX, y: event.offsetY }); if (this.pointers.size >= 2) { const points = [...this.pointers.values()]; const distance = Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y); const x = (points[0]!.x + points[1]!.x) / 2; const y = (points[0]!.y + points[1]!.y) / 2; if (previous && distance > 0) this.emit({ kind: "pinch", x, y, scale: 1 + (distance - Math.hypot(previous.x - x, previous.y - y)) / 300, time: event.timeStamp }); return; } if (!this.dragging) { this.emit({ kind: "hover", x: event.offsetX, y: event.offsetY, time: event.timeStamp }); return; } this.emit({ kind: "pan-move", x: event.offsetX, y: event.offsetY, dx: event.offsetX - this.lastX, dy: event.offsetY - this.lastY, time: event.timeStamp }); this.lastX = event.offsetX; this.lastY = event.offsetY; };
  private pointerUp = (event: PointerEvent): void => { this.pointers.delete(event.pointerId); this.removeLongPressCleanup?.(); this.removeLongPressCleanup = null; if (this.pointers.size === 0) { this.dragging = false; this.emit({ kind: "pan-end", x: event.offsetX, y: event.offsetY, time: event.timeStamp }); } };
  private leave = (event: PointerEvent): void => { if (!this.dragging) this.emit({ kind: "leave", x: event.offsetX, y: event.offsetY, time: event.timeStamp }); };
  private key = (event: KeyboardEvent): void => { this.emit({ kind: "key", x: 0, y: 0, key: event.key, time: event.timeStamp }); };
}
