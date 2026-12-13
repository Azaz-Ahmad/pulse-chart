# Charting research

This is documentation-based research. It records workflows worth studying, not capability claims about competitors.

| Product | Strengths worth learning from | User friction points observed in typical workflows | Pulse decisions |
| --- | --- | --- | --- |
| TradingView | Rich chart workspace, indicators, alerts, and drawing workflows | A focused data question can require manual inspection across a busy workspace | Adopt deterministic Ask and Range Insight evidence; leave drawing tools out for now |
| Lightweight Charts | Small embeddable canvas chart and a clear series model | Applications still need to own data health, paging, and domain analytics | Adopt a portable core and explicit honest gaps |
| Highcharts Stock | Stock-specific navigation, navigator, and range controls | Configuration surface can be larger than a small embedded chart needs | Keep the public API small and framework-agnostic |
| amCharts | Polished interactions and annotations | A broad visual system adds integration decisions for a lean library | Keep rendering as a plain display list and optional canvas adapter |
| ECharts | Many series and interaction primitives | General-purpose configuration is more than the core data problem requires | Keep core pure and avoid a charting dependency |
| uPlot | Performance-oriented, compact rendering | Consumers must assemble more application-specific behavior | Keep visible-only render-model work and add a DOM adapter separately |
| D3 | Flexible data transformations and visual composition | The low-level freedom leaves lifecycle and interaction policy to each application | Use focused pure modules with explicit update rules |

## What Pulse adopted

Time-based slots, explicit gaps, dirty rendering, a portable data core, and programmatic evidence for chart questions. These choices are implemented in the repository rather than inferred from a visual comparison.
