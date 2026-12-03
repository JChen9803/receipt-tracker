/** Input validation helpers shared by the routes and the OCR parser. */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidDate(value: string): boolean {
  const m = ISO_DATE.exec(value);
  if (!m) return false;
  return makeIsoDate(Number(m[1]), Number(m[2]), Number(m[3])) === value;
}

/** Builds YYYY-MM-DD, or returns null if the day doesn't exist (e.g. Feb 30). */
export function makeIsoDate(year: number, month: number, day: number): string | null {
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCFullYear() !== year || d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) {
    return null;
  }
  return d.toISOString().slice(0, 10);
}

/** Parses "$1,234.50" style input. Empty input is allowed and means "no total". */
export function parseMoney(value: unknown): { value: number | null; error?: string } {
  const text = String(value ?? "").trim().replace(/[$,]/g, "");
  if (!text) return { value: null };
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
    return { value: null, error: "Total must be a number like 12.34." };
  }
  return { value: Math.round(Number(text) * 100) / 100 };
}
