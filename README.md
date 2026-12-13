# Pulse Chart

A lean, portable, framework-agnostic charting library for live candlestick data, honest gaps, and deterministic chart evidence.

![Screenshot placeholder](docs/screenshot-placeholder.png)

## Features

- Browser-free core series store, merge rules, time-based slots, viewport, indicators, and analytics.
- Canvas RenderModel with dirty-driven scheduling and a two-layer DOM adapter.
- Explicit duplicate, late, stale, obsolete, gap, and generation handling.
- **Ask the Chart:** deterministic queries produce evidence markers and values.
- **Range Insight:** verified range statistics, swings, conflicts, and rule-based interpretation.

## Quick start

```sh
pnpm install
copy .env.example .env
pnpm dev
```

The optional Twelve Data key enables the relay; without a key the feed-server uses its simulator. The demo is available through the Vite dev server.

Minimal public API usage:

```ts
import { createChart } from "@pulse/chart";

const chart = createChart(document.querySelector("#chart")!, { symbol: "BTC/USD" });
chart.setHistory(bars);
chart.pushUpdate({ time: Date.now(), price: 48000 });
chart.subscribe("update", console.log);
```

## Structure

- `packages/core` — pure data, math, RenderModel, and analytics.
- `packages/renderer-canvas` — Canvas 2D painter.
- `packages/chart` — public API and DOM adapter.
- `packages/feed` and `apps/feed-server` — optional normalized network feed.
- `apps/demo` — public-API demo and harness.
- `examples` — standalone browser examples.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Decisions](docs/DECISIONS.md)
- [API](docs/API.md)
- [Research](docs/RESEARCH.md)
- [Code walkthrough](docs/CODE-WALKTHROUGH.md)
- [Benchmarks](docs/BENCHMARKS.md)

## Commands

```sh
pnpm typecheck
pnpm build
pnpm build:lib
pnpm test -- --run
pnpm exec vitest run benchmarks/core.bench.ts
```

## License

MIT. See [LICENSE](LICENSE).
