import { describe, expect, it } from "vitest";
import { extractStructured } from "@/lib/extract/pipeline";

describe("extractStructured mock mode", () => {
  it("returns ok validated product JSON", async () => {
    const result = await extractStructured({
      schemaId: "product-row",
      mode: "mock",
      text: `sku,title,price,currency,stock,active
SKU-1,Demo Mug,"$9.99",$,12,yes
`,
    });
    expect(result.ok).toBe(true);
    expect(result.mode).toBe("mock");
    expect(result.data).toMatchObject({
      sku: "SKU-1",
      title: "Demo Mug",
      price: 9.99,
      currency: "USD",
      stock: 12,
      active: true,
    });
  });

  it("reports field fixes when invoice amounts disagree", async () => {
    const result = await extractStructured({
      schemaId: "invoice",
      mode: "mock",
      text: `INVOICE INV-9
From: Demo Vendor Co.
Invoice date: 03/05/2024
Currency: $
Tape | 2 | 10.00 | 99.00
Subtotal: $20.00
Tax: $1.60
Total due: $0.00
`,
    });
    expect(result.ok).toBe(true);
    expect(result.fieldFixes.length).toBeGreaterThan(0);
    expect(result.data).toMatchObject({ total: 21.6 });
  });
});
