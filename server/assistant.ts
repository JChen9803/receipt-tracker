/** "Ask": answers questions about spending in plain English.
 *
 * The local model never touches the database. It does two small jobs:
 *   1. turn the question into an AskPlan (structured output, checked here field by field);
 *   2. word the answer from the numbers the server computed.
 * The server runs the plan with fixed, parameterized SQL, and every dollar amount in the
 * model's wording must match the data. If it doesn't, a plain computed sentence is used instead.
 */
import {
  ASK_GROUPS, ASK_METRICS, ASK_SORTS, type AskPlan, type AskResult, type AskRow, CATEGORIES, isCategory,
  type Receipt,
} from "../shared/types.ts";
import type { ReceiptDb, ReceiptFilters } from "./db.ts";
import type { ChatMessage } from "./parsers/ollama.ts";
import { isValidDate, makeIsoDate } from "./validate.ts";

/** One JSON-mode chat call (chatJson bound to an Ollama config, or a fake in tests). */
export type ChatFn = (messages: ChatMessage[], format: object) => Promise<unknown>;

/** The model couldn't be reached, so the question can't be understood. */
export class AssistantUnavailableError extends Error {}

export const MAX_QUESTION_LENGTH = 300;
const MAX_LIMIT = 50;
const RECEIPTS_SHOWN = 50;

export const PERIODS = [
  "all_time", "this_month", "last_month", "this_year", "last_year",
  "last_7_days", "last_30_days", "last_90_days", "named_month", "named_year", "custom",
] as const;
const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;
type Period = (typeof PERIODS)[number];

export const PLAN_SCHEMA = {
  type: "object",
  properties: {
    about_spending: { type: "boolean", description: "false if the question isn't about the user's receipts or spending" },
    metric: { type: "string", enum: [...ASK_METRICS] },
    group_by: { type: "string", enum: [...ASK_GROUPS] },
    period: { type: "string", enum: [...PERIODS] },
    month: { type: "string", enum: ["none", ...MONTH_NAMES], description: "only when period is named_month" },
    year: { type: ["integer", "null"], description: "only when the question names a year" },
    start: { type: ["string", "null"], description: "YYYY-MM-DD, only when period is custom" },
    end: { type: ["string", "null"], description: "YYYY-MM-DD, only when period is custom" },
    category: { type: "string", enum: ["Any", ...CATEGORIES] },
    exclude_categories: { type: "array", items: { type: "string", enum: [...CATEGORIES] } },
    merchant: { type: ["string", "null"] },
    store_kind: { type: ["string", "null"] },
    item: { type: ["string", "null"] },
    sort: { type: "string", enum: [...ASK_SORTS] },
    limit: { type: "integer" },
  },
  required: ["about_spending", "metric", "group_by", "period", "month", "year", "start", "end", "category", "exclude_categories", "merchant", "store_kind", "item", "sort", "limit"],
} as const;

const ANSWER_SCHEMA = {
  type: "object",
  properties: { answer: { type: "string" } },
  required: ["answer"],
} as const;

/** How many stores (name and category) the store-matching step sees, most-visited first. Each costs
 * about 22 tokens, and Ollama runs this model with a 4,096-token context by default; going past it
 * silently drops the start of the prompt (the instructions). 100 stores is about 2,300 tokens. */
const STORES_IN_PROMPT = 100;

function planPrompt(today: string): string {
  return `You turn questions about a person's receipts into a query plan. Today is ${today} (${weekday(today)}).

Fields:
- about_spending: false for anything that isn't about their receipts, purchases or spending.
- metric: "total" (how much spent), "count" (how many receipts or purchases), "average" (average per receipt), or "list" (show specific receipts, e.g. "biggest purchase", "show my last 5 receipts", "when did I last buy X").
- group_by: "none", or "category" / "merchant" / "month" for questions like "which category...", "where do I spend the most", "by month". Use "none" with metric "list".
- period: the time range. No time mentioned means "all_time". A month by name ("in October") is "named_month" with month set (and year only if the question says one). A year by number ("in 2025") is "named_year" with year set. Use "custom" with start and end (YYYY-MM-DD) only for exact dates. Otherwise month is "none" and year, start and end are null.
- category: one of ${CATEGORIES.join(", ")} only if the question asks about a kind of spending (coffee, restaurants and fast food are Dining; gas, rides and parking are Transport). Use "Any" when the question names a store or product, or no kind of spending.
- exclude_categories: categories the question says to leave out ("excluding utilities", "not counting travel", "other than groceries", "besides rent"). Else an empty list.
- merchant: part of a store name if the question names one specific store, e.g. "costco". Else null.
- store_kind: if the question asks about a type of store or place rather than a named one (coffee shops, gas stations, fast food, pharmacies), a short name for that type, e.g. "coffee shop". Else null.
- item: a product name if the question asks about a specific product, e.g. "milk". Else null.
- sort: "highest" or "lowest" for biggest/smallest; "newest" or "oldest" for most recent/first. Default "highest" when grouping, "newest" for lists.
- limit: how many results to show. Default 10; 1 for "the biggest", "the most", "the last time".

Examples (today is ${today}):
"How much did I spend on dining last month?" -> metric total, group_by none, period last_month, category Dining
"Where do I spend the most?" -> metric total, group_by merchant, period all_time, sort highest, limit 5
"What was my biggest purchase this year?" -> metric list, period this_year, sort highest, limit 1
"What was my biggest purchase, excluding utilities?" -> metric list, period all_time, category Any, exclude_categories [Utilities], sort highest, limit 1
"Which coffee shop did I spend the most at?" -> metric total, group_by merchant, store_kind "coffee shop", sort highest, limit 5
"How many times did I go to Starbucks?" -> metric count, merchant "starbucks", period all_time
"When did I last buy milk?" -> metric list, item "milk", sort newest, limit 1
"What did I spend on groceries in October?" -> metric total, period named_month, month October, year null, category Groceries
"Spending by month" -> metric total, group_by month, sort newest, limit 12
"What's the weather?" -> about_spending false`;
}

/** Picks which of the user's stores are a kind of place ("coffee shop"). Kept separate from the
 * plan because one focused question is much easier for a small model than a field buried in it.
 * (Telling it "return an empty list if none fit" made it return an empty list every time.) */
function storeMatchPrompt(kind: string): string {
  return `The user asked about their spending at: ${kind}.
You get the stores in their receipts, each with the category the user filed its receipts under.
List every store whose main business is a ${kind}, using what you know about these businesses.
The filed category is a strong hint: a store filed under Groceries is a grocery store, even if the chain also runs pharmacies or gas stations. A store filed under Utilities is a bill, not a shop.`;
}

function answerPrompt(): string {
  return `You answer a question about the user's spending, using only the data given.
- One to three short, friendly sentences. Speak to the user as "you".
- Use only numbers that appear in the data. Don't calculate new amounts or percentages.
- Only describe what's in the data. If the question asks for something it doesn't cover (a comparison with another period, a share or percentage, days of the week, an item's own price), say what the data shows and that you can't answer that part.
- If a note is given, follow it.
- Write money like $1,234.56. Write dates like Nov 4, 2026.
- If there are several results (by store, category or month), mention up to three of them in order.
- If the data is a list of receipts, mention the most relevant one or two.`;
}

export class Assistant {
  constructor(
    private db: ReceiptDb,
    private chat: ChatFn,
    private today: () => string = localToday,
  ) {}

  async ask(rawQuestion: string): Promise<AskResult> {
    const question = rawQuestion.trim().slice(0, MAX_QUESTION_LENGTH);
    const today = this.today();

    let rawPlan: unknown;
    try {
      rawPlan = await this.chat(
        [{ role: "system", content: planPrompt(today) }, { role: "user", content: question }],
        PLAN_SCHEMA,
      );
    } catch (err) {
      throw new AssistantUnavailableError(err instanceof Error ? err.message : String(err));
    }

    const { plan, understood } = normalizePlan(rawPlan, today, question);
    if (!understood) {
      return {
        question, plan, description: [], rows: [], receipts: [], understood: false, answered_by: "computed",
        answer: "I can only answer questions about your receipts and spending. Try something like “How much did I spend on dining last month?”",
      };
    }

    if (plan.store_kind) plan.merchants = await this.matchStores(plan.store_kind);

    let { rows, receipts } = this.run(plan);
    // A store or item search already says what to look for; a category the model added on top
    // (e.g. "Dunkin" + Other) shouldn't hide the answer.
    if (!rows.length && !receipts.length && plan.category && (plan.merchant || plan.item || plan.store_kind)) {
      plan.category = null;
      ({ rows, receipts } = this.run(plan));
    }
    const description = describePlan(plan);

    const base = { question, plan, description, rows, receipts, understood: true };
    const fallback = computedAnswer(plan, rows, receipts);
    if (!rows.length && !receipts.length) return { ...base, answer: fallback, answered_by: "computed" };

    try {
      const data = {
        question,
        what_was_looked_up: description,
        ...(plan.metric === "list" ? {} : { results: rows }),
        overall: plan.metric === "list" ? rows[0] ?? null : undefined,
        note: plan.item
          ? `These are whole receipts that include "${plan.item}". Their totals are for everything on the receipt, not the item's own price.`
          : undefined,
        receipts: receipts.slice(0, 10).map((r) => ({ merchant: r.merchant, date: r.date, total: r.total, category: r.category })),
      };
      const reply = await this.chat(
        [{ role: "system", content: answerPrompt() }, { role: "user", content: JSON.stringify(data) }],
        ANSWER_SCHEMA,
      );
      const text = typeof (reply as { answer?: unknown })?.answer === "string" ? (reply as { answer: string }).answer.trim() : "";
      if (text && text.length <= 600 && amountsCheckOut(text, rows, receipts)) {
        return { ...base, answer: text, answered_by: "model" };
      }
    } catch (err) {
      console.error("assistant answer step failed", err);
    }
    return { ...base, answer: fallback, answered_by: "computed" };
  }

  /** The user's stores (name + category only) that the model says are this kind of place. */
  private async matchStores(kind: string): Promise<string[]> {
    const stores = this.db.merchantStores(STORES_IN_PROMPT);
    if (!stores.length) return [];
    const names = stores.map((st) => st.name);
    let reply: unknown;
    try {
      reply = await this.chat(
        [{ role: "system", content: storeMatchPrompt(kind) }, { role: "user", content: JSON.stringify(stores) }],
        { type: "object", properties: { matches: { type: "array", items: { type: "string", enum: names } } }, required: ["matches"] },
      );
    } catch (err) {
      throw new AssistantUnavailableError(err instanceof Error ? err.message : String(err));
    }
    // Only names that really are in the user's receipts; the model can't add stores or SQL here.
    const known = new Set(names);
    const matches = (reply as { matches?: unknown })?.matches;
    return Array.isArray(matches) ? [...new Set(matches.filter((m): m is string => typeof m === "string" && known.has(m)))] : [];
  }

  private run(plan: AskPlan): { rows: AskRow[]; receipts: Receipt[] } {
    const filters: ReceiptFilters = {
      start: plan.start, end: plan.end, category: plan.category, exclude_categories: plan.exclude_categories,
      merchant: plan.merchant, merchants: plan.store_kind ? plan.merchants : null, item: plan.item,
    };
    if (plan.metric === "list") {
      return {
        rows: this.db.spendBy("none", filters, "highest", 1),
        receipts: this.db.listReceipts({ ...filters, sort: plan.sort, limit: plan.limit }),
      };
    }
    return {
      rows: this.db.spendBy(plan.group_by, filters, plan.sort, plan.group_by === "none" ? 1 : plan.limit),
      receipts: this.db.listReceipts({ ...filters, sort: "newest", limit: RECEIPTS_SHOWN }),
    };
  }
}

// ---------- plan ----------

const pick = <T extends string>(allowed: readonly T[], value: unknown, fallback: T): T =>
  typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;

const shortText = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s+/g, " ").slice(0, 60);
  return s && !/^(null|none|any|all)$/i.test(s) ? s : null;
};

/** Turns whatever the model returned into a safe, complete plan. */
export function normalizePlan(raw: unknown, today: string, question = ""): { plan: AskPlan; understood: boolean } {
  const a = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const metric = pick(ASK_METRICS, a.metric, "total");
  const group_by = metric === "list" ? "none" : pick(ASK_GROUPS, a.group_by, "none");
  const { start, end } = resolvePeriod(pick(PERIODS, a.period, "all_time"), a, today);
  const defaultSort = metric === "list" || group_by === "month" ? "newest" : "highest";
  // Small models reach for "Other" when nothing fits; only filter by it when the user said "other"
  // (but not "other than ...", which is an exclusion).
  const category = isCategory(a.category) && (a.category !== "Other" || /\bother\b(?!\s+than)/i.test(question)) ? a.category : null;
  const limitNum = typeof a.limit === "number" && Number.isFinite(a.limit) ? Math.floor(a.limit) : 10;
  return {
    understood: a.about_spending !== false,
    plan: {
      metric,
      group_by,
      start,
      end,
      category,
      exclude_categories: Array.isArray(a.exclude_categories)
        ? [...new Set(a.exclude_categories.filter(isCategory))].filter((c) => c !== category)
        : [],
      merchant: shortText(a.merchant),
      store_kind: shortText(a.store_kind),
      merchants: [], // filled in by the store-matching step
      item: shortText(a.item),
      sort: pick(ASK_SORTS, a.sort, defaultSort),
      limit: Math.min(MAX_LIMIT, Math.max(1, limitNum)),
    },
  };
}

/** Date ranges are computed here, not by the model, so "last month" is always right. */
export function resolvePeriod(period: Period, a: Record<string, unknown>, today: string): { start: string | null; end: string | null } {
  const [y, m, d] = today.split("-").map(Number);
  const iso = (year: number, month: number, day: number) => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  const daysAgo = (n: number) => iso(y, m, d - n + 1);
  switch (period) {
    case "this_month": return { start: iso(y, m, 1), end: today };
    case "last_month": return { start: iso(y, m - 1, 1), end: iso(y, m, 0) };
    case "this_year": return { start: `${y}-01-01`, end: today };
    case "last_year": return { start: `${y - 1}-01-01`, end: `${y - 1}-12-31` };
    case "last_7_days": return { start: daysAgo(7), end: today };
    case "last_30_days": return { start: daysAgo(30), end: today };
    case "last_90_days": return { start: daysAgo(90), end: today };
    case "named_month": {
      // "October" with no year means the most recent October that has started.
      const month = MONTH_NAMES.indexOf(a.month as (typeof MONTH_NAMES)[number]) + 1;
      if (!month) return { start: null, end: null };
      const year = namedYear(a.year) ?? (month > m ? y - 1 : y);
      return { start: iso(year, month, 1), end: iso(year, month + 1, 0) };
    }
    case "named_year": {
      const year = namedYear(a.year);
      return year ? { start: `${year}-01-01`, end: `${year}-12-31` } : { start: null, end: null };
    }
    case "custom": {
      const valid = (v: unknown) => (typeof v === "string" && isValidDate(v) ? v : null);
      let start = valid(a.start);
      let end = valid(a.end);
      if (start && end && start > end) [start, end] = [end, start];
      return { start, end };
    }
    default: return { start: null, end: null };
  }
}

const namedYear = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 1990 && v <= 2100 ? v : null;

// ---------- words ----------

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

function formatMonth(label: string): string {
  const [y, m] = label.split("-").map(Number);
  return m ? `${MONTHS[m - 1]} ${y}` : label;
}

export function money(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function dateRange(start: string | null, end: string | null): string | null {
  if (start && end) return `${formatDate(start)} – ${formatDate(end)}`;
  if (start) return `Since ${formatDate(start)}`;
  if (end) return `Until ${formatDate(end)}`;
  return null;
}

const METRIC_LABELS = { total: "Total spent", count: "Number of receipts", average: "Average receipt", list: "Receipts" } as const;
const GROUP_LABELS = { none: null, category: "By category", merchant: "By store", month: "By month" } as const;

/** The plan as short chips, so the user can see what was looked up. */
export function describePlan(plan: AskPlan): string[] {
  return [
    METRIC_LABELS[plan.metric],
    GROUP_LABELS[plan.group_by],
    plan.category,
    plan.exclude_categories.length ? `Not ${plan.exclude_categories.join(", ")}` : null,
    plan.merchant && `Store: “${plan.merchant}”`,
    plan.store_kind && `${capitalize(plan.store_kind)}: ${plan.merchants.length ? plan.merchants.join(", ") : "none found"}`,
    plan.item && `Item: “${plan.item}”`,
    dateRange(plan.start, plan.end) ?? "All time",
  ].filter((s): s is string => !!s);
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

function scope(plan: AskPlan): string {
  const parts: string[] = [];
  if (plan.category) parts.push(`on ${plan.category}`);
  if (plan.exclude_categories.length) parts.push(`excluding ${plan.exclude_categories.join(" and ")}`);
  if (plan.merchant) parts.push(`at “${plan.merchant}”`);
  if (plan.store_kind) parts.push(plan.merchants.length ? `at ${plan.merchants.join(" or ")}` : `at any “${plan.store_kind}”`);
  if (plan.item) parts.push(`on receipts that include “${plan.item}”`);
  const range = dateRange(plan.start, plan.end);
  if (range) parts.push(plan.start && plan.end ? `from ${formatDate(plan.start)} to ${formatDate(plan.end)}` : range.toLowerCase());
  return parts.length ? ` ${parts.join(" ")}` : "";
}

/** A plain sentence from the numbers, used when the model's wording isn't needed or doesn't check out. */
export function computedAnswer(plan: AskPlan, rows: AskRow[], receipts: Receipt[]): string {
  const where = scope(plan);
  if (!rows.length && !receipts.length) return `I didn't find any receipts${where}.`;
  const label = (r: AskRow) => (plan.group_by === "month" ? formatMonth(r.label) : r.label);
  const value = (r: AskRow) =>
    plan.metric === "count" ? plural(r.count, "receipt") : plan.metric === "average" ? `${money(r.average)} on average` : money(r.total);

  if (plan.metric === "list") {
    const top = receipts[0];
    const first = top
      ? ` ${plan.sort === "highest" ? "The biggest" : plan.sort === "lowest" ? "The smallest" : plan.sort === "oldest" ? "The first" : "The most recent"} is ${top.merchant ?? "an unnamed receipt"}${top.total !== null ? ` for ${money(top.total)}` : ""}${top.date ? ` on ${formatDate(top.date)}` : ""}.`
      : "";
    const overall = rows[0];
    const count = overall ? ` (${plural(overall.count, "receipt")}, ${money(overall.total)} in all)` : "";
    return `Here's what I found${where}${count}.${first}`;
  }
  if (plan.group_by === "none") {
    const r = rows[0];
    if (!r) return `I didn't find any receipts with a total${where}.`;
    if (plan.metric === "count") return `You have ${plural(r.count, "receipt")}${where}.`;
    if (plan.metric === "average") return `Your average receipt${where} was ${money(r.average)}, across ${plural(r.count, "receipt")}.`;
    return `You spent ${money(r.total)}${where}, across ${plural(r.count, "receipt")}.`;
  }
  const [top, ...rest] = rows;
  const then = rest.slice(0, 2).map((r) => `${label(r)} (${value(r)})`).join(" and ");
  const lead = plan.group_by === "month" ? "" : plan.sort === "lowest" ? "The least was " : "The most was ";
  return `${GROUP_LABELS[plan.group_by]}${where}: ${lead}${label(top)} at ${value(top)}${then ? `, then ${then}` : ""}.`;
}

/** Every dollar amount in the model's answer must be one the server computed. The server computes no
 * percentages, so any percentage in the answer was made up. */
export function amountsCheckOut(text: string, rows: AskRow[], receipts: Receipt[]): boolean {
  if (/\d\s*%|\bper\s?cent/i.test(text)) return false;
  const cents = (n: number) => Math.round(n * 100);
  const allowed = new Set<number>();
  for (const r of rows) { allowed.add(cents(r.total)); allowed.add(cents(r.average)); }
  for (const r of receipts) if (r.total !== null) allowed.add(cents(r.total));
  allowed.add(cents(rows.reduce((s, r) => s + r.total, 0)));
  for (const match of text.matchAll(/\$\s?(\d[\d,]*(?:\.\d+)?)/g)) {
    const n = Number(match[1].replace(/,/g, ""));
    if (!Number.isFinite(n) || !allowed.has(cents(n))) return false;
  }
  return true;
}

// ---------- dates ----------

/** Today's date where the server runs (set TZ in Docker to change it). */
export function localToday(): string {
  const d = new Date();
  return makeIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate())!;
}

function weekday(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}
