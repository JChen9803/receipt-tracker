/** SQLite storage layer, using Node's built-in node:sqlite (no native addon to build). */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  type AskGroup, type AskRow, type AskSort, type Category, isReviewField, type LineItem, type Receipt, type ReceiptQuery, type ReceiptStatus,
  type ReceiptCounts, type ReviewField, type SummaryGroup, type SummaryRow,
} from "../shared/types.ts";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS receipts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    merchant    TEXT,
    date        TEXT,              -- ISO format YYYY-MM-DD
    total       REAL,
    currency    TEXT DEFAULT 'USD',
    category    TEXT DEFAULT 'Other',
    items       TEXT DEFAULT '[]', -- JSON list of {name, price}
    image_path  TEXT,
    image_hash  TEXT UNIQUE,       -- sha256, used for duplicate detection
    raw_text    TEXT,
    status      TEXT DEFAULT 'needs_review',  -- needs_review | confirmed
    created_at  TEXT DEFAULT CURRENT_TIMESTAMP
);

-- "Trader Joe's -> Groceries": remembered from user corrections
CREATE TABLE IF NOT EXISTS merchant_rules (
    merchant_key TEXT PRIMARY KEY,
    category     TEXT NOT NULL
);
`;

export interface NewReceipt {
  merchant?: string | null;
  date?: string | null;
  total?: number | null;
  currency?: string;
  category?: Category;
  items?: LineItem[];
  image_path?: string | null;
  image_hash?: string | null;
  raw_text?: string | null;
  status?: ReceiptStatus;
  flags?: ReviewField[];
}

/** ReceiptQuery plus filters only the server uses (for the assistant). */
export interface ReceiptFilters extends ReceiptQuery {
  /** Merchant name contains this. */
  merchant?: string | null;
  /** Merchant is exactly one of these. An empty list matches nothing; null or undefined means any. */
  merchants?: string[] | null;
  /** A line item's name contains this. */
  item?: string | null;
  sort?: AskSort | null;
  /** Leave out receipts in these categories. */
  exclude_categories?: Category[] | null;
}

export type ReceiptFields = Partial<Pick<Receipt, "merchant" | "date" | "total" | "currency" | "category" | "status" | "flags">>;

const UPDATABLE = new Set(["merchant", "date", "total", "currency", "category", "status", "flags"]);

/** Columns added after the first release, created on startup if an older database lacks them. */
const MIGRATIONS: [column: string, definition: string][] = [
  ["flags", "TEXT DEFAULT '[]'"], // JSON list of ReviewField
];

// Whitelist: never interpolate user input into SQL.
const GROUP_EXPRS: Record<SummaryGroup, string> = {
  month: "substr(date, 1, 7)",
  category: "category",
  merchant: "merchant",
};

export function isSummaryGroup(value: unknown): value is SummaryGroup {
  return typeof value === "string" && Object.hasOwn(GROUP_EXPRS, value);
}

type Row = Record<string, SQLInputValue>;

export class ReceiptDb {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(SCHEMA);
    const columns = new Set(
      (this.db.prepare("PRAGMA table_info(receipts)").all() as Row[]).map((c) => String(c.name)),
    );
    for (const [column, definition] of MIGRATIONS) {
      if (!columns.has(column)) this.db.exec(`ALTER TABLE receipts ADD COLUMN ${column} ${definition}`);
    }
  }

  close(): void {
    this.db.close();
  }

  insertReceipt(r: NewReceipt): number {
    const result = this.db
      .prepare(
        `INSERT INTO receipts
           (merchant, date, total, currency, category, items,
            image_path, image_hash, raw_text, status, flags)
         VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      )
      .run(
        r.merchant ?? null, r.date ?? null, r.total ?? null,
        r.currency ?? "USD", r.category ?? "Other", JSON.stringify(r.items ?? []),
        r.image_path ?? null, r.image_hash ?? null, r.raw_text ?? null,
        r.status ?? "needs_review", JSON.stringify(r.flags ?? []),
      );
    return Number(result.lastInsertRowid);
  }

  findByHash(imageHash: string): { id: number } | undefined {
    const row = this.db.prepare("SELECT id FROM receipts WHERE image_hash = ?").get(imageHash) as Row | undefined;
    return row ? { id: Number(row.id) } : undefined;
  }

  getReceipt(id: number): Receipt | null {
    const row = this.db.prepare("SELECT * FROM receipts WHERE id = ?").get(id) as Row | undefined;
    return row ? toReceipt(row) : null;
  }

  listReceipts(query: ReceiptFilters = {}): Receipt[] {
    const { where, args } = filterSql(query);
    let sql = `SELECT * FROM receipts WHERE ${where} ORDER BY ${LIST_ORDER[query.sort ?? "newest"]}`;
    if (query.limit && query.limit > 0) { sql += " LIMIT ?"; args.push(Math.floor(query.limit)); }
    return (this.db.prepare(sql).all(...args) as Row[]).map(toReceipt);
  }

  /** Total, count and average spent, overall (group "none") or per category, merchant or month.
   * Only receipts with a total count. Used by the assistant. */
  spendBy(group: AskGroup, filters: ReceiptFilters, sort: AskSort, limit: number): AskRow[] {
    const { where, args } = filterSql(filters);
    const expr = group === "none" ? "'All'" : GROUP_EXPRS[group];
    const order = sort === "lowest" ? "total ASC"
      : sort === "oldest" && group === "month" ? "label ASC"
      : sort === "newest" && group === "month" ? "label DESC"
      : "total DESC";
    const sql = `SELECT ${expr} AS label, ROUND(SUM(total), 2) AS total, COUNT(*) AS count, ROUND(AVG(total), 2) AS average
                 FROM receipts WHERE total IS NOT NULL ${group === "month" ? "AND date IS NOT NULL" : ""} AND ${where}
                 GROUP BY ${expr} ORDER BY ${order}, label ASC LIMIT ?`;
    return (this.db.prepare(sql).all(...args, Math.max(1, Math.floor(limit))) as Row[])
      .filter((r) => Number(r.count) > 0)
      .map((r) => ({
        label: r.label === null || r.label === undefined ? "Unknown" : String(r.label),
        total: Number(r.total),
        count: Number(r.count),
        average: Number(r.average),
      }));
  }

  /** Distinct stores, most-visited first, each with the category most of its receipts are in. */
  merchantStores(limit: number): { name: string; category: Category }[] {
    const rows = this.db.prepare(
      `SELECT merchant, category, COUNT(*) AS n FROM receipts WHERE merchant IS NOT NULL AND trim(merchant) != ''
       GROUP BY merchant, category`,
    ).all() as Row[];
    const stores = new Map<string, { name: string; category: Category; visits: number; top: number }>();
    for (const r of rows) {
      const name = String(r.merchant);
      const n = Number(r.n);
      const s = stores.get(name) ?? { name, category: r.category as Category, visits: 0, top: 0 };
      s.visits += n;
      if (n > s.top) { s.top = n; s.category = r.category as Category; }
      stores.set(name, s);
    }
    return [...stores.values()]
      .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name))
      .slice(0, limit)
      .map(({ name, category }) => ({ name, category }));
  }

  countReceipts(): ReceiptCounts {
    const row = this.db.prepare(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(status = 'needs_review'), 0) AS needs_review,
              COALESCE(SUM(status = 'confirmed'), 0) AS confirmed
       FROM receipts`,
    ).get() as Row;
    return { total: Number(row.total), needs_review: Number(row.needs_review), confirmed: Number(row.confirmed) };
  }

  updateReceipt(id: number, fields: ReceiptFields): void {
    const entries = Object.entries(fields).filter(([k]) => UPDATABLE.has(k));
    if (!entries.length) return;
    const sets = entries.map(([k]) => `${k} = ?`).join(", ");
    this.db
      .prepare(`UPDATE receipts SET ${sets} WHERE id = ?`)
      .run(...entries.map(([k, v]) => (k === "flags" ? JSON.stringify(v ?? []) : (v ?? null)) as SQLInputValue), id);
  }

  /** Deletes the receipt and returns its image filename, if there was one. */
  deleteReceipt(id: number): string | null {
    const row = this.db.prepare("SELECT image_path FROM receipts WHERE id = ?").get(id) as Row | undefined;
    this.db.prepare("DELETE FROM receipts WHERE id = ?").run(id);
    return row ? ((row.image_path as string | null) ?? null) : null;
  }

  getMerchantRule(merchantKey: string): Category | null {
    const row = this.db
      .prepare("SELECT category FROM merchant_rules WHERE merchant_key = ?")
      .get(merchantKey) as Row | undefined;
    return row ? (row.category as Category) : null;
  }

  setMerchantRule(merchantKey: string, category: Category): void {
    this.db
      .prepare(
        `INSERT INTO merchant_rules (merchant_key, category) VALUES (?, ?)
         ON CONFLICT(merchant_key) DO UPDATE SET category = excluded.category`,
      )
      .run(merchantKey, category);
  }

  /** Aggregate spending by month, category or merchant. */
  summarize(group: SummaryGroup, start?: string | null, end?: string | null): SummaryRow[] {
    const expr = GROUP_EXPRS[group];
    let sql = `SELECT ${expr} AS label, ROUND(SUM(total), 2) AS total, COUNT(*) AS count
               FROM receipts WHERE total IS NOT NULL AND date IS NOT NULL`;
    const args: SQLInputValue[] = [];
    if (start) { sql += " AND date >= ?"; args.push(start); }
    if (end) { sql += " AND date <= ?"; args.push(end); }
    sql += ` GROUP BY ${expr} ORDER BY ${group === "month" ? "label ASC" : "total DESC"}`;
    return (this.db.prepare(sql).all(...args) as Row[]).map((r) => ({
      label: String(r.label ?? ""),
      total: Number(r.total),
      count: Number(r.count),
    }));
  }
}

const LIST_ORDER: Record<AskSort, string> = {
  newest: "COALESCE(date, created_at) DESC, id DESC",
  oldest: "COALESCE(date, created_at) ASC, id ASC",
  highest: "total IS NULL, total DESC, id DESC",
  lowest: "total IS NULL, total ASC, id DESC",
};

/** "!" escapes LIKE wildcards, so searching "50%" means the text "50%". */
const likeArg = (s: string) => `%${s.replace(/[!%_]/g, (c) => `!${c}`)}%`;

/** WHERE clause for ReceiptQuery filters. Values are always bound parameters, never SQL text. */
function filterSql(query: ReceiptFilters): { where: string; args: SQLInputValue[] } {
  const parts = ["1=1"];
  const args: SQLInputValue[] = [];
  if (query.start) { parts.push("date >= ?"); args.push(query.start); }
  if (query.end) { parts.push("date <= ?"); args.push(query.end); }
  if (query.status) { parts.push("status = ?"); args.push(query.status); }
  if (query.category) { parts.push("category = ?"); args.push(query.category); }
  if (query.exclude_categories?.length) {
    parts.push(`category NOT IN (${query.exclude_categories.map(() => "?").join(", ")})`);
    args.push(...query.exclude_categories);
  }
  const q = query.q?.trim();
  if (q) {
    // Plain LIKE search over merchant, line items (stored as JSON text) and the total.
    const like = likeArg(q);
    parts.push("(merchant LIKE ? ESCAPE '!' OR items LIKE ? ESCAPE '!' OR printf('%.2f', total) LIKE ? ESCAPE '!')");
    args.push(like, like, like);
  }
  const merchant = query.merchant?.trim();
  if (merchant) { parts.push("merchant LIKE ? ESCAPE '!'"); args.push(likeArg(merchant)); }
  if (query.merchants) {
    parts.push(query.merchants.length ? `merchant IN (${query.merchants.map(() => "?").join(", ")})` : "0 = 1");
    args.push(...query.merchants);
  }
  const item = query.item?.trim();
  if (item) {
    // Items are stored as JSON; match only item names, not prices or keys.
    parts.push("EXISTS (SELECT 1 FROM json_each(receipts.items) WHERE json_extract(value, '$.name') LIKE ? ESCAPE '!')");
    args.push(likeArg(item));
  }
  return { where: parts.join(" AND "), args };
}

function toReceipt(row: Row): Receipt {
  return {
    id: Number(row.id),
    merchant: (row.merchant as string | null) ?? null,
    date: (row.date as string | null) ?? null,
    total: row.total === null || row.total === undefined ? null : Number(row.total),
    currency: (row.currency as string | null) ?? "USD",
    category: ((row.category as string | null) ?? "Other") as Category,
    items: JSON.parse((row.items as string | null) || "[]") as LineItem[],
    image_path: (row.image_path as string | null) ?? null,
    image_hash: (row.image_hash as string | null) ?? null,
    raw_text: (row.raw_text as string | null) ?? null,
    status: ((row.status as string | null) ?? "needs_review") as ReceiptStatus,
    flags: parseFlags(row.flags),
    created_at: String(row.created_at ?? ""),
  };
}

function parseFlags(value: SQLInputValue | undefined): ReviewField[] {
  try {
    const parsed: unknown = JSON.parse(String(value ?? "[]"));
    return Array.isArray(parsed) ? parsed.filter(isReviewField) : [];
  } catch {
    return [];
  }
}
