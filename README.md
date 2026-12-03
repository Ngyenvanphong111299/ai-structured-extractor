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
3. Uses **Google Gemini** structured JSON output when `GEMINI_API_KEY` is set
4. On schema failure, **retries** with validation errors fed back (bounded)
5. Always runs **deterministic post-processing** (ISO dates, ISO currency, money parsing, line-amount recompute, totals check)
6. Exposes a **Next.js App Router UI** and a **batch CLI**
7. Ships a **60-case labeled eval set** with field-level accuracy reporting
8. Runs fully offline via a **regex/rule mock baseline** (no secrets required)

## Architecture

```mermaid
flowchart TD
  A[Text / CSV / PDF input] --> B{Mode}
  B -->|mock / no key| C[Regex baseline extractor]
  B -->|gemini + API key| D[Gemini structured JSON]
  D --> E{Zod validate}
  E -->|fail and retries left| F[Feed validation errors back]
  F --> D
  E -->|pass or exhausted| G[Deterministic post-process]
  C --> G
  G --> H{Zod validate}
  H --> I[JSON + errors + field fixes + retry log]
```

## How to run

### Prerequisites

- Node.js 22+
- Optional: a Gemini API key (free-tier models such as `gemini-2.0-flash`)

```bash
cp .env.example .env.local
# optionally set GEMINI_API_KEY=...
npm install
```

### Web UI

```bash
npm run dev
# open http://localhost:3000
```

Paste an example, pick a schema, choose **Mock** (offline) or **Auto/Gemini**, click **Extract JSON**.

### CLI (batch folder)

```bash
mkdir -p samples output
# drop .txt / .csv / .pdf files into samples/
npx tsx cli/extract.ts --input ./samples --schema auto --mode mock --out ./output
```

### Tests & offline evals

```bash
npm test
npm run typecheck
npm run lint
npm run eval:offline   # mock mode — no API key
```

With a key available:

```bash
EXTRACT_MODE=gemini RUN_LLM=1 npm run eval
```

### Vercel

This app is Vercel-ready (`app/` router, Node runtime for PDF parsing). Set `GEMINI_API_KEY` in project env vars if you deploy. This portfolio repo does not include a production deployment.

## Measured results

> Numbers below were produced by `npm run eval:offline` on **2026-12-03**.  
> Mode: **mock** (deterministic baseline). Model: **n/a** (no API key in CI).  
> Fixtures: **60** synthetic, hand-labeled cases (all fictional).  
> Do not invent additional LLM numbers — re-run `npm run eval` locally when a key is present.

| Mode | Exact match | Field accuracy | Retry rate | Validation OK |
| --- | ---: | ---: | ---: | ---: |
| Mock baseline | 80.0% | 91.5% | 0.0% | 100.0% |

### Field accuracy by schema (mock)

| Schema | n | Exact match | Field accuracy |
| --- | ---: | ---: | ---: |
| invoice | 20 | 100.0% | 100.0% |
| order-email | 20 | 70.0% | 79.2% |
| product-row | 20 | 70.0% | 92.1% |

### Sample failure and fix

**Failure (case `invoice-09`):** vendor lines like `Vendor: Lumen Packaging LLC (ar@lumen-pack-demo.example)` made the mock keep the parenthetical email inside `vendorName`.

**Fix:** `cleanPartyName()` in `lib/extract/mock.ts` strips emails / parentheticals and keeps `vendorEmail` separate (regression unit test included). Combined with prose-date parsing for hard invoices (`dated April 16, 2024` / bare `due YYYY-MM-DD`), invoice exact-match moved **40.0% → 100.0%** on the same 20 invoice fixtures (re-measured 2026-12-03, mock mode).

**Still failing (intentional LLM territory):** case `order-email-15` — free-form prose with weak line-item structure. Mock field accuracy for order emails is **79.2%**; Gemini + schema-retry is the path when `GEMINI_API_KEY` is set.

## Project layout

```
app/                  Next.js UI + /api/extract
lib/schemas/          Zod schemas
lib/extract/          mock, Gemini, post-process, pipeline
cli/extract.ts        batch CLI
evals/fixtures/       60 labeled cases
evals/run.ts          accuracy / exact-match / retry reporter
__tests__/            Vitest unit tests
.github/workflows/ci.yml
```

## Limitations

- Mock mode is intentionally brittle on free-form prose; it exists so demos/CI never need secrets.
- PDF text extraction depends on embedded text (scanned image-only PDFs are out of scope).
- Gemini structured-schema mapping is best-effort from Zod → JSON Schema → Gemini `responseSchema`.
- Exact-match scoring is strict (string equality after light normalization); partial credit shows up in field accuracy.
- No production auth, rate limiting, or multi-tenant storage — this is a portfolio extractor, not a SaaS.

## Next steps

- Add more schemas (ASN, credit memo, Shopify product metafields)
- Vision path for scanned invoice images
- Confidence scores per field + human-in-the-loop review UI
- Persist eval history and track hill-climb diffs in CI
- Optional OpenAI / Anthropic providers behind the same pipeline interface

## License

MIT © Phong Nguyen
