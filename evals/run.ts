/**
 * Offline / optional-LLM eval runner.
 *
 * Reports:
 * - field-level accuracy per schema
 * - exact-match rate
 * - retry rate
 * - baseline (mock) vs LLM when GEMINI_API_KEY is available
 *
 * Usage:
 *   EXTRACT_MODE=mock npx tsx evals/run.ts
 *   npx tsx evals/run.ts   # auto: gemini if key present
 */
import fs from "fs";
import path from "path";
import { extractStructured } from "../lib/extract/pipeline";
import { isGeminiAvailable } from "../lib/extract/gemini";
import type { SchemaId } from "../lib/schemas";
import type { ExtractMode } from "../lib/extract/types";

interface Fixture {
  id: string;
  schemaId: SchemaId;
  difficulty: string;
  input: string;
  expected: Record<string, unknown>;
  notes?: string;
}

interface CaseResult {
  id: string;
  schemaId: SchemaId;
  difficulty: string;
  ok: boolean;
  exactMatch: boolean;
  fieldTotal: number;
  fieldCorrect: number;
  retries: number;
  fixes: number;
  missing: string[];
  mismatched: string[];
  durationMs: number;
}

async function main() {
  const fixtures = loadFixtures();
  const wantLlm =
    process.env.RUN_LLM === "1" ||
    (process.env.EXTRACT_MODE !== "mock" && isGeminiAvailable());

  console.log(`Loaded ${fixtures.length} fixtures`);
  console.log(`Gemini key available: ${isGeminiAvailable()}`);

  const mockReport = await runSuite(fixtures, "mock");
  printReport("MOCK (deterministic baseline)", mockReport);

  let llmReport: Awaited<ReturnType<typeof runSuite>> | null = null;
  if (wantLlm && isGeminiAvailable()) {
    llmReport = await runSuite(fixtures, "gemini");
    printReport(`LLM (${process.env.GEMINI_MODEL || "gemini-2.0-flash"})`, llmReport);
  } else {
    console.log(
      "\nSkipping LLM suite (set GEMINI_API_KEY and optionally RUN_LLM=1).",
    );
  }

  // Pick one failure case from mock for README storytelling
  const failure = mockReport.cases.find((c) => !c.exactMatch);
  const resultsDir = path.join(process.cwd(), "evals", "results");
  fs.mkdirSync(resultsDir, { recursive: true });

  const payload = {
    generatedAt: new Date().toISOString(),
    mode: llmReport ? "mock+gemini" : "mock",
    model: llmReport ? process.env.GEMINI_MODEL || "gemini-2.0-flash" : null,
    fixtureCount: fixtures.length,
    mock: summarize(mockReport),
    llm: llmReport ? summarize(llmReport) : null,
    sampleFailure: failure
      ? {
          id: failure.id,
          schemaId: failure.schemaId,
          missing: failure.missing,
          mismatched: failure.mismatched,
          note: "See fixture input vs expected; mock baseline may miss messy formats. Post-processing and LLM retry improve these.",
        }
      : null,
  };

  const outPath = path.join(resultsDir, "latest.json");
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + "\n");
  // Also write a markdown snippet for README copy-paste
  fs.writeFileSync(
    path.join(resultsDir, "latest.md"),
    renderMarkdown(payload) + "\n",
  );

  console.log(`\nWrote ${outPath}`);
  // CI: offline evals must complete; do not fail the process on imperfect accuracy
}

function loadFixtures(): Fixture[] {
  const root = path.join(process.cwd(), "evals", "fixtures");
  const schemas = ["order-email", "invoice", "product-row"];
  const all: Fixture[] = [];
  for (const s of schemas) {
    const dir = path.join(root, s);
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".json"))) {
      all.push(JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")));
    }
  }
  return all.sort((a, b) => a.id.localeCompare(b.id));
}

async function runSuite(fixtures: Fixture[], mode: ExtractMode) {
  const cases: CaseResult[] = [];
  for (const fx of fixtures) {
    const result = await extractStructured({
      schemaId: fx.schemaId,
      text: fx.input,
      mode,
    });
    const cmp = compareFields(fx.expected, (result.data ?? {}) as Record<string, unknown>);
    cases.push({
      id: fx.id,
      schemaId: fx.schemaId,
      difficulty: fx.difficulty,
      ok: result.ok,
      exactMatch: cmp.exactMatch,
      fieldTotal: cmp.total,
      fieldCorrect: cmp.correct,
      retries: result.retries.length,
      fixes: result.fieldFixes.length,
      missing: cmp.missing,
      mismatched: cmp.mismatched,
      durationMs: result.durationMs,
    });
  }
  return { cases };
}

function compareFields(
  expected: Record<string, unknown>,
  actual: Record<string, unknown>,
  prefix = "",
): {
  total: number;
  correct: number;
  exactMatch: boolean;
  missing: string[];
  mismatched: string[];
} {
  let total = 0;
  let correct = 0;
  const missing: string[] = [];
  const mismatched: string[] = [];

  for (const [key, expVal] of Object.entries(expected)) {
    const pathKey = prefix ? `${prefix}.${key}` : key;

    if (Array.isArray(expVal)) {
      const actArr = actual[key];
      if (!Array.isArray(actArr)) {
        total += expVal.length || 1;
        missing.push(pathKey);
        continue;
      }
      // Compare array items field-wise up to expected length
      for (let i = 0; i < expVal.length; i++) {
        const expItem = expVal[i];
        const actItem = actArr[i];
        if (expItem && typeof expItem === "object" && !Array.isArray(expItem)) {
          const nested = compareFields(
            expItem as Record<string, unknown>,
            (actItem as Record<string, unknown>) || {},
            `${pathKey}.${i}`,
          );
          total += nested.total;
          correct += nested.correct;
          missing.push(...nested.missing);
          mismatched.push(...nested.mismatched);
        } else {
          total += 1;
          if (valuesEqual(expItem, actItem)) correct += 1;
          else if (actItem === undefined) missing.push(`${pathKey}.${i}`);
          else mismatched.push(`${pathKey}.${i}`);
        }
      }
      continue;
    }

    if (expVal && typeof expVal === "object") {
      const nested = compareFields(
        expVal as Record<string, unknown>,
        (actual[key] as Record<string, unknown>) || {},
        pathKey,
      );
      total += nested.total;
      correct += nested.correct;
      missing.push(...nested.missing);
      mismatched.push(...nested.mismatched);
      continue;
    }

    total += 1;
    if (!(key in actual) || actual[key] === undefined || actual[key] === null) {
      missing.push(pathKey);
    } else if (valuesEqual(expVal, actual[key])) {
      correct += 1;
    } else {
      mismatched.push(pathKey);
    }
  }

  return {
    total,
    correct,
    exactMatch: missing.length === 0 && mismatched.length === 0 && total > 0,
    missing,
    mismatched,
  };
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") {
    return Math.abs(a - b) < 0.02;
  }
  if (typeof a === "string" && typeof b === "string") {
    return a.trim().toLowerCase() === b.trim().toLowerCase();
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    return a.every((v, i) => valuesEqual(v, b[i]));
  }
  return a === b;
}

function summarize(report: { cases: CaseResult[] }) {
  const bySchema: Record<
    string,
    {
      n: number;
      exactMatchRate: number;
      fieldAccuracy: number;
      retryRate: number;
      validationOkRate: number;
    }
  > = {};

  const schemas = [...new Set(report.cases.map((c) => c.schemaId))];
  for (const s of schemas) {
    const subset = report.cases.filter((c) => c.schemaId === s);
    const fieldTotal = subset.reduce((a, c) => a + c.fieldTotal, 0);
    const fieldCorrect = subset.reduce((a, c) => a + c.fieldCorrect, 0);
    const exact = subset.filter((c) => c.exactMatch).length;
    const retried = subset.filter((c) => c.retries > 0).length;
    const ok = subset.filter((c) => c.ok).length;
    bySchema[s] = {
      n: subset.length,
      exactMatchRate: exact / subset.length,
      fieldAccuracy: fieldTotal ? fieldCorrect / fieldTotal : 0,
      retryRate: retried / subset.length,
      validationOkRate: ok / subset.length,
    };
  }

  const fieldTotal = report.cases.reduce((a, c) => a + c.fieldTotal, 0);
  const fieldCorrect = report.cases.reduce((a, c) => a + c.fieldCorrect, 0);
  const exact = report.cases.filter((c) => c.exactMatch).length;
  const retried = report.cases.filter((c) => c.retries > 0).length;
  const ok = report.cases.filter((c) => c.ok).length;

  return {
    n: report.cases.length,
    exactMatchRate: exact / report.cases.length,
    fieldAccuracy: fieldTotal ? fieldCorrect / fieldTotal : 0,
    retryRate: retried / report.cases.length,
    validationOkRate: ok / report.cases.length,
    bySchema,
  };
}

function printReport(title: string, report: { cases: CaseResult[] }) {
  const s = summarize(report);
  console.log(`\n=== ${title} ===`);
  console.log(
    `n=${s.n}  exact=${pct(s.exactMatchRate)}  fields=${pct(s.fieldAccuracy)}  retries=${pct(s.retryRate)}  valid=${pct(s.validationOkRate)}`,
  );
  for (const [schema, row] of Object.entries(s.bySchema)) {
    console.log(
      `  ${schema.padEnd(14)} n=${row.n}  exact=${pct(row.exactMatchRate)}  fields=${pct(row.fieldAccuracy)}  retries=${pct(row.retryRate)}`,
    );
  }
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function renderMarkdown(payload: {
  generatedAt: string;
  mode: string;
  model: string | null;
  fixtureCount: number;
  mock: ReturnType<typeof summarize>;
  llm: ReturnType<typeof summarize> | null;
  sampleFailure: { id: string; schemaId: string; missing: string[]; mismatched: string[]; note: string } | null;
}): string {
  const lines: string[] = [];
  lines.push(`<!-- auto-generated by evals/run.ts — do not invent numbers -->`);
  lines.push(`Measured: **${payload.generatedAt.slice(0, 10)}** · fixtures: **${payload.fixtureCount}** · mode: **${payload.mode}**${payload.model ? ` · model: **${payload.model}**` : ""}`);
  lines.push("");
  lines.push("| Mode | Exact match | Field accuracy | Retry rate | Validation OK |");
  lines.push("| --- | ---: | ---: | ---: | ---: |");
  lines.push(
    `| Mock baseline | ${pct(payload.mock.exactMatchRate)} | ${pct(payload.mock.fieldAccuracy)} | ${pct(payload.mock.retryRate)} | ${pct(payload.mock.validationOkRate)} |`,
  );
  if (payload.llm) {
    lines.push(
      `| LLM | ${pct(payload.llm.exactMatchRate)} | ${pct(payload.llm.fieldAccuracy)} | ${pct(payload.llm.retryRate)} | ${pct(payload.llm.validationOkRate)} |`,
    );
  }
  lines.push("");
  lines.push("### Field accuracy by schema (mock)");
  lines.push("");
  lines.push("| Schema | n | Exact match | Field accuracy |");
  lines.push("| --- | ---: | ---: | ---: |");
  for (const [schema, row] of Object.entries(payload.mock.bySchema)) {
    lines.push(
      `| ${schema} | ${row.n} | ${pct(row.exactMatchRate)} | ${pct(row.fieldAccuracy)} |`,
    );
  }
  if (payload.sampleFailure) {
    lines.push("");
    lines.push("### Sample failure (mock)");
    lines.push("");
    lines.push(
      `Case \`${payload.sampleFailure.id}\` (${payload.sampleFailure.schemaId}): mismatched=${JSON.stringify(payload.sampleFailure.mismatched)}; missing=${JSON.stringify(payload.sampleFailure.missing)}.`,
    );
  }
  return lines.join("\n");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
