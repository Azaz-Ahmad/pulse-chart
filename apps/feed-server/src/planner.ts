// Adapted from the author's pre-event prototype (Dec 11–12, 2026); see docs/DECISIONS.md

import type { Interval, QuerySpec } from "@pulse/core";

export interface PlannerRequest { question: string; symbol: string; interval: Interval; visibleRange: { from: number; to: number }; }
export type PlannerPlan =
  | { kind: "spec"; spec: QuerySpec; assumption?: string; model: string }
  | { kind: "clarify"; question: string; options: Array<{ label: string; spec: QuerySpec }>; model: string }
  | { kind: "unsupported"; reason: string; model: string };
type PlannerPlanWithoutModel =
  | { kind: "spec"; spec: QuerySpec; assumption?: string }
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
    try {
      const result = await this.callWithValidationRetry(this.activeModel, request);
      return { plan: { ...result.plan, model: this.activeModel }, latencyMs: Date.now() - started, tokens: result.tokens };
    } catch (primaryError) {
      if (this.activeModel === this.config.fallbackModel) throw primaryError;
      const result = await this.callWithValidationRetry(this.config.fallbackModel, request);
      return { plan: { ...result.plan, model: this.config.fallbackModel }, latencyMs: Date.now() - started, tokens: result.tokens };
    }
  }

  private async callWithValidationRetry(model: string, request: PlannerRequest): Promise<{ plan: PlannerPlanWithoutModel; tokens: number }> {
    try { return await this.callModel(model, request); }
    catch (error) { if (!(error instanceof PlannerValidationError)) throw error; return this.callModel(model, request, error.message); }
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
    if (!validated.ok) { this.logger(`planner validation error=${validated.errors.join("; ")} raw_tool_arguments=${this.redact(tool.function.arguments)}`); throw new PlannerValidationError(validated.errors.join("; ")); }
    return { plan: validated.plan, tokens: body.usage?.total_tokens ?? 0 };
  }

  private headers(): Record<string, string> { return this.config.apiKey ? { authorization: `Bearer ${this.config.apiKey}` } : {}; }
  private payload(model: string, request: PlannerRequest, validationError?: string): unknown {
    const context = `Symbol ${request.symbol}, interval ${request.interval}, visible range ${request.visibleRange.from}-${request.visibleRange.to}. Assumptions must be one short plain-language sentence with no internal terms such as QuerySpec, spec, sequence, or field. Example: "Approximated as 3+ green candles in a row above SMA20." For a recovery-after-drop question, say "Approximated as a down candle followed by green candles in a row." If an approximation changes the meaning of the question, return unsupported instead of a misleading answer.`;
    const system = `Translate the question into the flat plan_query object. Use intent spec, clarify, or unsupported. Range-level summaries (change, performance, high/low, volatility) -> intent unsupported with reason "range summary" so the client uses the rule-based range answer; never clarify these. For intent spec, put the complete QuerySpec in spec and do not include options. QuerySpec filter fields are close, open, high, low, body_pct, range, change_pct; operators are >, <, >=, <=, crosses_above, crosses_below; references use the key ref and are numbers, open, close, or {indicator: sma|ema, period: positive integer}. Extreme metrics are range, body, up_move, down_move, close, high, low with max/min and limit 1-20. Latest is {kind: latest, field: close}. Sequence is exactly {kind: sequence, first: {type: up_streak|down_streak, min: positive integer}, then: {type: up_streak|down_streak, min: positive integer}, rankBy: then_length|recovery_pct, limit: positive integer}. Clarify only when no reasonable default exists; otherwise state a sensible assumption. Use closed candles only. Concepts that cannot be expressed must use the nearest supported pattern with an assumption or return unsupported, never invented fields. Examples: "biggest red candle" -> {intent: spec, spec: {kind: extreme, metric: down_move, order: max, limit: 1}}; "longest recovery after a drop" -> {intent: spec, assumption: "Approximating a drop as one down candle because QuerySpec sequences cannot combine a percentage condition with a streak", spec: {kind: sequence, first: {type: down_streak, min: 1}, then: {type: up_streak, min: 1}, rankBy: then_length, limit: 1}}; "show me the interesting ones" -> {intent: clarify, question: "What would you like to see?", options: three objects with labels and full specs for Largest ranges, SMA 10 crossovers, and Longest green/red streaks}; "how much has the price changed in this visible range?" -> {intent: unsupported, reason: "range summary"}; "what's the weather" -> {intent: unsupported, reason: "weather is outside chart data"}. ${context}${validationError ? `Validator errors (verbatim): ${validationError}. Correct the previous tool call.` : ""}`;
    const retryMessage = validationError ? { role: "user", content: `Validator errors (verbatim): ${validationError}. Return a corrected plan_query call.` } : undefined;
    return { model, temperature: 0, messages: [{ role: "system", content: system }, { role: "user", content: request.question }, ...(retryMessage ? [retryMessage] : [])], tools: [{ type: "function", function: { name: "plan_query", description: "Return the flat intent plan object.", parameters: plannerSchema } }], tool_choice: { type: "function", function: { name: "plan_query" } } };
  }

  private redact(value: string): string { return this.config.apiKey ? value.split(this.config.apiKey).join("<redacted>") : value; }
}

const plannerSchema = {
  type: "object",
  required: ["intent"],
  properties: {
    intent: { type: "string", enum: ["spec", "clarify", "unsupported"], description: "Choose exactly one intent." },
    assumption: { type: "string", description: "Short assumption used to express an otherwise vague request." },
    spec: { type: "object", description: "Complete QuerySpec. Use exact keys; no value, operator, or reference aliases.", properties: { kind: { type: "string", enum: ["filter", "extreme", "latest", "sequence"] }, assumption: { type: "string" }, field: { type: "string", enum: ["close"] }, candle: { type: "string", enum: ["up", "down", "any"] }, conditions: { type: "array", items: { type: "object", required: ["field", "op", "ref"], properties: { field: { type: "string", enum: ["close", "open", "high", "low", "body_pct", "range", "change_pct"] }, op: { type: "string", enum: [">", "<", ">=", "<=", "crosses_above", "crosses_below"] }, ref: { type: ["number", "string", "object"], description: "number, open, close, or {indicator: sma|ema, period: positive integer}" } }, additionalProperties: false } }, metric: { type: "string", enum: ["range", "body", "up_move", "down_move", "close", "high", "low"] }, order: { type: "string", enum: ["max", "min"] }, limit: { type: "integer", minimum: 1, maximum: 20 }, first: { type: "object", required: ["type", "min"], properties: { type: { type: "string", enum: ["up_streak", "down_streak"] }, min: { type: "integer", minimum: 1 } }, additionalProperties: false }, then: { type: "object", required: ["type", "min"], properties: { type: { type: "string", enum: ["up_streak", "down_streak"] }, min: { type: "integer", minimum: 1 } }, additionalProperties: false }, rankBy: { type: "string", enum: ["then_length", "recovery_pct"] } }, additionalProperties: false },
    question: { type: "string", description: "Clarifying question for the user." },
    options: { type: "array", minItems: 2, maxItems: 4, description: "Two to four options, each with label and full valid spec.", items: { type: "object", required: ["label", "spec"], properties: { label: { type: "string" }, spec: { type: "object" } }, additionalProperties: false } },
    reason: { type: "string", description: "Reason when the question is unsupported." }
  },
  additionalProperties: false
};

type Validation = { ok: true; plan: PlannerPlanWithoutModel } | { ok: false; errors: string[] };
function validatePlan(value: unknown): Validation {
  if (!isRecord(value)) return { ok: false, errors: ["plan must be an object"] };
  if (value.intent === "spec") {
    const checked = validateSpec(value.spec);
    if (!checked.ok) return { ok: false, errors: [checked.error] };
    const assumption = typeof value.assumption === "string" ? value.assumption : checked.spec.assumption;
    return { ok: true, plan: { kind: "spec", spec: assumption && checked.spec.assumption === undefined ? { ...checked.spec, assumption } : checked.spec, ...(assumption ? { assumption } : {}) } };
  }
  if (value.intent === "clarify") {
    if (typeof value.question !== "string" || !Array.isArray(value.options) || value.options.length < 2 || value.options.length > 4) return { ok: false, errors: ["clarification needs a question and 2-4 options"] };
    const options: Array<{ label: string; spec: QuerySpec }> = [];
    for (const option of value.options) { if (!isRecord(option) || typeof option.label !== "string") return { ok: false, errors: ["clarification option label is invalid"] }; const checked = validateSpec(option.spec); if (!checked.ok) return { ok: false, errors: [`clarification option: ${checked.error}`] }; options.push({ label: option.label, spec: checked.spec }); }
    return { ok: true, plan: { kind: "clarify", question: value.question, options } };
  }
  if (value.intent === "unsupported") return typeof value.reason === "string" && value.reason.length > 0 ? { ok: true, plan: { kind: "unsupported", reason: value.reason } } : { ok: false, errors: ["unsupported plan needs a reason"] };
  return { ok: false, errors: ["intent must be spec, clarify, or unsupported"] };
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
