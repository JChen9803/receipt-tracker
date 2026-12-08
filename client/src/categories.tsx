import {
  type Icon, IconBolt, IconBus, IconDeviceTv, IconFirstAidKit, IconHome, IconPlane, IconReceipt, IconShoppingBag,
  IconShoppingCart, IconToolsKitchen2,
} from "@tabler/icons-react";
import type { Category } from "../../shared/types.ts";

/** One color per category, used for dots, bars and icon tiles. Mid-tone, so they read in light and dark mode. */
const CATEGORY_COLORS: Record<Category, string> = {
  Groceries: "#1D9E75",
  Dining: "#D85A30",
  Transport: "#378ADD",
  Shopping: "#7F77DD",
  Health: "#D4537E",
  Entertainment: "#BA7517",
  Housing: "#8A6E4B",
  Utilities: "#639922",
  Travel: "#0F7FA8",
  Other: "#888780",
};

const CATEGORY_ICONS: Record<Category, Icon> = {
  Groceries: IconShoppingCart,
  Dining: IconToolsKitchen2,
  Transport: IconBus,
  Shopping: IconShoppingBag,
  Health: IconFirstAidKit,
  Entertainment: IconDeviceTv,
  Housing: IconHome,
  Utilities: IconBolt,
  Travel: IconPlane,
  Other: IconReceipt,
};

export function categoryColor(name: string): string {
  return CATEGORY_COLORS[name as Category] ?? CATEGORY_COLORS.Other;
}

export function categoryIcon(name: string): Icon {
  return CATEGORY_ICONS[name as Category] ?? CATEGORY_ICONS.Other;
}

/** The category's icon on a soft tint of its color. */
export function CategoryTile({ category, size = 36 }: { category: string; size?: number }) {
  const Icon = categoryIcon(category);
  const color = categoryColor(category);
  return (
    <span className="cat-tile" aria-hidden="true"
          style={{ width: size, height: size, color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}>
      <Icon size={Math.round(size * 0.5)} />
    </span>
  );
}
