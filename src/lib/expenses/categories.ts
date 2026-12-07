import { BedDouble, CarTaxiFront, Receipt, ShoppingBag, Ticket, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { CATEGORY_LABELS } from "@/lib/db/types";
import type { Category } from "@/lib/money";

export { CATEGORY_LABELS };

export const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  stay: BedDouble,
  food: UtensilsCrossed,
  transport: CarTaxiFront,
  activities: Ticket,
  shopping: ShoppingBag,
  other: Receipt,
};

/** Tailwind classes for each category's icon chip (light + dark). */
export const CATEGORY_STYLES: Record<Category, string> = {
  stay: "bg-violet-100 text-violet-700 dark:bg-violet-900/50 dark:text-violet-200",
  food: "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-200",
  transport: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-200",
  activities: "bg-rose-100 text-rose-700 dark:bg-rose-900/50 dark:text-rose-200",
  shopping: "bg-lime-100 text-lime-700 dark:bg-lime-900/50 dark:text-lime-200",
  other: "bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-200",
};
