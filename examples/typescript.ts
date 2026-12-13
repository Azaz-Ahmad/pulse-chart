import { createChart, type Bar, type QuerySpec } from "@pulse/chart";

const container = document.querySelector<HTMLElement>("#chart");
if (!container) throw new Error("Chart container is required");

const chart = createChart(container, { symbol: "BTC/USD", precision: 2 });
chart.setSeries({ symbol: "BTC/USD", baseInterval: "1m", precision: 2 });
const bar: Bar = { time: Date.now(), open: 100, high: 102, low: 99, close: 101 };
chart.setHistory([bar]);
chart.pushUpdate({ time: bar.time, price: 101.5 });
const unsubscribe = chart.subscribe("update", (event) => console.log(event));
const spec: QuerySpec = { kind: "filter", conditions: [{ field: "close", op: ">", ref: 100 }] };
chart.query(spec, { highlight: true });
chart.inspectRange(chart.getVisibleRange());
unsubscribe();
chart.destroy();
