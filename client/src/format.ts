/** Display helpers: money, dates, months. Dates are YYYY-MM-DD strings, read as local calendar days. */
import type { SummaryRow } from "../../shared/types.ts";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

export function money(value: number, currency = "USD"): string {
  if (currency === "USD") return usd.format(value);
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** $612 instead of $612.40, for chart labels. */
export function moneyShort(value: number): string {
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

function localDay(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Today", "Yesterday", "Nov 28", or "Nov 28, 2025" for other years. */
export function relativeDay(iso: string | null): string {
  if (!iso) return "No date";
  const day = localDay(iso);
  const today = localDay(todayIso());
  const diff = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return day.toLocaleDateString("en-US", {
    month: "short", day: "numeric", ...(day.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function longDate(iso: string): string {
  return localDay(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Months are "YYYY-MM". */
export function currentMonth(): string {
  return todayIso().slice(0, 7);
}

export function isMonth(value: string | null): value is string {
  return !!value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthRange(month: string): { start: string; end: string } {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, "0")}` };
}

export function monthName(month: string, style: "long" | "short" = "long"): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-US", style === "long" ? { month: "long", year: "numeric" } : { month: "short" });
}

/** Percent change, or null when there's nothing to compare against. */
export function percentChange(now: number, before: number): number | null {
  if (!before) return null;
  return Math.round(((now - before) / before) * 100);
}

/** One bar per month for the charts, oldest first, with $0 for months without receipts.
 * `totals` is the API's month summary (label "YYYY-MM"). */
export function monthlySeries(first: string, count: number, totals: SummaryRow[]) {
  const byMonth = new Map(totals.map((r) => [r.label, r]));
  return Array.from({ length: count }, (_, i) => {
    const m = addMonths(first, i);
    const row = byMonth.get(m);
    return { label: m, short: monthName(m, "short"), total: row?.total ?? 0, parts: row?.parts ?? [] };
  });
}

/** Day divider labels: "Today", "Yesterday", "Sat, Dec 5", or "Sat, Dec 5, 2025" for other years. */
export function dayHeading(iso: string | null): string {
  if (!iso) return "No date";
  const day = localDay(iso);
  const today = localDay(todayIso());
  const diff = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return day.toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", ...(day.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}),
  });
}
