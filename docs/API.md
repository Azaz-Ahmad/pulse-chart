# API

Import `createChart` from `@pulse/chart`, or use the IIFE as `window.PulseChart.createChart`.

```ts
const chart = createChart(container, { symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
chart.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
chart.setHistory(bars);
chart.pushUpdate({ time: Date.now(), price: 48000 });
```

## Methods

`applyOptions({ theme?, precision?, interval? })` updates presentation or timeframe without replacing same-series data.

`setSeries({ symbol, baseInterval, precision })` changes series identity when symbol or base interval changes and returns the generation. Same identity preserves bars.

`setHistory(bars)`, `prependHistory(bars)`, and `fillGap(bars)` load or merge bars. `pushUpdate(barOrTick)` returns an update result.

`setTimeframe(interval)`, `setIndicators(indicators)`, `setAnnotations(annotations)`, `resize(width?, height?)`, `goLive()`, and `setFeedStatus(status)` control the view and feed state.

`markDataHealth(marker)` adds a reconnect, backfill, or gap marker. `setConnectionStatus(connected)` updates the connection state used by the overlay.

`getVisibleRange()` returns `{ from, to }`. `getSnapshot()` returns a frozen versioned snapshot containing visible bars only.

`query(spec, { range, highlight?, label? })` runs a deterministic query. `clearQuery()` removes its evidence markers. `inspectRange({ from, to })` returns a range insight and emits it; `clearRange()` removes the range card. `focusTime(time)` moves the view to a matching result. `highlight(time)` adds a temporary subtle outline to the matching candle; pass `null` to clear it. Evidence hover in the demo uses the existing `crosshair` subscription event to keep the evidence list and chart cursor linked.

`ask(text)` parses a deterministic question, runs it over the visible range by default, and returns an `AskResult`. Query answers include a validated `QuerySpec`, facts, and evidence timestamps; range-level questions instead return measured visible-range stats and evidence for the first, last, high, and low candles. Clarification options each carry a ready spec for `query(option.spec)`; unsupported questions include three suggestions. The forming candle is excluded.

```ts
type AskResult =
  | { kind: "answer"; text: string; spec: QuerySpec; facts: { label: string; value: string | number }[]; evidence: number[]; suggestions?: string[] }
  | { kind: "clarify"; question: string; options: { label: string; spec: QuerySpec }[] }
  | { kind: "unsupported"; text: string; suggestions: string[] };
```

Zero-match change filters may include a deterministic largest-drop fact, one evidence marker, and a looser-threshold suggestion.

`subscribe(event, callback)` supports `update`, `viewport`, `crosshair`, `stats`, `gap`, `needHistory`, and `rangeInsight`; it returns an unsubscribe function.

## Optional planner endpoint

`POST /ask/plan` is a server-side, optional OpenAI-compatible planner. The request is `{ question, symbol, interval, visibleRange: { from, to } }`. A successful response is `{ kind: "spec", spec, model }`, `{ kind: "clarify", question, options, model }`, or `{ kind: "unsupported", reason, model }`. The browser runs returned specs through `chart.query()` and formats all numbers locally.

The endpoint returns `501` when disabled, `400` for an invalid request, `422` for an invalid provider plan, `429` for per-IP or daily limits, and `503` when both configured models fail. Questions are limited to 300 characters.

`resourceCount()` reports registered DOM resources. `destroy()` is idempotent, removes canvases and resources, and makes later API calls throw `chart destroyed`.

## Data hygiene and update rules

Client-side data can always be inspected by the browser user. Pulse keeps series out of globals and data-bearing DOM attributes, while the feed-server keeps the API key server-side. Updates are classified as appended, updated, inserted, duplicate, stale-rejected, or obsolete-rejected.
