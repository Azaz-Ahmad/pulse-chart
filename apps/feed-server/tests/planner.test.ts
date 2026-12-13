import { describe, expect, it } from "vitest";
import { Planner, PlannerDisabledError, PlannerRateLimiter, PlannerValidationError } from "../src/planner.js";

const request = { question: "biggest candle", symbol: "BTC/USD", interval: "1m" as const, visibleRange: { from: 0, to: 60_000 } };
const spec = { kind: "extreme" as const, metric: "range" as const, order: "max" as const, limit: 1 };
function response(body: unknown, status = 200): Response { return { ok: status >= 200 && status < 300, status, json: async () => body } as Response; }
function tool(value: unknown): unknown { return { choices: [{ message: { tool_calls: [{ function: { name: "plan_query", arguments: JSON.stringify(value) } }] } }] }; }

describe("optional planner", () => {
  it("returns a validated spec from a tool call", async () => {
    const planner = new Planner({ apiKey: "test", fetchImpl: async (url) => url.toString().endsWith("/models") ? response({ data: [{ id: "primary" }] }) : response(tool({ intent: "spec", spec })), model: "primary", fallbackModel: "fallback" });
    await planner.initialize();
    await expect(planner.plan(request)).resolves.toMatchObject({ plan: { kind: "spec", spec, model: "primary" } });
  });

  it("retries once and rejects an invalid spec", async () => {
    let calls = 0;
    const planner = new Planner({ apiKey: "test", fetchImpl: async (url) => { if (url.toString().endsWith("/models")) return response({ data: [{ id: "primary" }] }); calls += 1; return response(tool({ intent: "spec", spec: { kind: "extreme", metric: "nope", order: "max", limit: 1 } })); }, model: "primary", fallbackModel: "primary" });
    await planner.initialize();
    await expect(planner.plan(request)).rejects.toBeInstanceOf(PlannerValidationError);
    expect(calls).toBe(2);
  });

  it("reports disabled without a provider key", async () => {
    const planner = new Planner();
    await planner.initialize();
    await expect(planner.plan(request)).rejects.toBeInstanceOf(PlannerDisabledError);
  });

  it("uses the fallback model after a primary provider error", async () => {
    let completionCalls = 0;
    const planner = new Planner({ apiKey: "test", fetchImpl: async (url) => { if (url.toString().endsWith("/models")) return response({ data: [{ id: "primary" }, { id: "fallback" }] }); completionCalls += 1; return completionCalls === 1 ? response({}, 500) : response(tool({ intent: "spec", spec })); }, model: "primary", fallbackModel: "fallback" });
    await planner.initialize();
    await expect(planner.plan(request)).resolves.toMatchObject({ plan: { model: "fallback" } });
  });

  it("uses the fallback model after primary validation still fails", async () => {
    let completionCalls = 0;
    const planner = new Planner({ apiKey: "test", fetchImpl: async (url) => { if (url.toString().endsWith("/models")) return response({ data: [{ id: "primary" }, { id: "fallback" }] }); completionCalls += 1; return completionCalls < 3 ? response(tool({ intent: "spec", spec: { kind: "extreme", metric: "invalid", order: "max", limit: 1 } })) : response(tool({ intent: "spec", spec })); }, model: "primary", fallbackModel: "fallback" });
    await planner.initialize();
    await expect(planner.plan(request)).resolves.toMatchObject({ plan: { model: "fallback", spec } });
    expect(completionCalls).toBe(3);
  });

  it("limits an address to ten requests per minute", () => {
    const limiter = new PlannerRateLimiter();
    expect(Array.from({ length: 10 }, () => limiter.allow("test", 1_000)).every(Boolean)).toBe(true);
    expect(limiter.allow("test", 1_000)).toBe(false);
  });
});
