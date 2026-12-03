import type { Category } from "../../shared/types.ts";

/** One color per category, used for dots and bars. Mid-tone, so they read in light and dark mode. */
export const CATEGORY_COLORS: Record<Category, string> = {
  Groceries: "#1D9E75",
  Dining: "#D85A30",
  Transport: "#378ADD",
  Shopping: "#7F77DD",
  Health: "#D4537E",
  Entertainment: "#BA7517",
  Utilities: "#639922",
  Travel: "#0F7FA8",
  Other: "#888780",
};

export function categoryColor(name: string): string {
  return CATEGORY_COLORS[name as Category] ?? CATEGORY_COLORS.Other;
}
