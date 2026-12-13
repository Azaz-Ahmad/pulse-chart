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
