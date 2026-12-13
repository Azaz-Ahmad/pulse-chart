export interface Rect { x: number; y: number; w: number; h: number; fill?: string; stroke?: string; dash?: number[] }
export interface Line { x1: number; y1: number; x2: number; y2: number; color: string; width: number; dash?: number[] }
export interface Polyline { points: number[]; color: string; width: number }
export interface Text { x: number; y: number; text: string; color: string; font: string; align?: "left" | "right" | "center"; baseline?: "top" | "middle" | "bottom" }
export interface RenderLayers { grid: Array<Line>; candles: Array<Rect | Line>; indicators: Polyline[]; gaps: Rect[]; annotations: Array<Rect | Line | Text>; axes: Array<Line | Text>; overlay: Array<Line | Rect | Text> }
export interface RenderModel { width: number; height: number; plot: Rect; layers: RenderLayers }
