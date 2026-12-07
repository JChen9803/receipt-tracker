import { rmSync } from "node:fs";
import { join } from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app.ts";
import type { ChatFn } from "../server/assistant.ts";
import { addUser, as, tempDir } from "./helpers.ts";

let dir: string;
let server: ReturnType<typeof createApp>;

beforeEach(() => {
  dir = tempDir("receipt-auth-");
  let n = 0;
  const chat: ChatFn = async (_messages, format) =>
    "metric" in ((format as { properties?: object }).properties ?? {})
      ? { about_spending: true, metric: "list", group_by: "none", period: "all_time" }
      : { answer: "" };
  server = createApp({
    dbPath: join(dir, "t.db"),
    uploadDir: join(dir, "up"),
    assistantChat: chat,
    parser: {
      name: "fake",
      parse: async () => ({ merchant: `Shop ${++n}`, date: "2026-11-14", total: 5, currency: "USD", items: [], raw_text: "" }),
    },
  });
});

afterEach(async () => {
  await server.close();
  rmSync(dir, { recursive: true, force: true });
});

const setup = (agent: ReturnType<typeof request.agent>, username = "jason", password = "correct horse") =>
  agent.post("/api/auth/setup").send({ username, password });

describe("first run and signing in", () => {
  it("asks for setup, creates the admin, and signs them in", async () => {
    const agent = request.agent(server.app);
    expect((await agent.get("/api/auth/session").expect(200)).body).toEqual({ user: null, needsSetup: true, demoAvailable: true, demoOnly: false });

    const res = await setup(agent).expect(201);
    expect(res.body).toMatchObject({ username: "jason", type: "admin" });
    expect(res.headers["set-cookie"][0]).toMatch(/HttpOnly/);
    expect((await agent.get("/api/auth/session")).body).toMatchObject({ user: { username: "jason", type: "admin" }, needsSetup: false });
    await agent.get("/api/receipts").expect(200);

    // Setup only works once.
    await setup(request.agent(server.app), "someone", "another password").expect(409);
  });

  it("checks setup input", async () => {
    const agent = request.agent(server.app);
    expect((await setup(agent, "", "long enough").expect(400)).body.error).toMatch(/username/);
    expect((await setup(agent, "a b", "long enough").expect(400)).body.error).toMatch(/letters, numbers/);
    expect((await setup(agent, "jason", "short").expect(400)).body.error).toMatch(/at least 8/);
  });

  it("signs in with the right password only, and signs out", async () => {
    await setup(request.agent(server.app)).expect(201);
    const agent = request.agent(server.app);
    await agent.post("/api/auth/login").send({ username: "jason", password: "wrong password" }).expect(401);
    await agent.post("/api/auth/login").send({ username: "nobody", password: "correct horse" }).expect(401);
    await agent.get("/api/receipts").expect(401);

    await agent.post("/api/auth/login").send({ username: "JASON", password: "correct horse" }).expect(200); // names ignore case
    await agent.get("/api/receipts").expect(200);
    await agent.post("/api/auth/logout").expect(204);
    await agent.get("/api/receipts").expect(401);
  });

  it("slows down password guessing", async () => {
    await setup(request.agent(server.app)).expect(201);
    const guess = () => request(server.app).post("/api/auth/login").send({ username: "jason", password: "guess guess" });
    for (let i = 0; i < 10; i++) await guess().expect(401);
    expect((await guess().expect(429)).body.error).toMatch(/Too many/);
    // Even the right password waits out the lockout.
    await request(server.app).post("/api/auth/login").send({ username: "jason", password: "correct horse" }).expect(429);
  });

  it("changes a password and signs out other browsers", async () => {
    const first = request.agent(server.app);
    await setup(first).expect(201);
    const second = request.agent(server.app);
    await second.post("/api/auth/login").send({ username: "jason", password: "correct horse" }).expect(200);

    await first.post("/api/auth/password").send({ current: "wrong", next: "brand new pass" }).expect(400);
    await first.post("/api/auth/password").send({ current: "correct horse", next: "short" }).expect(400);
    await first.post("/api/auth/password").send({ current: "correct horse", next: "brand new pass" }).expect(204);

    await first.get("/api/receipts").expect(200);
    await second.get("/api/receipts").expect(401);
    await request(server.app).post("/api/auth/login").send({ username: "jason", password: "brand new pass" }).expect(200);
  });
});

describe("without signing in", () => {
  it("refuses receipts, photos, questions and users", async () => {
    const app = server.app;
    await request(app).get("/api/receipts").expect(401);
    await request(app).get("/api/receipts/1").expect(401);
    await request(app).get("/api/summary").expect(401);
    await request(app).get("/api/status").expect(401);
    await request(app).post("/api/ask").send({ question: "how much?" }).expect(401);
    await request(app).post("/api/receipts").attach("receipt", Buffer.from("x"), "r.png").expect(401);
    await request(app).get("/api/users").expect(401);
    await request(app).get("/uploads/anything.png").expect(401);
    // A made-up cookie doesn't work either.
    await request(app).get("/api/receipts").set("Cookie", "rt_session=forged").expect(401);
  });
});

describe("each user only sees their own receipts", () => {
  it("keeps receipts, photos, counts, charts and answers apart", async () => {
    const admin = as(server, addUser(server, "jason"));
    const other = as(server, addUser(server, "sam"));

    const { body } = await request(admin).post("/api/receipts").attach("receipt", Buffer.from("mine"), "r.png").expect(201);
    const id = body.receipt.id;
    const photo = `/uploads/${body.receipt.image_path}`;

    await request(admin).get(`/api/receipts/${id}`).expect(200);
    await request(admin).get(photo).expect(200);

    expect((await request(other).get("/api/receipts").expect(200)).body).toEqual([]);
    await request(other).get(`/api/receipts/${id}`).expect(404);
    await request(other).get(photo).expect(404);
    await request(other).patch(`/api/receipts/${id}`).send({ merchant: "Hacked", total: "1" }).expect(404);
    await request(other).delete(`/api/receipts/${id}`).expect(204);
    await request(admin).get(`/api/receipts/${id}`).expect(200); // still there
    expect((await request(other).get("/api/receipts/count")).body.total).toBe(0);
    expect((await request(other).get("/api/summary?group=month")).body).toEqual([]);
    expect((await request(other).post("/api/ask").send({ question: "list my receipts" }).expect(200)).body.receipts).toEqual([]);
    expect((await request(admin).post("/api/ask").send({ question: "list my receipts" }).expect(200)).body.receipts).toHaveLength(1);

    // The same photo can be uploaded by both people; it's only a duplicate for the same person.
    await request(other).post("/api/receipts").attach("receipt", Buffer.from("mine"), "r.png").expect(201);
    await request(admin).post("/api/receipts").attach("receipt", Buffer.from("mine"), "r.png").expect(409);
  });

  it("learns categories per user", async () => {
    const admin = as(server, addUser(server, "jason"));
    const other = as(server, addUser(server, "sam"));
    await request(admin).post("/api/receipts").attach("receipt", Buffer.from("a"), "r.png").expect(201);
    await request(admin).patch("/api/receipts/1").send({ merchant: "Shop 2", category: "Travel" }).expect(200);
    // Shop 2 is now Travel for the admin only.
    const theirs = await request(other).post("/api/receipts").attach("receipt", Buffer.from("b"), "r.png").expect(201);
    expect(theirs.body.receipt.merchant).toBe("Shop 2");
    expect(theirs.body.receipt.category).toBe("Other");
  });
});

describe("managing users", () => {
  it("lets only an admin list and add users", async () => {
    const admin = as(server, addUser(server, "jason"));
    const user = as(server, addUser(server, "sam"));

    await request(user).get("/api/users").expect(403);
    await request(user).post("/api/users").send({ username: "eve", password: "long enough", type: "admin" }).expect(403);

    const added = await request(admin).post("/api/users").send({ username: "alex", password: "long enough", type: "user" }).expect(201);
    expect(added.body).toMatchObject({ username: "alex", type: "user" });
    expect(added.body).not.toHaveProperty("password_hash");
    await request(admin).post("/api/users").send({ username: "ALEX", password: "long enough", type: "user" }).expect(409);
    await request(admin).post("/api/users").send({ username: "pat", password: "long enough", type: "owner" }).expect(400);

    const list = (await request(admin).get("/api/users").expect(200)).body;
    expect(list.map((u: { username: string; type: string }) => `${u.username}:${u.type}`)).toEqual(["jason:admin", "sam:user", "alex:user"]);
    expect(JSON.stringify(list)).not.toMatch(/hash/);

    await request(server.app).post("/api/auth/login").send({ username: "alex", password: "long enough" }).expect(200);
  });
});
