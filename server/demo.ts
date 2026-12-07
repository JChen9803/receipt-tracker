/** The demo account: made-up receipts so someone can look around without uploading anything.
 * Receipts cover the last six months plus this month, 20–30 a month, and are rebuilt each day so they stay current.
 * The newest ten get pictures, kept in their own folder, never in uploads/. */
import { mkdir, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Category, LineItem, ReviewField } from "../shared/types.ts";
import type { NewReceipt, UserReceipts } from "./db.ts";
import { renderReceiptImage } from "./demoImages.ts";

/** How many of the newest demo receipts have a picture. */
export const DEMO_PHOTOS = 10;

type Item = [name: string, min: number, max: number];

interface Store {
  name: string;
  category: Category;
  /** Rough visits per month, relative to the other stores. */
  weight: number;
  /** How many different items a receipt has. */
  items: [min: number, max: number];
  catalog: Item[];
  /** Sales tax rate. */
  tax: number;
}

const GROCERY: Item[] = [
  ["Bananas", 1.29, 2.49], ["Baby spinach", 2.99, 4.49], ["Whole milk 1 gal", 3.49, 4.79], ["Large eggs 12 ct", 2.89, 4.99],
  ["Sourdough bread", 3.99, 5.99], ["Chicken breast", 7.49, 13.99], ["Ground beef 1 lb", 5.49, 7.99], ["Atlantic salmon", 9.99, 16.99],
  ["Greek yogurt", 1.19, 5.99], ["Cheddar cheese", 3.49, 6.49], ["Pasta", 1.49, 2.99], ["Marinara sauce", 2.79, 5.49],
  ["Avocados", 1.25, 4.99], ["Strawberries", 3.49, 5.99], ["Coffee beans", 8.99, 13.99], ["Cereal", 3.99, 5.79],
  ["Frozen pizza", 4.99, 8.99], ["Olive oil", 7.99, 12.99], ["Rice 2 lb", 2.49, 4.29], ["Sparkling water 12 pk", 4.99, 6.99],
  ["Apples", 3.99, 6.49], ["Tortilla chips", 2.99, 4.49], ["Hummus", 3.29, 4.99], ["Broccoli", 1.99, 3.49],
];

const STORES: Store[] = [
  { name: "Harris Teeter", category: "Groceries", weight: 2.4, items: [5, 14], catalog: GROCERY, tax: 0.02 },
  { name: "Trader Joe's", category: "Groceries", weight: 1.8, items: [4, 11], catalog: GROCERY, tax: 0.02 },
  { name: "Whole Foods Market", category: "Groceries", weight: 0.8, items: [3, 9], catalog: GROCERY, tax: 0.02 },
  { name: "Aldi", category: "Groceries", weight: 0.9, items: [6, 14], catalog: GROCERY, tax: 0.02 },
  {
    name: "Costco Wholesale", category: "Groceries", weight: 0.6, items: [3, 8], tax: 0.02, catalog: [
      ["Kirkland paper towels", 21.99, 24.99], ["Rotisserie chicken", 4.99, 4.99], ["Kirkland olive oil 2 L", 17.99, 19.99],
      ["Frozen berries 4 lb", 12.49, 13.99], ["Coffee 3 lb", 16.99, 19.99], ["Salmon fillets", 24.99, 39.99],
      ["Laundry detergent", 19.99, 24.99], ["Mixed nuts", 14.99, 17.99], ["Eggs 24 ct", 6.99, 8.49],
    ],
  },
  {
    name: "Starbucks", category: "Dining", weight: 2.6, items: [1, 2], tax: 0.0725, catalog: [
      ["Caffe latte", 4.75, 6.45], ["Cold brew", 4.45, 5.95], ["Butter croissant", 3.45, 4.25], ["Egg bites", 5.25, 5.95],
    ],
  },
  {
    name: "Dunkin'", category: "Dining", weight: 1.2, items: [1, 3], tax: 0.0725, catalog: [
      ["Medium iced coffee", 3.29, 3.99], ["Glazed donut", 1.49, 1.79], ["Bacon egg & cheese", 4.99, 5.79], ["Hash browns", 1.99, 2.49],
    ],
  },
  {
    name: "Chipotle", category: "Dining", weight: 1.4, items: [1, 3], tax: 0.0725, catalog: [
      ["Chicken burrito bowl", 10.75, 11.95], ["Steak burrito", 11.95, 13.45], ["Chips & guacamole", 4.95, 5.45], ["Fountain drink", 2.95, 3.25],
    ],
  },
  {
    name: "Panera Bread", category: "Dining", weight: 0.9, items: [1, 3], tax: 0.0725, catalog: [
      ["You Pick Two", 10.99, 12.49], ["Broccoli cheddar soup", 6.49, 7.99], ["Turkey sandwich", 9.99, 11.49], ["Iced tea", 2.99, 3.49],
    ],
  },
  {
    name: "Sakura Sushi", category: "Dining", weight: 0.6, items: [2, 5], tax: 0.0725, catalog: [
      ["Salmon roll", 6.95, 8.95], ["Spicy tuna roll", 7.95, 9.95], ["Miso soup", 2.95, 3.95], ["Chirashi bowl", 18.95, 24.95],
      ["Edamame", 4.95, 5.95], ["Dragon roll", 13.95, 16.95],
    ],
  },
  {
    name: "Marco's Pizza", category: "Dining", weight: 0.6, items: [1, 3], tax: 0.0725, catalog: [
      ["Large pepperoni pizza", 14.99, 18.99], ["Medium veggie pizza", 12.99, 15.99], ["Garlic bread", 5.99, 6.99], ["Wings 8 pc", 9.99, 11.99],
    ],
  },
  {
    name: "Chick-fil-A", category: "Dining", weight: 1.0, items: [1, 3], tax: 0.0725, catalog: [
      ["Chicken sandwich meal", 9.29, 10.49], ["Nuggets 8 ct", 5.25, 5.85], ["Waffle fries", 2.59, 3.19], ["Lemonade", 2.39, 2.99],
    ],
  },
  { name: "Shell", category: "Transport", weight: 1.4, items: [1, 1], tax: 0, catalog: [["Regular unleaded", 34, 58]] },
  { name: "Exxon", category: "Transport", weight: 1.0, items: [1, 1], tax: 0, catalog: [["Regular unleaded", 31, 55]] },
  { name: "Uber", category: "Transport", weight: 0.9, items: [1, 1], tax: 0, catalog: [["Trip", 9.5, 34]] },
  { name: "City Parking Garage", category: "Transport", weight: 0.5, items: [1, 1], tax: 0, catalog: [["Parking", 6, 18]] },
  {
    name: "Target", category: "Shopping", weight: 1.6, items: [2, 6], tax: 0.0725, catalog: [
      ["Paper towels", 8.99, 15.99], ["Shampoo", 5.99, 9.99], ["T-shirt", 8, 15], ["Storage bins", 9.99, 24.99],
      ["Phone charger", 14.99, 24.99], ["Candle", 5, 12], ["Socks 6 pk", 10, 16], ["Dish soap", 2.99, 4.49],
    ],
  },
  {
    name: "The Home Depot", category: "Shopping", weight: 0.7, items: [1, 4], tax: 0.0725, catalog: [
      ["LED bulbs 4 pk", 8.97, 14.97], ["Potting soil", 6.98, 12.98], ["Paint, 1 gal", 32.98, 45.98], ["Screws", 4.98, 9.98],
      ["Extension cord", 12.97, 22.97], ["Air filter", 9.98, 19.98],
    ],
  },
  {
    name: "Best Buy", category: "Shopping", weight: 0.25, items: [1, 1], tax: 0.0725, catalog: [
      ["Wireless earbuds", 49.99, 129.99], ["Keyboard", 39.99, 89.99], ["HDMI cable", 14.99, 24.99], ["Mouse", 24.99, 59.99],
    ],
  },
  {
    name: "TJ Maxx", category: "Shopping", weight: 0.5, items: [1, 4], tax: 0.0725, catalog: [
      ["Sweater", 14.99, 29.99], ["Kitchen towels", 6.99, 9.99], ["Sneakers", 29.99, 49.99], ["Throw pillow", 9.99, 16.99],
    ],
  },
  {
    name: "CVS Pharmacy", category: "Health", weight: 0.9, items: [1, 4], tax: 0.0725, catalog: [
      ["Ibuprofen", 6.49, 11.99], ["Vitamin D", 8.99, 14.99], ["Toothpaste", 3.99, 6.49], ["Prescription copay", 10, 25],
      ["Allergy relief", 12.99, 22.99], ["Bandages", 3.99, 6.99],
    ],
  },
  {
    name: "Walgreens", category: "Health", weight: 0.5, items: [1, 3], tax: 0.0725, catalog: [
      ["Cough drops", 2.99, 4.49], ["Sunscreen", 8.99, 13.99], ["Contact solution", 9.99, 14.99], ["Prescription copay", 10, 25],
    ],
  },
  {
    name: "AMC Theatres", category: "Entertainment", weight: 0.6, items: [1, 3], tax: 0.0725, catalog: [
      ["Adult ticket", 13.99, 17.49], ["Large popcorn", 9.49, 10.99], ["Fountain drink", 6.49, 7.49],
    ],
  },
  {
    name: "Bowlero", category: "Entertainment", weight: 0.25, items: [1, 3], tax: 0.0725, catalog: [
      ["Bowling, 2 games", 24, 36], ["Shoe rental", 5.99, 6.99], ["Nachos", 9.99, 12.99],
    ],
  },
  {
    name: "Barnes & Noble", category: "Entertainment", weight: 0.4, items: [1, 2], tax: 0.0725, catalog: [
      ["Paperback", 12.99, 18.99], ["Hardcover", 24.99, 32.99], ["Puzzle 1000 pc", 16.99, 22.99],
    ],
  },
  { name: "USPS", category: "Other", weight: 0.4, items: [1, 2], tax: 0, catalog: [["Priority Mail", 9.85, 15.5], ["Stamps", 7.3, 14.6]] },
  {
    name: "Sparkle Dry Cleaners", category: "Other", weight: 0.3, items: [1, 3], tax: 0, catalog: [
      ["Shirt, laundered", 3.5, 4.5], ["Suit, dry cleaned", 16, 22], ["Pants", 7, 9],
    ],
  },
];

/** Bills and subscriptions: one each month, on about the same day. */
const MONTHLY: { name: string; category: Category; day: number; item: Item }[] = [
  { name: "Spectrum", category: "Utilities", day: 3, item: ["Internet, 500 Mbps", 79.99, 79.99] },
  { name: "Duke Energy", category: "Utilities", day: 12, item: ["Electric service", 84, 158] },
  { name: "Netflix", category: "Entertainment", day: 15, item: ["Standard plan", 17.99, 17.99] },
  { name: "City Water Services", category: "Utilities", day: 20, item: ["Water and sewer", 34, 61] },
  { name: "Spotify", category: "Entertainment", day: 22, item: ["Premium", 11.99, 11.99] },
];

/** A weekend trip in some months. */
const TRIP: { name: string; item: Item }[] = [
  { name: "Delta Air Lines", item: ["Round trip, economy", 189, 418] },
  { name: "Marriott", item: ["2 nights", 238, 412] },
];

/** A small seeded random generator (mulberry32), so the same day always gives the same receipts. */
function seeded(seed: string): () => number {
  let a = 0;
  for (const ch of seed) a = (Math.imul(a, 31) + ch.charCodeAt(0)) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cents = (n: number) => Math.round(n * 100) / 100;
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function rawText(merchant: string, date: string, items: LineItem[], tax: number, total: number): string {
  const line = (label: string, amount: number) => `${label.padEnd(28)}${amount.toFixed(2).padStart(9)}`;
  return [merchant.toUpperCase(), `Date: ${date}`, ...items.map((i) => line(i.name, i.price)),
    ...(tax ? [line("Tax", tax)] : []), line("TOTAL", total)].join("\n");
}

function receipt(merchant: string, category: Category, date: string, items: LineItem[], taxRate: number): NewReceipt {
  const subtotal = cents(items.reduce((sum, i) => sum + i.price, 0));
  const tax = cents(subtotal * taxRate);
  const total = cents(subtotal + tax);
  return { merchant, category, date, items, total, currency: "USD", status: "confirmed", raw_text: rawText(merchant, date, items, tax, total) };
}

/** Demo receipts from the first day of the month six months before `today` up to `today`, 20–30 a month, oldest first. */
export function demoReceipts(today: Date): NewReceipt[] {
  const random = seeded(iso(today.getFullYear(), today.getMonth(), today.getDate()));
  const between = (min: number, max: number) => min + random() * (max - min);
  const int = (min: number, max: number) => Math.floor(between(min, max + 1));
  const totalWeight = STORES.reduce((sum, s) => sum + s.weight, 0);
  const pickStore = () => {
    let r = random() * totalWeight;
    return STORES.find((s) => (r -= s.weight) < 0) ?? STORES[0];
  };

  const out: NewReceipt[] = [];
  for (let back = 6; back >= 0; back--) {
    const first = new Date(today.getFullYear(), today.getMonth() - back, 1);
    const [y, m] = [first.getFullYear(), first.getMonth()];
    const lastDay = back === 0 ? today.getDate() : new Date(y, m + 1, 0).getDate();
    const month: NewReceipt[] = [];

    for (const bill of MONTHLY.filter((b) => b.day <= lastDay)) {
      month.push(receipt(bill.name, bill.category, iso(y, m, bill.day), [{ name: bill.item[0], price: cents(between(bill.item[1], bill.item[2])) }], 0));
    }
    if (lastDay >= 10 && random() < 0.35) {
      const day = int(1, lastDay - 2);
      for (const [i, t] of TRIP.entries()) {
        month.push(receipt(t.name, "Travel", iso(y, m, day + i), [{ name: t.item[0], price: cents(between(t.item[1], t.item[2])) }], 0));
      }
    }

    const target = int(20, 30);
    while (month.length < target) {
      const store = pickStore();
      const picks = new Map<string, LineItem>();
      const count = Math.min(int(store.items[0], store.items[1]), store.catalog.length);
      while (picks.size < count) {
        const [name, min, max] = store.catalog[int(0, store.catalog.length - 1)];
        picks.set(name, { name, price: cents(between(min, max)) });
      }
      month.push(receipt(store.name, store.category, iso(y, m, int(1, lastDay)), [...picks.values()], store.tax));
    }
    out.push(...month.sort((a, b) => a.date!.localeCompare(b.date!)));
  }

  // The newest two wait for review, so the review flow has something to show.
  const flags: ReviewField[][] = [["total"], ["date", "category"]];
  for (const [i, r] of out.slice(-2).entries()) Object.assign(r, { status: "needs_review", flags: flags[i] });
  return out;
}

/** Fills the demo account with fresh receipts and pictures in `imageDir`, unless it already got today's set. */
export async function refreshDemo(receipts: UserReceipts, imageDir: string, today = new Date()): Promise<void> {
  const day = iso(today.getFullYear(), today.getMonth(), today.getDate());
  if (receipts.demoSeededOn() === day) return;
  const all = demoReceipts(today);
  const newest = all.slice(-DEMO_PHOTOS);

  await mkdir(imageDir, { recursive: true });
  for (const old of await readdir(imageDir)) {
    if (/^demo-.*.jpg$/.test(old)) await unlink(join(imageDir, old)).catch(() => {});
  }
  for (const [i, r] of newest.entries()) {
    r.image_path = `demo-${day}-${i + 1}.jpg`;
    await writeFile(join(imageDir, r.image_path), await renderReceiptImage(r));
  }
  receipts.replaceAll(all, day);
}
