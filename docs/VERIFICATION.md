# Compliance verification

Statuses are based on repository inspection and the commands listed below. Browser-only observations remain `NOT TESTED` unless a screenshot is captured in `docs/evidence/`.

| # | Requirement | Status | How a judge verifies it | Evidence | Fix applied |
| ---: | --- | --- | --- | --- | --- |
| 1 | History then live updates without flicker or layout jumps | NOT TESTED | Run `pnpm examples`, open the vanilla example, and observe history followed by ticks | [vanilla-live.png](evidence/vanilla-live.png); [server.ts](../apps/feed-server/src/server.ts) | No unmeasured claim; runtime observation remains required |
| 2 | Duplicate events do not create duplicate candles | PASS | Run the core and feed tests | `core.test.ts` duplicate assertion; `feed.test.ts` duplicate sequence test | Existing merge and feed dedupe retained |
| 3 | Out-of-order updates merge into the earlier bar | PASS | Run the core tests | `core.test.ts` “rolls ticks into buckets and accepts out-of-order updates” | Existing update rule retained |
| 4 | Reconnect backfills history and gaps remain visible | PARTIAL | Run feed tests, then use Disconnect and Skip in the demo | `feed.test.ts` reconnect backfill; [build-render-model.ts](../packages/core/src/render/build-render-model.ts); [chaos-gap-backfill.png](evidence/chaos-gap-backfill.png) | Browser end-to-end capture remains required |
| 5 | Forming candle closes at the interval boundary | PASS | Run core tick rollover test | `core.test.ts` “rolls ticks into buckets” | Existing interval bucketing retained |
| 6 | Symbol switch rejects obsolete events | PASS | Run core generation and feed symbol-generation tests | `core.test.ts` generation assertion; `feed.test.ts` old-generation event test | Existing chart-owned generation retained |
| 7 | Scales remain consistent through zoom, pan, resize, timeframe switch | PARTIAL | Run interaction tests and use timeframe/resize controls | `interaction.test.ts` zoom/pan; [time-scale.ts](../packages/core/src/scales/time-scale.ts) | Runtime resize/timeframe capture remains required |
| 8 | Cursor zoom, pan, prepend stability, detached live stability | PARTIAL | Run interaction tests, prepend history, and append while detached | `interaction.test.ts`; [viewport.ts](../packages/core/src/viewport/viewport.ts) | Runtime stability capture remains required |
| 9 | Crosshair inspection and timeframe context | PARTIAL | Hover the chart, switch timeframe, and inspect the crosshair | `interaction.test.ts` nearest-candle assertion; [controller.ts](../packages/core/src/interaction/controller.ts) | Runtime timeframe capture remains required |
| 10 | Touch pan, pinch, long press, touch-action, DPR, resize | PARTIAL | Use device emulation in the demo and capture the mobile view | [input.ts](../packages/chart/src/dom/input.ts); [canvas-host.ts](../packages/chart/src/dom/canvas-host.ts); [touch-responsive.png](evidence/touch-responsive.png) | Browser/device capture remains required |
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
