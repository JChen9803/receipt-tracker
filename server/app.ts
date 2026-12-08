/** Receipt Tracker API: upload a receipt photo, parse it, categorize it, see analytics. */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { unlink, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import express, { type ErrorRequestHandler, type Request, type Response } from "express";
import multer from "multer";
import { BILL_CATEGORIES, isCategory, type LineItem, type ManualReceipt, type ParserStatus, type ReceiptQuery, type ReceiptUpdate, type UploadResult } from "../shared/types.ts";
import { Assistant, AssistantUnavailableError, type ChatFn, MAX_QUESTION_LENGTH } from "./assistant.ts";
import { authRoutes, blockDemo, currentUser, requireUser } from "./auth.ts";
import { categorize, rememberCorrection } from "./categorize.ts";
import { isSummaryGroup, ReceiptDb, type UserReceipts } from "./db.ts";
import { DEMO_PICTURE_DIR } from "./demo.ts";
import { getParser, type ParsedReceipt, type ReceiptParser } from "./parsers/index.ts";
import { chatJson, ollamaConfig } from "./parsers/ollama.ts";
import { isValidDate, parseMoney } from "./validate.ts";

const ALLOWED_EXT = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp", ".tif", ".tiff"]);
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB upload cap

export interface AppConfig {
  dbPath: string;
  uploadDir: string;
  parser?: ReceiptParser;
  /** The model the assistant talks to. Defaults to Ollama (OLLAMA_HOST / OLLAMA_MODEL). */
  assistantChat?: ChatFn;
  /** Offer the demo account on the sign-in page. Defaults to on unless DEMO=off. */
  demo?: boolean;
  /** A public demo copy: visitors go straight into the demo; no accounts, no sign-in, no Ask. Defaults to DEMO_ONLY=on. */
  demoOnly?: boolean;
}

const isOn = (value: string | undefined) => ["on", "true", "1", "yes"].includes(value?.trim().toLowerCase() ?? "");

export function createApp(config: AppConfig) {
  mkdirSync(config.uploadDir, { recursive: true });
  const db = new ReceiptDb(config.dbPath);
  const parser = config.parser ?? getParser();
  const ollama = ollamaConfig({ timeoutMs: 120_000 });
  const chat: ChatFn = config.assistantChat ?? ((messages, format) => chatJson(ollama, messages, format));
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 } });

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  // ---------- sign-in ----------
  // /api/auth/* is open; everything else under /api, and the receipt photos, needs a signed-in user.
  const demoOnly = config.demoOnly ?? isOn(process.env.DEMO_ONLY);
  authRoutes(app, db, { demo: config.demo ?? process.env.DEMO?.toLowerCase() !== "off", demoOnly });
  const signedIn = requireUser(db, demoOnly);
  app.use("/api", signedIn);
  /** The signed-in user's receipts. Every receipt route goes through this, so nobody sees anyone else's. */
  const mine = (res: Response): UserReceipts => db.forUser(currentUser(res).id);

  // ---------- receipts ----------
  app.get("/api/receipts", (req, res) => {
    const { start, end } = dateArgs(req);
    const { q, status, category, limit, sort } = req.query;
    const query: ReceiptQuery = {
      start,
      end,
      q: typeof q === "string" ? q.slice(0, 100) : null,
      status: status === "needs_review" || status === "confirmed" ? status : null,
      category: isCategory(category) ? category : null,
      limit: typeof limit === "string" && /^\d+$/.test(limit) ? Math.min(Number(limit), 500) : null,
      sort: sort === "highest" ? "highest" : null,
    };
    // bills=hide leaves out rent and utilities, as in /api/summary.
    const bills = req.query.bills === "hide" ? { exclude_categories: [...BILL_CATEGORIES] } : {};
    res.json(mine(res).listReceipts({ ...query, ...bills }));
  });

  app.get("/api/status", async (_req, res) => {
    if (demoOnly) {
      const demo: ParserStatus = { parser: "demo", state: "ready", label: "Demo",
        detail: "This is a demo with mostly made-up receipts, so reading new receipts and Ask are turned off." };
      return void res.json(demo);
    }
    const status: ParserStatus = (await parser.status?.().catch(() => undefined)) ??
      { parser: parser.name, state: "ready", label: "Ready", detail: `Receipts are read by the ${parser.name} parser.` };
    res.json(status);
  });

  app.get("/api/receipts/count", (_req, res) => {
    res.json(mine(res).countReceipts());
  });

  app.get("/api/receipts/:id", (req, res) => {
    const receipt = mine(res).getReceipt(Number(req.params.id));
    if (!receipt) return void res.status(404).json({ error: "Receipt not found." });
    res.json(receipt);
  });

  app.post("/api/receipts", blockDemo, upload.single("receipt"), async (req, res) => {
    const file = req.file;
    if (!file || !file.originalname) {
      return void res.status(400).json({ error: "Choose a receipt image first." });
    }
    const ext = extname(file.originalname).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      return void res.status(400).json({ error: `Unsupported file type '${ext}'. Use JPG, PNG, or WebP.` });
    }

    const imageHash = createHash("sha256").update(file.buffer).digest("hex");
    const receipts = mine(res);
    const dup = receipts.findByHash(imageHash);
    if (dup) return void res.status(409).json({ error: "That receipt was already uploaded.", id: dup.id });

    const filename = `${randomUUID().replace(/-/g, "")}${ext}`; // never trust the client's filename
    const path = join(config.uploadDir, filename);
    await writeFile(path, file.buffer);

    let parsed: Partial<ParsedReceipt> = { raw_text: "", items: [] };
    let warning: string | undefined;
    try {
      parsed = await parser.parse(path);
      warning = parsed.warning;
    } catch (err) { // a parse failure shouldn't lose the upload
      console.error("parse failed", err);
      const kind = err instanceof Error ? err.constructor.name : "Error";
      warning = `Couldn't read that receipt automatically (${kind}). Fill in the details manually.`;
    }

    const category = categorize(receipts, parsed.merchant, parsed.raw_text, parsed.category);
    const id = receipts.insertReceipt({
      ...parsed, category, image_path: filename, image_hash: imageHash, status: "needs_review",
    });
    const body: UploadResult = { receipt: receipts.getReceipt(id)!, warning };
    res.status(201).json(body);
  });

  app.post("/api/receipts/manual", blockDemo, (req, res) => {
    const body = (req.body ?? {}) as Partial<ManualReceipt>;
    const merchant = String(body.merchant ?? "").trim().slice(0, 200);
    if (!merchant) return void res.status(400).json({ error: "Enter the merchant." });
    const date = String(body.date ?? "").trim();
    if (!isValidDate(date)) return void res.status(400).json({ error: "Enter a date like YYYY-MM-DD." });
    const total = parseMoney(body.total);
    if (total.error) return void res.status(400).json({ error: total.error });
    if (total.value === null) return void res.status(400).json({ error: "Enter the total." });

    const items: LineItem[] = [];
    for (const it of Array.isArray(body.items) ? body.items.slice(0, 200) : []) {
      const name = String(it?.name ?? "").trim().slice(0, 200);
      const price = parseMoney(it?.price);
      if (!name && price.value === null && !price.error) continue; // a blank row
      if (!name) return void res.status(400).json({ error: "Every item needs a name." });
      if (price.error || price.value === null) return void res.status(400).json({ error: `Enter a price like 3.49 for ${name}.` });
      items.push({ name, price: price.value });
    }

    const receipts = mine(res);
    const guess = categorize(receipts, merchant);
    const category = isCategory(body.category) ? body.category : guess;
    const id = receipts.insertReceipt({ merchant, date, total: total.value, category, items, status: "confirmed" });
    if (category !== guess) rememberCorrection(receipts, merchant, category); // learn from the pick, as with edits
    res.status(201).json(receipts.getReceipt(id));
  });

  app.patch("/api/receipts/:id", blockDemo, (req, res) => {
    const id = Number(req.params.id);
    const receipts = mine(res);
    const receipt = receipts.getReceipt(id);
    if (!receipt) return void res.status(404).json({ error: "Receipt not found." });

    const body = (req.body ?? {}) as Partial<ReceiptUpdate>;
    const category = isCategory(body.category) ? body.category : "Other";
    const total = parseMoney(body.total);
    if (total.error) return void res.status(400).json({ error: total.error });
    const date = String(body.date ?? "").trim() || null;
    if (date && !isValidDate(date)) return void res.status(400).json({ error: "Date must look like YYYY-MM-DD." });
    const merchant = String(body.merchant ?? "").trim() || null;

    receipts.updateReceipt(id, { merchant, date, total: total.value, category, status: "confirmed", flags: [] });
    if (category !== receipt.category) rememberCorrection(receipts, merchant, category); // learn from the correction
    res.json(receipts.getReceipt(id));
  });

  app.delete("/api/receipts/:id", blockDemo, async (req, res) => {
    const image = mine(res).deleteReceipt(Number(req.params.id));
    if (image) await unlink(join(config.uploadDir, basename(image))).catch(() => {});
    res.status(204).end();
  });

  // ---------- assistant ----------
  app.post("/api/ask", async (req, res) => {
    if (demoOnly) return void res.status(404).json({ error: "Ask isn't available in this demo." });
    const question = typeof req.body?.question === "string" ? req.body.question.trim() : "";
    if (!question) return void res.status(400).json({ error: "Type a question first." });
    if (question.length > MAX_QUESTION_LENGTH) {
      return void res.status(400).json({ error: `Keep questions under ${MAX_QUESTION_LENGTH} characters.` });
    }
    try {
      res.json(await new Assistant(mine(res), chat).ask(question));
    } catch (err) {
      if (!(err instanceof AssistantUnavailableError)) throw err;
      console.error("assistant unavailable", err.message);
      res.status(503).json({ error: "The local model isn't reachable right now, so questions can't be answered. Check Settings for its status." });
    }
  });

  // ---------- analytics ----------
  app.get("/api/summary", (req, res) => {
    const group = req.query.group ?? "month";
    if (!isSummaryGroup(group)) return void res.status(400).json({ error: `unsupported group_by: ${String(group)}` });
    const { start, end } = dateArgs(req);
    // bills=hide leaves out rent and utilities (BILL_CATEGORIES), as the charts do when "Include bills" is off.
    res.json(mine(res).summarize(group, start, end, { bills: req.query.bills !== "hide" }));
  });

  app.use("/api", (_req, res) => void res.status(404).json({ error: "Not found." }));

  // Receipt photos, only to the user whose receipt it is. The name must be a plain file name the database knows.
  app.get("/uploads/:file", signedIn, (req, res) => {
    const file = String(req.params.file);
    if (file !== basename(file) || file.startsWith(".") || !mine(res).ownsImage(file)) {
      return void res.status(404).json({ error: "Not found." });
    }
    res.setHeader("Cache-Control", "private, max-age=3600");
    // The demo's pictures are saved with the app, never among real uploads.
    res.sendFile(join(currentUser(res).demo ? DEMO_PICTURE_DIR : config.uploadDir, file), (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: "Not found." });
    });
  });
  app.use("/uploads", (_req, res) => void res.status(404).json({ error: "Not found." }));

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
      return void res.status(413).json({ error: "That file is too big. The limit is 10 MB." });
    }
    const status = typeof err?.status === "number" ? err.status : 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? "Something went wrong." : String(err.message ?? "Bad request.") });
  };

  app.use(onError);

  return {
    app,
    /** For tests: the database behind the app. */
    db,
    async close() {
      await parser.close?.();
      db.close();
    },
  };
}

function dateArgs(req: Request): { start: string | null; end: string | null } {
  const pick = (v: unknown) => (typeof v === "string" && isValidDate(v) ? v : null);
  return { start: pick(req.query.start), end: pick(req.query.end) };
}
