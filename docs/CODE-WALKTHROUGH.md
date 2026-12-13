# Code walkthrough

1. Start with [packages/core/src/types.ts](../packages/core/src/types.ts) for bars, ticks, and intervals.
2. Read [packages/core/src/series/bar-store.ts](../packages/core/src/series/bar-store.ts) and [packages/core/src/updates/merge-rules.ts](../packages/core/src/updates/merge-rules.ts) for storage and update outcomes.
3. Read [packages/core/src/state/chart-state.ts](../packages/core/src/state/chart-state.ts) for chart-owned state, analytics, and dirty flags.
4. Read [packages/core/src/render/build-render-model.ts](../packages/core/src/render/build-render-model.ts) for visible-only display data.
5. Read [packages/chart/src/api/create-chart.ts](../packages/chart/src/api/create-chart.ts) and the DOM modules for lifecycle and scheduling.
6. Read [packages/core/src/analytics/query.ts](../packages/core/src/analytics/query.ts) and [packages/core/src/analytics/range-stats.ts](../packages/core/src/analytics/range-stats.ts) for the two evidence features.
7. Run `pnpm dev`, load history, try the Ask box, select a range, and destroy/recreate a chart.

## Ask pipeline

`chart.ask(text)` passes text to the pure core parser, which returns a validated `QuerySpec`, clarification options, or suggestions. An answer runs the spec through `query`, excludes the forming candle, and returns facts plus time evidence for the existing marker renderer.

For unsupported wording, the demo optionally sends the question to the server planner: question → `chart.ask()` → `/ask/plan` → hand-written validation → `chart.query()` → deterministic answer. The planner translates intent only; it does not produce prices or answer text.
