/** Types and constants shared by the server and the React client. */

export const CATEGORIES = [
  "Groceries", "Dining", "Transport", "Shopping", "Health",
  "Entertainment", "Housing", "Utilities", "Travel", "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

/** Big, regular costs (rent, power, internet). The charts leave them out unless "Include bills" is on,
 * so they don't dwarf everyday spending. */
export const BILL_CATEGORIES: readonly Category[] = ["Housing", "Utilities"];

export function isCategory(value: unknown): value is Category {
  return typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);
}

export type ReceiptStatus = "needs_review" | "confirmed";

/** Fields the parser can mark as "check this" on the review screen. */
export const REVIEW_FIELDS = ["merchant", "date", "total", "category"] as const;
export type ReviewField = (typeof REVIEW_FIELDS)[number];

export function isReviewField(value: unknown): value is ReviewField {
  return typeof value === "string" && (REVIEW_FIELDS as readonly string[]).includes(value);
}

export interface LineItem {
  name: string;
  price: number;
}

export interface Receipt {
  id: number;
  merchant: string | null;
  date: string | null; // ISO YYYY-MM-DD
  total: number | null;
  currency: string;
  category: Category;
  items: LineItem[];
  image_path: string | null;
  image_hash: string | null;
  raw_text: string | null;
  status: ReceiptStatus;
  /** Fields the parser wasn't sure about. Cleared when the receipt is confirmed. */
  flags: ReviewField[];
  created_at: string;
}

/** Filters for GET /api/receipts. All optional. */
export interface ReceiptQuery {
  start?: string | null;
  end?: string | null;
  /** Matches merchant names, line items and totals. */
  q?: string | null;
  status?: ReceiptStatus | null;
  category?: Category | null;
  limit?: number | null;
  /** Newest first unless set. */
  sort?: AskSort | null;
}

/** GET /api/status: what reads receipts right now. */
export interface ParserStatus {
  /** ready: works. fallback: primary reader is down, OCR is used. unavailable: nothing works. */
  state: "ready" | "fallback" | "unavailable";
  /** Short label, e.g. "Local model ready". */
  label: string;
  /** One sentence for the Settings page. */
  detail: string;
  parser: string;
  model?: string;
  host?: string;
  /** Where the model ran last, if it's loaded. */
  processor?: "GPU" | "CPU" | "CPU + GPU" | null;
}

export type SummaryGroup = "month" | "day" | "category" | "merchant" | "item";

export interface SummaryRow {
  label: string;
  total: number;
  count: number;
  /** Merchant rows only: the category most of that merchant's receipts are in. */
  category?: Category;
  /** Item rows only: the price the first and the latest time it was bought. */
  firstPrice?: number | null;
  lastPrice?: number | null;
  /** Item rows only: on average, how many days apart it's bought (null if bought on one day only). */
  everyDays?: number | null;
  /** Item rows only: the merchant it's bought from most often. */
  merchant?: string | null;
  /** Month rows only: that month's spending per category, largest first. */
  parts?: { label: string; total: number }[];
}

/** Response from POST /api/receipts. `warning` is set when parsing failed. */
export interface UploadResult {
  receipt: Receipt;
  warning?: string;
}

/** Body for PATCH /api/receipts/:id. */
export interface ReceiptUpdate {
  merchant: string;
  date: string;
  total: string;
  category: string;
}

/** Body for POST /api/receipts/manual: a receipt typed in by hand, no photo.
 * An empty category means "pick one from the merchant". */
export interface ManualReceipt extends ReceiptUpdate {
  items: { name: string; price: string }[];
}

// ---------- users and sign-in ----------

/** admin: can add users. user: a normal account. Everyone only sees their own receipts. */
export const USER_TYPES = ["admin", "user"] as const;
export type UserType = (typeof USER_TYPES)[number];

export function isUserType(value: unknown): value is UserType {
  return typeof value === "string" && (USER_TYPES as readonly string[]).includes(value);
}

export interface User {
  id: number;
  username: string;
  type: UserType;
  created_at: string;
  /** The demo account: made-up receipts, and nothing can be changed. */
  demo?: boolean;
}

/** GET /api/auth/session: who is signed in, and whether the first (admin) account still needs creating. */
export interface AuthState {
  user: User | null;
  needsSetup: boolean;
  /** Whether the sign-in page offers the demo (DEMO=off hides it). */
  demoAvailable: boolean;
  /** A demo-only copy (DEMO_ONLY=on): no accounts, no sign-in page, no Ask; visitors go straight into the demo. */
  demoOnly: boolean;
}

/** Body for login, setup and adding a user. */
export interface Credentials {
  username: string;
  password: string;
}

export interface NewUser extends Credentials {
  type: UserType;
}

export interface PasswordChange {
  current: string;
  next: string;
}

export const MIN_PASSWORD_LENGTH = 8;

export interface ApiError {
  error: string;
  /** For duplicate uploads: the id of the receipt that already exists. */
  id?: number;
}

/** How many receipts there are, by status (GET /api/receipts/count). */
export interface ReceiptCounts {
  total: number;
  needs_review: number;
  confirmed: number;
}

// ---------- assistant ("Ask") ----------

export const ASK_METRICS = ["total", "count", "average", "list"] as const;
export const ASK_GROUPS = ["none", "category", "merchant", "month"] as const;
export const ASK_SORTS = ["highest", "lowest", "newest", "oldest"] as const;
export type AskMetric = (typeof ASK_METRICS)[number];
export type AskGroup = (typeof ASK_GROUPS)[number];
export type AskSort = (typeof ASK_SORTS)[number];

/** What the model understood the question to ask for. The server runs it; the model never writes SQL. */
export interface AskPlan {
  metric: AskMetric;
  group_by: AskGroup;
  start: string | null;
  end: string | null;
  category: Category | null;
  /** "excluding utilities", "not counting travel". */
  exclude_categories: Category[];
  merchant: string | null;
  /** A kind of store the question asks about ("coffee shop"), with the user's stores the model matched to it. */
  store_kind: string | null;
  merchants: string[];
  item: string | null;
  sort: AskSort;
  limit: number;
}

export interface AskRow {
  label: string;
  total: number;
  count: number;
  average: number;
}

/** The number a row stands for in an answer: how many receipts, the average, or the total spent. */
export function metricValue(metric: AskMetric, row: AskRow): number {
  return metric === "count" ? row.count : metric === "average" ? row.average : row.total;
}

export interface AskResult {
  question: string;
  answer: string;
  /** "model": written by the local model and every dollar amount checked against the data.
   * "computed": the model's wording didn't check out (or wasn't needed), so the server wrote it. */
  answered_by: "model" | "computed";
  /** False when the question isn't about receipts or spending. */
  understood: boolean;
  plan: AskPlan;
  /** The plan in words, e.g. "Total spent · Dining · Nov 1 – Nov 30, 2026". */
  description: string[];
  rows: AskRow[];
  receipts: Receipt[];
}
