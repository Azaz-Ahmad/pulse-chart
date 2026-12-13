# Evidence screenshots

## Numbered placeholders used by `VERIFICATION.md`

- `01-live-feed.png` — live updates and forming candle.
- `02-reconnect-gap.png` — Reliability Lab reconnect, gap marker, and backfill.
- `03-scales-timeframe.png` — anchored zoom, pan, timeframe, and resize.
- `04-ask-range.png` — Ask the Chart and Range Insight.
- `05-public-api.png` — vanilla, iframe, and multiple independent instances.
- `06-destroy-20.png` — Reliability Lab → Destroy ×20 with resource count returning to baseline.
- `07-architecture.png` — architecture and portability references.
- `08-portable-renderer.png` — RenderModel, renderer, and gestures.
- `09-evidence-ux.png` — query evidence markers and linked evidence list.
- `10-mobile-theme.png` — mobile layout and dark/light themes.
- `11-decisions.png` — engineering decisions and fixes.
- `12-benchmarks.png` — visible-only rendering benchmark.
- `13-data-hygiene.png` — lifecycle and DOM hygiene checks.
- `14-server-hygiene.png` — planner limits and server-side credential handling.
- `15-single-origin-hygiene.png` — production allow-list and single-origin paths.

The verification table names screenshot placeholders for checks that require a browser observation. Capture them while the examples server is running with `pnpm examples` and save them here using the listed names:

- `vanilla-live.png` — live updates and forming candle.
- `chaos-gap-backfill.png` — gap marker and reconnect backfill.
- `zoom-pan-crosshair.png` — anchored zoom, pan, and crosshair.
- `touch-responsive.png` — mobile-width touch layout.
- `multiple-instances.png` — three independent charts.
- `ask-query.png` — parsed query and evidence markers.
- `range-insight.png` — range card and insight panel.
- `iframe-embed.png` — mobile and desktop iframe widths.
