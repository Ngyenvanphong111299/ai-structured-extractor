import type { SchemaId } from "@/lib/schemas";
import { normalizeDate } from "@/lib/utils/dates";
import { normalizeCurrency, parseMoney } from "@/lib/utils/currency";

/**
 * Deterministic rule/regex baseline extractor.
 * No network, no secrets — used for demos, tests, and offline evals.
 */
export function mockExtract(schemaId: SchemaId, text: string): unknown {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  switch (schemaId) {
    case "order-email":
      return extractOrderEmail(normalized);
    case "invoice":
      return extractInvoice(normalized);
    case "product-row":
      return extractProductRow(normalized);
    default:
      throw new Error(`Unknown schema: ${schemaId}`);
  }
}

function extractOrderEmail(text: string): unknown {
  const orderId =
    match1(text, /(?:order\s*(?:id|#|number|no\.?)|po\s*(?:#|number|no\.?))\s*[:#]?\s*([A-Z0-9][\w-]*)/i) ??
    match1(text, /\b(PO-?\d{3,}|ORD-?\d{3,}|SO-?\d{3,})\b/i) ??
    "UNKNOWN";

  const orderDateRaw =
    match1(text, /(?:order\s*date|date\s*ordered|dated)\s*[:\-]?\s*([^\n,]+)/i) ??
    match1(text, /\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/) ??
    match1(text, /\b(\d{4}-\d{2}-\d{2})\b/);

  const customerName = cleanPartyName(
    match1(text, /(?:customer|buyer|from|client)\s*[:\-]\s*([^\n]+)/i)?.trim() ??
      match1(text, /(?:dear|hi|hello)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/)?.trim() ??
      "Unknown Customer",
  );

  const customerEmail = match1(text, /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);

  const shippingAddress =
    match1(
      text,
      /(?:ship(?:ping)?\s*(?:to|address)|deliver(?:y)?\s*(?:to|address))\s*[:\-]?\s*([^\n]+(?:\n(?!\s*\n)[^\n]+){0,3})/i,
    )?.replace(/\s+/g, " ").trim() ?? undefined;

  const currency =
    normalizeCurrency(
      match1(text, /\b(USD|EUR|GBP|CAD|AUD|VND|JPY)\b/i) ??
        match1(text, /([$€£¥])/),
    ) ?? "USD";

  const lineItems = parseOrderLines(text);
  const notes =
    match1(text, /(?:notes?|special\s*instructions?|comments?)\s*[:\-]\s*([^\n]+)/i) ??
    undefined;

  return {
    orderId,
    orderDate: normalizeDate(orderDateRaw) ?? "1970-01-01",
    customerName,
    ...(customerEmail ? { customerEmail } : {}),
    ...(shippingAddress ? { shippingAddress } : {}),
    currency,
    lineItems: lineItems.length
      ? lineItems
      : [{ sku: "UNKNOWN", name: "Unknown item", quantity: 1 }],
    ...(notes ? { notes } : {}),
  };
}

function parseOrderLines(text: string): Array<{
  sku: string;
  name: string;
  quantity: number;
  unitPrice?: number;
}> {
  const items: Array<{
    sku: string;
    name: string;
    quantity: number;
    unitPrice?: number;
  }> = [];

  // SKU | Name | Qty | Price  OR  - SKU Name xQty @Price
  // Match pipe tables AND "SKU Name xQty @Price" lines; merge all hits.
  const pipeRe =
    /(?:^|\n)\s*[-*]?\s*([A-Z0-9][\w-]{2,})\s*[|,\t]\s*([^|\n\t]+?)\s*[|,\t]\s*(?:qty[:\s]*)?(\d+(?:\.\d+)?)\s*(?:[|,\t]\s*(?:[@$€£]|usd)?\s*([\d.,]+))?/gim;
  const xAtRe =
    /(?:^|\n)\s*[-*]\s*([A-Z0-9][\w-]{2,})\s+(.+?)\s+[x×]\s*(\d+(?:\.\d+)?)\s*(?:@\s*([\d.,]+))?/gim;
  const keyedRe =
    /(?:sku|item)\s*[:#]?\s*([A-Z0-9][\w-]{2,}).*?(?:qty|quantity)\s*[:#]?\s*(\d+(?:\.\d+)?).*?(?:name|desc(?:ription)?)\s*[:#]?\s*([^\n]+)/gim;

  for (const m of text.matchAll(pipeRe)) {
    const unitPrice = m[4] != null ? parseMoney(m[4]) : undefined;
    items.push({
      sku: m[1],
      name: m[2].trim(),
      quantity: Number(m[3]),
      ...(unitPrice != null ? { unitPrice } : {}),
    });
  }
  for (const m of text.matchAll(xAtRe)) {
    const unitPrice = m[4] != null ? parseMoney(m[4]) : undefined;
    items.push({
      sku: m[1],
      name: m[2].trim(),
      quantity: Number(m[3]),
      ...(unitPrice != null ? { unitPrice } : {}),
    });
  }
  for (const m of text.matchAll(keyedRe)) {
    const price = m[0].match(/(?:price|@)\s*[:#]?\s*\$?\s*([\d.,]+)/i);
    items.push({
      sku: m[1],
      name: m[3].trim(),
      quantity: Number(m[2]),
      ...(price ? { unitPrice: parseMoney(price[1]) ?? undefined } : {}),
    });
  }

  // Deduplicate by sku+name
  const seen = new Set<string>();
  return items.filter((it) => {
    const key = `${it.sku}::${it.name}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function extractInvoice(text: string): unknown {
  const invoiceNumber =
    match1(
      text,
      /(?:invoice\s*(?:#|no\.?|number)|inv\s*(?:#|no\.?))\s*[:#]?\s*([A-Z0-9][\w-]*)/i,
    ) ??
    match1(text, /\b(INV-?\d{3,})\b/i) ??
    "UNKNOWN";

  const invoiceDateRaw =
    match1(text, /(?:invoice\s*date|date\s*issued|issued|dated)\s*[:\-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})/i) ??
    match1(text, /\b(\d{4}-\d{2}-\d{2})\b/) ??
    match1(text, /\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4})\b/);

  const dueDateRaw =
    match1(
      text,
      /(?:due\s*date|payment\s*due|due)\s*[:\-]?\s*([A-Za-z]+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4})/i,
    ) ?? undefined;

  const vendorNameRaw =
    match1(text, /(?:from|vendor|supplier|seller|bill\s*from)\s*[:\-]\s*([^\n]+)/i)?.trim() ??
    match1(text, /^([A-Z][A-Za-z0-9 &.'-]{2,40})\s*$/m)?.trim() ??
    "Unknown Vendor";
  // Strip trailing emails / parenthetical contact noise: "Acme LLC (ar@demo.example)"
  const vendorName = cleanPartyName(vendorNameRaw);

  const vendorEmail =
    match1(text, /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/) ??
    match1(vendorNameRaw, /([a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,})/);

  const billTo =
    match1(text, /(?:bill\s*to|sold\s*to|customer)\s*[:\-]?\s*([^\n]+)/i)?.trim() ??
    undefined;

  const currency =
    normalizeCurrency(
      match1(text, /\b(USD|EUR|GBP|CAD|AUD|VND|JPY)\b/i) ??
        match1(text, /([$€£¥])/),
    ) ?? "USD";

  const lineItems = parseInvoiceLines(text);

  const subtotal =
    parseMoney(
      match1(text, /(?:sub\s*-?total)\s*[:\-]?\s*([$€£]?\s*[\d.,]+)/i),
    ) ?? undefined;
  const tax =
    parseMoney(
      match1(text, /(?:tax|vat|gst)\s*[:\-]?\s*([$€£]?\s*[\d.,]+)/i),
    ) ?? undefined;
  let total =
    parseMoney(
      match1(
        text,
        /(?:grand\s*total|amount\s*due|total\s*due|total)\s*[:\-]?\s*([$€£]?\s*[\d.,]+)/i,
      ),
    ) ?? undefined;

  const computedSum = lineItems.reduce((a, li) => a + li.amount, 0);
  if (total == null) {
    total = (subtotal ?? computedSum) + (tax ?? 0);
  }

  return {
    invoiceNumber,
    invoiceDate: normalizeDate(invoiceDateRaw) ?? "1970-01-01",
    ...(dueDateRaw && normalizeDate(dueDateRaw)
      ? { dueDate: normalizeDate(dueDateRaw) }
      : {}),
    vendorName,
    ...(vendorEmail ? { vendorEmail } : {}),
    ...(billTo ? { billTo } : {}),
    currency,
    lineItems: lineItems.length
      ? lineItems
      : [{ description: "Unknown", quantity: 1, unitPrice: total ?? 0, amount: total ?? 0 }],
    ...(subtotal != null ? { subtotal } : { subtotal: computedSum || total }),
    ...(tax != null ? { tax } : {}),
    total,
  };
}

function parseInvoiceLines(text: string): Array<{
  description: string;
  quantity: number;
  unitPrice: number;
  amount: number;
}> {
  const items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    amount: number;
  }> = [];

  const patterns = [
    /(?:^|\n)\s*[-*]?\s*([^|\n\t]{3,}?)\s*[|,\t]\s*(\d+(?:\.\d+)?)\s*[|,\t]\s*([$€£]?\s*[\d.,]+)\s*[|,\t]\s*([$€£]?\s*[\d.,]+)/gim,
    /(?:^|\n)\s*[-*]\s*(.+?)\s+[x×]\s*(\d+(?:\.\d+)?)\s*@\s*([$€£]?\s*[\d.,]+)(?:\s*=\s*([$€£]?\s*[\d.,]+))?/gim,
  ];

  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const description = m[1].trim();
      if (/^(desc|description|item|qty|quantity|price|amount|total)$/i.test(description))
        continue;
      const quantity = Number(m[2]);
      const unitPrice = parseMoney(m[3]) ?? 0;
      const amount = m[4] != null ? (parseMoney(m[4]) ?? quantity * unitPrice) : quantity * unitPrice;
      items.push({ description, quantity, unitPrice, amount });
    }
    if (items.length) break;
  }

  return items;
}

function extractProductRow(text: string): unknown {
  // Prefer first non-header CSV-like row
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let dataLine = lines.find(
    (l) =>
      l.includes(",") &&
      !/^(sku|id|product|title|name)\b/i.test(l),
  );
  if (!dataLine && lines.length >= 2 && lines[0].includes(",")) {
    dataLine = lines[1];
  }

  if (dataLine && dataLine.includes(",")) {
    const header = lines[0].includes(",") ? splitCsv(lines[0]) : null;
    const cols = splitCsv(dataLine);
    const map = mapCsvColumns(header, cols);
    return {
      sku: String(map.sku ?? cols[0] ?? "UNKNOWN"),
      title: String(map.title ?? cols[1] ?? "Unknown Product"),
      price: parseMoney(map.price ?? cols[2]) ?? 0,
      currency:
        normalizeCurrency(map.currency ?? cols[3] ?? "USD") ?? "USD",
      ...(map.stock != null
        ? { stock: Number(String(map.stock).replace(/,/g, "")) || 0 }
        : cols[4] != null && /^\d+$/.test(cols[4])
          ? { stock: Number(cols[4]) }
          : {}),
      ...(map.category ? { category: String(map.category) } : {}),
      ...(map.brand ? { brand: String(map.brand) } : {}),
      ...(map.weightKg != null
        ? { weightKg: Number(map.weightKg) }
        : {}),
      ...(map.tags
        ? {
            tags: String(map.tags)
              .split(/[,|;]/)
              .map((t) => t.trim())
              .filter(Boolean),
          }
        : {}),
      ...(map.active != null
        ? {
            active: /^(true|1|yes|y|active)$/i.test(String(map.active)),
          }
        : {}),
    };
  }

  // Key: value style
  const sku =
    match1(text, /(?:sku|product\s*code|item\s*#)\s*[:\-]\s*([A-Z0-9][\w-]*)/i) ??
    "UNKNOWN";
  const title =
    match1(text, /(?:title|name|product)\s*[:\-]\s*([^\n]+)/i)?.trim() ??
    "Unknown Product";
  const price =
    parseMoney(match1(text, /(?:price|cost|msrp)\s*[:\-]\s*([$€£]?\s*[\d.,]+)/i)) ??
    0;
  const currency =
    normalizeCurrency(
      match1(text, /(?:currency)\s*[:\-]\s*([A-Za-z$€£]{1,3})/i) ??
        match1(text, /\b(USD|EUR|GBP)\b/i) ??
        "$",
    ) ?? "USD";
  const stockRaw = match1(text, /(?:stock|qty|inventory)\s*[:\-]\s*(\d+)/i);
  const category = match1(text, /(?:category|collection)\s*[:\-]\s*([^\n]+)/i)?.trim();
  const brand = match1(text, /(?:brand)\s*[:\-]\s*([^\n]+)/i)?.trim();

  return {
    sku,
    title,
    price,
    currency,
    ...(stockRaw ? { stock: Number(stockRaw) } : {}),
    ...(category ? { category } : {}),
    ...(brand ? { brand } : {}),
  };
}

function mapCsvColumns(
  header: string[] | null,
  cols: string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  const aliases: Record<string, string[]> = {
    sku: ["sku", "id", "product_id", "productid", "code"],
    title: ["title", "name", "product", "product_name", "productname"],
    price: ["price", "unit_price", "unitprice", "cost", "msrp"],
    currency: ["currency", "curr", "ccy"],
    stock: ["stock", "qty", "quantity", "inventory", "on_hand"],
    category: ["category", "cat", "collection"],
    brand: ["brand", "manufacturer"],
    weightKg: ["weight", "weight_kg", "weightkg", "kg"],
    tags: ["tags", "tag", "keywords"],
    active: ["active", "enabled", "status", "published"],
  };
  header.forEach((h, i) => {
    const key = h.trim().toLowerCase().replace(/\s+/g, "_");
    for (const [field, names] of Object.entries(aliases)) {
      if (names.includes(key) && cols[i] != null) {
        out[field] = cols[i];
      }
    }
  });
  return out;
}

function splitCsv(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
      continue;
    }
    current += ch;
  }
  result.push(current.trim());
  return result;
}

function match1(text: string, re: RegExp): string | undefined {
  const m = text.match(re);
  return m?.[1];
}

/** Remove emails and trailing parentheticals from party names. */
function cleanPartyName(name: string): string {
  return name
    .replace(/\s*<[^>]+>/g, "")
    .replace(/\s*\([^)]*@[^)]*\)\s*/g, " ")
    .replace(/\s+[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
