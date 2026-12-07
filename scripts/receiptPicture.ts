/** Pictures of the demo's receipts: a thermal-paper receipt drawn as SVG and rendered to JPEG,
 * slightly turned on a grey background so it looks photographed. Everything on them is made up.
 * Used by demo-pictures.ts; the app itself only serves the saved files. */
import sharp from "sharp";
import type { NewReceipt } from "../server/db.ts";

const WIDTH = 34; // characters per line
const CHAR = 9.6; // px per character at 16px DejaVu Sans Mono
const LINE = 22;
const PAPER_W = Math.ceil(WIDTH * CHAR) + 48;

const STREETS = ["Main St", "Oak Ave", "Market St", "Elm St", "Park Blvd", "Lake Dr", "Hillside Rd", "Center St"];

const escapeXml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/'/g, "&apos;");
const money = (n: number) => n.toFixed(2);

function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** "Name ........ 4.99" padded to the line width. */
const row = (left: string, right: string) => {
  const room = WIDTH - right.length - 1;
  const name = left.length > room ? left.slice(0, room) : left;
  return name + " ".repeat(WIDTH - name.length - right.length) + right;
};
const center = (s: string) => " ".repeat(Math.max(0, Math.floor((WIDTH - s.length) / 2))) + s;

/** The lines printed on the receipt. Address, card and numbers are invented from the receipt itself.
 * There's no date, because the demo moves these receipts to recent days; only the time is printed. */
function receiptLines(r: NewReceipt, time: string): { text: string; bold?: boolean; big?: boolean }[] {
  const h = hash(`${r.merchant}${r.total}`);
  const subtotal = (r.items ?? []).reduce((sum, i) => sum + i.price, 0);
  const tax = Math.max(0, (r.total ?? 0) - subtotal);
  const dashes = "-".repeat(WIDTH);
  return [
    { text: center((r.merchant ?? "Store").toUpperCase()), bold: true, big: true },
    { text: center(`${100 + (h % 8900)} ${STREETS[h % STREETS.length]}`) },
    { text: center(`Springfield · (555) 01${String(h % 100).padStart(2, "0")}`) },
    { text: "" },
    { text: row(`TIME ${time}`, `#${String(h % 100000).padStart(5, "0")}`) },
    { text: dashes },
    ...(r.items ?? []).map((i) => ({ text: row(i.name, money(i.price)) })),
    { text: dashes },
    { text: row("SUBTOTAL", money(subtotal)) },
    ...(tax >= 0.01 ? [{ text: row("TAX", money(tax)) }] : []),
    { text: row("TOTAL", money(r.total ?? 0)), bold: true },
    { text: "" },
    { text: row(`VISA **** ${String(1000 + (h % 9000))}`, money(r.total ?? 0)) },
    { text: row("AUTH", String(100000 + (h % 900000))) },
    { text: "" },
    { text: center("THANK YOU FOR SHOPPING!") },
  ];
}

/** A receipt photo as JPEG. */
export async function renderReceiptImage(r: NewReceipt, time: string): Promise<Buffer> {
  const lines = receiptLines(r, time);
  const h = hash(`${r.merchant}${time}`);
  const paperH = 40 + lines.length * LINE + 70; // text, then a barcode and the torn edge
  const W = PAPER_W + 120;
  const H = paperH + 120;
  const tilt = ((h % 300) / 100 - 1.5).toFixed(2); // -1.5° to 1.5°

  // Torn bottom edge: a zig-zag along the paper's foot.
  let edge = `M0 0H${PAPER_W}V${paperH}`;
  for (let x = PAPER_W; x > 0; x -= 10) edge += `L${x - 5} ${paperH - 6}L${x - 10} ${paperH}`;
  edge += "Z";

  const text = lines.map((l, i) =>
    `<text x="24" y="${44 + i * LINE}" xml:space="preserve"${l.bold ? ' font-weight="bold"' : ""}${l.big ? ' font-size="18"' : ""}>${escapeXml(l.text)}</text>`).join("");
  const barY = 44 + lines.length * LINE - 4;
  const bars = Array.from({ length: 40 }, (_, i) => {
    const w = 1 + ((h >>> (i % 24)) & 3);
    return `<rect x="${60 + i * 6}" y="${barY}" width="${Math.min(w, 4)}" height="34"/>`;
  }).join("");

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <rect width="100%" height="100%" fill="#8d8a84"/>
    <g transform="translate(60 60) rotate(${tilt} ${PAPER_W / 2} ${paperH / 2})">
      <path d="${edge}" fill="#000" opacity="0.18" transform="translate(4 6)"/>
      <path d="${edge}" fill="#fbfaf6"/>
      <g font-family="DejaVu Sans Mono, Consolas, monospace" font-size="16" fill="#2b2a28">${text}</g>
      <g fill="#2b2a28">${bars}</g>
    </g>
  </svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 82 }).toBuffer();
}
