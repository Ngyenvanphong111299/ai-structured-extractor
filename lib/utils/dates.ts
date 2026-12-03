/**
 * Normalize common date formats to ISO YYYY-MM-DD.
 * Returns null if the value cannot be parsed confidently.
 */
export function normalizeDate(raw: unknown): string | null {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;

  // Already ISO
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // YYYY/MM/DD or YYYY.MM.DD
  let m = s.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));

  // MM/DD/YYYY or M/D/YY (US-style — prefer when month > 12 is impossible for day-first)
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/);
  if (m) {
    let year = Number(m[3]);
    if (year < 100) year += 2000;
    const a = Number(m[1]);
    const b = Number(m[2]);
    // If first > 12 → day-first (DD/MM/YYYY)
    if (a > 12) return iso(year, b, a);
    // If second > 12 → month-first (MM/DD/YYYY)
    if (b > 12) return iso(year, a, b);
    // Ambiguous — assume US MM/DD/YYYY (common in supplier emails)
    return iso(year, a, b);
  }

  // "March 5, 2024" / "5 Mar 2024" / "Mar 5 2024"
  const months: Record<string, number> = {
    jan: 1,
    january: 1,
    feb: 2,
    february: 2,
    mar: 3,
    march: 3,
    apr: 4,
    april: 4,
    may: 5,
    jun: 6,
    june: 6,
    jul: 7,
    july: 7,
    aug: 8,
    august: 8,
    sep: 9,
    sept: 9,
    september: 9,
    oct: 10,
    october: 10,
    nov: 11,
    november: 11,
    dec: 12,
    december: 12,
  };

  m = s.match(
    /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/,
  );
  if (m) {
    const month = months[m[1].toLowerCase()];
    if (month) return iso(Number(m[3]), month, Number(m[2]));
  }

  m = s.match(
    /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})$/,
  );
  if (m) {
    const month = months[m[2].toLowerCase()];
    if (month) return iso(Number(m[3]), month, Number(m[1]));
  }

  return null;
}

function iso(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year.toString().padStart(4, "0")}-${month
    .toString()
    .padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}
