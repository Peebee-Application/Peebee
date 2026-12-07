import type { WorkServiceType } from "./work-client.js";

export type WorkProviderIdType = "national_id" | "passport" | "driving_permit" | "business_reg";
export type WorkProviderVerificationStatus = "unsubmitted" | "pending" | "verified" | "rejected";

export const WORK_ID_TYPES: ReadonlyArray<{ id: WorkProviderIdType; label: string; placeholder: string; forCompany?: boolean }> = [
  { id: "national_id", label: "Uganda National ID (NIN)", placeholder: "e.g. CM90012345ABCD" },
  { id: "passport", label: "Passport", placeholder: "e.g. B0123456" },
  { id: "driving_permit", label: "Driving Permit", placeholder: "e.g. UGD123456" },
  { id: "business_reg", label: "URSB Business Registration", placeholder: "e.g. 80020001234567", forCompany: true },
];

export const WORK_TRACK_LABELS: Record<WorkServiceType, { title: string; subtitle: string }> = {
  fix: { title: "Fix & Repair", subtitle: "Skilled trades, diagnostics & installations" },
  clean: { title: "Clean & Care", subtitle: "Homes, offices, compounds, cars & pest control" },
  laundry: { title: "Laundry", subtitle: "Wash & fold, dry cleaning, duvets & pressing" },
};

export const WORK_CATEGORY_META: Record<string, { label: string; hint: string }> = {
  // Fix & Repair
  plumbing: { label: "Plumbing", hint: "Pipes, taps, toilets, sinks, pumps & water tanks" },
  electrical: { label: "Electrical", hint: "Wiring, sockets, breakers, Yaka & lighting" },
  mechanic: { label: "Auto Mechanic", hint: "Vehicle servicing, diagnostics, brakes & roadside" },
  "solar-power": { label: "Solar & Power", hint: "Inverters, batteries, panels & backup generators" },
  "ac-cooling": { label: "AC & Cooling", hint: "Split AC servicing, coil wash, regassing & mounting" },
  appliances: { label: "Appliance Repair", hint: "Fridges, washing machines, ovens & microwaves" },
  welding: { label: "Welding & Metal", hint: "Steel gates, rollers, burglar proofing & shades" },
  carpentry: { label: "Carpentry & Locks", hint: "Doors, locks, kitchen cabinets & furniture" },
  painting: { label: "Painting & Walls", hint: "Repainting, damp treatment, plastering & tiles" },
  // Clean & Care
  house: { label: "Home Cleaning", hint: "Apartments, houses & post-move deep cleans" },
  office: { label: "Office & Commercial", hint: "Offices, shops & commercial spaces" },
  fumigation: { label: "Fumigation & Pest Control", hint: "Bedbugs, cockroaches, termites & rodents" },
  compound: { label: "Compound & Garden", hint: "Lawn slashing, hedging, weeding & sweeping" },
  car: { label: "Car Wash & Detail", hint: "Exterior wash, interior vacuum & full detailing" },
  household: { label: "Carpets, Sofas & Tanks", hint: "Upholstery, mattresses, curtains & water tanks" },
  pet: { label: "Pet Grooming", hint: "Dog & cat wash, brushing & grooming" },
  // Laundry
  wash_fold: { label: "Wash & Fold", hint: "Everyday laundry by kg or bag" },
  dry_clean: { label: "Dry Cleaning", hint: "Suits, blazers, dresses & delicates" },
  bulky: { label: "Duvets & Curtains", hint: "Heavy bedding, blankets & curtains" },
  iron: { label: "Ironing & Pressing", hint: "Steam pressing for shirts & formal wear" },
};

export const UGANDA_WORK_ZONES: ReadonlyArray<string> = [
  "Kampala Central",
  "Kololo",
  "Naguru",
  "Bukoto",
  "Ntinda",
  "Kisaasi",
  "Naalya",
  "Kira",
  "Najjera",
  "Bugolobi",
  "Muyenga",
  "Makindye",
  "Munyonyo",
  "Buziga",
  "Rubaga",
  "Mengo",
  "Makerere",
  "Wandegeya",
  "Kawempe",
  "Nansana",
  "Wakiso",
  "Entebbe",
  "Mukono",
  "Jinja",
  "Mbarara",
  "Gulu",
];

export const WORK_RADIUS_OPTIONS: ReadonlyArray<number> = [5, 10, 15, 25, 50];

export function workCategoryKey(type: string, category: string): string {
  const cat = (category || "general").trim().toLowerCase();
  const t = (type || "work").trim().toLowerCase();
  return `${t}:${cat}`;
}

export function workCategoryLabel(category: string): string {
  const clean = (category || "").trim();
  const key = clean.includes(":") ? clean.split(":")[1] : clean;
  if (WORK_CATEGORY_META[key]) return WORK_CATEGORY_META[key].label;
  if (!key) return "General";
  return key.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function workCategoryHint(category: string): string {
  const clean = (category || "").trim();
  const key = clean.includes(":") ? clean.split(":")[1] : clean;
  return WORK_CATEGORY_META[key]?.hint ?? "";
}

/** Counts distinct service categories (type:category) represented by selected service IDs. */
export function distinctServiceCategories(
  services: ReadonlyArray<{ id: string; type: string; category: string }>,
  selectedIds: Iterable<string>,
): string[] {
  const byId = new Map(services.map((s) => [s.id, s]));
  const cats = new Set<string>();
  for (const id of selectedIds) {
    const s = byId.get(id);
    if (s) cats.add(workCategoryKey(s.type, s.category));
  }
  return [...cats];
}

export function parseWorkingZones(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return [...new Set(raw.map((z) => String(z ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 15);
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return [...new Set(parsed.map((z) => String(z ?? "").trim().slice(0, 60)).filter(Boolean))].slice(0, 15);
      }
    } catch {
      return [];
    }
  }
  return [];
}
