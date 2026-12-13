# Architecture

```text
core (series, updates, scales, viewport, analytics, gestures)
  -> RenderModel (plain display data)
  -> renderer-canvas (2D painting)
  -> chart (public API, DOM adapter, scheduler)

feed + feed-server are optional network companions.
feed-server owns an in-memory bar store per configured symbol and interval. It is seeded once, then updated by live ticks using the same merge rules as core. A single upstream Twelve Data WebSocket subscribes to all configured symbols and fans normalized events to clients.

The optional planner sits outside the library boundary: `chart.ask()` remains the first deterministic path; only unsupported text may go to `feed-server /ask/plan`, which returns a validated spec for the core query engine. Range-level questions stay in core and use range stats.
```

History enters the store, live bars and ticks use the same merge rules, and higher timeframes are resampled from the base series. The chart owns the generation token. A dirty set coalesces data, viewport, and overlay work into requestAnimationFrame. The two-canvas adapter paints base layers separately from the overlay.

Time-based slots keep missing intervals visible as honest gaps. Update results distinguish appended, updated, inserted, duplicate, stale, and obsolete data. Prepending history shifts the time scale so the current view stays stable.

## Porting to Flutter

The core modules can map to Dart without browser APIs. The RenderModel maps to a `CustomPainter` display list, and normalized gestures map to `GestureDetector` callbacks. The chart DOM adapter is replaced by Flutter lifecycle and layout code.

## Deployment

Render runs one Node web service for the demo, static examples, chart library, history API, and WebSocket stream on a single origin. The Twelve Data key is read only from the server environment and is never served to browsers. History requests are limited to 30 per IP per minute and WebSocket clients to 50 per process.

The production service is a single Render web service bound to `0.0.0.0`. It serves the built demo, allow-listed examples and library files, `/history`, `/health`, and `/stream`; the planner is an external server-side provider call, never part of the browser library.
