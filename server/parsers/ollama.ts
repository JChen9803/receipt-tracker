/** Local vision model through Ollama (https://ollama.com). Free and private: the image
 * never leaves the machine running Ollama, which can be this PC or another one on the
 * network (set OLLAMA_HOST).
 *
 * The model is asked for JSON matching RECEIPT_SCHEMA (Ollama's structured outputs), and
 * the answer is then checked again here, because small models still make mistakes.
 */
import sharp from "sharp";
import {
  CATEGORIES, isCategory, isReviewField, type LineItem, type ParserStatus, REVIEW_FIELDS, type ReviewField,
} from "../../shared/types.ts";
import { isValidDate } from "../validate.ts";
import { titleIfShouting } from "./ocr.ts";
import type { ParsedReceipt, ReceiptParser } from "./types.ts";

export const DEFAULT_OLLAMA_HOST = "http://127.0.0.1:11434";
export const DEFAULT_OLLAMA_MODEL = "bonsai-2:9b";

export const RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    merchant: { type: ["string", "null"] },
    date: { type: ["string", "null"], description: "YYYY-MM-DD" },
    total: { type: ["number", "null"] },
    currency: { type: "string", description: "ISO 4217 code, e.g. USD" },
    category: { type: "string", enum: [...CATEGORIES] },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { name: { type: "string" }, price: { type: "number" } },
        required: ["name", "price"],
      },
    },
    unsure: { type: "array", items: { type: "string", enum: [...REVIEW_FIELDS] } },
  },
  required: ["merchant", "date", "total", "currency", "category", "items", "unsure"],
} as const;

const PROMPT = `Read this receipt and fill in the JSON fields.

- merchant: the store or business name, as a person would write it (not the address or a slogan).
- date: the purchase date as YYYY-MM-DD.
- total: the final amount paid, including tax and tip. Not the subtotal.
- currency: the ISO currency code. Use USD if nothing says otherwise.
- category: the best fit for the purchase from the allowed list.
- items: each purchased product with the price on its line. Leave out subtotal, tax, total, tip, discounts, change and payment lines.

- unsure: the fields among merchant, date, total and category that were hard to read or that you had to guess. Use an empty list if everything was clear.

Use null for anything you can't read. Don't guess numbers.`;

export interface OllamaOptions {
  host?: string;
  model?: string;
  /** How long to wait for one request. The first request also loads the model. */
  timeoutMs?: number;
}

export interface OllamaConfig {
  host: string;
  model: string;
  timeoutMs: number;
}

/** Settings from options, then the OLLAMA_* environment variables, then defaults. */
export function ollamaConfig(options: OllamaOptions = {}): OllamaConfig {
  let host = (options.host ?? process.env.OLLAMA_HOST ?? DEFAULT_OLLAMA_HOST).replace(/\/+$/, "");
  if (!/^https?:\/\//.test(host)) host = `http://${host}`; // OLLAMA_HOST is often "host:port"
  return {
    host,
    model: options.model ?? process.env.OLLAMA_MODEL ?? DEFAULT_OLLAMA_MODEL,
    timeoutMs: options.timeoutMs ?? Number(process.env.OLLAMA_TIMEOUT_MS ?? 180_000),
  };
}

export interface ChatMessage {
  role: "system" | "user";
  content: string;
  images?: string[];
}

/** One non-streaming chat call whose reply must be JSON matching `format` (a JSON schema). */
export async function chatJson(config: OllamaConfig, messages: ChatMessage[], format: object): Promise<unknown> {
  const res = await fetch(`${config.host}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(config.timeoutMs),
    body: JSON.stringify({ model: config.model, stream: false, think: false, format, options: { temperature: 0 }, messages }),
  });
  const body = (await res.json().catch(() => ({}))) as { message?: { content?: string }; error?: string };
  if (!res.ok) throw new Error(`Ollama returned ${res.status}: ${body.error ?? "unknown error"}`);
  try {
    return JSON.parse(body.message?.content ?? "");
  } catch {
    throw new Error(`Ollama model ${config.model} didn't return valid JSON.`);
  }
}

export class OllamaParser implements ReceiptParser {
  readonly name = "ollama";
  private config: OllamaConfig;

  constructor(options: OllamaOptions = {}) {
    this.config = ollamaConfig(options);
  }

  get host(): string { return this.config.host; }
  get model(): string { return this.config.model; }

  async parse(imagePath: string): Promise<ParsedReceipt> {
    const image = await prepareImage(imagePath);
    const answer = await chatJson(this.config, [{ role: "user", content: PROMPT, images: [image.toString("base64")] }], RECEIPT_SCHEMA);
    return normalizeAnswer(answer, `Read by ${this.model} (Ollama)\n\n${JSON.stringify(answer, null, 2)}`);
  }

  async status(): Promise<ParserStatus> {
    const base = { parser: this.name, model: this.model, host: this.host };
    const get = async (path: string) => {
      const res = await fetch(`${this.host}${path}`, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) throw new Error(String(res.status));
      return res.json() as Promise<{ models?: { name: string; size?: number; size_vram?: number }[] }>;
    };
    let installed: { name: string }[];
    try {
      installed = (await get("/api/tags")).models ?? [];
    } catch {
      return { ...base, state: "unavailable", label: "Ollama isn't running",
        detail: `Couldn't reach Ollama at ${this.host}. Start Ollama, or check OLLAMA_HOST.` };
    }
    if (!installed.some((m) => sameModel(m.name, this.model))) {
      return { ...base, state: "unavailable", label: "Model not downloaded",
        detail: `Ollama is running, but ${this.model} isn't downloaded. Run: ollama pull ${this.model}` };
    }
    const loaded = (await get("/api/ps").catch(() => ({ models: [] }))).models?.find((m) => sameModel(m.name, this.model));
    const processor = loaded?.size
      ? (loaded.size_vram ?? 0) >= loaded.size ? "GPU" : (loaded.size_vram ?? 0) > 0 ? "CPU + GPU" : "CPU"
      : null;
    return { ...base, state: "ready", label: "Local model ready", processor,
      detail: processor
        ? `${this.model} is loaded and running on the ${processor}.`
        : `${this.model} is downloaded. It loads when the next receipt comes in and unloads after 5 idle minutes.` };
  }
}

/** "bonsai-2" and "bonsai-2:latest" are the same model. */
function sameModel(a: string, b: string): boolean {
  const norm = (s: string) => (s.includes(":") ? s : `${s}:latest`);
  return norm(a) === norm(b);
}

/** Upright, at most 1600 px on the long side, JPEG: enough detail for small print,
 * small enough to keep the model fast. */
async function prepareImage(path: string): Promise<Buffer> {
  return sharp(path)
    .rotate()
    .resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
}

const MONEY = (v: unknown): number | null => {
  if (typeof v === "string" && !/\d/.test(v)) return null; // "n/a", "" -> no price, not $0
  const n = typeof v === "string" ? Number(v.replace(/[^0-9.-]/g, "")) : v;
  return typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
};

const TEXT = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const s = v.trim();
  return s && s.toLowerCase() !== "null" ? s : null;
};

const titleOrNull = (s: string | null) => (s ? titleIfShouting(s) : null);

/** Turns the model's answer into a ParsedReceipt, dropping anything malformed. */
export function normalizeAnswer(answer: unknown, rawText: string): ParsedReceipt {
  const a = (answer && typeof answer === "object" ? answer : {}) as Record<string, unknown>;
  const date = TEXT(a.date);
  const currency = TEXT(a.currency)?.toUpperCase();
  const items: LineItem[] = Array.isArray(a.items)
    ? a.items.flatMap((it) => {
        const row = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
        const name = TEXT(row.name);
        const price = MONEY(row.price);
        return name && price !== null ? [{ name, price }] : [];
      })
    : [];
  const flags = new Set<ReviewField>(Array.isArray(a.unsure) ? a.unsure.filter(isReviewField) : []);
  const validDate = date && isValidDate(date) ? date : null;
  // A purchase date in the future is almost certainly a misread.
  if (validDate && validDate > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) flags.add("date");
  return {
    merchant: titleOrNull(TEXT(a.merchant)),
    date: validDate,
    total: MONEY(a.total),
    currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : "USD",
    category: isCategory(a.category) ? a.category : null,
    items,
    raw_text: rawText,
    flags: [...flags],
  };
}
