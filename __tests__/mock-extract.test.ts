import { describe, expect, it } from "vitest";
import { mockExtract } from "@/lib/extract/mock";
import { OrderEmailSchema, InvoiceSchema, ProductRowSchema } from "@/lib/schemas";
import { postProcess } from "@/lib/extract/postprocess";

describe("mockExtract order-email", () => {
  it("extracts a clean purchase order", () => {
    const raw = mockExtract(
      "order-email",
      `Customer: Mira Chen <mira@demo.example>
Order date: 2024-03-15
PO-10482
Currency: USD
- SKU-WOOL-22 | Merino Crew Socks | qty 24 | $6.50
`,
    );
    const { data } = postProcess("order-email", raw);
    const parsed = OrderEmailSchema.safeParse(data);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.orderId).toBe("PO-10482");
      expect(parsed.data.lineItems[0].sku).toBe("SKU-WOOL-22");
      expect(parsed.data.lineItems[0].quantity).toBe(24);
    }
  });
});

describe("mockExtract invoice", () => {
  it("extracts line items and total", () => {
    const raw = mockExtract(
      "invoice",
      `INVOICE INV-7781
From: Cedar Supply Co.
Invoice date: 2024-03-05
Currency: USD
Warehouse labels | 5 | 12.00 | 60.00
Subtotal: $60.00
Tax: $4.80
Total due: $64.80
`,
    );
    const { data } = postProcess("invoice", raw);
    const parsed = InvoiceSchema.safeParse(data);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.invoiceNumber).toBe("INV-7781");
      expect(parsed.data.total).toBe(64.8);
    }
  });

  it("strips parenthetical email from vendorName (invoice-09 regression)", () => {
    const raw = mockExtract(
      "invoice",
      `Invoice No. INV-7009
Vendor: Lumen Packaging LLC (ar@lumen-pack-demo.example)
Issued: 10/10/2024
Currency: USD
- Corrugated mailers x2 @ 19.00 = 39.11
Total due: 57.24
`,
    );
    const { data } = postProcess("invoice", raw);
    const parsed = InvoiceSchema.safeParse(data);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.vendorName).toBe("Lumen Packaging LLC");
      expect(parsed.data.vendorEmail).toBe("ar@lumen-pack-demo.example");
    }
  });
});

describe("mockExtract product-row", () => {
  it("parses CSV row", () => {
    const raw = mockExtract(
      "product-row",
      `sku,title,price,currency,stock
SKU-MUG-12,Stoneware Mug,14.99,USD,140
`,
    );
    const { data } = postProcess("product-row", raw);
    const parsed = ProductRowSchema.safeParse(data);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.sku).toBe("SKU-MUG-12");
      expect(parsed.data.price).toBe(14.99);
    }
  });
});
