import type { Line, Rect, RenderLayers, RenderModel, Text } from "@pulse/core";

export type LayerMask = Partial<Record<keyof RenderLayers, boolean>>;

/** Paints the display list only; keeping clipping here prevents data concerns leaking into the renderer. */
export function paint(ctx: CanvasRenderingContext2D, model: RenderModel, dpr: number, layerMask: LayerMask = {}): void {
  ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, model.width, model.height);
  const enabled = (layer: keyof RenderLayers): boolean => layerMask[layer] !== false;
  if (enabled("grid") || enabled("candles") || enabled("indicators") || enabled("gaps") || enabled("annotations")) {
    ctx.save(); ctx.beginPath(); ctx.rect(model.plot.x, model.plot.y, model.plot.w, model.plot.h); ctx.clip();
    if (enabled("grid")) model.layers.grid.forEach((line) => drawLine(ctx, line));
    if (enabled("gaps")) model.layers.gaps.forEach((rect) => drawRect(ctx, rect));
    if (enabled("candles")) model.layers.candles.forEach((primitive) => "x1" in primitive ? drawLine(ctx, primitive) : drawRect(ctx, primitive));
    if (enabled("indicators")) model.layers.indicators.forEach((line) => drawPolyline(ctx, line.points, line.color, line.width));
    if (enabled("annotations")) model.layers.annotations.forEach((primitive) => drawPrimitive(ctx, primitive));
    ctx.restore();
  }
  if (enabled("axes")) model.layers.axes.forEach((primitive) => drawPrimitive(ctx, primitive));
  if (enabled("overlay")) model.layers.overlay.forEach((primitive) => {
    if ("x1" in primitive) {
      ctx.save(); ctx.beginPath(); ctx.rect(model.plot.x, model.plot.y, model.plot.w, model.plot.h); ctx.clip(); drawLine(ctx, primitive); ctx.restore();
    } else drawPrimitive(ctx, primitive);
  });
  ctx.restore();
}

function drawPrimitive(ctx: CanvasRenderingContext2D, primitive: Line | Rect | Text): void { if ("x1" in primitive) drawLine(ctx, primitive); else if ("w" in primitive) drawRect(ctx, primitive); else drawText(ctx, primitive); }
function drawLine(ctx: CanvasRenderingContext2D, line: Line): void { ctx.save(); ctx.strokeStyle = line.color; ctx.lineWidth = line.width; ctx.setLineDash(line.dash ?? []); ctx.beginPath(); ctx.moveTo(line.x1, line.y1); ctx.lineTo(line.x2, line.y2); ctx.stroke(); ctx.setLineDash([]); ctx.restore(); }
function drawRect(ctx: CanvasRenderingContext2D, rect: Rect): void { ctx.save(); if (rect.fill) { ctx.fillStyle = rect.fill; ctx.fillRect(rect.x, rect.y, rect.w, rect.h); } if (rect.stroke) { ctx.strokeStyle = rect.stroke; ctx.lineWidth = 1; ctx.setLineDash(rect.dash ?? []); ctx.strokeRect(rect.x, rect.y, rect.w, rect.h); ctx.setLineDash([]); } ctx.restore(); }
function drawText(ctx: CanvasRenderingContext2D, text: Text): void { ctx.save(); ctx.fillStyle = text.color; ctx.font = text.font; ctx.textAlign = text.align ?? "left"; ctx.textBaseline = text.baseline ?? "alphabetic"; ctx.fillText(text.text, text.x, text.y); ctx.restore(); }
function drawPolyline(ctx: CanvasRenderingContext2D, points: number[], color: string, width: number): void { if (points.length < 4) return; ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(points[0]!, points[1]!); for (let index = 2; index < points.length; index += 2) ctx.lineTo(points[index]!, points[index + 1]!); ctx.stroke(); ctx.restore(); }
