# Pulse Chart

> Built for the Twelve Data hackathon. Challenge brief: [docs/CHALLENGE.md](docs/CHALLENGE.md) (from mnvx/hackathon-frontend).

[![CI](https://github.com/Azaz-Ahmad/pulse-chart/actions/workflows/ci.yml/badge.svg)](https://github.com/Azaz-Ahmad/pulse-chart/actions/workflows/ci.yml)

A lean, portable, framework-agnostic charting library for live candlestick data, honest gaps, and deterministic chart evidence.

## Live demo

Production demo: https://pulse-chart.onrender.com

- [Examples](https://pulse-chart.onrender.com/examples/)
- [Browser benchmark](https://pulse-chart.onrender.com/benchmarks/browser.html)

The free Render instance sleeps after 15 minutes of inactivity; the first load can take about 50 seconds. Locally, run `pnpm install`, copy `.env.example` to `.env`, and use `pnpm dev`.

## For judges

| Criterion | Where to look |
| --- | --- |
| 1. Live feed, scales, and edge cases | [Live demo](https://pulse-chart.onrender.com); use Ask the Chart, Range Insight, Feed Health, and Reliability Lab → Duplicate / Out-of-order burst / Disconnect → reconnect / Destroy ×20. See [core tests](packages/core/tests/core.test.ts) and [feed tests](packages/feed/tests/feed.test.ts). |
| 2. Public API, integration, and resource cleanup | [TypeScript example](examples/typescript.ts), [vanilla example](examples/vanilla-js.html), [iframe example](examples/iframe-embed.html), [API docs](docs/API.md), and [lifecycle tests](packages/chart/tests/lifecycle.test.ts). |
| 3. Architecture and portability | [Architecture](docs/ARCHITECTURE.md), [core package](packages/core/), [RenderModel](packages/core/src/render/), [canvas renderer](packages/renderer-canvas/), and [multiple-instance example](examples/multiple-instances.html). |
| 4. Product judgment, UX, and innovation | On the [live demo](https://pulse-chart.onrender.com), use Ask the Chart, Range Insight, Feed Health, and Reliability Lab; see [research](docs/RESEARCH.md). |
| 5. Engineering decision-making | [Decisions log](docs/DECISIONS.md), [verification guide](docs/VERIFICATION.md), [benchmarks](docs/BENCHMARKS.md), and [code walkthrough](docs/CODE-WALKTHROUGH.md). |
| 6. Data hygiene | On the [live demo](https://pulse-chart.onrender.com), open Ask the Chart and Reliability Lab → Destroy ×20; also see the [API data-hygiene statement](docs/API.md), [lifecycle data-hygiene tests](packages/chart/tests/lifecycle.test.ts), and server-side planner/feed code. |

The exact verification commands and live-demo steps are collected in [docs/VERIFICATION.md](docs/VERIFICATION.md).

Verify the running product at the [live demo](https://pulse-chart.onrender.com): use Ask the Chart, Range Insight, Feed Health, and Reliability Lab.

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

## How to verify

Follow the [verification guide](docs/VERIFICATION.md). Run `pnpm examples` to build the library and serve only the allow-listed examples, benchmark page, and chart distribution on `127.0.0.1:3000`.

## Commands

```sh
pnpm typecheck
pnpm build
pnpm build:lib
pnpm test -- --run
pnpm exec vitest run benchmarks/core.bench.ts
pnpm examples
```

## License

MIT. See [LICENSE](LICENSE).
