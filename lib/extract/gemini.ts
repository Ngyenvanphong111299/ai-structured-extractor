import { GoogleGenerativeAI, SchemaType } from "@google/generative-ai";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { z } from "zod";
import type { SchemaId } from "@/lib/schemas";
import { getSchema } from "@/lib/schemas";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-2.0-flash";

export function getGeminiModelName(): string {
  return DEFAULT_MODEL;
}

export function isGeminiAvailable(): boolean {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

/**
 * Call Gemini with structured JSON output constrained by the Zod schema.
 * Throws on API / parse failures (caller handles retries).
 */
export async function geminiExtract(
  schemaId: SchemaId,
  text: string,
  feedback?: string,
): Promise<unknown> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not set");
  }

  const zodSchema = getSchema(schemaId);
  const jsonSchema = zodToJsonSchema(zodSchema, {
    $refStrategy: "none",
    target: "openApi3",
  });

  const genAI = new GoogleGenerativeAI(apiKey);
  const model = genAI.getGenerativeModel({
    model: DEFAULT_MODEL,
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      // Gemini accepts a subset of JSON Schema; we map best-effort.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      responseSchema: toGeminiSchema(jsonSchema) as any,
    },
  });

  const system = [
    "You extract structured e-commerce / back-office data from messy text.",
    "Return ONLY JSON matching the schema. Use ISO dates YYYY-MM-DD.",
    "Use ISO 4217 currency codes. Numbers must be numeric, not strings.",
    "All data is fictional; extract literally from the input.",
    feedback
      ? `Previous attempt failed validation. Fix these errors:\n${feedback}`
      : "",
  ]
    .filter(Boolean)
    .join("\n");

  const prompt = `${system}\n\nSchema: ${schemaId}\n\nInput:\n"""\n${text}\n"""`;

  const result = await model.generateContent(prompt);
  const raw = result.response.text();
  return JSON.parse(raw);
}

/**
 * Best-effort conversion of JSON Schema → Gemini responseSchema.
 * Falls back to a permissive object schema if conversion fails.
 */
function toGeminiSchema(jsonSchema: unknown): unknown {
  try {
    return convertNode(jsonSchema as Record<string, unknown>);
  } catch {
    return { type: SchemaType.OBJECT };
  }
}

function convertNode(node: Record<string, unknown>): unknown {
  if (!node || typeof node !== "object") return { type: SchemaType.STRING };

  if (Array.isArray(node.anyOf) || Array.isArray(node.oneOf)) {
    const variants = (node.anyOf || node.oneOf) as Record<string, unknown>[];
    // Prefer non-null variant
    const chosen =
      variants.find((v) => v.type && v.type !== "null") ?? variants[0];
    return convertNode(chosen);
  }

  const t = node.type;

  if (t === "object" || node.properties) {
    const properties: Record<string, unknown> = {};
    const props = (node.properties || {}) as Record<string, Record<string, unknown>>;
    for (const [key, value] of Object.entries(props)) {
      properties[key] = convertNode(value);
    }
    return {
      type: SchemaType.OBJECT,
      properties,
      required: (node.required as string[]) || [],
    };
  }

  if (t === "array") {
    return {
      type: SchemaType.ARRAY,
      items: convertNode((node.items as Record<string, unknown>) || {}),
    };
  }

  if (t === "number" || t === "integer") {
    return { type: SchemaType.NUMBER, description: node.description };
  }

  if (t === "boolean") {
    return { type: SchemaType.BOOLEAN, description: node.description };
  }

  return { type: SchemaType.STRING, description: node.description };
}

/** Format Zod issues for retry feedback. */
export function formatZodErrors(error: z.ZodError): string {
  return error.issues
    .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
    .join("\n");
}
