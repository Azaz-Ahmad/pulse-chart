# Compliance verification

Statuses are based on repository inspection and the commands listed below. Browser-only observations should be verified on the live demo.

## Judge verification by challenge criterion

Each browser check below names the live-demo control to use; repository checks name the relevant files and tests.

| # | Criterion and check | How to verify | Evidence and tests |
| ---: | --- | --- | --- |
| 01 | **1. Live feed, scales, edge cases:** history followed by live ticks and honest gaps | Open the [live demo](https://pulse-chart.onrender.com), watch Feed Health, then use Reliability Lab → Duplicate / Out-of-order burst | Verify on the [live demo](https://pulse-chart.onrender.com): Feed Health and Reliability Lab → Duplicate / Out-of-order burst.; `core.test.ts`, `feed.test.ts` |
| 02 | **1. Live feed:** reconnect and gap backfill | Reliability Lab → Disconnect → reconnect; use Skip N intervals and observe the gap band disappear after backfill | Verify on the [live demo](https://pulse-chart.onrender.com): Reliability Lab → Disconnect → reconnect and Skip N intervals.; `feed.test.ts`, `core.test.ts` |
| 03 | **1. Live feed:** timeframe, zoom, pan, and resize | Switch 1m/5m/15m/1h, zoom at the cursor, pan, and resize the chart | Verify on the [live demo](https://pulse-chart.onrender.com): timeframe buttons, cursor zoom, drag pan, and resize.; `interaction.test.ts` |
| 04 | **2. Public API/integration:** Ask the Chart and Range Insight | Use Ask the Chart and Range Insight → Inspect visible range | Verify on the [live demo](https://pulse-chart.onrender.com): Ask the Chart and Range Insight → Inspect visible range.; `ask.test.ts`, `analytics.test.ts` |
| 05 | **2. Public API:** TypeScript, vanilla, iframe, and multiple instances | Open the examples after `pnpm build:lib` | Verify on the [live demo](https://pulse-chart.onrender.com): open Examples → vanilla, iframe, and multiple instances.; `examples/typescript.ts`, `examples/vanilla-js.html`, `examples/iframe-embed.html` |
| 06 | **2. Cleanup:** repeated lifecycle | Reliability Lab → Destroy ×20 → Event log shows resources N → N | Verify on the [live demo](https://pulse-chart.onrender.com): Reliability Lab → Destroy ×20 and inspect the Event log.; `lifecycle.test.ts` 50-cycle and listener-balance tests |
| 07 | **3. Architecture/portability:** pure core and RenderModel layers | Read the layer diagram and run the browser-API grep | Verify on the [live demo](https://pulse-chart.onrender.com): open the chart and switch a timeframe; inspect the documented layers.; `ARCHITECTURE.md`, core package metadata |
| 08 | **3. Architecture:** portable renderer and gestures | Inspect renderer-canvas and normalized gesture/controller modules | Verify on the [live demo](https://pulse-chart.onrender.com): zoom and pan the chart; inspect the renderer and gesture modules.; `interaction.test.ts` |
| 09 | **4. Product/UX:** deterministic evidence and range analysis | Ask a supported question, click a match, hover evidence, and inspect a range | Verify on the [live demo](https://pulse-chart.onrender.com): Ask the Chart → click a match, hover evidence, and inspect a range.; `ask.test.ts`, `analytics.test.ts` |
| 10 | **4. Product/UX:** mobile and theme behavior | Use mobile view/device emulation and switch Dark/light | Verify on the [live demo](https://pulse-chart.onrender.com): Mobile view/device emulation and Dark/light.; [input.ts](../packages/chart/src/dom/input.ts) |
| 11 | **5. Engineering decisions:** trade-offs and fixes | Read the decisions log and code walkthrough | Verify on the [live demo](https://pulse-chart.onrender.com): reproduce a switch or Reliability Lab action, then read the decisions log.; [DECISIONS.md](DECISIONS.md), [CODE-WALKTHROUGH.md](CODE-WALKTHROUGH.md) |
| 12 | **5. Engineering performance:** visible-only rendering and memory history | Run `pnpm bench` and compare 1k/100k render rows | Verify on the [live demo](https://pulse-chart.onrender.com): switch timeframe and pan across the loaded chart.; [BENCHMARKS.md](BENCHMARKS.md), `core.bench.ts` |
| 13 | **6. Data hygiene:** no raw series on window/DOM and frozen snapshots | Run lifecycle data-hygiene tests and inspect the DOM | Verify on the [live demo](https://pulse-chart.onrender.com): Ask the Chart and Reliability Lab → Destroy ×20.; `lifecycle.test.ts` snapshot/window/attribute assertions |
| 14 | **6. Data hygiene:** server-side secrets and planner limits | Inspect logs/config, confirm only question length is logged, and send a >300-character planner request | Verify on the [live demo](https://pulse-chart.onrender.com): Ask the Chart with a supported question.; `server.ts`, `planner.ts`, `API.md` |
| 15 | **6. Data hygiene:** allow-listed production/static paths | Run the production curl checks for `/`, `/health`, `/history`, `/examples/`, `/lib/`, `/.env`, `/package.json`, and source paths | Verify on the [live demo](https://pulse-chart.onrender.com): open /examples/ and /benchmarks/browser.html.; `server.ts`, `serve-examples.mjs` |

The detailed implementation cross-reference below preserves the audit statuses and file-level evidence for the original 21 requirements.

| # | Requirement | Status | How a judge verifies it | Evidence | Fix applied |
| ---: | --- | --- | --- | --- | --- |
| 1 | History then live updates without flicker or layout jumps | NOT TESTED | Run `pnpm examples`, open the vanilla example, and observe history followed by ticks | Verify on the [live demo](https://pulse-chart.onrender.com): open the chart and watch history followed by live candles.; [server.ts](../apps/feed-server/src/server.ts) | No unmeasured claim; runtime observation remains required |
| 2 | Duplicate events do not create duplicate candles | PASS | Run the core and feed tests | `core.test.ts` duplicate assertion; `feed.test.ts` duplicate sequence test | Existing merge and feed dedupe retained |
| 3 | Out-of-order updates merge into the earlier bar | PASS | Run the core tests | `core.test.ts` “rolls ticks into buckets and accepts out-of-order updates” | Existing update rule retained |
| 4 | Reconnect backfills history and gaps remain visible | PARTIAL | Run feed tests, then use Disconnect and Skip in the demo | `feed.test.ts` reconnect backfill; [build-render-model.ts](../packages/core/src/render/build-render-model.ts); Verify on the [live demo](https://pulse-chart.onrender.com): Reliability Lab → Disconnect → reconnect and Skip N intervals. | Browser end-to-end capture remains required |
| 5 | Forming candle closes at the interval boundary | PASS | Run core tick rollover test | `core.test.ts` “rolls ticks into buckets” | Existing interval bucketing retained |
| 6 | Symbol switch rejects obsolete events | PASS | Run core generation and feed symbol-generation tests | `core.test.ts` generation assertion; `feed.test.ts` old-generation event test | Existing chart-owned generation retained |
| 7 | Scales remain consistent through zoom, pan, resize, timeframe switch | PARTIAL | Run interaction tests and use timeframe/resize controls | `interaction.test.ts` zoom/pan; [time-scale.ts](../packages/core/src/scales/time-scale.ts) | Runtime resize/timeframe capture remains required |
| 8 | Cursor zoom, pan, prepend stability, detached live stability | PARTIAL | Run interaction tests, prepend history, and append while detached | `interaction.test.ts`; [viewport.ts](../packages/core/src/viewport/viewport.ts) | Runtime stability capture remains required |
| 9 | Crosshair inspection and timeframe context | PARTIAL | Hover the chart, switch timeframe, and inspect the crosshair | `interaction.test.ts` nearest-candle assertion; [controller.ts](../packages/core/src/interaction/controller.ts) | Runtime timeframe capture remains required |
| 10 | Touch pan, pinch, long press, touch-action, DPR, resize | PARTIAL | Use device emulation in the demo and capture the mobile view | [input.ts](../packages/chart/src/dom/input.ts); [canvas-host.ts](../packages/chart/src/dom/canvas-host.ts); Verify on the [live demo](https://pulse-chart.onrender.com): Mobile view/device emulation, then test touch pan, pinch, long press, and resize. | Browser/device capture remains required |
| 11 | Public API is self-contained and documented | PASS | Compare [types.ts](../packages/chart/src/api/types.ts) with [API.md](API.md) | Public method list and examples in `API.md` | Added missing `markDataHealth` and `setConnectionStatus` documentation |
| 12 | TypeScript, IIFE, iframe, and multiple instances | PASS | Run `pnpm build:lib`; open the example pages | [examples/](../examples/); library outputs `dist/index.js` and `dist/pulse-chart.iife.js` | Added examples and library build |
| 13 | Destroy releases resources and repeated cycles do not grow | PASS | Run chart lifecycle tests | `lifecycle.test.ts` four tests, including 50 cycles and listener balance | Added happy-dom lifecycle/data-hygiene coverage |
| 14 | Core has no browser APIs or runtime dependencies | PASS | Run the browser-API grep and inspect package metadata | Command output: `core browser API grep: clean`; [core/package.json](../packages/core/package.json) has no dependencies | Existing separation retained |
| 15 | Core, RenderModel, renderer, and DOM adapter are separated | PASS | Read the layer diagram and imports | [ARCHITECTURE.md](ARCHITECTURE.md); [build-render-model.ts](../packages/core/src/render/build-render-model.ts); [paint.ts](../packages/renderer-canvas/src/paint.ts) | Existing architecture retained |
| 16 | No charting libraries or UI frameworks | PASS | Inspect every workspace package manifest | Workspace package manifests contain no charting/UI framework dependency | Existing dependency boundary retained |
| 17 | Data hygiene and frozen visible snapshots | PASS | Run lifecycle data-hygiene test and inspect DOM | `lifecycle.test.ts` snapshot/window/attribute assertions; [create-chart.ts](../packages/chart/src/api/create-chart.ts) | Existing hygiene retained |
| 18 | Rendering uses only visible bars | PASS | Run `pnpm bench` and compare stored-size render rows | `BENCHMARKS.md` measured 1k vs 100k rows; [chart-state.ts](../packages/core/src/state/chart-state.ts) uses binary bounds and `BarStore.readRange` | Replaced full-series filtering with binary-range slicing |
| 19 | API key stays server-side and static examples server rejects dotfiles | PASS | Inspect feed-server and run `pnpm examples` | [server.ts](../apps/feed-server/src/server.ts); [serve-examples.mjs](../scripts/serve-examples.mjs); [API.md](API.md) hygiene statement | Added allow-listed localhost server and dotfile rejection |
| 20 | Query and Range Insight work through public API | PASS | Use `query` and `inspectRange` from the TypeScript example or API | [create-chart.ts](../packages/chart/src/api/create-chart.ts); [examples/typescript.ts](../examples/typescript.ts); analytics tests | Existing public methods retained |
| 21 | Required documentation exists and matches the code | PASS | Open the linked docs and compare public types | [RESEARCH.md](RESEARCH.md), [ARCHITECTURE.md](ARCHITECTURE.md), [DECISIONS.md](DECISIONS.md), [API.md](API.md), [BENCHMARKS.md](BENCHMARKS.md), [CODE-WALKTHROUGH.md](CODE-WALKTHROUGH.md) | Added this verification guide and evidence index |

## Required commands

```text
pnpm typecheck
pnpm build
pnpm build:lib
pnpm test -- --run
pnpm bench
```

The browser API grep and generated-source checks are documented in the final audit response and should be repeated after source changes.
