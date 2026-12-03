# Structured Extractor

**Turn messy order emails, invoices, and product CSVs into schema-validated JSON for e-commerce back-office workflows.**

![Structured Extractor UI](docs/screenshot-ui.png)

Built by **Phong Nguyen** (Next.js · e-commerce automation · AI integration) as a portfolio demo for automation and data-extraction work.

---

## Problem

Ops and e-commerce teams still receive purchase orders as free-form email, supplier invoices as PDFs/text, and catalog dumps as inconsistent CSVs. Manual copy-paste into Shopify/ERP fields is slow and error-prone. An LLM alone is not enough: dates, currencies, and totals drift unless you combine structured generation with validation, retries, and deterministic cleanup.

## What this project does

1. Accepts pasted text or uploaded `.txt` / `.csv` / `.pdf`
2. Extracts against a strict **Zod** schema (`order-email` | `invoice` | `product-row`)
3. Uses **MiniMax** (OpenAI-compatible Chat Completions) when `MINIMAX_API_KEY` is set — primary LLM
4. Optional **Google Gemini** path remains available via `GEMINI_API_KEY`
5. On schema failure, **retries** with validation errors fed back (bounded)
6. Always runs **deterministic post-processing** (ISO dates, ISO currency, money parsing, line-amount recompute, totals check)
7. Exposes a **Next.js App Router UI** and a **batch CLI**
8. Ships a **60-case labeled eval set** with field-level accuracy, latency, and token reporting
9. Runs fully offline via a **regex/rule mock baseline** (no secrets required)

## Architecture

```mermaid
flowchart TD
  A[Text / CSV / PDF input] --> B{Mode}
  B -->|mock / no key| C[Regex baseline extractor]
  B -->|minimax + API key| D[MiniMax OpenAI-compatible JSON]
  B -->|gemini + API key| E[Gemini structured JSON]
  D --> F{Zod validate}
  E --> F
  F -->|fail and retries left| G[Feed validation errors back]
  G --> D
  G --> E
  F -->|pass or exhausted| H[Deterministic post-process]
  C --> H
  H --> I{Zod validate}
  I --> J[JSON + errors + field fixes + retry log]
```

## MiniMax setup

Official docs: [MiniMax text generation](https://platform.minimax.io/docs/guides/text-generation) · OpenAI-compatible base URL `https://api.minimax.io/v1` · endpoint `POST /v1/chat/completions`.

Default model: `MiniMax-M3.1-Flash` (override with `MINIMAX_MODEL`). Native `json_schema` response_format is documented only for older `MiniMax-Text-01`; M-series models may ignore `response_format`, so this project prompts for JSON, parses/repairs the assistant content, then enforces structure with **Zod + validation-error retry**.

```bash
cp .env.example .env.local
# set MINIMAX_API_KEY=...
# optional: MINIMAX_MODEL=MiniMax-M3.1-Flash
# optional: MINIMAX_BASE_URL=https://api.minimax.io/v1
```

Mode selection (`EXTRACT_MODE` or UI/CLI `--mode`):

| Value | Behavior |
| --- | --- |
| `auto` (default) | MiniMax if key set → else Gemini if key set → else mock |
| `minimax` | Require `MINIMAX_API_KEY` (clear error if missing) |
| `gemini` | Require `GEMINI_API_KEY` |
| `mock` | Deterministic offline baseline |

Robustness knobs: `MINIMAX_TIMEOUT_MS`, `MINIMAX_HTTP_RETRIES`, `MINIMAX_BACKOFF_MS`, `EVAL_CONCURRENCY` (default 1), resume-safe eval checkpoints under `evals/results/checkpoint-*.json`.

## How to run

### Prerequisites

- Node.js 22+
- Optional: MiniMax API key (primary) and/or Gemini API key

```bash
cp .env.example .env.local
npm install
```

### Web UI

```bash
npm run dev
# open http://localhost:3000
```

Paste an example, pick a schema, choose **Mock**, **MiniMax**, **Gemini**, or **Auto**, click **Extract JSON**.

### CLI (batch folder)

```bash
npx tsx cli/extract.ts --input ./samples --schema order-email --mode mock --out ./output
npx tsx cli/extract.ts --input ./samples --schema order-email --mode minimax --out ./output
```

### Tests & evals

```bash
npm test
npm run typecheck
npm run lint
npm run eval:offline          # mock only — CI uses this
```

**Run the MiniMax eval on a machine that has the key:**

```bash
# exact command
MINIMAX_API_KEY=your_key npm run eval:minimax
# equivalent:
# MINIMAX_API_KEY=your_key npx tsx evals/run.ts --mode minimax
```

Optional flags: `--concurrency 1` (default), `--resume` / `--no-resume`.  
Also available: `npm run eval:compare` (mock + MiniMax comparison table).

Outputs land in `evals/results/` (`YYYY-MM-DD-minimax.json`, `latest.md`, `comparison-mock-minimax.md`) with exact match, field accuracy, validation OK, retry rate, latency p50/p95, and token usage when the API returns it.

### Vercel

Vercel-ready (`app/` router, Node runtime for PDF parsing). Set `MINIMAX_API_KEY` (and optionally `GEMINI_API_KEY`) in project env vars if you deploy. This portfolio repo does not include a production deployment.

## Measured results

### Mock baseline (measured)

> Produced by `npm run eval:offline` on **2026-12-03**.  
> Mode: **mock**. Model: **n/a**. Fixtures: **60**.  
> Do not invent LLM numbers.

| Mode | Exact match | Field accuracy | Retry rate | Validation OK |
| --- | ---: | ---: | ---: | ---: |
| Mock baseline | 80.0% | 91.5% | 0.0% | 100.0% |

#### Field accuracy by schema (mock)

| Schema | n | Exact match | Field accuracy |
| --- | ---: | ---: | ---: |
| invoice | 20 | 100.0% | 100.0% |
| order-email | 20 | 70.0% | 79.2% |
| product-row | 20 | 70.0% | 92.1% |

### MiniMax (measured) vs mock

> Produced by `MINIMAX_API_KEY=… npm run eval:minimax` on **2026-12-03** (13:02–13:05 Asia/Saigon).  
> Model: **MiniMax-M3.1-Flash** · endpoint: `https://api.minimax.io/v1` · fixtures: **60**.  
> Source: `evals/results/2026-12-03-minimax.md` / `comparison-mock-minimax.md`.

| Mode | Exact match | Field accuracy | Validation OK | Retry rate | Latency p50 | Latency p95 | Tokens (total) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mock | 80.0% | 91.5% | 100.0% | 0.0% | 0ms | 1ms | — |
| MiniMax | 86.7% | 96.9% | 96.7% | 3.3% | 2115ms | 8201ms | 46,247 |

Token usage (MiniMax): prompt=38,344 · completion=7,903 · total=46,247.

#### Field accuracy by schema (MiniMax)

| Schema | n | Exact match | Field accuracy |
| --- | ---: | ---: | ---: |
| invoice | 20 | 100.0% | 100.0% |
| order-email | 20 | 70.0% | 97.7% |
| product-row | 20 | 90.0% | 90.0% |

#### Caveats (honest)

- **HTTP 429, not model errors:** `product-row-03` and `product-row-04` failed validation because the API plan returned rate-limit (HTTP 429). That pulls product-row / overall validation OK and exact match down; re-running those two cases with headroom should raise the scores.
- **Real model weakness:** `order-email-15` … `order-email-20` miss `lineItems.1.unitPrice` (sample failure in the report). Field accuracy is high (97.7%) but exact match stays at 70.0% for order-email — prompting / post-process for multi-line unit prices is a clear next step.

### Sample failure and fix (mock)

**Failure (case `invoice-09`):** vendor lines like `Vendor: Lumen Packaging LLC (ar@lumen-pack-demo.example)` made the mock keep the parenthetical email inside `vendorName`.

**Fix:** `cleanPartyName()` in `lib/extract/mock.ts` strips emails / parentheticals and keeps `vendorEmail` separate. Invoice exact-match moved **40.0% → 100.0%** on the same 20 invoice fixtures (re-measured 2026-12-03, mock mode).

**Still failing on MiniMax (next step):** `order-email-15`…`20` — missing `lineItems.1.unitPrice` on free-form multi-line orders (see caveats above).

## Project layout

```
app/                  Next.js UI + /api/extract
lib/schemas/          Zod schemas
lib/extract/          mock, minimax, gemini, post-process, pipeline
cli/extract.ts        batch CLI
evals/fixtures/       60 labeled cases
evals/run.ts          accuracy / latency / token reporter
__tests__/            Vitest unit tests
.github/workflows/ci.yml
```

## Limitations

- Mock mode is intentionally brittle on free-form prose; it exists so demos/CI never need secrets.
- MiniMax M-series may ignore OpenAI `response_format`; structure is enforced via prompt + Zod retries.
- PDF text extraction depends on embedded text (scanned image-only PDFs are out of scope).
- Exact-match scoring is strict; partial credit shows up in field accuracy.
- No production auth, rate limiting, or multi-tenant storage — this is a portfolio extractor, not a SaaS.

## Next steps

- Paste measured MiniMax eval numbers into README after the owner run
- Add more schemas (ASN, credit memo, Shopify product metafields)
- Vision path for scanned invoice images
- Confidence scores per field + human-in-the-loop review UI
- Persist eval history and track hill-climb diffs in CI

## License

MIT © Phong Nguyen
