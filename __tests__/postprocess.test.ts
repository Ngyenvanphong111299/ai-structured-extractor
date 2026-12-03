import { describe, expect, it } from "vitest";
import { postProcess } from "@/lib/extract/postprocess";

describe("postProcess invoice totals", () => {
  it("recomputes line amounts and aligns total", () => {
    const { data, fixes } = postProcess("invoice", {
      invoiceNumber: "INV-1",
      invoiceDate: "03/05/2024",
      vendorName: "Demo Vendor",
      currency: "$",
      lineItems: [
        { description: "Tape", quantity: "2", unitPrice: "10.00", amount: 99 },
      ],
      tax: 1.6,
      total: 0,
    });

    const d = data as Record<string, unknown>;
    expect(d.invoiceDate).toBe("2024-03-05");
    expect(d.currency).toBe("USD");
    const lines = d.lineItems as Array<Record<string, unknown>>;
    expect(lines[0].quantity).toBe(2);
    expect(lines[0].unitPrice).toBe(10);
    expect(lines[0].amount).toBe(20);
    expect(d.total).toBe(21.6);
    expect(fixes.length).toBeGreaterThan(0);
  });
});

describe("postProcess product-row", () => {
  it("coerces active and tags", () => {
    const { data } = postProcess("product-row", {
      sku: "SKU-1",
      title: "Mug",
      price: "$14.99",
      currency: "$",
      tags: "ceramic;gift",
      active: "yes",
    });
    const d = data as Record<string, unknown>;
    expect(d.price).toBe(14.99);
    expect(d.currency).toBe("USD");
    expect(d.tags).toEqual(["ceramic", "gift"]);
    expect(d.active).toBe(true);
  });
});
