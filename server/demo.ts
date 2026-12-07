/** The demo account: made-up receipts so someone can look around without uploading anything.
 * Receipts cover the last six months plus this month, 20–30 a month, and are rebuilt each day so they stay current.
 * The ten newest store visits are the PICTURED receipts, whose pictures are saved JPEGs in server/demo-pictures/
 * (made by `npm run demo:pictures`), never in uploads/. The pictures print the time but no date, so they fit any day.
 * A few REAL receipts are mixed in too, with personal details blacked out and no metadata. */
import { fileURLToPath } from "node:url";
import type { Category, LineItem, ReviewField } from "../shared/types.ts";
import type { NewReceipt, UserReceipts } from "./db.ts";

/** Where the demo's saved receipt pictures are. */
export const DEMO_PICTURE_DIR = fileURLToPath(new URL("./demo-pictures/", import.meta.url));

/** The file name of the n-th pictured receipt (from 1). */
export const pictureFile = (n: number) => `demo-${n}.jpg`;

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
  { name: "Maple Court Apartments", category: "Housing", day: 1, item: ["Rent", 1850, 1850] },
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

/** The receipts that have pictures, oldest first. Fixed, so their saved pictures always match; each day they become
 * the ten newest store visits, keeping that day's dates. Changing one means running `npm run demo:pictures` again. */
export const PICTURED: { store: string; items: LineItem[]; time: string }[] = [
  { store: "Panera Bread", time: "12:18", items: [{ name: "You Pick Two", price: 11.49 }, { name: "Iced tea", price: 3.29 }] },
  { store: "Shell", time: "07:52", items: [{ name: "Regular unleaded", price: 46.12 }] },
  { store: "Target", time: "18:41", items: [{ name: "Paper towels", price: 12.99 }, { name: "Dish soap", price: 3.49 }, { name: "Socks 6 pk", price: 12.00 }, { name: "Candle", price: 8.00 }] },
  { store: "Chipotle", time: "19:06", items: [{ name: "Chicken burrito bowl", price: 11.25 }, { name: "Chips & guacamole", price: 5.15 }] },
  { store: "CVS Pharmacy", time: "16:23", items: [{ name: "Vitamin D", price: 11.49 }, { name: "Toothpaste", price: 4.79 }] },
  { store: "Trader Joe's", time: "17:35", items: [
    { name: "Bananas", price: 1.29 }, { name: "Greek yogurt", price: 4.99 }, { name: "Sourdough bread", price: 4.49 },
    { name: "Avocados", price: 3.99 }, { name: "Pasta", price: 1.99 }, { name: "Marinara sauce", price: 3.49 }, { name: "Hummus", price: 3.99 },
  ] },
  { store: "The Home Depot", time: "10:14", items: [{ name: "LED bulbs 4 pk", price: 11.97 }, { name: "Potting soil", price: 8.98 }, { name: "Screws", price: 6.48 }] },
  { store: "AMC Theatres", time: "20:47", items: [{ name: "Adult ticket", price: 15.49 }, { name: "Adult ticket", price: 15.49 }, { name: "Large popcorn", price: 10.29 }] },
  { store: "Harris Teeter", time: "11:02", items: [
    { name: "Whole milk 1 gal", price: 4.19 }, { name: "Large eggs 12 ct", price: 3.79 }, { name: "Chicken breast", price: 10.84 },
    { name: "Baby spinach", price: 3.49 }, { name: "Strawberries", price: 4.99 }, { name: "Cheddar cheese", price: 4.79 },
    { name: "Coffee beans", price: 11.99 }, { name: "Sparkling water 12 pk", price: 5.99 },
  ] },
  { store: "Starbucks", time: "08:16", items: [{ name: "Caffe latte", price: 5.65 }, { name: "Butter croissant", price: 3.95 }] },
];

/** A pictured receipt as it's saved, on the given date. */
export function picturedReceipt(n: number, date: string): NewReceipt {
  const p = PICTURED[n - 1];
  const store = STORES.find((s) => s.name === p.store)!;
  return { ...receipt(store.name, store.category, date, p.items, store.tax), image_path: pictureFile(n) };
}

/** Real receipts, photographed or screenshotted, saved as server/demo-pictures/real-*.jpg with order numbers,
 * card and loyalty numbers and people's names blacked out, and all metadata removed. Amounts are exactly as printed.
 * One with no date printed moves with the made-up pictured receipts; one with a date keeps it, and shows while it's
 * within the demo's six months. */
interface RealReceipt {
  file: string;
  merchant: string;
  category: Category;
  items: LineItem[];
  tax: number;
  total: number;
  /** The date printed on it, if there is one. */
  date?: string;
}

export const REAL: RealReceipt[] = [
  { file: "real-myungga.jpg", merchant: "MyungGa KimBap", category: "Dining", date: "2026-12-06",
    items: [{ name: "Bibimbap", price: 17.99 }], tax: 1.8, total: 19.79 },
  { file: "real-chao-phra-ya.jpg", merchant: "Chao Phra Ya Restaurant", category: "Dining",
    items: [{ name: "Pad see ew, beef", price: 18 }], tax: 3.3, total: 21.3 },
  // Only the total is printed, not what each item cost.
  { file: "real-cava.jpg", merchant: "CAVA", category: "Dining", items: [], tax: 0, total: 15.13 },
  { file: "real-harris-teeter.jpg", merchant: "Harris Teeter", category: "Groceries", tax: 1.01, total: 37.16, items: [
    { name: "Gevalia Colombia coffee", price: 4.99 }, { name: "International Delight creamer", price: 4.79 },
    { name: "Clementines 3 lb", price: 5 }, { name: "Popcorners kettle corn", price: 4.49 },
    { name: "Simply Doritos white cheddar", price: 3.79 }, { name: "Tide Original", price: 12.99 }, { name: "Bag fee", price: 0.1 },
  ] },
];

const realReceipt = (r: RealReceipt, date: string): NewReceipt => ({
  merchant: r.merchant, category: r.category, date, items: r.items, total: r.total, currency: "USD", status: "confirmed",
  image_path: r.file, raw_text: rawText(r.merchant, date, r.items, r.tax, r.total),
});

const real = (file: string) => REAL.find((r) => r.file === file)!;

/** What the newest store visits become each day, oldest first: the pictured receipts, with the undated real ones mixed in. */
const NEWEST: ((date: string) => NewReceipt)[] = [
  ...[1, 2, 3].map((n) => (date: string) => picturedReceipt(n, date)),
  (date) => realReceipt(real("real-cava.jpg"), date),
  ...[4, 5].map((n) => (date: string) => picturedReceipt(n, date)),
  (date) => realReceipt(real("real-harris-teeter.jpg"), date),
  ...[6, 7].map((n) => (date: string) => picturedReceipt(n, date)),
  (date) => realReceipt(real("real-chao-phra-ya.jpg"), date),
  ...[8, 9, 10].map((n) => (date: string) => picturedReceipt(n, date)),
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
  const visits = new Set<NewReceipt>(); // store visits, as opposed to bills and trips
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
      const r = receipt(store.name, store.category, iso(y, m, int(1, lastDay)), [...picks.values()], store.tax);
      visits.add(r);
      month.push(r);
    }
    out.push(...month.sort((a, b) => a.date!.localeCompare(b.date!)));
  }

  // Real receipts with a printed date take the place of a made-up store visit that day, or are added if there's none.
  const start = new Date(today.getFullYear(), today.getMonth() - 6, 1);
  const first = iso(start.getFullYear(), start.getMonth(), 1);
  const last = iso(today.getFullYear(), today.getMonth(), today.getDate());
  for (const r of REAL.filter((r) => r.date && r.date >= first && r.date <= last)) {
    const sameDay = out.findLastIndex((v) => visits.has(v) && v.date === r.date);
    if (sameDay >= 0) {
      visits.delete(out[sameDay]);
      out[sameDay] = realReceipt(r, r.date!);
    } else {
      const at = out.findIndex((v) => v.date! > r.date!);
      out.splice(at < 0 ? out.length : at, 0, realReceipt(r, r.date!));
    }
  }

  // The newest store visits become the pictured receipts and undated real ones, on their dates. Bills and trips have no paper receipt.
  const newest = out.map((r, i) => [r, i] as const).filter(([r]) => visits.has(r)).slice(-NEWEST.length);
  for (const [n, [r, i]] of newest.entries()) out[i] = NEWEST[n](r.date!);

  // The newest two wait for review, so the review flow has something to show.
  const flags: ReviewField[][] = [["total"], ["date", "category"]];
  for (const [i, r] of out.slice(-2).entries()) Object.assign(r, { status: "needs_review", flags: flags[i] });
  return out;
}

/** Fills the demo account with fresh receipts, unless it already has today's set. */
export function refreshDemo(receipts: UserReceipts, today = new Date()): void {
  const day = iso(today.getFullYear(), today.getMonth(), today.getDate());
  // A set from before today's pictures existed (older names, or no real receipts yet) is replaced too.
  if (receipts.demoSeededOn() === day && receipts.ownsImage(real("real-chao-phra-ya.jpg").file)) return;
  receipts.replaceAll(demoReceipts(today), day);
}
