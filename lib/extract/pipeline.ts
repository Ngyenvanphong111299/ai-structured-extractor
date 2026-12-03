import { getSchema, type SchemaId } from "@/lib/schemas";
import { mockExtract } from "./mock";
import {
  geminiExtract,
  formatZodErrors,
  getGeminiModelName,
  isGeminiAvailable,
} from "./gemini";
import {
  minimaxExtract,
  getMinimaxModelName,
  isMinimaxAvailable,
  assertMinimaxConfigured,
} from "./minimax";
import { postProcess } from "./postprocess";
import type {
  ExtractMode,
  ExtractOptions,
  ExtractResult,
  ResolvedMode,
  RetryAttempt,
  TokenUsage,
} from "./types";

export async function extractStructured(
  options: ExtractOptions,
): Promise<ExtractResult> {
  const started = Date.now();
  const schemaId = options.schemaId;
  const maxRetries = options.maxRetries ?? Number(process.env.MAX_RETRIES || 2);
  const resolvedMode = resolveMode(options.mode);

  if (resolvedMode === "mock") {
    return runMock(schemaId, options.text, started);
  }

  if (resolvedMode === "minimax") {
    assertMinimaxConfigured();
    return runLlm({
      schemaId,
      text: options.text,
      maxRetries,
      started,
      mode: "minimax",
      modelName: getMinimaxModelName(),
      call: async (feedback) => {
        const r = await minimaxExtract(schemaId, options.text, feedback);
        return { data: r.data, usage: r.usage, model: r.model };
      },
    });
  }

  return runLlm({
    schemaId,
    text: options.text,
    maxRetries,
    started,
    mode: "gemini",
    modelName: getGeminiModelName(),
    call: async (feedback) => {
      const data = await geminiExtract(schemaId, options.text, feedback);
      return { data, model: getGeminiModelName() };
    },
  });
}

/**
 * Mode resolution:
 * - explicit mock|gemini|minimax wins
 * - auto / unset: MiniMax if key set, else Gemini if key set, else mock
 */
export function resolveMode(mode?: ExtractMode): ResolvedMode {
  const envMode = (process.env.EXTRACT_MODE || "auto").toLowerCase() as ExtractMode;
  const effective = mode ?? envMode;

  if (effective === "mock") return "mock";
  if (effective === "gemini") return "gemini";
  if (effective === "minimax") return "minimax";

  // auto
  if (isMinimaxAvailable()) return "minimax";
  if (isGeminiAvailable()) return "gemini";
  return "mock";
}

function runMock(
  schemaId: SchemaId,
  text: string,
  started: number,
): ExtractResult {
  const raw = mockExtract(schemaId, text);
  const { data: processed, fixes } = postProcess(schemaId, raw);
  const schema = getSchema(schemaId);
  const parsed = schema.safeParse(processed);

  if (parsed.success) {
    return {
      ok: true,
      schemaId,
      mode: "mock",
      data: parsed.data,
      validationErrors: [],
      retries: [],
      fieldFixes: fixes,
      rawModelOutput: raw,
      durationMs: Date.now() - started,
    };
  }

  return {
    ok: false,
    schemaId,
    mode: "mock",
    data: null,
    validationErrors: parsed.error.issues.map(
      (i) => `${i.path.join(".") || "(root)"}: ${i.message}`,
    ),
    retries: [],
    fieldFixes: fixes,
    rawModelOutput: raw,
    durationMs: Date.now() - started,
  };
}

async function runLlm(args: {
  schemaId: SchemaId;
  text: string;
  maxRetries: number;
  started: number;
  mode: "gemini" | "minimax";
  modelName: string;
  call: (feedback?: string) => Promise<{
    data: unknown;
    usage?: TokenUsage;
    model?: string;
  }>;
}): Promise<ExtractResult> {
  const schema = getSchema(args.schemaId);
  const retries: RetryAttempt[] = [];
  let feedback: string | undefined;
  let lastRaw: unknown;
  let lastFixes = [] as ReturnType<typeof postProcess>["fixes"];
  let lastErrors: string[] = [];
  let usageSum: TokenUsage = {};
  let modelUsed = args.modelName;

  for (let attempt = 0; attempt <= args.maxRetries; attempt++) {
    try {
      const result = await args.call(feedback);
      lastRaw = result.data;
      if (result.model) modelUsed = result.model;
      if (result.usage) usageSum = addUsage(usageSum, result.usage);

      const { data: processed, fixes } = postProcess(args.schemaId, result.data);
      lastFixes = fixes;
      const parsed = schema.safeParse(processed);

      if (parsed.success) {
        if (attempt > 0) {
          retries.push({
            attempt,
            errors: lastErrors,
            fixed: true,
          });
        }
        return {
          ok: true,
          schemaId: args.schemaId,
          mode: args.mode,
          model: modelUsed,
          data: parsed.data,
          validationErrors: [],
          retries,
          fieldFixes: fixes,
          rawModelOutput: result.data,
          durationMs: Date.now() - args.started,
          usage: hasUsage(usageSum) ? usageSum : undefined,
        };
      }

      lastErrors = parsed.error.issues.map(
        (i) => `${i.path.join(".") || "(root)"}: ${i.message}`,
      );
      feedback = formatZodErrors(parsed.error);
      retries.push({
        attempt,
        errors: lastErrors,
        fixed: false,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      lastErrors = [message];
      feedback = message;
      retries.push({
        attempt,
        errors: lastErrors,
        fixed: false,
      });
    }
  }

  return {
    ok: false,
    schemaId: args.schemaId,
    mode: args.mode,
    model: modelUsed,
    data: null,
    validationErrors: lastErrors,
    retries,
    fieldFixes: lastFixes,
    rawModelOutput: lastRaw,
    durationMs: Date.now() - args.started,
    usage: hasUsage(usageSum) ? usageSum : undefined,
  };
}

function addUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  const promptTokens = (a.promptTokens ?? 0) + (b.promptTokens ?? 0);
  const completionTokens =
    (a.completionTokens ?? 0) + (b.completionTokens ?? 0);
  const totalTokens = (a.totalTokens ?? 0) + (b.totalTokens ?? 0);
  return {
    promptTokens: promptTokens > 0 ? promptTokens : undefined,
    completionTokens: completionTokens > 0 ? completionTokens : undefined,
    totalTokens: totalTokens > 0 ? totalTokens : undefined,
  };
}

function hasUsage(u: TokenUsage): boolean {
  return (
    u.promptTokens != null ||
    u.completionTokens != null ||
    u.totalTokens != null
  );
}
