import { Bed, BedDouble, Briefcase, Footprints, GraduationCap, Package, Ruler, Shirt, ShoppingBag, Sparkles, type LucideIcon } from "lucide-react";
import { api } from "../../lib/api";

export type LaundryCatalog = Awaited<ReturnType<typeof api.laundryCatalog>>;
export type LaundryPackage = LaundryCatalog["packages"][number];
export type LaundryItem = LaundryCatalog["items"][number];
export type Treatment = "dry_clean" | "iron";

/** Placeholder settings, used only until the API sends its own (it always does once 0182 code is deployed). */
export const LAUNDRY_DEFAULTS = { extraKgUgx: 3000, rideFeeUgx: 4000, pickup: { startHour: 8, endHour: 17, slotMinutes: 60 }, turnaroundDays: 2 };

export const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;
export const plain = (n: number) => n.toLocaleString("en-UG");

/** "5 – 12 kg" from the kg sizes; the package description for anything without a size (a duvet). */
export function sizeLabel(p: Pick<LaundryPackage, "minKg" | "maxKg" | "description">): string {
  if (p.minKg != null && p.maxKg != null) return `${plain(p.minKg)} – ${plain(p.maxKg)} kg`;
  if (p.maxKg != null) return `Up to ${plain(p.maxKg)} kg`;
  return p.description || "Per load";
}

export function packageIcon(p: Pick<LaundryPackage, "id" | "maxKg">): LucideIcon {
  if (p.maxKg == null) return BedDouble;
  return p.maxKg > 12 ? Package : ShoppingBag;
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

/** The kg an order's bags cover, e.g. one Medium bag covers up to 12 kg. */
export function includedKg(packages: LaundryPackage[], counts: Record<string, number>): number {
  return packages.reduce((sum, p) => sum + (p.maxKg ?? 0) * (counts[p.id] ?? 0), 0);
}
