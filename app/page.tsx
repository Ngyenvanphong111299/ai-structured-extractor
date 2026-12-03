"use client";

import { useState } from "react";
import type { SchemaId } from "@/lib/schemas";
import type { ExtractResult } from "@/lib/extract/types";

const EXAMPLES: Record<SchemaId, string> = {
  "order-email": `Subject: PO-10482 — rush reorder

Hi team,

Customer: Mira Chen <mira.chen@northwind-demo.example>
Order date: 03/15/2024
Ship to: 188 Harbor Ave, Suite 4, Seattle, WA 98101

Please fulfill:
- SKU-WOOL-22 | Merino Crew Socks | qty 24 | $6.50
- SKU-CAP-09 | Trail Cap Olive | qty 12 | $18.00

Currency: USD
Notes: Deliver before March 22 if possible.
`,
  invoice: `INVOICE INV-7781
From: Cedar Supply Co.
Vendor email: billing@cedar-supply-demo.example
Bill to: Harbor Goods LLC
Invoice date: March 5, 2024
Due date: 04/04/2024
Currency: USD

Description | Qty | Unit | Amount
Warehouse labels | 5 | 12.00 | 60.00
Packing tape (case) | 2 | 28.50 | 57.00

Subtotal: $117.00
Tax: $9.36
Total due: $126.36
`,
  "product-row": `sku,title,price,currency,stock,category,brand,tags,active
SKU-MUG-12,"Stoneware Mug 12oz","$14.99",USD,140,Kitchen,Harborware,"ceramic;dishwasher",yes
`,
};

export default function HomePage() {
  const [schemaId, setSchemaId] = useState<SchemaId>("order-email");
  const [mode, setMode] = useState<"auto" | "mock" | "minimax" | "gemini">(
    "auto",
  );
  const [text, setText] = useState(EXAMPLES["order-email"]);
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExtractResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function onExtract() {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.set("schemaId", schemaId);
      form.set("mode", mode);
      form.set("text", text);
      if (file) form.set("file", file);

      const res = await fetch("/api/extract", { method: "POST", body: form });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Request failed");
        return;
      }
      setResult(json as ExtractResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  function loadExample() {
    setText(EXAMPLES[schemaId]);
    setFile(null);
    setResult(null);
    setError(null);
  }

  return (
    <main>
      <header className="hero">
        <p className="brand">Phong Nguyen · Structured Extractor</p>
        <h1>Messy inputs → validated e-commerce JSON</h1>
        <p>
          Paste an order email, invoice, or product CSV. The extractor returns
          schema-validated JSON, surfaces validation errors, and shows which
          fields were retried or fixed by deterministic post-processing.
        </p>
      </header>

      <div className="grid">
        <section className="panel">
          <div className="controls">
            <div>
              <label htmlFor="schema">Schema</label>
              <select
                id="schema"
                value={schemaId}
                onChange={(e) => {
                  const next = e.target.value as SchemaId;
                  setSchemaId(next);
                  setText(EXAMPLES[next]);
                  setResult(null);
                }}
              >
                <option value="order-email">Order email</option>
                <option value="invoice">Invoice</option>
                <option value="product-row">Product row</option>
              </select>
            </div>
            <div>
              <label htmlFor="mode">Mode</label>
              <select
                id="mode"
                value={mode}
                onChange={(e) =>
                  setMode(
                    e.target.value as "auto" | "mock" | "minimax" | "gemini",
                  )
                }
              >
                <option value="auto">Auto (MiniMax if key set)</option>
                <option value="mock">Mock (offline / regex)</option>
                <option value="minimax">MiniMax (requires API key)</option>
                <option value="gemini">Gemini (optional alternate)</option>
              </select>
            </div>
          </div>

          <label htmlFor="text">Input text</label>
          <textarea
            id="text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />

          <div style={{ marginTop: "0.9rem" }}>
            <label htmlFor="file">Or upload a file (.txt / .csv / .pdf)</label>
            <input
              id="file"
              type="file"
              accept=".txt,.csv,.pdf,text/plain,text/csv,application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="actions">
            <button type="button" onClick={onExtract} disabled={loading}>
              {loading ? "Extracting…" : "Extract JSON"}
            </button>
            <button type="button" className="secondary" onClick={loadExample}>
              Load example
            </button>
          </div>
        </section>

        <section className="panel">
          {error && (
            <div className="errors">
              <p className="section-title">Request error</p>
              <ul>
                <li>{error}</li>
              </ul>
            </div>
          )}

          {!result && !error && (
            <p className="empty">
              Results appear here: validated JSON, validation errors, retries,
              and field-level fixes.
            </p>
          )}

          {result && (
            <>
              <div className="meta">
                <span className={`chip ${result.ok ? "ok" : "bad"}`}>
                  {result.ok ? "Valid" : "Invalid"}
                </span>
                <span className="chip">mode: {result.mode}</span>
                {result.model && (
                  <span className="chip">model: {result.model}</span>
                )}
                <span className="chip">{result.durationMs} ms</span>
                <span className={`chip ${result.retries.length ? "warn" : ""}`}>
                  retries: {result.retries.length}
                </span>
                <span className={`chip ${result.fieldFixes.length ? "warn" : ""}`}>
                  fixes: {result.fieldFixes.length}
                </span>
              </div>

              <p className="section-title">Extracted JSON</p>
              <pre>
                {JSON.stringify(result.data ?? result.rawModelOutput, null, 2)}
              </pre>

              {result.validationErrors.length > 0 && (
                <div className="errors">
                  <p className="section-title">Validation errors</p>
                  <ul>
                    {result.validationErrors.map((e) => (
                      <li key={e}>{e}</li>
                    ))}
                  </ul>
                </div>
              )}

              {result.retries.length > 0 && (
                <div className="fixes">
                  <p className="section-title">Retry log</p>
                  <ul>
                    {result.retries.map((r) => (
                      <li key={r.attempt}>
                        Attempt {r.attempt}:{" "}
                        {r.fixed ? "fixed after feedback" : r.errors.join("; ")}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.fieldFixes.length > 0 && (
                <div className="fixes">
                  <p className="section-title">Deterministic field fixes</p>
                  <ul>
                    {result.fieldFixes.map((f) => (
                      <li key={`${f.path}-${String(f.after)}`}>
                        <code>{f.path}</code>: {JSON.stringify(f.before)} →{" "}
                        {JSON.stringify(f.after)} ({f.reason})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      <p className="footer">
        Offline mock mode needs no API key. Set{" "}
        <code>MINIMAX_API_KEY</code> for MiniMax extraction with schema-retry
        (optional <code>GEMINI_API_KEY</code>). MIT licensed.
      </p>
    </main>
  );
}
