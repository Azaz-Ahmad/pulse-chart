// Adapted from the author's pre-event prototype (Dec 11–12, 2026); see docs/DECISIONS.md

import type { Interval, QuerySpec } from "@pulse/core";

export interface PlannerRequest { question: string; symbol: string; interval: Interval; visibleRange: { from: number; to: number }; }
export type PlannerPlan =
  | { kind: "spec"; spec: QuerySpec; model: string }
  | { kind: "clarify"; question: string; options: Array<{ label: string; spec: QuerySpec }>; model: string }
  | { kind: "unsupported"; reason: string; model: string };
type PlannerPlanWithoutModel =
  | { kind: "spec"; spec: QuerySpec }
  | { kind: "clarify"; question: string; options: Array<{ label: string; spec: QuerySpec }> }
  | { kind: "unsupported"; reason: string };

export interface PlannerOptions {
  provider?: "groq" | "openai";
  baseUrl?: string;
  model?: string;
  fallbackModel?: string;
  apiKey?: string;
  fetchImpl?: typeof fetch;
  logger?: (message: string) => void;
}

export class PlannerDisabledError extends Error { constructor() { super("planner disabled"); } }
export class PlannerValidationError extends Error { constructor(message: string) { super(message); } }
export class PlannerProviderError extends Error { constructor(message: string) { super(message); } }

export class PlannerRateLimiter {
  private readonly entries = new Map<string, { startedAt: number; count: number }>();
  allow(address: string, now = Date.now()): boolean {
    const current = this.entries.get(address);
    if (!current || now - current.startedAt >= 60_000) { this.entries.set(address, { startedAt: now, count: 1 }); return true; }
    if (current.count >= 10) return false;
    current.count += 1;
    return true;
  }
}

interface PlannerConfig { provider: "groq" | "openai"; baseUrl: string; model: string; fallbackModel: string; apiKey?: string; }
interface ToolResponse { choices?: Array<{ message?: { tool_calls?: Array<{ function?: { name?: string; arguments?: string } }> } }>; usage?: { total_tokens?: number }; }

const defaults = {
  groq: "https://api.groq.com/openai/v1",
  openai: "https://api.openai.com/v1",
} as const;

/** Owns provider availability and translation only; it never evaluates a query. */
export class Planner {
  private readonly config: PlannerConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: (message: string) => void;
  private enabled = false;
  private activeModel = "";

  constructor(options: PlannerOptions = {}) {
    const provider = options.provider ?? "groq";
    this.config = { provider, baseUrl: (options.baseUrl ?? defaults[provider]).replace(/\/$/, ""), model: options.model ?? "openai/gpt-oss-120b", fallbackModel: options.fallbackModel ?? "qwen/qwen3.8-27b", ...(options.apiKey ? { apiKey: options.apiKey } : {}) };
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? console.log;
  }

  /** Checks models once so an unavailable planner never prevents feed startup. */
  async initialize(): Promise<void> {
    if (!this.config.apiKey) { this.logger("planner disabled: no provider key"); return; }
    try {
      const response = await this.fetchImpl(`${this.config.baseUrl}/models`, { headers: this.headers() });
      if (!response.ok) { this.logger(`planner disabled: models status ${response.status}`); return; }
      const body = await response.json() as { data?: Array<{ id?: string }> };
      const ids = new Set((body.data ?? []).map((item) => item.id).filter((id): id is string => Boolean(id)));
      const primary = ids.has(this.config.model);
      const fallback = ids.has(this.config.fallbackModel);
      this.activeModel = primary ? this.config.model : fallback ? this.config.fallbackModel : "";
      this.enabled = Boolean(this.activeModel);
      this.logger(`planner ${this.enabled ? `enabled (${this.config.provider}/${this.activeModel})` : "disabled: no configured model available"}`);
    } catch (error) {
      this.logger(`planner disabled: models check failed (${error instanceof Error ? error.message : "unknown error"})`);
    }
  }

  healthLabel(): string { return this.enabled ? `enabled (${this.config.provider}/${this.activeModel})` : "disabled"; }
  modelName(): string { return this.activeModel || this.config.model; }

  async plan(request: PlannerRequest): Promise<{ plan: PlannerPlan; latencyMs: number; tokens: number }> {
    if (!this.enabled) throw new PlannerDisabledError();
    const started = Date.now();
    let model = this.activeModel;
    let lastError: Error | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const result = await this.callModel(model, request);
        return { plan: { ...result.plan, model }, latencyMs: Date.now() - started, tokens: result.tokens };
      } catch (error) {
        if (error instanceof PlannerValidationError) {
          if (attempt === 0) {
            try {
              const retry = await this.callModel(model, request, error.message);
              return { plan: { ...retry.plan, model }, latencyMs: Date.now() - started, tokens: retry.tokens };
            } catch (retryError) { throw retryError; }
          }
          throw error;
        }
        lastError = error instanceof Error ? error : new Error("planner provider error");
        if (model === this.config.fallbackModel) break;
        model = this.config.fallbackModel;
      }
    }
    throw new PlannerProviderError(lastError?.message ?? "planner provider error");
  }

  private async callModel(model: string, request: PlannerRequest, validationError?: string): Promise<{ plan: PlannerPlanWithoutModel; tokens: number }> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8_000);
    const response = await this.fetchImpl(`${this.config.baseUrl}/chat/completions`, { method: "POST", headers: { ...this.headers(), "content-type": "application/json" }, body: JSON.stringify(this.payload(model, request, validationError)), signal: controller.signal }).finally(() => clearTimeout(timeout));
    if (!response.ok) throw new PlannerProviderError(`planner model status ${response.status}`);
    const body = await response.json() as ToolResponse;
    const tool = body.choices?.[0]?.message?.tool_calls?.[0];
    if (!tool?.function || tool.function.name !== "plan_query" || !tool.function.arguments) throw new PlannerProviderError("planner returned no plan_query tool call");
    let value: unknown;
    try { value = JSON.parse(tool.function.arguments); } catch { throw new PlannerValidationError("tool arguments are not valid JSON"); }
    const validated = validatePlan(value);
    if (!validated.ok) throw new PlannerValidationError(validated.error);
    return { plan: validated.plan, tokens: body.usage?.total_tokens ?? 0 };
  }

  private headers(): Record<string, string> { return this.config.apiKey ? { authorization: `Bearer ${this.config.apiKey}` } : {}; }
  private payload(model: string, request: PlannerRequest, validationError?: string): unknown {
    const context = `Symbol ${request.symbol}, interval ${request.interval}, visible range ${request.visibleRange.from}-${request.visibleRange.to}.`;
    const system = `Translate the question into one validated QuerySpec. Return the QuerySpec directly as plan_query arguments; do not wrap it in another object. QuerySpec vocabulary is filter, extreme, latest, or sequence. Clarify only when no reasonable default exists; otherwise choose sensible defaults and state them in an assumption field. Use closed candles only. ${context}${validationError ? ` Previous output was invalid: ${validationError}. Return a corrected tool call.` : ""}`;
    return { model, temperature: 0, messages: [{ role: "system", content: system }, { role: "user", content: request.question }], tools: [{ type: "function", function: { name: "plan_query", description: "Return a QuerySpec or a clarification.", parameters: plannerSchema } }], tool_choice: { type: "function", function: { name: "plan_query" } } };
  }
}

const querySchema = { type: "object", required: ["kind"], properties: { kind: { enum: ["filter", "extreme", "latest", "sequence"] }, assumption: { type: "string" } }, additionalProperties: true };
const plannerSchema = { type: "object", oneOf: [querySchema, { type: "object", required: ["intent", "question", "options"], properties: { intent: { const: "clarify" }, question: { type: "string" }, options: { type: "array", minItems: 2, maxItems: 4 } }, additionalProperties: false }, { type: "object", required: ["intent", "reason"], properties: { intent: { const: "unsupported" }, reason: { type: "string" } }, additionalProperties: false }] };

type Validation = { ok: true; plan: PlannerPlanWithoutModel } | { ok: false; error: string };
function validatePlan(value: unknown): Validation {
  if (!isRecord(value)) return { ok: false, error: "plan must be an object" };
  if (value.intent === "clarify") {
    if (typeof value.question !== "string" || !Array.isArray(value.options) || value.options.length < 2 || value.options.length > 4) return { ok: false, error: "clarification needs a question and 2-4 options" };
    const options: Array<{ label: string; spec: QuerySpec }> = [];
    for (const option of value.options) { if (!isRecord(option) || typeof option.label !== "string") return { ok: false, error: "clarification option label is invalid" }; const checked = validateSpec(option.spec); if (!checked.ok) return { ok: false, error: `clarification option: ${checked.error}` }; options.push({ label: option.label, spec: checked.spec }); }
    return { ok: true, plan: { kind: "clarify", question: value.question, options } };
  }
  if (value.intent === "unsupported") return typeof value.reason === "string" && value.reason.length > 0 ? { ok: true, plan: { kind: "unsupported", reason: value.reason } } : { ok: false, error: "unsupported plan needs a reason" };
  const checked = validateSpec(value);
  return checked.ok ? { ok: true, plan: { kind: "spec", spec: checked.spec } } : { ok: false, error: checked.error };
}

function validateSpec(value: unknown): { ok: true; spec: QuerySpec } | { ok: false; error: string } {
  if (!isRecord(value) || typeof value.kind !== "string") return { ok: false, error: "spec kind is required" };
  if (typeof value.assumption !== "undefined" && typeof value.assumption !== "string") return { ok: false, error: "assumption must be a string" };
  if (value.kind === "latest") return value.field === "close" ? { ok: true, spec: value as QuerySpec } : { ok: false, error: "latest field must be close" };
  if (value.kind === "filter") return Array.isArray(value.conditions) && value.conditions.length > 0 && value.conditions.every(validCondition) ? { ok: true, spec: value as QuerySpec } : { ok: false, error: "filter conditions are invalid" };
  if (value.kind === "extreme") return ["range", "body", "up_move", "down_move", "close", "high", "low"].includes(String(value.metric)) && ["max", "min"].includes(String(value.order)) && integerBetween(value.limit, 1, 20) ? { ok: true, spec: value as QuerySpec } : { ok: false, error: "extreme fields are invalid" };
  if (value.kind === "sequence") return validStreak(value.first) && validStreak(value.then) && ["then_length", "recovery_pct"].includes(String(value.rankBy)) && integerAtLeast(value.limit, 1) ? { ok: true, spec: value as QuerySpec } : { ok: false, error: "sequence fields are invalid" };
  return { ok: false, error: "unknown QuerySpec kind" };
}
function validCondition(value: unknown): boolean { if (!isRecord(value) || !["close", "open", "high", "low", "body_pct", "range", "change_pct"].includes(String(value.field)) || ![">", "<", ">=", "<=", "crosses_above", "crosses_below"].includes(String(value.op))) return false; return typeof value.ref === "number" || value.ref === "open" || value.ref === "close" || (isRecord(value.ref) && ["sma", "ema"].includes(String(value.ref.indicator)) && integerAtLeast(value.ref.period, 1)); }
function validStreak(value: unknown): boolean { return isRecord(value) && ["down_streak", "up_streak"].includes(String(value.type)) && integerAtLeast(value.min, 1); }
function isRecord(value: unknown): value is Record<string, any> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function integerBetween(value: unknown, min: number, max: number): value is number { return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max; }
function integerAtLeast(value: unknown, min: number): value is number { return typeof value === "number" && Number.isInteger(value) && value >= min; }
