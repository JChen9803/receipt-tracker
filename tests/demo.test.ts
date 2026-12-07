import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.ts";
import sharp from "sharp";
import { DEMO_PICTURE_DIR, demoReceipts, PICTURED, pictureFile, REAL } from "../server/demo.ts";
import { addUser, as, tempDir } from "./helpers.ts";

describe("demo receipts", () => {
  const today = new Date(2026, 11, 7); // Dec 7, 2026
  const receipts = demoReceipts(today);
  const byMonth = new Map<string, typeof receipts>();
  for (const r of receipts) byMonth.set(r.date!.slice(0, 7), [...(byMonth.get(r.date!.slice(0, 7)) ?? []), r]);

  it("covers six months back to today, with 20–30 receipts each month", () => {
    expect([...byMonth.keys()]).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    for (const [, month] of byMonth) {
      expect(month.length).toBeGreaterThanOrEqual(20);
      expect(month.length).toBeLessThanOrEqual(30);
    }
    expect(receipts.every((r) => r.date! >= "2026-06-01" && r.date! <= "2026-12-07")).toBe(true);
  });

  it("has a realistic mix of stores, categories and prices", () => {
    expect(new Set(receipts.map((r) => r.category)).size).toBeGreaterThanOrEqual(7);
    expect(new Set(receipts.map((r) => r.merchant)).size).toBeGreaterThanOrEqual(20);
    const realFiles = new Set(REAL.map((r) => r.file));
    for (const r of receipts.filter((r) => !realFiles.has(r.image_path!) && r.category !== "Housing")) { // real ones are as printed
      expect(r.total).toBeGreaterThan(0);
      expect(r.total).toBeLessThan(600);
      const subtotal = r.items!.reduce((sum, i) => sum + i.price, 0);
      expect(r.total!).toBeGreaterThanOrEqual(subtotal - 0.01); // items plus tax
      expect(r.total!).toBeLessThanOrEqual(subtotal * 1.08 + 0.01);
    }
    // Rent comes once a month, and everyday spending stays in a believable range for one person.
    for (const [, month] of byMonth) {
      expect(month.filter((r) => r.category === "Housing").length).toBeLessThanOrEqual(1);
      const spent = month.filter((r) => r.category !== "Housing").reduce((sum, r) => sum + r.total!, 0);
      expect(spent).toBeGreaterThan(400);
      expect(spent).toBeLessThan(3000);
    }
  });

  it("puts the pictured and real receipts on the newest store visits, with their saved pictures", () => {
    const pictured = receipts.filter((r) => r.image_path);
    const files = pictured.map((r) => r.image_path!);
    expect(files.filter((f) => f.startsWith("demo-"))).toEqual(PICTURED.map((_, i) => pictureFile(i + 1)));
    expect(new Set(files.filter((f) => f.startsWith("real-")))).toEqual(new Set(REAL.map((r) => r.file)));
    expect(pictured).toHaveLength(PICTURED.length + REAL.length);
    // Nothing newer than the oldest of them is a store visit without a picture; only bills and trips.
    const after = receipts.slice(receipts.indexOf(pictured[0]));
    const billsAndTrips = new Set(["Maple Court Apartments", "Spectrum", "Duke Energy", "Netflix", "City Water Services", "Spotify", "Delta Air Lines", "Marriott"]);
    expect(after.every((r) => r.image_path || billsAndTrips.has(r.merchant!))).toBe(true);
    // Every picture is saved with the app.
    expect(readdirSync(DEMO_PICTURE_DIR).sort())
      .toEqual([...PICTURED.map((_, i) => pictureFile(i + 1)), ...REAL.map((r) => r.file)].sort());
  });

  it("keeps real receipts exactly as printed, and a dated one on its date while it's in range", () => {
    for (const r of REAL) {
      const saved = receipts.find((s) => s.image_path === r.file)!;
      expect(saved).toMatchObject({ merchant: r.merchant, total: r.total, items: r.items });
      const items = r.items.reduce((sum, i) => sum + i.price, 0);
      if (r.items.length) expect(Math.round((items + r.tax) * 100) / 100).toBe(r.total); // the printed lines add up
      if (r.date) expect(saved.date).toBe(r.date);
    }
    // Months later the dated one has left the six months, and the undated ones are still there.
    const later = demoReceipts(new Date(2027, 7, 1)).map((r) => r.image_path);
    expect(later).not.toContain("real-myungga.jpg");
    expect(later).toContain("real-cava.jpg");
  });

  it("saves real pictures with no metadata", async () => {
    for (const r of REAL) {
      const meta = await sharp(join(DEMO_PICTURE_DIR, r.file)).metadata();
      expect([meta.exif, meta.xmp, meta.iptc, meta.icc, meta.comments]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    }
  });

  it("leaves the two newest for review and confirms the rest", () => {
    expect(receipts.filter((r) => r.status === "needs_review")).toHaveLength(2);
    expect(receipts.slice(-2).every((r) => r.status === "needs_review" && r.flags?.length)).toBe(true);
  });

  it("is the same all day and changes the next day", () => {
    expect(demoReceipts(new Date(2026, 11, 7, 23, 0))).toEqual(receipts);
    expect(demoReceipts(new Date(2026, 11, 8))).not.toEqual(receipts);
  });

  it("still fills the month on its first day", () => {
    const first = demoReceipts(new Date(2027, 0, 1)).filter((r) => r.date!.startsWith("2027-01"));
    expect(first.length).toBeGreaterThanOrEqual(20);
    expect(first.every((r) => r.date === "2027-01-01")).toBe(true);
  });
});

describe("demo account", () => {
  let dir: string;
  let server: ReturnType<typeof createApp>;
  const start = (demo?: boolean) => {
    dir = tempDir("receipt-demo-");
    server = createApp({
      dbPath: join(dir, "t.db"), uploadDir: join(dir, "up"), demo,
      parser: { name: "fake", parse: async () => ({ merchant: "Mine", date: "2026-11-14", total: 5, currency: "USD", items: [], raw_text: "" }) },
    });
    return server;
  };
  afterEach(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("signs in to made-up receipts, once a day, without counting as a real account", async () => {
    start(true);
    const agent = request.agent(server.app);
    expect((await agent.get("/api/auth/session")).body).toMatchObject({ needsSetup: true, demoAvailable: true });

    const user = (await agent.post("/api/auth/demo").expect(200)).body;
    expect(user).toMatchObject({ username: "demo", type: "user", demo: true });
    const count = (await agent.get("/api/receipts/count").expect(200)).body.total;
    expect(count).toBeGreaterThanOrEqual(7 * 20);

    // Opening the demo again the same day doesn't add more.
    await request.agent(server.app).post("/api/auth/demo").expect(200);
    expect((await agent.get("/api/receipts/count")).body.total).toBe(count);

    // First-run setup is still waiting for the real admin, and the demo isn't listed as a person.
    expect((await request(server.app).get("/api/auth/session")).body.needsSetup).toBe(true);
    const admin = request.agent(server.app);
    await admin.post("/api/auth/setup").send({ username: "jason", password: "correct horse" }).expect(201);
    expect((await admin.get("/api/receipts")).body).toEqual([]); // the demo's receipts aren't the admin's
    expect((await admin.get("/api/users")).body.map((u: { username: string }) => u.username)).toEqual(["jason"]);
  });

  it("shows the saved pictures, kept apart from real uploads", async () => {
    start(true);
    const agent = request.agent(server.app);
    await agent.post("/api/auth/demo").expect(200);
    const all = (await agent.get("/api/receipts?limit=500")).body as { id: number; image_path: string | null }[];
    const withPhotos = all.filter((r) => r.image_path);
    // The dated real receipt is only there while its date is within the six months.
    expect(withPhotos).toHaveLength(demoReceipts(new Date()).filter((r) => r.image_path).length);
    expect(withPhotos.length).toBeGreaterThanOrEqual(PICTURED.length + REAL.length - 1);

    const photo = await agent.get(`/uploads/${withPhotos[0].image_path}`).expect(200);
    expect(photo.headers["content-type"]).toBe("image/jpeg");
    expect(photo.body).toEqual(readFileSync(join(DEMO_PICTURE_DIR, withPhotos[0].image_path!)));

    // Nothing is written anywhere: not next to the database, not in uploads.
    expect(readdirSync(dir).sort()).toEqual(existsSync(join(dir, "up")) ? ["t.db", "up"] : ["t.db"]);
    expect(existsSync(join(dir, "up")) ? readdirSync(join(dir, "up")) : []).toEqual([]);

    // Someone else can't open the demo's pictures.
    const admin = as(server, addUser(server, "jason"));
    await request(admin).get(`/uploads/${withPhotos[0].image_path}`).expect(404);
  });

  it("can't change anything", async () => {
    start(true);
    const agent = request.agent(server.app);
    await agent.post("/api/auth/demo").expect(200);
    const [first] = (await agent.get("/api/receipts?limit=1")).body;

    const res = await agent.post("/api/receipts").attach("receipt", Buffer.from("x"), "r.png").expect(403);
    expect(res.body.error).toMatch(/demo/);
    await agent.patch(`/api/receipts/${first.id}`).send({ merchant: "Changed", total: "1" }).expect(403);
    await agent.delete(`/api/receipts/${first.id}`).expect(403);
    await agent.post("/api/auth/password").send({ current: "x", next: "new password" }).expect(403);
    expect((await agent.get(`/api/receipts/${first.id}`)).body.merchant).toBe(first.merchant);
  });

  it("has no password, and its name can't be taken", async () => {
    start(true);
    await request(server.app).post("/api/auth/demo").expect(200);
    await request(server.app).post("/api/auth/login").send({ username: "demo", password: "!" }).expect(401);
    await request(server.app).post("/api/auth/setup").send({ username: "Demo", password: "long enough" }).expect(400);
    const admin = as(server, addUser(server, "jason"));
    await request(admin).post("/api/users").send({ username: "demo", password: "long enough", type: "user" }).expect(400);
  });

  it("can be turned off", async () => {
    start(false);
    expect((await request(server.app).get("/api/auth/session")).body.demoAvailable).toBe(false);
    await request(server.app).post("/api/auth/demo").expect(404);
  });
});

describe("demo-only copy", () => {
  let dir: string;
  let server: ReturnType<typeof createApp>;
  afterEach(async () => {
    await server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const start = () => {
    dir = tempDir("receipt-demo-only-");
    server = createApp({
      dbPath: join(dir, "t.db"), uploadDir: join(dir, "up"), demo: false, demoOnly: true,
      assistantChat: async () => { throw new Error("Ask shouldn't reach the model"); },
    });
    return server;
  };

  it("opens the demo with no sign-in page, and can't be set up or signed in to", async () => {
    start();
    expect((await request(server.app).get("/api/auth/session")).body)
      .toEqual({ user: null, needsSetup: false, demoAvailable: true, demoOnly: true });

    const blocked = await request(server.app).post("/api/auth/setup").send({ username: "someone", password: "long enough" }).expect(404);
    expect(blocked.body.error).toMatch(/demo/);
    await request(server.app).post("/api/auth/login").send({ username: "someone", password: "long enough" }).expect(404);
    expect(server.db.userCount()).toBe(0);

    const agent = request.agent(server.app);
    expect((await agent.post("/api/auth/demo").expect(200)).body.demo).toBe(true);
    expect((await agent.get("/api/receipts/count")).body.total).toBeGreaterThanOrEqual(7 * 20);
    await agent.get("/api/users").expect(404);
    await agent.post("/api/receipts").attach("receipt", Buffer.from("x"), "r.png").expect(403);
  });

  it("turns Ask off and says so in the status", async () => {
    start();
    const agent = request.agent(server.app);
    await agent.post("/api/auth/demo").expect(200);
    expect((await agent.post("/api/ask").send({ question: "How much on coffee?" }).expect(404)).body.error).toMatch(/demo/);
    expect((await agent.get("/api/status")).body).toMatchObject({ parser: "demo", label: "Demo" });
  });

  it("lets nobody but the demo in, even with an old session from a real account", async () => {
    start();
    const cookie = addUser(server, "jason", "admin");
    await request(as(server, cookie)).get("/api/receipts").expect(401);
    expect((await request(server.app).get("/api/auth/session").set("Cookie", cookie)).body.user).toBeNull();
  });
});
