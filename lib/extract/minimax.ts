import { zodToJsonSchema } from "zod-to-json-schema";
import type { SchemaId } from "@/lib/schemas";
import { getSchema } from "@/lib/schemas";

/** Official OpenAI-compatible base URL (platform.minimax.io docs). */
export const DEFAULT_MINIMAX_BASE_URL = "https://api.minimax.io/v1";

/** Default model id from MiniMax text-generation docs. */
export const DEFAULT_MINIMAX_MODEL = "MiniMax-M3.1-Flash";

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface MiniMaxExtractResult {
  data: unknown;
  usage?: TokenUsage;
  model: string;
  rawContent: string;
}

export function getMinimaxModelName(): string {
  return process.env.MINIMAX_MODEL?.trim() || DEFAULT_MINIMAX_MODEL;
}

export function getMinimaxBaseUrl(): string {
  const raw = process.env.MINIMAX_BASE_URL?.trim() || DEFAULT_MINIMAX_BASE_URL;
  return raw.replace(/\/$/, "");
}

export function isMinimaxAvailable(): boolean {
  return Boolean(process.env.MINIMAX_API_KEY?.trim());
}

export function assertMinimaxConfigured(): void {
  if (!isMinimaxAvailable()) {
    throw new Error(
      "MINIMAX_API_KEY is not set. Add it to .env.local (see .env.example) or use --mode mock.",
    );
  }
}

/**
 * Call MiniMax via OpenAI-compatible Chat Completions.
 *
 * Notes from official docs (platform.minimax.io):
 * - Base URL: https://api.minimax.io/v1
 * - Endpoint: POST /chat/completions
 * - Models: MiniMax-M3.1-Flash, MiniMax-M3
 * - Native json_schema response_format is documented only for MiniMax-Text-01;
 *   newer M-series models may ignore response_format. We therefore prompt for
 *   JSON and parse/repair the assistant content, then validate with Zod + retry.
 * - Tool calling is supported on M-series but we use prompt JSON for portability.
 */
export async function minimaxExtract(
  schemaId: SchemaId,
  text: string,
  feedback?: string,
): Promise<MiniMaxExtractResult> {
  assertMinimaxConfigured();

  const apiKey = process.env.MINIMAX_API_KEY!.trim();
  const model = getMinimaxModelName();
  const baseUrl = getMinimaxBaseUrl();
  const timeoutMs = Number(process.env.MINIMAX_TIMEOUT_MS || 60_000);
  const maxAttempts = Number(process.env.MINIMAX_HTTP_RETRIES || 3);

  const zodSchema = getSchema(schemaId);
  const jsonSchema = zodToJsonSchema(zodSchema, {
    $refStrategy: "none",
    target: "openApi3",
  });

  const system = [
    "You extract structured e-commerce / back-office data from messy text.",
    "Return ONLY a single JSON object matching the provided JSON Schema.",
    "No markdown fences, no commentary, no trailing text.",
    "Use ISO dates YYYY-MM-DD. Use ISO 4217 currency codes.",
    "Numbers must be numeric JSON values, not strings.",
    "All data is fictional; extract literally from the input.",
  ].join(" ");

  const userParts = [
    `Schema id: ${schemaId}`,
    `JSON Schema:\n${JSON.stringify(jsonSchema)}`,
    feedback
      ? `Previous attempt failed Zod validation. Fix these errors and return corrected JSON only:\n${feedback}`
      : "",
    `Input:\n"""\n${text}\n"""`,
  ].filter(Boolean);

  const body = {
    model,
    temperature: 0.1,
    // Low thinking depth for extraction latency / cost (M3.1-Flash)
    reasoning_effort: process.env.MINIMAX_REASONING_EFFORT || "low",
    max_tokens: Number(process.env.MINIMAX_MAX_TOKENS || 4096),
    messages: [
      { role: "system", content: system },
      { role: "user", content: userParts.join("\n\n") },
    ],
    // Best-effort; ignored by some MiniMax models — still harmless to send.
    response_format: { type: "json_object" },
  };

  const url = `${baseUrl}/chat/completions`;
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const rawText = await res.text();
      if (!res.ok) {
        const retryable = res.status === 429 || res.status >= 500;
        const err = new Error(
          `MiniMax HTTP ${res.status}: ${rawText.slice(0, 500)}`,
        );
        if (!retryable || attempt === maxAttempts) throw err;
        lastError = err;
        await sleep(backoffMs(attempt));
        continue;
      }

      let parsed: {
        choices?: Array<{ message?: { content?: string | null } }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          total_tokens?: number;
        };
        model?: string;
      };
      try {
        parsed = JSON.parse(rawText);
      } catch {
        throw new Error(`MiniMax returned non-JSON envelope: ${rawText.slice(0, 200)}`);
      }

      const content = parsed.choices?.[0]?.message?.content;
      if (!content || !String(content).trim()) {
        throw new Error("MiniMax returned empty message content");
      }

      const data = parseJsonContent(String(content));
      const usage: TokenUsage | undefined = parsed.usage
        ? {
            promptTokens: parsed.usage.prompt_tokens,
            completionTokens: parsed.usage.completion_tokens,
            totalTokens: parsed.usage.total_tokens,
          }
        : undefined;

      return {
        data,
        usage,
        model: parsed.model || model,
        rawContent: String(content),
      };
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" || /aborted/i.test(err.message));
      const message = isAbort
        ? `MiniMax request timed out after ${timeoutMs}ms`
        : err instanceof Error
          ? err.message
          : String(err);
      lastError = new Error(message);
      if (attempt === maxAttempts) throw lastError;
      await sleep(backoffMs(attempt));
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastError ?? new Error("MiniMax request failed");
}

function backoffMs(attempt: number): number {
  const base = Number(process.env.MINIMAX_BACKOFF_MS || 800);
  const jitter = Math.floor(Math.random() * 200);
  return base * 2 ** (attempt - 1) + jitter;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Extract a JSON object from model text (strips fences / leading prose). */
export function parseJsonContent(content: string): unknown {
  let s = content.trim();
  // Strip ```json ... ``` fences
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();

  // Take outermost object/array if there is leading noise
  const firstObj = s.indexOf("{");
  const firstArr = s.indexOf("[");
  let start = -1;
  if (firstObj >= 0 && (firstArr < 0 || firstObj < firstArr)) start = firstObj;
  else if (firstArr >= 0) start = firstArr;
  if (start > 0) s = s.slice(start);

  try {
    return JSON.parse(s);
  } catch {
    // Light repair: trailing commas
    const repaired = s.replace(/,\s*([}\]])/g, "$1");
    return JSON.parse(repaired);
  }
}
