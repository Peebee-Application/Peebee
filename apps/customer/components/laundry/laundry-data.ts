import { Bed, BedDouble, Briefcase, Footprints, GraduationCap, Ruler, Shirt, ShoppingBag, Sparkles, type LucideIcon } from "lucide-react";
import { api } from "../../lib/api";

export type LaundryCatalog = Awaited<ReturnType<typeof api.laundryCatalog>>;
export type LaundryPackage = LaundryCatalog["packages"][number];
export type LaundryItem = LaundryCatalog["items"][number];
export type Treatment = "dry_clean" | "iron";

/** Placeholder settings, used only until the API sends its own (it always does once 0182 code is deployed). */
export const LAUNDRY_DEFAULTS = { rideFeeUgx: 4000, pickup: { startHour: 8, endHour: 17, slotMinutes: 60 }, turnaroundDays: 2 };

export const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;
export const plain = (n: number) => n.toLocaleString("en-UG");

/** The bag's size as set in Admin ("Fits about 20 shirts"); the description when there is none. */
export function sizeLabel(p: Pick<LaundryPackage, "capacity" | "description">): string {
  return p.capacity || p.description || "Per bag";
}

/** A package with a bag policy is a Peebee bag; one without (a duvet) is priced per piece. */
export const isBag = (p: Pick<LaundryPackage, "notAllowed" | "bagProductId">) => (p.notAllowed?.length ?? 0) > 0 || !!p.bagProductId;

export function packageIcon(p: Pick<LaundryPackage, "notAllowed" | "bagProductId" | "sortOrder">): LucideIcon {
  if (!isBag(p)) return BedDouble;
  return ShoppingBag;
}

/** Filter chips for the item list. Each chip gathers the item categories it stands for. */
export const ITEM_CHIPS: { id: string; label: string; categories: string[] }[] = [
  { id: "traditional", label: "Traditional", categories: ["traditional"] },
  { id: "suits", label: "Suits", categories: ["suits", "jackets"] },
  { id: "home", label: "Home", categories: ["home", "bedding"] },
  { id: "school", label: "School", categories: ["school"] },
  { id: "shoes", label: "Shoes", categories: ["shoes"] },
];

export function itemIcon(item: Pick<LaundryItem, "id" | "category" | "name">): LucideIcon {
  const n = item.name.toLowerCase();
  if (item.category === "shoes") return Footprints;
  if (item.category === "school") return GraduationCap;
  if (n.includes("gomesi")) return Sparkles;
  if (item.category === "home" || item.category === "bedding") return n.includes("pillow") ? Bed : BedDouble;
  if (item.category === "suits" || item.category === "jackets") return Briefcase;
  if (item.category === "bottoms") return Ruler;
  return Shirt;
}

export const priceFor = (item: LaundryItem, t: Treatment) => (t === "dry_clean" ? item.dryCleanUgx : item.ironUgx);
