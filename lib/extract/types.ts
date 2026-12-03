import type { SchemaId, ExtractedData } from "@/lib/schemas";

export type ExtractMode = "mock" | "gemini" | "auto";

export interface FieldFix {
  path: string;
  before: unknown;
  after: unknown;
  reason: string;
}

export interface RetryAttempt {
  attempt: number;
  errors: string[];
  fixed: boolean;
}

export interface ExtractResult {
  ok: boolean;
  schemaId: SchemaId;
  mode: "mock" | "gemini";
  model?: string;
  data: ExtractedData | null;
  validationErrors: string[];
  retries: RetryAttempt[];
  fieldFixes: FieldFix[];
  rawModelOutput?: unknown;
  durationMs: number;
}

export interface ExtractOptions {
  schemaId: SchemaId;
  text: string;
  mode?: ExtractMode;
  maxRetries?: number;
  model?: string;
}
