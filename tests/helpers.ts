import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { createApp } from "../server/app.ts";
import type { ReceiptParser } from "../server/parsers/index.ts";
import { OcrParser } from "../server/parsers/ocr.ts";

export const SAMPLE = [
  "BLUE BOTTLE COFFEE",
  "123 Main St",
  "Date: 2026-11-14",
  "Latte           5.50",
  "Croissant       4.25",
  "Subtotal        9.75",
  "Tax             0.85",
  "TOTAL          10.60",
];

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Render a plain-text receipt so tests don't need real personal receipts. */
export async function makeReceiptImage(lines: string[]): Promise<Buffer> {
  const height = 60 + 44 * lines.length;
  const text = lines
    .map((line, i) => `<text x="30" y="${60 + 44 * i}" xml:space="preserve">${escapeXml(line)}</text>`)
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="${height}">
    <rect width="100%" height="100%" fill="white"/>
    <g font-family="Consolas, DejaVu Sans Mono, monospace" font-size="28" fill="black">${text}</g>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** A new, empty temp folder. */
export function tempDir(prefix = "receipt-tracker-"): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** A fresh app on a temp database and upload folder, using the shared OCR parser unless given one.
 * Call close() when done: it also deletes the temp folder. */
export function makeTestApp(parser: ReceiptParser = sharedParser) {
  const dir = tempDir();
  const server = createApp({ dbPath: join(dir, "t.db"), uploadDir: join(dir, "up"), parser });
  return {
    app: server.app,
    async close() {
      // The OCR worker is shared across tests (it's slow to start), so only close the DB.
      await server.close().catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** One OCR worker for the whole test file; closed in afterAll. */
class SharedOcr extends OcrParser {
  override async close() {}
  async shutdown() { await super.close(); }
}
export const sharedParser = new SharedOcr();
