/**
 * Eval runner — mock / minimax / gemini / compare.
 *
 * Usage:
 *   npm run eval:offline
 *   npm run eval:minimax
 *   npx tsx evals/run.ts --mode minimax
 *   npx tsx evals/run.ts --mode compare   # mock + minimax, writes comparison
 *
 * MiniMax options (env):
 *   MINIMAX_API_KEY (required for minimax)
 *   MINIMAX_MODEL, MINIMAX_BASE_URL
 *   EVAL_CONCURRENCY (default 1)
 *   EVAL_RESUME=1 (default on for LLM modes) — skip cases already in checkpoint
 */
import fs from "fs";
import path from "path";
import { extractStructured } from "../lib/extract/pipeline";
import { isGeminiAvailable } from "../lib/extract/gemini";
import {
  isMinimaxAvailable,
  getMinimaxModelName,
  assertMinimaxConfigured,
} from "../lib/extract/minimax";
import type { SchemaId } from "../lib/schemas";
import type { ExtractMode, TokenUsage } from "../lib/extract/types";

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
  usage?: TokenUsage;
  error?: string;
}

type RunMode = "mock" | "minimax" | "gemini" | "compare" | "auto";

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const fixtures = loadFixtures();
  const resultsDir = path.join(process.cwd(), "evals", "results");
  fs.mkdirSync(resultsDir, { recursive: true });

  console.log(`Loaded ${fixtures.length} fixtures`);
  console.log(
    `Keys: MiniMax=${isMinimaxAvailable()} Gemini=${isGeminiAvailable()}`,
  );

  let runMode = args.mode;
  if (runMode === "auto") {
    runMode = isMinimaxAvailable()
      ? "minimax"
      : isGeminiAvailable()
        ? "gemini"
        : "mock";
  }

  if (runMode === "minimax" || runMode === "compare") {
    try {
      assertMinimaxConfigured();
    } catch (err) {
      console.error(err instanceof Error ? err.message : err);
      process.exit(2);
    }
  }

  if (runMode === "gemini" && !isGeminiAvailable()) {
    console.error(
      "GEMINI_API_KEY is not set. Add it to .env.local or use --mode mock|minimax.",
    );
    process.exit(2);
  }

  const concurrency = Math.max(
    1,
    Number(args.concurrency || process.env.EVAL_CONCURRENCY || 1),
  );

  if (runMode === "mock") {
    const mockReport = await runSuite(fixtures, "mock", {
      concurrency: 8,
      resume: false,
      checkpointPath: path.join(resultsDir, "checkpoint-mock.json"),
    });
    printReport("MOCK (deterministic baseline)", mockReport);
    const payload = buildPayload({
      mode: "mock",
      model: null,
      fixtures,
      mock: mockReport,
      llm: null,
      provider: null,
    });
    writeOutputs(resultsDir, "mock", payload);
    return;
  }

  if (runMode === "compare") {
    const mockReport = await runSuite(fixtures, "mock", {
      concurrency: 8,
      resume: false,
      checkpointPath: path.join(resultsDir, "checkpoint-mock.json"),
    });
    printReport("MOCK (deterministic baseline)", mockReport);

    const llmReport = await runSuite(fixtures, "minimax", {
      concurrency,
      resume: args.resume,
      checkpointPath: path.join(resultsDir, "checkpoint-minimax.json"),
    });
    printReport(`MINIMAX (${getMinimaxModelName()})`, llmReport);

    const payload = buildPayload({
      mode: "mock+minimax",
      model: getMinimaxModelName(),
      fixtures,
      mock: mockReport,
      llm: llmReport,
      provider: "minimax",
    });
    writeOutputs(resultsDir, "compare-minimax", payload);
    writeComparison(resultsDir, payload);
    return;
  }

  // single LLM mode (minimax or gemini)
  const providerMode = runMode as "minimax" | "gemini";
  const modelName =
    providerMode === "minimax"
      ? getMinimaxModelName()
      : process.env.GEMINI_MODEL || "gemini-2.0-flash";

  // Always include mock baseline for comparison table when running LLM eval
  const mockReport = await runSuite(fixtures, "mock", {
    concurrency: 8,
    resume: false,
    checkpointPath: path.join(resultsDir, "checkpoint-mock.json"),
  });
  printReport("MOCK (deterministic baseline)", mockReport);

  const llmReport = await runSuite(fixtures, providerMode, {
    concurrency,
    resume: args.resume,
    checkpointPath: path.join(
      resultsDir,
      `checkpoint-${providerMode}.json`,
    ),
  });
  printReport(`${providerMode.toUpperCase()} (${modelName})`, llmReport);

  const payload = buildPayload({
    mode: `mock+${providerMode}`,
    model: modelName,
    fixtures,
    mock: mockReport,
    llm: llmReport,
    provider: providerMode,
  });
  writeOutputs(resultsDir, providerMode, payload);
  writeComparison(resultsDir, payload);
}

function parseArgs(argv: string[]): {
  mode: RunMode;
  concurrency?: number;
  resume: boolean;
} {
  let mode: RunMode = "auto";
  let concurrency: number | undefined;
  // Resume on by default for LLM modes unless --no-resume
  let resume = process.env.EVAL_RESUME !== "0";

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = argv[i + 1];
    if (a === "--mode" && next) {
      if (!["mock", "minimax", "gemini", "compare", "auto"].includes(next)) {
        throw new Error(`Invalid --mode ${next}`);
      }
      mode = next as RunMode;
      i++;
    } else if (a === "--concurrency" && next) {
      concurrency = Number(next);
      i++;
    } else if (a === "--resume") {
      resume = true;
    } else if (a === "--no-resume") {
      resume = false;
    } else if (a === "--help" || a === "-h") {
      console.log(`Usage: npx tsx evals/run.ts [--mode mock|minimax|gemini|compare|auto]
  --concurrency N   parallel LLM calls (default 1)
  --resume          resume from checkpoint (default for LLM)
  --no-resume       ignore checkpoint and re-run all cases`);
      process.exit(0);
    }
  }
  return { mode, concurrency, resume };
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

async function runSuite(
  fixtures: Fixture[],
  mode: ExtractMode,
  opts: { concurrency: number; resume: boolean; checkpointPath: string },
) {
  const prior = opts.resume ? loadCheckpoint(opts.checkpointPath) : {};
  const cases: CaseResult[] = [];
  const pending = fixtures.filter((fx) => !prior[fx.id]);

  console.log(
    `\nRunning ${mode}: ${fixtures.length - pending.length} cached, ${pending.length} remaining (concurrency=${opts.concurrency})`,
  );

  // Keep prior results in order
  const byId: Record<string, CaseResult> = { ...prior };

  let cursor = 0;
  async function worker() {
    while (cursor < pending.length) {
      const idx = cursor++;
      const fx = pending[idx];
      process.stdout.write(`  [${idx + 1}/${pending.length}] ${fx.id}… `);
      try {
        const result = await extractStructured({
          schemaId: fx.schemaId,
          text: fx.input,
          mode,
        });
        const cmp = compareFields(
          fx.expected,
          (result.data ?? {}) as Record<string, unknown>,
        );
        const row: CaseResult = {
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
          usage: result.usage,
          error: result.ok
            ? undefined
            : result.validationErrors.join("; ") || undefined,
        };
        byId[fx.id] = row;
        console.log(
          `${row.exactMatch ? "exact" : row.ok ? "partial" : "fail"} ${row.durationMs}ms`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        byId[fx.id] = {
          id: fx.id,
          schemaId: fx.schemaId,
          difficulty: fx.difficulty,
          ok: false,
          exactMatch: false,
          fieldTotal: 0,
          fieldCorrect: 0,
          retries: 0,
          fixes: 0,
          missing: [],
          mismatched: [],
          durationMs: 0,
          error: message,
        };
        console.log(`ERROR ${message}`);
      }
      // Persist after each case for resume-safety
      saveCheckpoint(opts.checkpointPath, byId);
    }
  }

  const workers = Array.from(
    { length: Math.min(opts.concurrency, Math.max(1, pending.length)) },
    () => worker(),
  );
  await Promise.all(workers);

  for (const fx of fixtures) {
    if (byId[fx.id]) cases.push(byId[fx.id]);
  }
  return { cases };
}

function loadCheckpoint(file: string): Record<string, CaseResult> {
  if (!fs.existsSync(file)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(file, "utf8"));
    return (raw.cases || {}) as Record<string, CaseResult>;
  } catch {
    return {};
  }
}

function saveCheckpoint(
  file: string,
  cases: Record<string, CaseResult>,
): void {
  fs.writeFileSync(
    file,
    JSON.stringify(
      { updatedAt: new Date().toISOString(), cases },
      null,
      2,
    ) + "\n",
  );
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
      exactMatchRate: subset.length ? exact / subset.length : 0,
      fieldAccuracy: fieldTotal ? fieldCorrect / fieldTotal : 0,
      retryRate: subset.length ? retried / subset.length : 0,
      validationOkRate: subset.length ? ok / subset.length : 0,
    };
  }

  const fieldTotal = report.cases.reduce((a, c) => a + c.fieldTotal, 0);
  const fieldCorrect = report.cases.reduce((a, c) => a + c.fieldCorrect, 0);
  const exact = report.cases.filter((c) => c.exactMatch).length;
  const retried = report.cases.filter((c) => c.retries > 0).length;
  const ok = report.cases.filter((c) => c.ok).length;
  const latencies = report.cases.map((c) => c.durationMs).sort((a, b) => a - b);
  const usageTotals = report.cases.reduce(
    (acc, c) => ({
      promptTokens: acc.promptTokens + (c.usage?.promptTokens ?? 0),
      completionTokens:
        acc.completionTokens + (c.usage?.completionTokens ?? 0),
      totalTokens: acc.totalTokens + (c.usage?.totalTokens ?? 0),
    }),
    { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  );

  return {
    n: report.cases.length,
    exactMatchRate: report.cases.length ? exact / report.cases.length : 0,
    fieldAccuracy: fieldTotal ? fieldCorrect / fieldTotal : 0,
    retryRate: report.cases.length ? retried / report.cases.length : 0,
    validationOkRate: report.cases.length ? ok / report.cases.length : 0,
    latencyMs: {
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      mean: latencies.length
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : 0,
    },
    tokenUsage: usageTotals.totalTokens > 0 ? usageTotals : null,
    bySchema,
  };
}

function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

function buildPayload(args: {
  mode: string;
  model: string | null;
  fixtures: Fixture[];
  mock: { cases: CaseResult[] };
  llm: { cases: CaseResult[] } | null;
  provider: string | null;
}) {
  const failure = (args.llm ?? args.mock).cases.find((c) => !c.exactMatch);
  return {
    generatedAt: new Date().toISOString(),
    mode: args.mode,
    model: args.model,
    provider: args.provider,
    fixtureCount: args.fixtures.length,
    mock: summarize(args.mock),
    llm: args.llm ? summarize(args.llm) : null,
    sampleFailure: failure
      ? {
          id: failure.id,
          schemaId: failure.schemaId,
          missing: failure.missing,
          mismatched: failure.mismatched,
          error: failure.error,
        }
      : null,
  };
}

function writeOutputs(
  resultsDir: string,
  tag: string,
  payload: ReturnType<typeof buildPayload>,
) {
  const stamp = payload.generatedAt.slice(0, 10);
  const jsonName = `${stamp}-${tag}.json`;
  const mdName = `${stamp}-${tag}.md`;
  fs.writeFileSync(
    path.join(resultsDir, jsonName),
    JSON.stringify(payload, null, 2) + "\n",
  );
  fs.writeFileSync(path.join(resultsDir, "latest.json"), JSON.stringify(payload, null, 2) + "\n");
  const md = renderMarkdown(payload);
  fs.writeFileSync(path.join(resultsDir, mdName), md + "\n");
  fs.writeFileSync(path.join(resultsDir, "latest.md"), md + "\n");
  console.log(`\nWrote evals/results/${jsonName} and latest.md`);
}

function writeComparison(
  resultsDir: string,
  payload: ReturnType<typeof buildPayload>,
) {
  if (!payload.llm || !payload.mock) return;
  const lines = [
    `# Mock vs ${payload.provider ?? "LLM"} comparison`,
    "",
    `Measured: **${payload.generatedAt.slice(0, 10)}** · model: **${payload.model ?? "n/a"}** · fixtures: **${payload.fixtureCount}**`,
    "",
    "| Mode | Exact match | Field accuracy | Validation OK | Retry rate | Latency p50 | Latency p95 | Tokens (total) |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    `| Mock | ${pct(payload.mock.exactMatchRate)} | ${pct(payload.mock.fieldAccuracy)} | ${pct(payload.mock.validationOkRate)} | ${pct(payload.mock.retryRate)} | ${payload.mock.latencyMs.p50}ms | ${payload.mock.latencyMs.p95}ms | — |`,
    `| ${payload.provider ?? "LLM"} | ${pct(payload.llm.exactMatchRate)} | ${pct(payload.llm.fieldAccuracy)} | ${pct(payload.llm.validationOkRate)} | ${pct(payload.llm.retryRate)} | ${payload.llm.latencyMs.p50}ms | ${payload.llm.latencyMs.p95}ms | ${payload.llm.tokenUsage?.totalTokens ?? "n/a"} |`,
    "",
  ];
  const out = path.join(resultsDir, "comparison-mock-minimax.md");
  // Only overwrite comparison filename for minimax runs; still write generic latest-comparison
  fs.writeFileSync(out, lines.join("\n"));
  fs.writeFileSync(
    path.join(resultsDir, "latest-comparison.md"),
    lines.join("\n"),
  );
  console.log(`Wrote ${out}`);
}

function printReport(title: string, report: { cases: CaseResult[] }) {
  const s = summarize(report);
  console.log(`\n=== ${title} ===`);
  console.log(
    `n=${s.n}  exact=${pct(s.exactMatchRate)}  fields=${pct(s.fieldAccuracy)}  retries=${pct(s.retryRate)}  valid=${pct(s.validationOkRate)}`,
  );
  console.log(
    `latency p50=${s.latencyMs.p50}ms  p95=${s.latencyMs.p95}ms  mean=${s.latencyMs.mean}ms`,
  );
  if (s.tokenUsage) {
    console.log(
      `tokens prompt=${s.tokenUsage.promptTokens} completion=${s.tokenUsage.completionTokens} total=${s.tokenUsage.totalTokens}`,
    );
  }
  for (const [schema, row] of Object.entries(s.bySchema)) {
    console.log(
      `  ${schema.padEnd(14)} n=${row.n}  exact=${pct(row.exactMatchRate)}  fields=${pct(row.fieldAccuracy)}  retries=${pct(row.retryRate)}`,
    );
  }
}

function pct(n: number): string {
  return `${(n * 100).toFixed(1)}%`;
}

function renderMarkdown(payload: ReturnType<typeof buildPayload>): string {
  const lines: string[] = [];
  lines.push(`<!-- auto-generated by evals/run.ts — do not invent numbers -->`);
  lines.push(
    `Measured: **${payload.generatedAt.slice(0, 10)}** · fixtures: **${payload.fixtureCount}** · mode: **${payload.mode}**${payload.model ? ` · model: **${payload.model}**` : ""}`,
  );
  lines.push("");
  lines.push(
    "| Mode | Exact match | Field accuracy | Retry rate | Validation OK | Latency p50 | Latency p95 |",
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  lines.push(
    `| Mock baseline | ${pct(payload.mock.exactMatchRate)} | ${pct(payload.mock.fieldAccuracy)} | ${pct(payload.mock.retryRate)} | ${pct(payload.mock.validationOkRate)} | ${payload.mock.latencyMs.p50}ms | ${payload.mock.latencyMs.p95}ms |`,
  );
  if (payload.llm) {
    lines.push(
      `| ${payload.provider ?? "LLM"} | ${pct(payload.llm.exactMatchRate)} | ${pct(payload.llm.fieldAccuracy)} | ${pct(payload.llm.retryRate)} | ${pct(payload.llm.validationOkRate)} | ${payload.llm.latencyMs.p50}ms | ${payload.llm.latencyMs.p95}ms |`,
    );
    if (payload.llm.tokenUsage) {
      lines.push("");
      lines.push(
        `Token usage (${payload.provider}): prompt=${payload.llm.tokenUsage.promptTokens}, completion=${payload.llm.tokenUsage.completionTokens}, total=${payload.llm.tokenUsage.totalTokens}`,
      );
    }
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
  if (payload.llm) {
    lines.push("");
    lines.push(`### Field accuracy by schema (${payload.provider})`);
    lines.push("");
    lines.push("| Schema | n | Exact match | Field accuracy |");
    lines.push("| --- | ---: | ---: | ---: |");
    for (const [schema, row] of Object.entries(payload.llm.bySchema)) {
      lines.push(
        `| ${schema} | ${row.n} | ${pct(row.exactMatchRate)} | ${pct(row.fieldAccuracy)} |`,
      );
    }
  }
  if (payload.sampleFailure) {
    lines.push("");
    lines.push("### Sample failure");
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
