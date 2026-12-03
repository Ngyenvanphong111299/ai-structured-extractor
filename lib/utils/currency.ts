const SYMBOL_MAP: Record<string, string> = {
  $: "USD",
  "€": "EUR",
  "£": "GBP",
  "¥": "JPY",
  "₹": "INR",
  "₩": "KRW",
  "₫": "VND",
  usd: "USD",
  eur: "EUR",
  gbp: "GBP",
  jpy: "JPY",
  cad: "CAD",
  aud: "AUD",
  vnd: "VND",
};

/**
 * Normalize currency symbols / aliases to ISO 4217 uppercase codes.
 */
export function normalizeCurrency(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  if (/^[A-Za-z]{3}$/.test(s)) return s.toUpperCase();

  const lower = s.toLowerCase();
  if (SYMBOL_MAP[lower]) return SYMBOL_MAP[lower];
  if (SYMBOL_MAP[s]) return SYMBOL_MAP[s];

  // "$1,234.56 USD" or "USD 12.00"
  const code = s.match(/\b([A-Za-z]{3})\b/);
  if (code && SYMBOL_MAP[code[1].toLowerCase()]) {
    return SYMBOL_MAP[code[1].toLowerCase()];
  }

  for (const [sym, codeVal] of Object.entries(SYMBOL_MAP)) {
    if (sym.length <= 2 && s.includes(sym)) return codeVal;
  }

  return null;
}

/**
 * Parse a money-like string into a number.
 * Handles "$1,234.56", "1.234,56", "1234.56", "(12.00)".
 */
export function parseMoney(raw: unknown): number | null {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (raw == null) return null;
  let s = String(raw).trim();
  if (!s) return null;

  const negative = /^\(.*\)$/.test(s) || s.startsWith("-");
  s = s.replace(/[()]/g, "").replace(/[^\d.,-]/g, "");

  // European style: 1.234,56
  if (/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(s)) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d+,\d{1,2}$/.test(s)) {
    s = s.replace(",", ".");
  } else {
    s = s.replace(/,/g, "");
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return negative ? -Math.abs(n) : n;
}

export function roundMoney(n: number, decimals = 2): number {
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}
