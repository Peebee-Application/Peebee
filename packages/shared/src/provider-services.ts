import { Bike, Building2, CarFront, Clapperboard, Fuel, GraduationCap, Pill, ShoppingBag, Stethoscope, Utensils, type LucideIcon } from "lucide-react";
import { PROVIDER_TYPES, type ProviderAccount, type ProviderDirectory, type ProviderType } from "./provider-workspaces.js";

export type ServiceMeta = { key: ProviderType; label: string; blurb: string; icon: LucideIcon; addLabel: string };

/** Display order and short copy for the provider home. Names and availability still come from PROVIDER_TYPES and Admin. */
export const SERVICE_META: Record<ProviderType, ServiceMeta> = {
  merchant: { key: "merchant", label: "Merchant", blurb: "Sell products", icon: ShoppingBag, addLabel: "Add another store" },
  food: { key: "food", label: "Food", blurb: "Restaurants & kitchens", icon: Utensils, addLabel: "Add another food business" },
  work: { key: "work", label: "Work", blurb: "Cleaning & repairs", icon: Building2, addLabel: "Add a Work profile" },
  learn: { key: "learn", label: "Learn", blurb: "Courses & schools", icon: GraduationCap, addLabel: "Add another school" },
  car: { key: "car", label: "Car", blurb: "Vehicles & drivers", icon: CarFront, addLabel: "Add an owner or driver role" },
  rider: { key: "rider", label: "Rider", blurb: "Rides & deliveries", icon: Bike, addLabel: "Set up a rider profile" },
  pharmacy: { key: "pharmacy", label: "Pharmacy", blurb: "Medicines & care", icon: Pill, addLabel: "Register a pharmacy" },
  care: { key: "care", label: "Care", blurb: "Doctors, nurses, clinics & hospitals", icon: Stethoscope, addLabel: "Register a clinician or facility" },
  gas: { key: "gas", label: "Fuel", blurb: "Fuel stations", icon: Fuel, addLabel: "Connect a station" },
  studio: { key: "studio", label: "Studio", blurb: "Channels, content & creator earnings", icon: Clapperboard, addLabel: "Set up a channel" },
};

export const SERVICE_ORDER: ProviderType[] = ["merchant", "food", "work", "learn", "car", "rider", "pharmacy", "care", "gas", "studio"];

export function isProviderType(value: string | null | undefined): value is ProviderType {
  return !!value && PROVIDER_TYPES.some(type => type.key === value);
}

export function definitionOf(key: ProviderType) {
  return PROVIDER_TYPES.find(type => type.key === key)!;
}

export type Tone = "approved" | "pending" | "muted";

/** Turns a domain status such as "pending_review" into a calm, consistent chip label without changing it. */
export function statusChip(status: string): { label: string; tone: Tone } {
  const value = status.toLowerCase();
  if (["approved", "active", "verified", "live", "open", "enabled"].includes(value)) return { label: value === "active" ? "Active" : value === "verified" ? "Verified" : "Approved", tone: "approved" };
  if (value === "pending_business_activation") return { label: "Activation pending", tone: "pending" };
  if (value.startsWith("pending") || ["submitted", "in_review", "review", "draft", "incomplete", "awaiting_documents"].includes(value)) return { label: value === "draft" || value === "incomplete" ? "In progress" : "Pending review", tone: "pending" };
  const words = value.replaceAll("_", " ").trim();
  return { label: words ? words[0].toUpperCase() + words.slice(1) : "Unknown", tone: "muted" };
}

export function membershipLabel(membership: string) {
  const words = membership.replaceAll("_", " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

export function accountsFor(directory: ProviderDirectory | null | undefined, key: ProviderType): ProviderAccount[] {
  return directory?.accounts.filter(account => account.type === key) ?? [];
}

/** The best status dot for a service: approved if any linked account is approved, otherwise pending, otherwise none. */
export function serviceTone(directory: ProviderDirectory | null | undefined, key: ProviderType): Tone | "none" {
  const mine = accountsFor(directory, key);
  if (!mine.length) return "none";
  const tones = mine.map(account => statusChip(account.status).tone);
  return tones.includes("approved") ? "approved" : tones.includes("pending") ? "pending" : "muted";
}

/** Opens a zone with this account selected; `path` is a page inside the zone, such as "/business". */
export function workspaceHref(key: ProviderType, account: ProviderAccount, path = "") {
  return `/${key}${path}?providerAccount=${encodeURIComponent(account.id)}&providerMembership=${encodeURIComponent(account.membership)}`;
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : parts[0]?.[1] ?? "")).toUpperCase() || "P";
}

/** A zone that is still being connected is listed, but a rejected or removed registration no longer counts as activated. */
const INACTIVE_STATUSES = new Set(["rejected", "revoked", "removed", "deleted", "closed"]);

/**
 * The services a signed-in person has activated: zones where they have a business or a registration, including ones
 * that are pending or under review. Studio is a hub entry, not a zone. Returns null while the directory is still
 * loading, so the sidebar can show nothing rather than every zone and then hide some.
 */
export function activatedServices(directory: ProviderDirectory | null | undefined, current?: ProviderType): ProviderType[] | null {
  if (!directory) return null;
  const active = new Set(directory.accounts.filter(account => !INACTIVE_STATUSES.has(String(account.status).toLowerCase())).map(account => account.type));
  // The zone that is open is always listed, even before its registration exists.
  if (current && current !== "studio") active.add(current);
  return SERVICE_ORDER.filter(key => key !== "studio" && directory.enabled[key] && active.has(key));
}
