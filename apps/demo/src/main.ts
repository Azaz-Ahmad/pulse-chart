import { createChart, type ChartApi } from "@pulse/chart";
import { FeedSimulator } from "./feed/simulator.js";

const charts = document.querySelector<HTMLDivElement>("#charts")!;
const controls = document.querySelector<HTMLDivElement>("#controls")!;
const stats = document.querySelector<HTMLElement>("#stats")!;
const simulator = new FeedSimulator();
let generation = 0;
let chartCount = 0;
let mobile = false;
const chart = makeChart("Main chart");

function makeChart(label: string): ChartApi {
  chartCount += 1;
  const section = document.createElement("section");
  const title = document.createElement("h2");
  title.textContent = `${label} #${chartCount}`;
  const host = document.createElement("div");
  host.style.height = "420px";
  host.style.border = "1px solid #26313f";
  section.append(title, host);
  charts.append(section);
  const instance = createChart(host, { symbol: "DEMO", baseInterval: "1m", precision: 2 });
  generation = instance.setSeries({ symbol: "DEMO", baseInterval: "1m", precision: 2 });
  instance.setHistory(simulator.history(2_000));
  instance.subscribe("stats", (value) => { stats.textContent = JSON.stringify(value, null, 2); });
  instance.subscribe("needHistory", (value) => {
    const request = value as { before: number; count: number };
    instance.prependHistory(simulator.history(request.count, request.before - 60_000));
  });
  instance.subscribe("viewport", () => {
    const range = instance.getVisibleRange();
    stats.textContent = `${new Date(range.from).toISOString()} → ${new Date(range.to).toISOString()}\n${stats.textContent ?? ""}`;
  });
  return instance;
}

function button(label: string, action: () => void): void {
  const element = document.createElement("button");
  element.textContent = label;
  element.onclick = action;
  controls.append(element);
}

button("1m", () => chart.setTimeframe("1m"));
button("5m", () => chart.setTimeframe("5m"));
button("15m", () => chart.setTimeframe("15m"));
button("1h", () => chart.setTimeframe("1h"));
button("SMA10", () => chart.setIndicators([{ type: "sma", period: 10, color: "#f4c95d" }]));
button("EMA20", () => chart.setIndicators([{ type: "ema", period: 20, color: "#a78bfa" }]));
button("Go live", () => chart.goLive());
button("Duplicate", () => chart.pushUpdate({ ...simulator.nextTick(), seq: 1, generation }));
button("Late tick", () => chart.pushUpdate({ ...simulator.nextTick(Date.now() - 120_000), generation }));
button("Burst 50", () => { for (let index = 0; index < 50; index += 1) chart.pushUpdate({ ...simulator.nextTick(), generation }); });
button("Second chart", () => makeChart("Independent chart"));
button("Mobile view", () => { mobile = !mobile; charts.style.width = mobile ? "380px" : "100%"; });
button("Destroy & recreate ×20", () => { let current = makeChart("Temporary chart"); for (let index = 0; index < 20; index += 1) { current.destroy(); current = makeChart("Temporary chart"); } current.destroy(); });

setInterval(() => chart.pushUpdate({ ...simulator.nextTick(), generation }), 1_000);
