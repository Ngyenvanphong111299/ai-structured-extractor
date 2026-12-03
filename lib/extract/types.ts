import type { SchemaId, ExtractedData } from "@/lib/schemas";

export type ExtractMode = "mock" | "gemini" | "minimax" | "auto";
export type ResolvedMode = "mock" | "gemini" | "minimax";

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

export interface TokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export interface ExtractResult {
  ok: boolean;
  schemaId: SchemaId;
  mode: ResolvedMode;
  model?: string;
  data: ExtractedData | null;
  validationErrors: string[];
  retries: RetryAttempt[];
  fieldFixes: FieldFix[];
  rawModelOutput?: unknown;
  durationMs: number;
  usage?: TokenUsage;
}

export interface ExtractOptions {
  schemaId: SchemaId;
  text: string;
  mode?: ExtractMode;
  maxRetries?: number;
  model?: string;
}
