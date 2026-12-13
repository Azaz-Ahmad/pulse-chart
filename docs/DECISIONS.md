# Decisions

- **Own canvas renderer:** libraries were rejected so the RenderModel and renderer remain replaceable and the core has no browser dependency.
- **Time-based slots:** index-based slots hide missing intervals; aligned time slots preserve gaps.
- **Plain RenderModel:** serializable display data makes rendering testable and portable.
- **Two canvases:** base layers can stay cached while forming candles, crosshair, tags, and annotations change.
- **Dirty-driven rAF:** a continuous loop spends work when no data or interaction changed.
- **Server relay:** the API key stays server-side; browser clients receive normalized events.
- **Single shared upstream WebSocket:** one process-level connection avoids duplicate upstream sessions and resubscribes active symbols together.
- **Chart-owned generation:** passing the feed generation into the chart caused valid ticks to be rejected; the chart now owns its generation.
- **Same-symbol setSeries:** resetting same-symbol data caused loaded history to disappear; precision and theme changes use options instead.
- **Minute-granular timestamps:** Twelve Data timestamps are seconds and can repeat; the server buckets with normalized milliseconds and deduplicates identical events.
- **Deterministic analytics:** query and insight rules run in core without keys or an LLM, so harnesses can reproduce results.
- **Ask the Chart:** deterministic by design: same question → same answer, testable, portable. Clarification-only-when-no-default and closed-candles-only were adapted from my pre-event prototype (Dec 11–12); the code is new.
- **Optional planner:** The LLM only translates questions into a validated QuerySpec; all numbers come from the deterministic engine, so it cannot invent prices. Provider-agnostic OpenAI-compatible client (swap Groq/OpenAI via env, no SDK dependency). Primary/fallback model with startup availability check. Planner design adapted from my pre-event prototype (Dec 11–12); code re-implemented during the event.

## Left out

Drawing tools, multi-pane layouts, WebGL, and an LLM in the library are intentionally outside this lean scope. They would add product and lifecycle surface without being required by the current data, evidence, and rendering model.
## Symbol coverage

Chose 24/7 crypto symbols so the live feed is testable any day; forex works via config but pauses on weekends (shown as "market closed").

## Decisions made during the build

| Context | Options considered | Choice | Trade-off |
| --- | --- | --- | --- |
| Ask the Chart needs portable, testable answers. | Deterministic core rules or an LLM inside the library | Deterministic Ask in core; an optional server planner only emits a validated QuerySpec. The LLM cannot invent numbers. A primary and fallback model are used with a rate limit and daily cap. | Some unsupported wording needs a planner round trip, but the library stays predictable and key-free. |
| Range summaries need measured facts. | Let the planner answer or use chart statistics | Range-level questions use range stats, never the LLM. | The supported vocabulary is narrower, but answers are reproducible and grounded in loaded candles. |
| History was slow and credit-heavy. | In-memory per-symbol bar store seeded once and fed by live ticks, or per-request upstream history | Memory store, with upstream only for empty stores, reconnect gaps, and older pages. | Symbol switches target roughly 20 ms instead of 1–3 s and use far fewer API credits, at the cost of process-local cache state. |
| Symbol switching used to cause reconnect churn. | One client WebSocket with subscribe messages or reconnect per symbol | One page-lifetime WebSocket; `setSymbol` sends a subscribe message. | Routing and generation checks are more explicit, but there is one shared client lifecycle to manage. |
| The demo must be testable on any day. | Forex defaults or 24/7 crypto defaults | Default to BTC/USD, ETH/USD, and SOL/USD. Forex remains configurable and reports “market closed” on weekends. | Crypto is less representative of every market, but the live harness works outside market hours. |
| Deployment must protect credentials. | Separate static/API services or one public service | Single-origin Render deployment with the Twelve Data key server-side only. | The service is simpler to embed and configure, while one service owns static files, history, and WebSocket traffic. |
| Fallback data must not contaminate real series. | Merge whichever source responds first or isolate sources | A series never mixes simulated and real data; source changes replace the series or drop mismatched events. | A failed live source can show less data, but prices and labels remain honest. |
| Analytics must not change while a candle is forming. | Include the latest candle or disclose and exclude it | Closed candles only; the forming candle is excluded and disclosed in answers and the UI. | The newest partial move is not queryable until it closes, preserving deterministic results. |
| Users distinguish candle body from full high–low range. | Treat every “candle” request as the same range metric or use separate metrics | “Biggest candle” means body percentage; “range” means high–low percentage. Plural queries default to the top five and disclose the limit. | The wording is clearer and comparable across symbols, while old explicit metrics remain supported. |

## What went wrong and how I fixed it

- A stale history cache caused a startup gap; latest pages now refresh and the gap is backfilled.
- A timeout wrapper called global `fetch`, producing “empty response”; the client now uses the intended request path and reports real errors.
- A late history response from the previous symbol was accepted after a switch; generation and symbol checks now reject it.
- An empty gap backfill was treated as a failure; empty means “no gap.”
- Unsubscribing shared upstream symbols on a client switch disrupted other clients; subscriptions now reflect all watched symbols.
- The Vite proxy was missing `/ask`; the planner route is proxied in development.
- LLM specs failed validation; a flat schema, worked examples, and verbatim validator feedback make retries correctable.
- The LLM over-clarified range questions; range wording is routed to deterministic range stats.
- The Windows dev launcher hit `spawn EINVAL`; Windows now spawns the platform command through the shell without the old argument mismatch.

## Rejected / left out

- **Volume and volume indicators:** the feed and core contract do not guarantee reliable volume across all sources, so no misleading indicator was added.
- **Drawing tools:** they add interaction and persistence surface beyond the evidence-focused scope.
- **An LLM inside the library:** it would add keys, nondeterminism, and runtime dependencies to a portable core.
- **Server-side rendering:** the chart is an interactive canvas and RenderModel consumer; SSR would duplicate lifecycle behavior.
- **Framework UI:** vanilla DOM keeps the adapter small and demonstrates the framework-agnostic API directly.
