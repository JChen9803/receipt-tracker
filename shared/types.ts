/** Types and constants shared by the server and the React client. */

export const CATEGORIES = [
  "Groceries", "Dining", "Transport", "Shopping", "Health",
  "Entertainment", "Utilities", "Travel", "Other",
] as const;
export type Category = (typeof CATEGORIES)[number];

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

export type SummaryGroup = "month" | "category" | "merchant";

export interface SummaryRow {
  label: string;
  total: number;
  count: number;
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
