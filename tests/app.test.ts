import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Express } from "express";
import request from "supertest";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { ReceiptDb } from "../server/db.ts";
import type { ParsedReceipt } from "../server/parsers/index.ts";
import type { Receipt } from "../shared/types.ts";
import { makeReceiptImage, makeTestApp, SAMPLE, sharedParser, tempDir } from "./helpers.ts";

let ctx: ReturnType<typeof makeTestApp>;
beforeEach(() => { ctx = makeTestApp(); });
afterEach(async () => { await ctx.close(); });
afterAll(async () => { await sharedParser.shutdown(); });

async function upload(data?: Buffer, name = "r.png") {
  return request(ctx.app).post("/api/receipts").attach("receipt", data ?? (await makeReceiptImage(SAMPLE)), name);
}

async function receipts(): Promise<Receipt[]> {
  return (await request(ctx.app).get("/api/receipts").expect(200)).body;
}

describe("receipts API", () => {
  it("parses and categorizes an upload", async () => {
    const res = await upload();
    expect(res.status).toBe(201);
    expect(res.body.warning).toBeUndefined();
    expect(res.body.receipt.id).toBe(1);
    const [r] = await receipts();
    expect(r.total).toBe(10.6);
    expect(r.date).toBe("2026-11-14");
    expect(r.category).toBe("Dining"); // "coffee" keyword
    expect(r.status).toBe("needs_review");
  });

  it("rejects a duplicate upload and points at the original", async () => {
    await upload();
    const res = await upload();
    expect(res.status).toBe(409);
    expect(res.body.id).toBe(1);
    expect(await receipts()).toHaveLength(1);
  });

  it("rejects files with a bad extension", async () => {
    const res = await upload(Buffer.from("not an image"), "evil.exe");
    expect(res.status).toBe(400);
    expect(await receipts()).toEqual([]);
  });

  it("rejects an upload with no file", async () => {
    expect((await request(ctx.app).post("/api/receipts")).status).toBe(400);
  });

  it("keeps the upload when parsing fails", async () => {
    const res = await upload(Buffer.from("definitely not a png"), "broken.png");
    expect(res.status).toBe(201);
    expect(res.body.warning).toMatch(/Couldn't read that receipt/);
    expect(res.body.receipt.status).toBe("needs_review");
  });

  it("confirms a receipt and learns the category for that merchant", async () => {
    await upload();
    const res = await request(ctx.app).patch("/api/receipts/1")
      .send({ merchant: "Blue Bottle Coffee", date: "2026-11-14", total: "$10.60", category: "Shopping" });
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("confirmed");
    expect(res.body.total).toBe(10.6);
    // a different receipt from the same merchant should now default to the learned category
    const other = await makeReceiptImage(SAMPLE.map((s) => s.replace("10.60", "12.00")));
    await upload(other, "r2.png");
    const cats = Object.fromEntries((await receipts()).map((r) => [r.id, r.category]));
    expect(cats[2]).toBe("Shopping");
  });

  it("validates edits", async () => {
    await upload();
    const bad = (body: object) => request(ctx.app).patch("/api/receipts/1").send(body);
    expect((await bad({ total: "ten dollars" })).body.error).toMatch(/Total must be a number/);
    expect((await bad({ date: "2026-02-30" })).body.error).toMatch(/YYYY-MM-DD/);
    expect((await request(ctx.app).patch("/api/receipts/999").send({})).status).toBe(404);
  });

  it("adds a receipt typed in by hand, confirmed, with its items", async () => {
    const add = (body: object) => request(ctx.app).post("/api/receipts/manual").send(body);
    const res = await add({
      merchant: " Corner Cafe ", date: "2026-11-20", total: "$12.50", category: "",
      items: [{ name: "Latte", price: "4.75" }, { name: " ", price: "" }, { name: "Bagel", price: "$7.75" }],
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      merchant: "Corner Cafe", date: "2026-11-20", total: 12.5, category: "Dining", status: "confirmed",
      image_path: null, items: [{ name: "Latte", price: 4.75 }, { name: "Bagel", price: 7.75 }],
    });

    // Picking a category on purpose is remembered for that merchant, like an edit.
    expect((await add({ merchant: "Corner Cafe", date: "2026-11-21", total: "3", category: "Groceries", items: [] })).body.category).toBe("Groceries");
    expect((await add({ merchant: "Corner Cafe", date: "2026-11-22", total: "3", category: "" })).body.category).toBe("Groceries");

    expect((await add({ date: "2026-11-20", total: "1" })).body.error).toMatch(/merchant/);
    expect((await add({ merchant: "X", date: "2026-02-30", total: "1" })).body.error).toMatch(/YYYY-MM-DD/);
    expect((await add({ merchant: "X", date: "2026-11-20", total: "" })).body.error).toMatch(/total/);
    expect((await add({ merchant: "X", date: "2026-11-20", total: "1", items: [{ name: "", price: "2" }] })).body.error).toMatch(/name/);
    expect((await add({ merchant: "X", date: "2026-11-20", total: "1", items: [{ name: "Gum", price: "lots" }] })).body.error).toMatch(/Gum/);
    expect(await receipts()).toHaveLength(3);
  });

  it("gets and deletes a single receipt and its image", async () => {
    const { body } = await upload();
    const image = `/uploads/${body.receipt.image_path}`;
    await request(ctx.app).get(image).expect(200);
    await request(ctx.app).get("/api/receipts/1").expect(200);
    await request(ctx.app).get("/api/receipts/999").expect(404);
    await request(ctx.app).delete("/api/receipts/1").expect(204);
    await request(ctx.app).get("/api/receipts/1").expect(404);
    await request(ctx.app).get(image).expect(404);
  });

  it("summarizes spending", async () => {
    await upload();
    const months = await request(ctx.app).get("/api/summary?group=month").expect(200);
    expect(months.body).toEqual([{ label: "2026-11", total: 10.6, count: 1, parts: [{ label: "Dining", total: 10.6 }] }]);
    const cats = await request(ctx.app).get("/api/summary?group=category").expect(200);
    expect(cats.body).toEqual([{ label: "Dining", total: 10.6, count: 1 }]);
    await request(ctx.app).post("/api/receipts/manual").send({ merchant: "Corner Cafe", date: "2026-11-02", total: "4", category: "" }).expect(201);
    const days = await request(ctx.app).get("/api/summary?group=day").expect(200);
    expect(days.body).toEqual([{ label: "2026-11-02", total: 4, count: 1 }, { label: "2026-11-14", total: 10.6, count: 1 }]);
    await request(ctx.app).get("/api/summary?group=bogus").expect(400);
  });

  it("leaves bills out of summaries when asked", async () => {
    const { body } = await upload();
    await request(ctx.app).patch(`/api/receipts/${body.receipt.id}`)
      .send({ merchant: "Maple Court", date: "2026-11-14", total: "10.60", category: "Housing" }).expect(200);
    const all = await request(ctx.app).get("/api/summary?group=month").expect(200);
    expect(all.body).toEqual([{ label: "2026-11", total: 10.6, count: 1, parts: [{ label: "Housing", total: 10.6 }] }]);
    expect((await request(ctx.app).get("/api/summary?group=month&bills=hide").expect(200)).body).toEqual([]);
    expect((await request(ctx.app).get("/api/summary?group=category&bills=hide").expect(200)).body).toEqual([]);
    expect((await request(ctx.app).get("/api/summary?group=merchant&bills=hide").expect(200)).body).toEqual([]);
  });

  it("filters by date range and ignores malformed dates", async () => {
    await upload();
    expect((await request(ctx.app).get("/api/receipts?start=2026-12-01").expect(200)).body).toEqual([]);
    expect((await request(ctx.app).get("/api/receipts?end=2026-11-30").expect(200)).body).toHaveLength(1);
    expect((await request(ctx.app).get("/api/receipts?start=garbage").expect(200)).body).toHaveLength(1);
  });

  it("doesn't serve files outside the upload folder", async () => {
    const res = await request(ctx.app).get("/uploads/..%2F..%2Fpackage.json");
    expect(res.status).not.toBe(200);
  });
});

describe("parser category suggestions", () => {
  it("uses the parser's category unless the merchant name or a learned rule says otherwise", async () => {
    let n = 0;
    const server = makeTestApp({
      name: "fake",
      parse: async () => ({
        merchant: "Corner Shop", date: "2026-11-14", total: 3 + n++, currency: "USD",
        items: [], raw_text: "", category: "Health",
      }),
    });
    const send = (body: string) =>
      request(server.app).post("/api/receipts").attach("receipt", Buffer.from(body), "r.png");
    expect((await send("one")).body.receipt.category).toBe("Health");
    await request(server.app).patch("/api/receipts/1").send({ merchant: "Corner Shop", category: "Groceries" });
    expect((await send("two")).body.receipt.category).toBe("Groceries");
    await server.close();
  });

  it("trusts a keyword in the merchant name over the parser's guess", async () => {
    const server = makeTestApp({
      name: "fake",
      parse: async () => ({
        merchant: "Blue Bottle Coffee", date: null, total: 5, currency: "USD",
        items: [], raw_text: "", category: "Groceries",
      }),
    });
    const res = await request(server.app).post("/api/receipts").attach("receipt", Buffer.from("x"), "r.png");
    expect(res.body.receipt.category).toBe("Dining");
    await server.close();
  });
});

describe("search, filters, flags and status", () => {
  function appWith(results: Partial<ParsedReceipt>[]) {
    let n = 0;
    return makeTestApp({
      name: "fake",
      parse: async () => ({ merchant: null, date: null, total: null, currency: "USD", items: [], raw_text: "", ...results[n++] }),
      status: async () => ({ parser: "fake", state: "ready", label: "Fake ready", detail: "" }),
    });
  }
  const send = (app: Express, body: string) =>
    request(app).post("/api/receipts").attach("receipt", Buffer.from(body), "r.png");

  it("searches merchants, items and totals, and filters by status and category", async () => {
    const server = appWith([
      { merchant: "Blue Bottle Coffee", date: "2026-11-14", total: 10.6, items: [{ name: "Oat Latte", price: 5.5 }], category: "Dining" },
      { merchant: "Maple Street Market", date: "2026-11-20", total: 27.36, items: [{ name: "Strawberries", price: 4.99 }], category: "Groceries" },
      { merchant: "100% Juice Bar", date: "2026-11-21", total: 7, items: [], category: "Dining" },
    ]);
    for (const b of ["a", "b", "c"]) await send(server.app, b);
    const ids = async (qs: string) => (await request(server.app).get(`/api/receipts?${qs}`).expect(200)).body.map((r: Receipt) => r.id);
    expect(await ids("q=bottle")).toEqual([1]);
    expect(await ids("q=strawb")).toEqual([2]);
    expect(await ids("q=27.3")).toEqual([2]);
    expect(await ids("q=100%25")).toEqual([3]); // "%" is literal, not a wildcard
    expect(await ids("q=5%25")).toEqual([]); // would match everything if "%" were a wildcard
    expect(await ids("category=Dining")).toEqual([3, 1]);
    expect(await ids("category=Bogus")).toHaveLength(3); // unknown filters are ignored
    await request(server.app).patch("/api/receipts/2").send({ merchant: "Maple Street Market", date: "2026-11-20", total: "27.36", category: "Groceries" });
    expect(await ids("status=needs_review")).toEqual([3, 1]);
    expect(await ids("status=confirmed")).toEqual([2]);
    expect(await ids("limit=2")).toEqual([3, 2]);
    await server.close();
  });

  it("lists the biggest receipts, optionally without bills, and the items bought most often", async () => {
    const server = appWith([
      { merchant: "Trader Joe's", date: "2026-11-02", total: 20, category: "Groceries",
        items: [{ name: "Bananas", price: 1.5 }, { name: "Milk", price: 4 }, { name: "bananas ", price: 1.5 }] },
      { merchant: "Maple Court", date: "2026-11-01", total: 1850, category: "Housing", items: [] },
      { merchant: "Aldi", date: "2026-11-09", total: 45, category: "Groceries", items: [{ name: "Bananas", price: 1.2 }] },
      { merchant: "Costco", date: "2026-10-30", total: 99, category: "Groceries", items: [{ name: "Milk", price: 3.5 }] },
    ]);
    for (const b of ["a", "b", "c", "d"]) await send(server.app, b);
    const ids = async (qs: string) => (await request(server.app).get(`/api/receipts?${qs}`).expect(200)).body.map((r: Receipt) => r.id);
    expect(await ids("sort=highest")).toEqual([2, 4, 3, 1]);
    expect(await ids("sort=highest&bills=hide&limit=2")).toEqual([4, 3]);
    expect(await ids("sort=bogus")).toEqual([3, 1, 2, 4]); // newest first
    const items = await request(server.app).get("/api/summary?group=item&start=2026-11-01&end=2026-11-30").expect(200);
    // Bananas: on two receipts (twice on one, spelled two ways), a week apart, cheaper the second time.
    // Milk: on one receipt in November (Costco's is in October).
    expect(items.body).toEqual([
      { label: "Bananas", total: 4.2, count: 2, firstPrice: 1.5, lastPrice: 1.2, everyDays: 7, merchant: "Trader Joe's" },
      { label: "Milk", total: 4, count: 1, firstPrice: 4, lastPrice: 4, everyDays: null, merchant: "Trader Joe's" },
    ]);
    await server.close();
  });

  it("gives each merchant its most common category", async () => {
    const server = appWith([
      { merchant: "Target", date: "2026-11-02", total: 30, category: "Shopping" },
      { merchant: "Target", date: "2026-11-05", total: 12, category: "Shopping" },
      { merchant: "Target", date: "2026-11-09", total: 50, category: "Groceries" },
      { merchant: "Shell", date: "2026-11-10", total: 40, category: "Transport" },
    ]);
    for (const b of ["a", "b", "c", "d"]) await send(server.app, b);
    const { body } = await request(server.app).get("/api/summary?group=merchant").expect(200);
    expect(body).toEqual([
      { label: "Target", total: 92, count: 3, category: "Shopping" },
      { label: "Shell", total: 40, count: 1, category: "Transport" },
    ]);
    await server.close();
  });

  it("counts receipts by status", async () => {
    const server = appWith([{ merchant: "A", total: 1 }, { merchant: "B", total: 2 }]);
    expect((await request(server.app).get("/api/receipts/count").expect(200)).body)
      .toEqual({ total: 0, needs_review: 0, confirmed: 0 });
    await send(server.app, "a");
    await send(server.app, "b");
    await request(server.app).patch("/api/receipts/1").send({ merchant: "A", total: "1" });
    expect((await request(server.app).get("/api/receipts/count").expect(200)).body)
      .toEqual({ total: 2, needs_review: 1, confirmed: 1 });
    await server.close();
  });

  it("stores the parser's flags and clears them on confirm", async () => {
    const server = appWith([{ merchant: "Deli", total: 5, flags: ["date", "total"] }]);
    const { body } = await send(server.app, "x");
    expect(body.receipt.flags).toEqual(["date", "total"]);
    const confirmed = await request(server.app).patch("/api/receipts/1").send({ merchant: "Deli", total: "5" });
    expect(confirmed.body.flags).toEqual([]);
    await server.close();
  });

  it("reports parser status", async () => {
    const server = appWith([]);
    expect((await request(server.app).get("/api/status").expect(200)).body.label).toBe("Fake ready");
    await server.close();
  });
});

describe("database migration", () => {
  it("upgrades a database from before flags and users existed, after backing it up", async () => {
    const path = join(tempDir("receipt-migrate-"), "old.db");
    const old = new DatabaseSync(path);
    old.exec(`CREATE TABLE receipts (id INTEGER PRIMARY KEY AUTOINCREMENT, merchant TEXT, date TEXT, total REAL,
      currency TEXT DEFAULT 'USD', category TEXT DEFAULT 'Other', items TEXT DEFAULT '[]', image_path TEXT,
      image_hash TEXT UNIQUE, raw_text TEXT, status TEXT DEFAULT 'needs_review', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
      INSERT INTO receipts (merchant, total) VALUES ('Old Shop', 9.99);`);
    old.close();
    const db = new ReceiptDb(path);
    expect(existsSync(`${path}.before-users.bak`)).toBe(true);
    expect(db.userCount()).toBe(0);
    // The first admin takes over the receipts from before sign-in existed; later users don't see them.
    const admin = db.createFirstAdmin("me", "x")!;
    const other = db.createUser("other", "x", "user")!;
    expect(db.forUser(admin.id).getReceipt(1)?.flags).toEqual([]);
    expect(db.forUser(admin.id).getReceipt(1)?.merchant).toBe("Old Shop");
    expect(db.forUser(other.id).getReceipt(1)).toBeNull();
    expect(db.createFirstAdmin("again", "x")).toBeNull();
    db.close();
  });
});
