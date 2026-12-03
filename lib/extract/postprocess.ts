import type { SchemaId } from "@/lib/schemas";
import { normalizeDate } from "@/lib/utils/dates";
import {
  normalizeCurrency,
  parseMoney,
  roundMoney,
} from "@/lib/utils/currency";
import type { FieldFix } from "./types";

type Json = Record<string, unknown>;

/**
 * Deterministic cleanup after LLM / mock extraction:
 * - normalize dates to YYYY-MM-DD
 * - normalize currency codes
 * - coerce money strings to numbers
 * - recompute invoice line amounts and check totals
 */
export function postProcess(
  schemaId: SchemaId,
  raw: unknown,
): { data: unknown; fixes: FieldFix[] } {
  const fixes: FieldFix[] = [];
  if (raw == null || typeof raw !== "object") {
    return { data: raw, fixes };
  }

  const data = structuredClone(raw) as Json;

  if (schemaId === "order-email") {
    fixDate(data, "orderDate", fixes);
    fixCurrency(data, "currency", fixes);
    if (Array.isArray(data.lineItems)) {
      data.lineItems = (data.lineItems as Json[]).map((item, i) => {
        const next = { ...item };
        fixNumber(next, "quantity", fixes, `lineItems.${i}.quantity`);
        fixMoney(next, "unitPrice", fixes, `lineItems.${i}.unitPrice`);
        return next;
      });
    }
  }

  if (schemaId === "invoice") {
    fixDate(data, "invoiceDate", fixes);
    fixDate(data, "dueDate", fixes);
    fixCurrency(data, "currency", fixes);
    fixMoney(data, "subtotal", fixes);
    fixMoney(data, "tax", fixes);
    fixMoney(data, "total", fixes);

    if (Array.isArray(data.lineItems)) {
      data.lineItems = (data.lineItems as Json[]).map((item, i) => {
        const next = { ...item };
        fixNumber(next, "quantity", fixes, `lineItems.${i}.quantity`);
        fixMoney(next, "unitPrice", fixes, `lineItems.${i}.unitPrice`);
        fixMoney(next, "amount", fixes, `lineItems.${i}.amount`);

        const qty = typeof next.quantity === "number" ? next.quantity : null;
        const price =
          typeof next.unitPrice === "number" ? next.unitPrice : null;
        if (qty != null && price != null) {
          const expected = roundMoney(qty * price);
          if (
            typeof next.amount !== "number" ||
            Math.abs((next.amount as number) - expected) > 0.02
          ) {
            fixes.push({
              path: `lineItems.${i}.amount`,
              before: next.amount,
              after: expected,
              reason: "Recomputed amount = quantity × unitPrice",
            });
            next.amount = expected;
          }
        }
        return next;
      });

      const lineSum = roundMoney(
        (data.lineItems as Json[]).reduce(
          (acc, li) =>
            acc + (typeof li.amount === "number" ? (li.amount as number) : 0),
          0,
        ),
      );

      const tax = typeof data.tax === "number" ? (data.tax as number) : 0;
      const expectedTotal =
        typeof data.subtotal === "number"
          ? roundMoney((data.subtotal as number) + tax)
          : roundMoney(lineSum + tax);

      if (
        typeof data.subtotal !== "number" ||
        Math.abs((data.subtotal as number) - lineSum) > 0.05
      ) {
        if (typeof data.subtotal !== "number") {
          fixes.push({
            path: "subtotal",
            before: data.subtotal,
            after: lineSum,
            reason: "Derived subtotal from line item amounts",
          });
          data.subtotal = lineSum;
        }
      }

      if (
        typeof data.total !== "number" ||
        Math.abs((data.total as number) - expectedTotal) > 0.05
      ) {
        fixes.push({
          path: "total",
          before: data.total,
          after: expectedTotal,
          reason: "Aligned total to subtotal + tax (or line sum + tax)",
        });
        data.total = expectedTotal;
      }
    }
  }

  if (schemaId === "product-row") {
    fixCurrency(data, "currency", fixes);
    fixMoney(data, "price", fixes);
    fixNumber(data, "stock", fixes);
    fixNumber(data, "weightKg", fixes);
    if (typeof data.active === "string") {
      const before = data.active;
      const v = String(data.active).toLowerCase().trim();
      const after =
        v === "true" ||
        v === "1" ||
        v === "yes" ||
        v === "y" ||
        v === "active";
      data.active = after;
      fixes.push({
        path: "active",
        before,
        after,
        reason: "Coerced string flag to boolean",
      });
    }
    if (typeof data.tags === "string") {
      const before = data.tags;
      const after = String(data.tags)
        .split(/[,|;]/)
        .map((t) => t.trim())
        .filter(Boolean);
      data.tags = after;
      fixes.push({
        path: "tags",
        before,
        after,
        reason: "Split tag string into array",
      });
    }
  }

  return { data, fixes };
}

function fixDate(obj: Json, key: string, fixes: FieldFix[]): void {
  if (!(key in obj) || obj[key] == null || obj[key] === "") return;
  const before = obj[key];
  if (typeof before === "string" && /^\d{4}-\d{2}-\d{2}$/.test(before)) return;
  const after = normalizeDate(before);
  if (after && after !== before) {
    obj[key] = after;
    fixes.push({
      path: key,
      before,
      after,
      reason: "Normalized date to YYYY-MM-DD",
    });
  }
}

function fixCurrency(obj: Json, key: string, fixes: FieldFix[]): void {
  if (!(key in obj) || obj[key] == null || obj[key] === "") return;
  const before = obj[key];
  const after = normalizeCurrency(before);
  if (after && after !== before) {
    obj[key] = after;
    fixes.push({
      path: key,
      before,
      after,
      reason: "Normalized currency to ISO 4217",
    });
  }
}

function fixMoney(
  obj: Json,
  key: string,
  fixes: FieldFix[],
  path?: string,
): void {
  if (!(key in obj) || obj[key] == null || obj[key] === "") return;
  if (typeof obj[key] === "number") return;
  const before = obj[key];
  const after = parseMoney(before);
  if (after != null) {
    obj[key] = after;
    fixes.push({
      path: path ?? key,
      before,
      after,
      reason: "Parsed money string to number",
    });
  }
}

function fixNumber(
  obj: Json,
  key: string,
  fixes: FieldFix[],
  path?: string,
): void {
  if (!(key in obj) || obj[key] == null || obj[key] === "") return;
  if (typeof obj[key] === "number") return;
  const before = obj[key];
  const cleaned = String(before).replace(/,/g, "").trim();
  const after = Number(cleaned);
  if (Number.isFinite(after)) {
    obj[key] = after;
    fixes.push({
      path: path ?? key,
      before,
      after,
      reason: "Coerced string to number",
    });
  }
}
