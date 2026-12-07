/** Receipt categorization: learned merchant rules first, then keyword rules. */
import { type Category, isCategory } from "../shared/types.ts";
import type { UserReceipts } from "./db.ts";

const KEYWORDS: Partial<Record<Category, string[]>> = {
  Groceries: ["grocery", "market", "supermarket", "trader joe", "whole foods",
    "safeway", "kroger", "aldi", "costco", "produce"],
  Dining: ["cafe", "coffee", "restaurant", "pizza", "burger", "diner", "grill",
    "starbucks", "mcdonald", "bakery", "bar &", "kitchen", "taco"],
  Transport: ["uber", "lyft", "taxi", "shell", "chevron", "exxon", "gas",
    "fuel", "parking", "transit", "metro"],
  Shopping: ["amazon", "target", "walmart", "best buy", "mall", "store", "apparel"],
  Health: ["pharmacy", "cvs", "walgreens", "clinic", "dental", "medical", "drug"],
  Entertainment: ["cinema", "theater", "theatre", "netflix", "spotify", "concert", "arcade"],
  // Not plain "rent": it would also match car rentals.
  Housing: ["apartment", "property management", "leasing office", "landlord", "residences"],
  Utilities: ["electric", "water", "internet", "comcast", "verizon", "at&t", "utility"],
  Travel: ["hotel", "airlines", "airbnb", "airport", "inn", "resort"],
};

/** Normalize a merchant name so "TRADER JOE'S #123" and "Trader Joe's" match. */
export function merchantKey(merchant: string | null | undefined): string {
  if (!merchant) return "";
  return merchant
    .toLowerCase()
    .replace(/[#\d]+/g, " ")
    .replace(/[^a-z& ]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Picks a category, most trusted evidence first:
 * 1. a rule learned from the user's own corrections for this merchant,
 * 2. a keyword in the merchant name ("Blue Bottle Coffee" -> Dining),
 * 3. the parser's own guess (the local model reads the whole receipt),
 * 4. a keyword anywhere near the top of the receipt text,
 * 5. Other. */
export function categorize(
  db: UserReceipts,
  merchant: string | null | undefined,
  rawText = "",
  suggested?: Category | null,
): Category {
  const key = merchantKey(merchant);
  if (key) {
    const learned = db.getMerchantRule(key);
    if (learned) return learned;
  }
  return (
    keywordCategory(key) ??
    suggested ??
    keywordCategory(`${key} ${(rawText ?? "").slice(0, 300).toLowerCase()}`) ??
    "Other"
  );
}

function keywordCategory(haystack: string): Category | null {
  if (!haystack.trim()) return null;
  for (const [category, words] of Object.entries(KEYWORDS) as [Category, string[]][]) {
    if (words.some((w) => haystack.includes(w))) return category;
  }
  return null;
}

export function rememberCorrection(db: UserReceipts, merchant: string | null, category: string): void {
  const key = merchantKey(merchant);
  if (key && isCategory(category)) db.setMerchantRule(key, category);
}
