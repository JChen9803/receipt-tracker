/** Sign-in: password hashing, session cookies, and the /api/auth and /api/users routes.
 * Sessions are random tokens in an HttpOnly cookie; the database only stores their sha256. */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Express, Request, RequestHandler, Response } from "express";
import {
  type AuthState, isUserType, MIN_PASSWORD_LENGTH, type User,
} from "../shared/types.ts";
import { DEMO_USERNAME, type ReceiptDb } from "./db.ts";
import { refreshDemo } from "./demo.ts";

const COOKIE = "rt_session";
const SESSION_DAYS = 30;
const MAX_PASSWORD_LENGTH = 200;

// ---------- passwords ----------

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scryptAsync(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (err, key) =>
      err ? reject(err) : resolve(key)));
}

/** "scrypt$<salt>$<hash>", both base64. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = await scryptAsync(password, Buffer.from(salt, "base64"));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** Checked against when the username doesn't exist, so a wrong name takes as long as a wrong password. */
const DUMMY_HASH = await hashPassword(randomBytes(12).toString("hex"));

// ---------- validation ----------

export function usernameError(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return "Enter a username.";
  if (!/^[A-Za-z0-9._-]{2,32}$/.test(value.trim())) return "Usernames are 2–32 letters, numbers, dots, dashes or underscores.";
  if (value.trim().toLowerCase() === DEMO_USERNAME) return "That name is kept for the demo. Pick another.";
  return null;
}

export function passwordError(value: unknown): string | null {
  if (typeof value !== "string" || value.length < MIN_PASSWORD_LENGTH) return `Passwords need at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (value.length > MAX_PASSWORD_LENGTH) return `Keep passwords under ${MAX_PASSWORD_LENGTH} characters.`;
  return null;
}

// ---------- sessions ----------

const tokenId = (token: string) => createHash("sha256").update(token).digest("hex");

function readToken(req: Request): string | null {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === COOKIE) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function setCookie(req: Request, res: Response, token: string, maxAgeSeconds: number): void {
  const parts = [`${COOKIE}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (req.secure) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

/** Starts a session for the user and returns its token (the cookie's value). */
export function newSession(db: ReceiptDb, userId: number): string {
  const token = randomBytes(32).toString("base64url");
  db.createSession(tokenId(token), userId, new Date(Date.now() + SESSION_DAYS * 86_400_000));
  return token;
}

/** The Cookie header that carries a session token. */
export const sessionCookie = (token: string) => `${COOKIE}=${encodeURIComponent(token)}`;

/** Starts a session for the user and sets the cookie. */
function signIn(db: ReceiptDb, req: Request, res: Response, user: User): void {
  setCookie(req, res, newSession(db, user.id), SESSION_DAYS * 86_400);
}

/** The signed-in user, set by requireUser. */
export function currentUser(res: Response): User {
  return res.locals.user as User;
}

/** The session's user. A demo-only copy accepts nobody but the demo. */
function sessionUser(db: ReceiptDb, req: Request, demoOnly: boolean): User | null {
  const token = readToken(req);
  const user = token ? db.sessionUser(tokenId(token)) : null;
  return user && (user.demo || !demoOnly) ? user : null;
}

/** Lets the request through only with a valid session; anything else gets 401. */
export function requireUser(db: ReceiptDb, demoOnly = false): RequestHandler {
  return (req, res, next) => {
    const token = readToken(req);
    const user = sessionUser(db, req, demoOnly);
    if (!user) return void res.status(401).json({ error: "Sign in to continue." });
    res.locals.user = user;
    res.locals.sessionId = tokenId(token!);
    next();
  };
}

/** The demo account can look at everything but change nothing. Put this before routes that change data. */
export const blockDemo: RequestHandler = (_req, res, next) => {
  if (currentUser(res).demo) return void res.status(403).json({ error: "This is the demo, so nothing can be changed. Sign in to your own account to add receipts." });
  next();
};

const requireAdmin: RequestHandler = (_req, res, next) => {
  if (currentUser(res).type !== "admin") return void res.status(403).json({ error: "Only an admin can do that." });
  next();
};

// ---------- failed sign-in limit ----------

const MAX_FAILURES = 10;
const FAILURE_WINDOW_MS = 15 * 60_000;

/** Counts failed sign-ins per address, so passwords can't be guessed quickly. */
class FailureLimit {
  private failures = new Map<string, number[]>();

  blocked(key: string): boolean {
    return this.recent(key).length >= MAX_FAILURES;
  }

  fail(key: string): void {
    this.failures.set(key, [...this.recent(key), Date.now()]);
  }

  clear(key: string): void {
    this.failures.delete(key);
  }

  private recent(key: string): number[] {
    const since = Date.now() - FAILURE_WINDOW_MS;
    const times = (this.failures.get(key) ?? []).filter((t) => t > since);
    if (times.length) this.failures.set(key, times); else this.failures.delete(key);
    return times;
  }
}

// ---------- routes ----------

/** /api/auth/* (open) and /api/users (admin). Call before requireUser guards the rest of /api.
 * `demo`: whether the sign-in page offers the demo account.
 * `demoOnly`: a public demo copy, where the demo is the only account and none can be made or signed in to. */
export function authRoutes(app: Express, db: ReceiptDb, { demo, demoOnly }: { demo: boolean; demoOnly: boolean }): void {
  const limit = new FailureLimit();
  const signedIn = requireUser(db, demoOnly);
  demo ||= demoOnly;
  /** Account routes don't exist on a demo-only copy, so nobody can claim it by running first-time setup. */
  const accounts: RequestHandler = (_req, res, next) => {
    if (demoOnly) return void res.status(404).json({ error: "This is a demo, so there are no accounts to sign in to." });
    next();
  };

  app.get("/api/auth/session", (req, res) => {
    const body: AuthState = {
      user: sessionUser(db, req, demoOnly),
      needsSetup: !demoOnly && db.userCount() === 0,
      demoAvailable: demo,
      demoOnly,
    };
    res.json(body);
  });

  // The demo: made-up receipts, refreshed once a day so they cover the last six months.
  app.post("/api/auth/demo", (req, res) => {
    if (!demo) return void res.status(404).json({ error: "The demo is turned off." });
    const user = db.demoUser();
    refreshDemo(db.forUser(user.id));
    signIn(db, req, res, user);
    res.json(user);
  });

  // First run only: creates the admin account, which takes over any receipts from before sign-in existed.
  app.post("/api/auth/setup", accounts, async (req, res) => {
    const { username, password } = req.body ?? {};
    const error = usernameError(username) ?? passwordError(password);
    if (error) return void res.status(400).json({ error });
    if (db.userCount() > 0) return void res.status(409).json({ error: "This app is already set up. Sign in instead." });
    const user = db.createFirstAdmin(String(username).trim(), await hashPassword(password));
    if (!user) return void res.status(409).json({ error: "This app is already set up. Sign in instead." });
    signIn(db, req, res, user);
    res.status(201).json(user);
  });

  app.post("/api/auth/login", accounts, async (req, res) => {
    const key = req.ip ?? "unknown";
    if (limit.blocked(key)) {
      return void res.status(429).json({ error: "Too many failed sign-ins. Wait 15 minutes and try again." });
    }
    const { username, password } = req.body ?? {};
    const login = typeof username === "string" ? db.findLogin(username.trim()) : null;
    const ok = await verifyPassword(typeof password === "string" ? password : "", login?.passwordHash ?? DUMMY_HASH);
    if (!login || !ok) {
      limit.fail(key);
      return void res.status(401).json({ error: "That username and password don't match." });
    }
    limit.clear(key);
    signIn(db, req, res, login.user);
    res.json(login.user);
  });

  app.post("/api/auth/logout", (req, res) => {
    const token = readToken(req);
    if (token) db.deleteSession(tokenId(token));
    setCookie(req, res, "", 0);
    res.status(204).end();
  });

  // Signs out every other browser too, in case the old password was known to someone.
  app.post("/api/auth/password", accounts, signedIn, blockDemo, async (req, res) => {
    const { current, next } = req.body ?? {};
    const user = currentUser(res);
    const login = db.findLogin(user.username);
    if (!login || !(await verifyPassword(typeof current === "string" ? current : "", login.passwordHash))) {
      return void res.status(400).json({ error: "Your current password isn't right." });
    }
    const error = passwordError(next);
    if (error) return void res.status(400).json({ error });
    db.setPassword(user.id, await hashPassword(next));
    db.deleteOtherSessions(user.id, res.locals.sessionId as string);
    res.status(204).end();
  });

  app.get("/api/users", accounts, signedIn, requireAdmin, (_req, res) => {
    res.json(db.listUsers());
  });

  app.post("/api/users", accounts, signedIn, requireAdmin, async (req, res) => {
    const { username, password, type } = req.body ?? {};
    const error = usernameError(username) ?? passwordError(password) ?? (isUserType(type) ? null : "Pick a user type.");
    if (error) return void res.status(400).json({ error });
    const user = db.createUser(String(username).trim(), await hashPassword(password), type);
    if (!user) return void res.status(409).json({ error: "That username is taken." });
    res.status(201).json(user);
  });
}
