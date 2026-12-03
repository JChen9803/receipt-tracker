/** Parser interface. Every parser takes an image path and returns the same shape,
 * so OCR, a local model, an API model, or anything else can be swapped in and
 * compared on the same data. */
import type { Category, LineItem, ParserStatus, ReviewField } from "../../shared/types.ts";

export interface ParsedReceipt {
  merchant: string | null;
  date: string | null; // ISO YYYY-MM-DD
  total: number | null;
  currency: string;
  items: LineItem[];
  /** What the parser saw: OCR text, or the model's JSON answer. Shown on the review screen. */
  raw_text: string;
  /** The parser's own category guess. A category the user taught for this merchant still wins. */
  category?: Category | null;
  /** Shown to the user after upload, e.g. when a fallback parser had to be used. */
  warning?: string;
  /** Fields worth a second look on the review screen. */
  flags?: ReviewField[];
}

export interface ReceiptParser {
  readonly name: string;
  parse(imagePath: string): Promise<ParsedReceipt>;
  /** Release any resources (e.g. OCR workers). */
  close?(): Promise<void>;
  /** Is this parser able to read receipts right now? Shown in the sidebar and Settings. */
  status?(): Promise<ParserStatus>;
}
