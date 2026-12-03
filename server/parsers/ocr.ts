/** Baseline parser: Tesseract OCR (tesseract.js, runs inside Node) + regex heuristics.
 * Free and fully local: the English language data ships in node_modules.
 *
 * Deliberately simple: it's the baseline you compare an LLM parser against.
 */
import { createRequire } from "node:module";
import sharp from "sharp";
import { createWorker, PSM, type Worker } from "tesseract.js";
import type { LineItem } from "../../shared/types.ts";
import { makeIsoDate } from "../validate.ts";
import type { ParsedReceipt, ReceiptParser } from "./types.ts";

const require = createRequire(import.meta.url);
const engData = require("@tesseract.js-data/eng") as { langPath: string; gzip: boolean };

// Amounts like "10.60", "$1,234.50" or "3,99". The lookarounds stop "12.345" matching.
const AMOUNT = /(?<![\d.])\$?\s?(\d{1,3}(?:,\d{3})+|\d+)[.,](\d{2})(?!\d)/g;
const SKIP_ITEM_WORDS = ["total", "subtotal", "sub total", "tax", "change", "cash", "visa",
  "mastercard", "amex", "debit", "credit", "balance", "tip", "payment"];

const MONTHS = ["january", "february", "march", "april", "may", "june", "july",
  "august", "september", "october", "november", "december"];

function amounts(line: string): RegExpExecArray[] {
  return [...line.matchAll(AMOUNT)];
}

function toNumber(m: RegExpExecArray): number {
  return Number(`${m[1].replace(/,/g, "")}.${m[2]}`);
}

/** Grayscale + autocontrast + upscale small images: helps with faded thermal paper. */
export async function preprocess(path: string): Promise<Buffer> {
  const img = sharp(path).rotate(); // apply EXIF orientation
  const { width = 0 } = await img.metadata();
  let pipeline = img.grayscale().normalise();
  if (width && width < 1000) pipeline = pipeline.resize({ width: 1000 });
  return pipeline.png().toBuffer();
}

/** Prefer a "total" line (but not "subtotal"); fall back to the largest amount. */
export function extractTotal(lines: string[]): number | null {
  const candidates: number[] = [];
  for (const line of lines) {
    const low = line.toLowerCase();
    if (/\btotal\b/.test(low) && !low.includes("subtotal") && !low.includes("sub total")) {
      const found = amounts(line);
      if (found.length) candidates.push(toNumber(found[found.length - 1]));
    }
  }
  if (candidates.length) return candidates[candidates.length - 1];
  const all = lines.flatMap((l) => amounts(l).map(toNumber));
  return all.length ? Math.max(...all) : null;
}

type DateReader = (m: RegExpExecArray) => [number, number, number] | null; // [year, month, day]

const DATE_PATTERNS: [RegExp, DateReader][] = [
  // 2026-11-14, 2026/11/14
  [/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/g, (m) => [+m[1], +m[2], +m[3]]],
  // 11/14/2026 (US order)
  [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})\b/g, (m) => [+m[3], +m[1], +m[2]]],
  // 11/14/26 (two-digit year, same pivot as Python's strptime: 69-99 -> 19xx)
  [/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2})\b/g, (m) => {
    const yy = +m[3];
    return [yy < 69 ? 2000 + yy : 1900 + yy, +m[1], +m[2]];
  }],
  // Nov 14, 2026 / November 14 2026
  [/\b([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})\b/g, (m) => {
    // "Nov", "Sept" and "November" all count; "Total" or "Store" don't.
    const name = m[1].toLowerCase();
    const month = MONTHS.findIndex((full) => full.startsWith(name));
    return month < 0 ? null : [+m[3], month + 1, +m[2]];
  }],
];


export function extractDate(text: string): string | null {
  const maxYear = new Date().getFullYear() + 1;
  for (const [pattern, read] of DATE_PATTERNS) {
    for (const m of text.matchAll(pattern)) {
      const parts = read(m);
      if (!parts) continue;
      const [year, month, day] = parts;
      const iso = makeIsoDate(year, month, day);
      if (iso && year >= 2000 && year <= maxYear) return iso;
    }
  }
  return null;
}

function trimChars(text: string, chars: string): string {
  let start = 0;
  let end = text.length;
  while (start < end && chars.includes(text[start])) start++;
  while (end > start && chars.includes(text[end - 1])) end--;
  return text.slice(start, end);
}

function letterCount(text: string): number {
  return (text.match(/\p{L}/gu) ?? []).length;
}

/** "BLUE BOTTLE COFFEE" -> "Blue Bottle Coffee"; mixed-case names are left alone. */
export function titleIfShouting(text: string): string {
  const isUpper = text === text.toUpperCase() && text !== text.toLowerCase();
  if (!isUpper) return text;
  return text.toLowerCase().replace(/(^|[^\p{L}'’])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

export function extractMerchant(lines: string[]): string | null {
  for (const line of lines.slice(0, 6)) {
    const cleaned = trimChars(line.trim(), " *-=_#|.");
    if (cleaned.length >= 3 && letterCount(cleaned) >= 3 && amounts(cleaned).length === 0) {
      return titleIfShouting(cleaned);
    }
  }
  return null;
}

export function extractItems(lines: string[]): LineItem[] {
  const items: LineItem[] = [];
  for (const line of lines) {
    const low = line.toLowerCase();
    if (SKIP_ITEM_WORDS.some((w) => low.includes(w))) continue;
    const found = amounts(line);
    if (!found.length) continue;
    const last = found[found.length - 1];
    // Drop trailing dot leaders / "$" and a "2 x" quantity marker before the price.
    const name = trimChars(line.slice(0, last.index), " .-$").replace(/\s+\d*\s*x$/i, "").trim();
    if (name.length >= 2 && letterCount(name) > 0) items.push({ name, price: toNumber(last) });
  }
  return items;
}

export function parseText(text: string): ParsedReceipt {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return {
    merchant: extractMerchant(lines),
    date: extractDate(text),
    total: extractTotal(lines),
    currency: "USD",
    items: extractItems(lines),
    raw_text: text,
  };
}

export class OcrParser implements ReceiptParser {
  readonly name = "ocr";
  private worker: Promise<Worker> | null = null;

  /** One worker is started on first use and reused; starting one takes about a second. */
  private getWorker(): Promise<Worker> {
    this.worker ??= (async () => {
      const worker = await createWorker("eng", undefined, {
        langPath: engData.langPath,
        gzip: engData.gzip,
        cacheMethod: "none", // the data is already local; don't write a cache file into the project
      });
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK }); // same as --psm 6
      return worker;
    })();
    return this.worker;
  }

  async parse(imagePath: string): Promise<ParsedReceipt> {
    const [worker, image] = await Promise.all([this.getWorker(), preprocess(imagePath)]);
    const { data } = await worker.recognize(image);
    return parseText(data.text);
  }

  async status() {
    return { parser: this.name, state: "ready" as const, label: "OCR reader ready",
      detail: "Receipts are read with the built-in OCR reader (tesseract.js). Works offline, but misreads more than the local model." };
  }

  async close(): Promise<void> {
    if (!this.worker) return;
    const worker = await this.worker.catch(() => null);
    this.worker = null;
    await worker?.terminate();
  }
}
