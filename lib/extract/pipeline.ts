import { getSchema, type SchemaId } from "@/lib/schemas";
import { mockExtract } from "./mock";
import {
  geminiExtract,
  formatZodErrors,
  getGeminiModelName,
  isGeminiAvailable,
} from "./gemini";
import { postProcess } from "./postprocess";
import type {
  ExtractMode,
  ExtractOptions,
  ExtractResult,
  RetryAttempt,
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

  return runGemini(schemaId, options.text, maxRetries, started);
}

function resolveMode(mode?: ExtractMode): "mock" | "gemini" {
  const envMode = (process.env.EXTRACT_MODE || "auto").toLowerCase() as ExtractMode;
  const effective = mode ?? envMode;
  if (effective === "mock") return "mock";
  if (effective === "gemini") return "gemini";
  return isGeminiAvailable() ? "gemini" : "mock";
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

async function runGemini(
  schemaId: SchemaId,
  text: string,
  maxRetries: number,
  started: number,
): Promise<ExtractResult> {
  const schema = getSchema(schemaId);
  const retries: RetryAttempt[] = [];
  let feedback: string | undefined;
  let lastRaw: unknown;
  let lastFixes = [] as ReturnType<typeof postProcess>["fixes"];
  let lastErrors: string[] = [];

  // attempt 0 = first call; then up to maxRetries retries
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const raw = await geminiExtract(schemaId, text, feedback);
      lastRaw = raw;
      const { data: processed, fixes } = postProcess(schemaId, raw);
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
          schemaId,
          mode: "gemini",
          model: getGeminiModelName(),
          data: parsed.data,
          validationErrors: [],
          retries,
          fieldFixes: fixes,
          rawModelOutput: raw,
          durationMs: Date.now() - started,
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
    schemaId,
    mode: "gemini",
    model: getGeminiModelName(),
    data: null,
    validationErrors: lastErrors,
    retries,
    fieldFixes: lastFixes,
    rawModelOutput: lastRaw,
    durationMs: Date.now() - started,
  };
}

export { resolveMode };
