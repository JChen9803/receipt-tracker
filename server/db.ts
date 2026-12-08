/** SQLite storage layer, using Node's built-in node:sqlite (no native addon to build). */
import { existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import {
  type AskGroup, type AskRow, type AskSort, BILL_CATEGORIES, type Category, isReviewField, type LineItem, type Receipt, type ReceiptQuery, type ReceiptStatus,
  type ReceiptCounts, type ReviewField, type SummaryGroup, type SummaryRow, type User, type UserType,
} from "../shared/types.ts";

const SCHEMA = `
-- People who can sign in. type: admin (can add users) or user.
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,     -- scrypt, see server/auth.ts
    type          TEXT NOT NULL DEFAULT 'user' CHECK (type IN ('admin', 'user')),
    created_at    TEXT DEFAULT CURRENT_TIMESTAMP
);

-- Signed-in browsers. id is the sha256 of the cookie's token, so the database alone can't be used to sign in.
CREATE TABLE IF NOT EXISTS sessions (
    id          TEXT PRIMARY KEY,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at  TEXT NOT NULL       -- ISO timestamp
);

CREATE TABLE IF NOT EXISTS receipts (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    merchant    TEXT,
    date        TEXT,              -- ISO format YYYY-MM-DD
    total       REAL,
    currency    TEXT DEFAULT 'USD',
    category    TEXT DEFAULT 'Other',
    items       TEXT DEFAULT '[]', -- JSON list of {name, price}
    image_path  TEXT,
    image_hash  TEXT,              -- sha256, used for duplicate detection (per user)
    raw_text    TEXT,
    status      TEXT DEFAULT 'needs_review',  -- needs_review | confirmed
    created_at  TEXT DEFAULT CURRENT_TIMESTAMP,
    flags       TEXT DEFAULT '[]', -- JSON list of ReviewField
    user_id     INTEGER REFERENCES users(id)  -- NULL only for receipts from before sign-in existed, until setup claims them
);

-- "Trader Joe's -> Groceries": remembered from each user's own corrections
CREATE TABLE IF NOT EXISTS merchant_rules (
    user_id      INTEGER REFERENCES users(id),
    merchant_key TEXT NOT NULL,
    category     TEXT NOT NULL,
    UNIQUE (user_id, merchant_key)
);
`;

/** Created after any migration, since older databases don't have user_id until then. */
const INDEXES = `
CREATE UNIQUE INDEX IF NOT EXISTS receipts_user_hash ON receipts(user_id, image_hash);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
`;

/** Receipt columns from before users existed, copied over when an older table is rebuilt. */
const OLD_RECEIPT_COLUMNS =
  "id, merchant, date, total, currency, category, items, image_path, image_hash, raw_text, status, created_at, flags";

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
  /** Defaults to now. */
  created_at?: string;
}

/** The made-up account behind the sign-in page's demo button (see server/demo.ts). It has no usable password. */
export const DEMO_USERNAME = "demo";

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
  /** Only receipts that have a date. */
  dated?: boolean;
}

type ReceiptFields = Partial<Pick<Receipt, "merchant" | "date" | "total" | "currency" | "category" | "status" | "flags">>;

const UPDATABLE = new Set(["merchant", "date", "total", "currency", "category", "status", "flags"]);

// Whitelist: never interpolate user input into SQL.
const GROUP_EXPRS: Record<Exclude<SummaryGroup, "item">, string> = {
  month: "substr(date, 1, 7)",
  day: "date",
  category: "category",
  merchant: "merchant",
};

export function isSummaryGroup(value: unknown): value is SummaryGroup {
  return value === "item" || (typeof value === "string" && Object.hasOwn(GROUP_EXPRS, value));
}

type Row = Record<string, SQLInputValue>;

/** The database: users and sign-in sessions here; receipts through forUser(), which only sees that user's rows. */
export class ReceiptDb {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    const existed = path !== ":memory:" && existsSync(path);
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA foreign_keys = ON");
    this.db.exec(SCHEMA);
    this.migrate(existed ? path : null);
    this.db.exec(INDEXES);
  }

  /** Brings a database from an older version up to date. `path` is set for an existing file, which is backed up first. */
  private migrate(path: string | null): void {
    const columns = (table: string) =>
      new Set((this.db.prepare(`PRAGMA table_info(${table})`).all() as Row[]).map((c) => String(c.name)));

    // Review flags (added after the first release).
    if (!columns("receipts").has("flags")) this.db.exec("ALTER TABLE receipts ADD COLUMN flags TEXT DEFAULT '[]'");

    // Users: receipts and merchant rules get a user_id. Rebuilt (not altered) so duplicate detection becomes per user.
    const receiptsNeedUser = !columns("receipts").has("user_id");
    const rulesNeedUser = !columns("merchant_rules").has("user_id");
    if (!receiptsNeedUser && !rulesNeedUser) return;
    if (path) {
      const backup = `${path}.before-users.bak`;
      if (!existsSync(backup)) this.db.prepare("VACUUM INTO ?").run(backup);
    }
    this.db.exec("PRAGMA foreign_keys = OFF");
    this.db.exec("BEGIN");
    try {
      if (receiptsNeedUser) {
        const definition = SCHEMA.slice(SCHEMA.indexOf("CREATE TABLE IF NOT EXISTS receipts"), SCHEMA.indexOf("-- \"Trader Joe's"))
          .replace("CREATE TABLE IF NOT EXISTS receipts", "CREATE TABLE receipts_new");
        this.db.exec(definition);
        this.db.exec(`INSERT INTO receipts_new (${OLD_RECEIPT_COLUMNS}) SELECT ${OLD_RECEIPT_COLUMNS} FROM receipts`);
        this.db.exec("DROP TABLE receipts");
        this.db.exec("ALTER TABLE receipts_new RENAME TO receipts");
      }
      if (rulesNeedUser) {
        this.db.exec(`CREATE TABLE merchant_rules_new (
          user_id INTEGER REFERENCES users(id), merchant_key TEXT NOT NULL, category TEXT NOT NULL, UNIQUE (user_id, merchant_key))`);
        this.db.exec("INSERT INTO merchant_rules_new (merchant_key, category) SELECT merchant_key, category FROM merchant_rules");
        this.db.exec("DROP TABLE merchant_rules");
        this.db.exec("ALTER TABLE merchant_rules_new RENAME TO merchant_rules");
      }
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    } finally {
      this.db.exec("PRAGMA foreign_keys = ON");
    }
  }

  close(): void {
    this.db.close();
  }

  /** Receipts and merchant rules belonging to one user. */
  forUser(userId: number): UserReceipts {
    return new UserReceipts(this.db, userId);
  }

  // ---------- users ----------

  /** Real accounts, not counting the demo. */
  userCount(): number {
    return Number((this.db.prepare("SELECT COUNT(*) AS n FROM users WHERE username != ?").get(DEMO_USERNAME) as Row).n);
  }

  /** The demo account, created the first time it's needed. "!" is not a password hash, so no password signs in to it. */
  demoUser(): User {
    this.db.prepare("INSERT INTO users (username, password_hash, type) VALUES (?, '!', 'user') ON CONFLICT(username) DO NOTHING")
      .run(DEMO_USERNAME);
    return this.findLogin(DEMO_USERNAME)!.user;
  }

  /** Adds a user. Returns null if the username is taken (names are compared ignoring case). */
  createUser(username: string, passwordHash: string, type: UserType): User | null {
    const result = this.db
      .prepare("INSERT INTO users (username, password_hash, type) VALUES (?, ?, ?) ON CONFLICT(username) DO NOTHING")
      .run(username, passwordHash, type);
    return result.changes ? this.getUser(Number(result.lastInsertRowid)) : null;
  }

  /** First-run setup: the first account is an admin, and it gets every receipt and rule from before sign-in existed.
   * Returns null if a user already exists. */
  createFirstAdmin(username: string, passwordHash: string): User | null {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      if (this.userCount() > 0) { this.db.exec("ROLLBACK"); return null; }
      const user = this.createUser(username, passwordHash, "admin")!;
      this.db.prepare("UPDATE receipts SET user_id = ? WHERE user_id IS NULL").run(user.id);
      this.db.prepare("UPDATE merchant_rules SET user_id = ? WHERE user_id IS NULL").run(user.id);
      this.db.exec("COMMIT");
      return user;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  getUser(id: number): User | null {
    const row = this.db.prepare("SELECT id, username, type, created_at FROM users WHERE id = ?").get(id) as Row | undefined;
    return row ? toUser(row) : null;
  }

  /** The user and their password hash, for signing in. */
  findLogin(username: string): { user: User; passwordHash: string } | null {
    const row = this.db.prepare("SELECT * FROM users WHERE username = ?").get(username) as Row | undefined;
    return row ? { user: toUser(row), passwordHash: String(row.password_hash) } : null;
  }

  listUsers(): User[] {
    return (this.db.prepare("SELECT id, username, type, created_at FROM users WHERE username != ? ORDER BY id").all(DEMO_USERNAME) as Row[])
      .map(toUser);
  }

  setPassword(userId: number, passwordHash: string): void {
    this.db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(passwordHash, userId);
  }

  // ---------- sessions ----------

  createSession(id: string, userId: number, expiresAt: Date): void {
    this.db.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(new Date().toISOString());
    this.db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(id, userId, expiresAt.toISOString());
  }

  /** The signed-in user for a session, or null if there's no such session or it has expired. */
  sessionUser(id: string): User | null {
    const row = this.db.prepare(
      `SELECT u.id, u.username, u.type, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`,
    ).get(id, new Date().toISOString()) as Row | undefined;
    return row ? toUser(row) : null;
  }

  deleteSession(id: string): void {
    this.db.prepare("DELETE FROM sessions WHERE id = ?").run(id);
  }

  /** Signs a user out everywhere, except the session given. */
  deleteOtherSessions(userId: number, keep: string | null): void {
    this.db.prepare("DELETE FROM sessions WHERE user_id = ? AND id IS NOT ?").run(userId, keep);
  }
}

/** One user's receipts. Every query here is limited to rows with this user's id. */
export class UserReceipts {
  constructor(private db: DatabaseSync, readonly userId: number) {}

  insertReceipt(r: NewReceipt): number {
    const result = this.db
      .prepare(
        `INSERT INTO receipts
           (user_id, merchant, date, total, currency, category, items,
            image_path, image_hash, raw_text, status, flags, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?, COALESCE(?, CURRENT_TIMESTAMP))`,
      )
      .run(
        this.userId, r.merchant ?? null, r.date ?? null, r.total ?? null,
        r.currency ?? "USD", r.category ?? "Other", JSON.stringify(r.items ?? []),
        r.image_path ?? null, r.image_hash ?? null, r.raw_text ?? null,
        r.status ?? "needs_review", JSON.stringify(r.flags ?? []), r.created_at ?? null,
      );
    return Number(result.lastInsertRowid);
  }

  /** Replaces all of this user's receipts (for the demo account), marking them as added on `day` (YYYY-MM-DD). */
  replaceAll(receipts: NewReceipt[], day: string): void {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      this.db.prepare("DELETE FROM receipts WHERE user_id = ?").run(this.userId);
      for (const r of receipts) this.insertReceipt({ ...r, created_at: `${day} 12:00:00` });
      this.db.exec("COMMIT");
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  /** The day replaceAll last ran for this user, or null. */
  demoSeededOn(): string | null {
    const row = this.db.prepare("SELECT substr(MAX(created_at), 1, 10) AS day FROM receipts WHERE user_id = ?").get(this.userId) as Row;
    return (row.day as string | null) ?? null;
  }

  findByHash(imageHash: string): { id: number } | undefined {
    const row = this.db.prepare("SELECT id FROM receipts WHERE image_hash = ? AND user_id = ?").get(imageHash, this.userId) as Row | undefined;
    return row ? { id: Number(row.id) } : undefined;
  }

  getReceipt(id: number): Receipt | null {
    const row = this.db.prepare("SELECT * FROM receipts WHERE id = ? AND user_id = ?").get(id, this.userId) as Row | undefined;
    return row ? toReceipt(row) : null;
  }

  /** True if this image file belongs to one of this user's receipts. */
  ownsImage(filename: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM receipts WHERE image_path = ? AND user_id = ?").get(filename, this.userId);
  }

  listReceipts(query: ReceiptFilters = {}): Receipt[] {
    const { where, args } = this.filterSql(query);
    let sql = `SELECT * FROM receipts WHERE ${where} ORDER BY ${LIST_ORDER[query.sort ?? "newest"]}`;
    if (query.limit && query.limit > 0) { sql += " LIMIT ?"; args.push(Math.floor(query.limit)); }
    return (this.db.prepare(sql).all(...args) as Row[]).map(toReceipt);
  }

  /** Total, count and average spent, overall (group "none") or per category, merchant, month or day.
   * Only receipts with a total count, and month and day groups also need a date. No limit means every group. */
  spendBy(group: AskGroup | "day", filters: ReceiptFilters, sort: AskSort, limit?: number): AskRow[] {
    const { where, args } = this.filterSql({ ...filters, dated: filters.dated || group === "month" || group === "day" });
    const expr = group === "none" ? "'All'" : GROUP_EXPRS[group];
    const order = sort === "lowest" ? "total ASC"
      : sort === "oldest" && (group === "month" || group === "day") ? "label ASC"
      : sort === "newest" && (group === "month" || group === "day") ? "label DESC"
      : "total DESC";
    const sql = `SELECT ${expr} AS label, ROUND(SUM(total), 2) AS total, COUNT(*) AS count, ROUND(AVG(total), 2) AS average
                 FROM receipts WHERE total IS NOT NULL AND ${where}
                 GROUP BY ${expr} ORDER BY ${order}, label ASC${limit ? " LIMIT ?" : ""}`;
    if (limit) args.push(Math.max(1, Math.floor(limit)));
    return (this.db.prepare(sql).all(...args) as Row[])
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
      `SELECT merchant, category, COUNT(*) AS n FROM receipts WHERE user_id = ? AND merchant IS NOT NULL AND trim(merchant) != ''
       GROUP BY merchant, category`,
    ).all(this.userId) as Row[];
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
       FROM receipts WHERE user_id = ?`,
    ).get(this.userId) as Row;
    return { total: Number(row.total), needs_review: Number(row.needs_review), confirmed: Number(row.confirmed) };
  }

  updateReceipt(id: number, fields: ReceiptFields): void {
    const entries = Object.entries(fields).filter(([k]) => UPDATABLE.has(k));
    if (!entries.length) return;
    const sets = entries.map(([k]) => `${k} = ?`).join(", ");
    this.db
      .prepare(`UPDATE receipts SET ${sets} WHERE id = ? AND user_id = ?`)
      .run(...entries.map(([k, v]) => (k === "flags" ? JSON.stringify(v ?? []) : (v ?? null)) as SQLInputValue), id, this.userId);
  }

  /** Deletes the receipt and returns its image filename, if there was one. */
  deleteReceipt(id: number): string | null {
    const row = this.db.prepare("SELECT image_path FROM receipts WHERE id = ? AND user_id = ?").get(id, this.userId) as Row | undefined;
    if (!row) return null;
    this.db.prepare("DELETE FROM receipts WHERE id = ? AND user_id = ?").run(id, this.userId);
    return (row.image_path as string | null) ?? null;
  }

  getMerchantRule(merchantKey: string): Category | null {
    const row = this.db
      .prepare("SELECT category FROM merchant_rules WHERE user_id = ? AND merchant_key = ?")
      .get(this.userId, merchantKey) as Row | undefined;
    return row ? (row.category as Category) : null;
  }

  setMerchantRule(merchantKey: string, category: Category): void {
    this.db
      .prepare(
        `INSERT INTO merchant_rules (user_id, merchant_key, category) VALUES (?, ?, ?)
         ON CONFLICT(user_id, merchant_key) DO UPDATE SET category = excluded.category`,
      )
      .run(this.userId, merchantKey, category);
  }

  /** Spending per month (oldest first), category or merchant (largest first), for the charts, or the items bought most
   * often. Receipts without a date or total are left out. */
  summarize(group: SummaryGroup, start?: string | null, end?: string | null, { bills = true } = {}): SummaryRow[] {
    const filters: ReceiptFilters = { start, end, dated: true, exclude_categories: bills ? null : [...BILL_CATEGORIES] };
    if (group === "item") return this.frequentItems(filters);
    const rows = this.spendBy(group, filters, group === "month" || group === "day" ? "oldest" : "highest")
      .map(({ label, total, count }) => ({ label, total, count }));
    if (group === "merchant") {
      const categories = this.merchantCategories(filters);
      return rows.map((r) => ({ ...r, category: categories.get(r.label) ?? "Other" }));
    }
    if (group !== "month") return rows;
    const parts = this.monthParts(filters);
    return rows.map((r) => ({ ...r, parts: parts.get(r.label) ?? [] }));
  }

  /** The line items on the most receipts (an item twice on one receipt counts once), with what they cost in all, their
   * first and latest price, how many days apart they're usually bought, and the merchant most of them come from.
   * Names are matched ignoring case and surrounding spaces. */
  private frequentItems(filters: ReceiptFilters, limit = 10): SummaryRow[] {
    const { where, args } = this.filterSql(filters);
    const name = "trim(json_extract(item.value, '$.name'))";
    // Oldest first, so the first price seen is the earliest and the last is the latest.
    const sql = `SELECT receipts.id AS receipt, date, merchant, ${name} AS name, json_extract(item.value, '$.price') AS price
                 FROM receipts, json_each(receipts.items) AS item
                 WHERE total IS NOT NULL AND ${where} AND COALESCE(${name}, '') != ''
                 ORDER BY date, receipts.id, item.key`;
    interface Item {
      label: string; total: number; receipts: Set<number>; dates: Set<string>; merchants: Map<string, number>;
      firstPrice: number | null; lastPrice: number | null;
    }
    const items = new Map<string, Item>();
    for (const r of this.db.prepare(sql).all(...args) as Row[]) {
      const label = String(r.name);
      const key = label.toLowerCase();
      const price = typeof r.price === "number" ? r.price : null;
      const item = items.get(key) ?? { label, total: 0, receipts: new Set(), dates: new Set(), merchants: new Map(), firstPrice: null, lastPrice: null };
      if (label < item.label) item.label = label; // the same spelling whichever receipt comes first
      item.total += price ?? 0;
      if (price !== null) { item.firstPrice ??= price; item.lastPrice = price; }
      if (!item.receipts.has(Number(r.receipt))) {
        item.receipts.add(Number(r.receipt));
        item.dates.add(String(r.date));
        if (r.merchant) item.merchants.set(String(r.merchant), (item.merchants.get(String(r.merchant)) ?? 0) + 1);
      }
      items.set(key, item);
    }
    const day = 24 * 60 * 60 * 1000;
    return [...items.values()]
      .map((i) => {
        const dates = [...i.dates].sort();
        const span = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / day;
        const merchant = [...i.merchants].reduce<[string, number] | null>((top, m) => (!top || m[1] > top[1] ? m : top), null);
        return {
          label: i.label, total: Math.round(i.total * 100) / 100, count: i.receipts.size,
          firstPrice: i.firstPrice, lastPrice: i.lastPrice,
          everyDays: dates.length > 1 ? Math.round(span / (dates.length - 1)) : null,
          merchant: merchant?.[0] ?? null,
        };
      })
      .sort((a, b) => b.count - a.count || b.total - a.total || (a.label < b.label ? -1 : a.label > b.label ? 1 : 0))
      .slice(0, limit);
  }

  /** The category most of each merchant's receipts are in (by count, then by spend), for the merchant icons. */
  private merchantCategories(filters: ReceiptFilters): Map<string, Category> {
    const { where, args } = this.filterSql(filters);
    const sql = `SELECT merchant, category FROM receipts WHERE total IS NOT NULL AND ${where}
                 GROUP BY merchant, category ORDER BY COUNT(*) ASC, SUM(total) ASC`;
    // Ascending, so the most common category for a merchant is set last and wins.
    const categories = new Map<string, Category>();
    for (const r of this.db.prepare(sql).all(...args) as Row[]) {
      categories.set(r.merchant === null ? "Unknown" : String(r.merchant), r.category as Category);
    }
    return categories;
  }

  /** Each month's spending per category (largest first), for the split monthly bars. */
  private monthParts(filters: ReceiptFilters): Map<string, { label: string; total: number }[]> {
    const { where, args } = this.filterSql(filters);
    const sql = `SELECT substr(date, 1, 7) AS month, category, ROUND(SUM(total), 2) AS total
                 FROM receipts WHERE total IS NOT NULL AND ${where}
                 GROUP BY month, category ORDER BY month, total DESC, category`;
    const parts = new Map<string, { label: string; total: number }[]>();
    for (const r of this.db.prepare(sql).all(...args) as Row[]) {
      const month = String(r.month);
      if (!parts.has(month)) parts.set(month, []);
      parts.get(month)!.push({ label: String(r.category ?? "Other"), total: Number(r.total) });
    }
    return parts;
  }

  /** WHERE clause for the filters, always limited to this user. Values are bound parameters, never SQL text. */
  private filterSql(query: ReceiptFilters): { where: string; args: SQLInputValue[] } {
    const parts = ["user_id = ?"];
    const args: SQLInputValue[] = [this.userId];
    if (query.start) { parts.push("date >= ?"); args.push(query.start); }
    if (query.end) { parts.push("date <= ?"); args.push(query.end); }
    if (query.dated) parts.push("date IS NOT NULL");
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
}

const LIST_ORDER: Record<AskSort, string> = {
  newest: "COALESCE(date, created_at) DESC, id DESC",
  oldest: "COALESCE(date, created_at) ASC, id ASC",
  highest: "total IS NULL, total DESC, id DESC",
  lowest: "total IS NULL, total ASC, id DESC",
};

/** "!" escapes LIKE wildcards, so searching "50%" means the text "50%". */
const likeArg = (s: string) => `%${s.replace(/[!%_]/g, (c) => `!${c}`)}%`;

function toUser(row: Row): User {
  return {
    id: Number(row.id),
    username: String(row.username),
    type: row.type === "admin" ? "admin" : "user",
    created_at: String(row.created_at ?? ""),
    ...(row.username === DEMO_USERNAME ? { demo: true } : {}),
  };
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
