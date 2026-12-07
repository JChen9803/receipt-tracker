import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Express } from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { amountsCheckOut, type ChatFn, normalizePlan, resolvePeriod } from "../server/assistant.ts";
import { createApp } from "../server/app.ts";
import { addUser, as } from "./helpers.ts";
import type { ParsedReceipt } from "../server/parsers/types.ts";

const RECEIPTS: Partial<ParsedReceipt>[] = [
  { merchant: "Blue Bottle Coffee", date: "2026-11-14", total: 10.6, category: "Dining", items: [{ name: "Oat Latte", price: 5.5 }] },
  { merchant: "Maple Street Market", date: "2026-11-20", total: 27.36, category: "Groceries", items: [{ name: "Whole Milk", price: 3.49 }] },
  { merchant: "Blue Bottle Coffee", date: "2026-10-02", total: 6.25, category: "Dining", items: [] },
  { merchant: "Corner Hardware", date: "2026-12-01", total: 54, category: "Shopping", items: [{ name: "50% off tape", price: 2 }] },
];

let dir: string;
let server: ReturnType<typeof createApp>;
/** The app, signed in as the admin. */
let app: Express;
/** Each test sets what the fake model returns for the plan, store-matching and answer calls. */
let plan: unknown;
let storeMatch: unknown;
let answer: unknown;
let calls: number;
/** What the last calls sent: the plan's system prompt, and the store-matching call's messages and schema. */
let planSystem: string;
let matchSent: { system: string; user: string; format: object } | null;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "receipt-ask-"));
  plan = {};
  storeMatch = { matches: [] };
  matchSent = null;
  answer = { answer: "" };
  calls = 0;
  let n = 0;
  const chat: ChatFn = async (messages, format) => {
    calls++;
    const props = (format as { properties?: object }).properties ?? {};
    let value: unknown;
    if ("metric" in props) { planSystem = messages[0].content; value = plan; }
    else if ("matches" in props) { matchSent = { system: messages[0].content, user: messages[1].content, format }; value = storeMatch; }
    else value = answer;
    if (value instanceof Error) throw value;
    return value;
  };
  server = createApp({
    dbPath: join(dir, "t.db"),
    uploadDir: join(dir, "up"),
    assistantChat: chat,
    parser: {
      name: "fake",
      parse: async () => ({ merchant: null, date: null, total: null, currency: "USD", items: [], raw_text: "", ...RECEIPTS[n++] }),
    },
  });
  app = as(server, addUser(server, "admin"));
  for (const b of ["a", "b", "c", "d"]) {
    await request(app).post("/api/receipts").attach("receipt", Buffer.from(b), "r.png").expect(201);
  }
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const ask = (question: string) => request(app).post("/api/ask").send({ question });

describe("POST /api/ask", () => {
  it("answers a total with the model's wording when its amounts check out", async () => {
    plan = { about_spending: true, metric: "total", group_by: "none", period: "custom", start: "2026-11-01", end: "2026-11-30", category: "Dining" };
    answer = { answer: "You spent $10.60 on dining in November." };
    const res = await ask("How much on coffee in November?").expect(200);
    expect(res.body.rows).toEqual([{ label: "All", total: 10.6, count: 1, average: 10.6 }]);
    expect(res.body.answer).toBe("You spent $10.60 on dining in November.");
    expect(res.body.answered_by).toBe("model");
    expect(res.body.description).toContain("Dining");
    expect(res.body.receipts.map((r: { id: number }) => r.id)).toEqual([1]);
  });

  it("replaces an answer whose numbers weren't in the data", async () => {
    plan = { metric: "total", group_by: "none", period: "all_time", category: "Dining" };
    answer = { answer: "You spent $99.99 on dining." };
    const res = await ask("dining total?").expect(200);
    expect(res.body.answered_by).toBe("computed");
    expect(res.body.answer).toBe("You spent $16.85 on Dining, across 2 receipts.");
  });

  it("groups by merchant, highest first", async () => {
    plan = { metric: "total", group_by: "merchant", period: "all_time", sort: "highest", limit: 2 };
    answer = new Error("model fell over"); // the answer step failing still gives an answer
    const res = await ask("where do I spend the most?").expect(200);
    expect(res.body.rows.map((r: { label: string }) => r.label)).toEqual(["Corner Hardware", "Maple Street Market"]);
    expect(res.body.answer).toMatch(/^By store: The most was Corner Hardware at \$54\.00/);
  });

  it("lists receipts by item name, without matching JSON keys or prices", async () => {
    plan = { metric: "list", period: "all_time", item: "milk", sort: "newest", limit: 1 };
    const res = await ask("when did I last buy milk?").expect(200);
    expect(res.body.receipts.map((r: { merchant: string }) => r.merchant)).toEqual(["Maple Street Market"]);
    plan = { metric: "list", period: "all_time", item: "price" };
    expect((await ask("price?").expect(200)).body.receipts).toEqual([]);
    plan = { metric: "list", period: "all_time", item: "50%" };
    expect((await ask("tape").expect(200)).body.receipts).toHaveLength(1);
  });

  it("doesn't let an extra category hide a store search", async () => {
    plan = { metric: "count", period: "all_time", merchant: "blue bottle", category: "Other" };
    const res = await ask("how many times did I go to blue bottle?").expect(200);
    expect(res.body.plan.category).toBeNull();
    expect(res.body.rows[0].count).toBe(2);
    plan = { metric: "count", period: "all_time", merchant: "blue bottle", category: "Groceries" };
    expect((await ask("blue bottle groceries?").expect(200)).body.rows[0].count).toBe(2);
  });

  it("leaves out excluded categories", async () => {
    plan = { metric: "list", period: "all_time", category: "Any", exclude_categories: ["Shopping"], sort: "highest", limit: 1 };
    const res = await ask("biggest purchase excluding shopping?").expect(200);
    expect(res.body.receipts.map((r: { merchant: string }) => r.merchant)).toEqual(["Maple Street Market"]);
    expect(res.body.description).toContain("Not Shopping");
    plan = { metric: "total", group_by: "category", period: "all_time", exclude_categories: ["Shopping", "Dining", "Bogus"] };
    expect((await ask("by category without shopping or dining").expect(200)).body.rows.map((r: { label: string }) => r.label))
      .toEqual(["Groceries"]);
  });

  it("matches a kind of store against the user's own store names, and only those", async () => {
    plan = { metric: "total", group_by: "merchant", period: "all_time", store_kind: "coffee shop", sort: "highest", limit: 5 };
    storeMatch = { matches: ["Blue Bottle Coffee", "Made Up Cafe"] };
    const res = await ask("which coffee shop did I spend the most at?").expect(200);
    // Only names and categories go to the model, never items, totals or dates.
    expect(JSON.parse(matchSent!.user)).toEqual([
      { name: "Blue Bottle Coffee", category: "Dining" },
      { name: "Corner Hardware", category: "Shopping" },
      { name: "Maple Street Market", category: "Groceries" },
    ]);
    expect(matchSent!.system).toContain("coffee shop");
    expect(planSystem).not.toContain("Corner Hardware"); // the plan step doesn't need the store list
    expect(res.body.plan.merchants).toEqual(["Blue Bottle Coffee"]); // the made-up store is dropped
    expect(res.body.rows).toEqual([{ label: "Blue Bottle Coffee", total: 16.85, count: 2, average: 8.43 }]);
    expect(res.body.description).toContain("Coffee shop: Blue Bottle Coffee");
  });

  it("finds nothing when no store is that kind, instead of everything", async () => {
    plan = { metric: "total", period: "all_time", store_kind: "gas station" };
    storeMatch = { matches: [] };
    const res = await ask("how much on gas stations?").expect(200);
    expect(res.body.rows).toEqual([]);
    expect(res.body.answer).toBe("I didn't find any receipts at any “gas station”.");
  });

  it("doesn't run store matching unless the question is about a kind of store", async () => {
    plan = { metric: "total", period: "all_time", merchant: "blue bottle" };
    await ask("how much at blue bottle?").expect(200);
    expect(matchSent).toBeNull();
  });

  it("skips the answer step when nothing matches", async () => {
    plan = { metric: "total", period: "all_time", merchant: "Nowhere Inc" };
    const res = await ask("how much at nowhere?").expect(200);
    expect(res.body.answer).toBe("I didn't find any receipts at “Nowhere Inc”.");
    expect(calls).toBe(1);
  });

  it("declines questions that aren't about spending", async () => {
    plan = { about_spending: false, metric: "total" };
    const res = await ask("what's the weather?").expect(200);
    expect(res.body.understood).toBe(false);
    expect(res.body.rows).toEqual([]);
    expect(calls).toBe(1);
  });

  it("returns 503 when the model can't be reached, and 400 for bad questions", async () => {
    plan = new Error("fetch failed");
    expect((await ask("total?")).status).toBe(503);
    expect((await ask("   ")).status).toBe(400);
    expect((await ask("x".repeat(301))).status).toBe(400);
  });
});

describe("normalizePlan", () => {
  it("fills defaults and drops anything it doesn't recognize", () => {
    const { plan: p, understood } = normalizePlan(
      { metric: "DROP TABLE", group_by: "user", period: "custom", start: "2026-13-01", end: "nope", category: "Snacks", merchant: "  ", limit: 9999 },
      "2026-12-04",
    );
    expect(understood).toBe(true);
    expect(p).toEqual({ metric: "total", group_by: "none", start: null, end: null, category: null, exclude_categories: [], merchant: null, store_kind: null, merchants: [], item: null, sort: "highest", limit: 50 });
  });

  it("only filters by Other when the question says other", () => {
    expect(normalizePlan({ category: "Other" }, "2026-12-04", "how much at dunkin?").plan.category).toBeNull();
    expect(normalizePlan({ category: "Other" }, "2026-12-04", "spending on other stuff").plan.category).toBe("Other");
    expect(normalizePlan({ category: "Other" }, "2026-12-04", "brother's gift").plan.category).toBeNull();
    expect(normalizePlan({ category: "Other" }, "2026-12-04", "anything other than groceries").plan.category).toBeNull();
  });

  it("forces lists to be ungrouped and swaps reversed dates", () => {
    const { plan: p } = normalizePlan({ metric: "list", group_by: "month", period: "custom", start: "2026-11-30", end: "2026-11-01" }, "2026-12-04");
    expect(p.group_by).toBe("none");
    expect(p.sort).toBe("newest");
    expect([p.start, p.end]).toEqual(["2026-11-01", "2026-11-30"]);
  });
});

describe("resolvePeriod", () => {
  const range = (period: Parameters<typeof resolvePeriod>[0], today = "2026-01-15") => resolvePeriod(period, {}, today);
  it("reads a month by name as the most recent one, unless a year is given", () => {
    expect(resolvePeriod("named_month", { month: "October" }, "2026-12-04")).toEqual({ start: "2026-10-01", end: "2026-10-31" });
    expect(resolvePeriod("named_month", { month: "December" }, "2026-12-04")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(resolvePeriod("named_month", { month: "February" }, "2026-01-15")).toEqual({ start: "2025-02-01", end: "2025-02-28" });
    expect(resolvePeriod("named_month", { month: "March", year: 2024 }, "2026-12-04")).toEqual({ start: "2024-03-01", end: "2024-03-31" });
    expect(resolvePeriod("named_month", { month: "Smarch" }, "2026-12-04")).toEqual({ start: null, end: null });
    expect(resolvePeriod("named_year", { year: 2025 }, "2026-12-04")).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(resolvePeriod("named_year", { year: 99999 }, "2026-12-04")).toEqual({ start: null, end: null });
  });
  it("computes ranges from today, across year boundaries", () => {
    expect(range("last_month")).toEqual({ start: "2025-12-01", end: "2025-12-31" });
    expect(range("this_month")).toEqual({ start: "2026-01-01", end: "2026-01-15" });
    expect(range("last_year")).toEqual({ start: "2025-01-01", end: "2025-12-31" });
    expect(range("last_7_days")).toEqual({ start: "2026-01-09", end: "2026-01-15" });
    expect(range("last_month", "2026-03-31")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(range("all_time")).toEqual({ start: null, end: null });
  });
});

describe("amountsCheckOut", () => {
  const rows = [{ label: "A", total: 1234.5, count: 2, average: 617.25 }];
  it("accepts amounts from the data and rejects made-up ones", () => {
    expect(amountsCheckOut("You spent $1,234.50, about $617.25 each.", rows, [])).toBe(true);
    expect(amountsCheckOut("You spent 2 times.", rows, [])).toBe(true);
    expect(amountsCheckOut("You spent $1,234.", rows, [])).toBe(false);
    expect(amountsCheckOut("That's 100% of your spending: $1,234.50.", rows, [])).toBe(false);
    expect(amountsCheckOut("About 40 percent went to rent.", rows, [])).toBe(false);
  });
});
