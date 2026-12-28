import type { DealTermsView } from "@peebee/shared";

const ugx = (n: number) => `UGX ${n.toLocaleString("en-UG")}`;

/** Rent applies to started periods from acceptance, not local calendar days. */
export function rentPeriodDisclosure(period: "day" | "week"): string {
  const length = period === "week" ? "7-day (168-hour)" : "24-hour";
  return `A full charge applies for each started ${length} period from agreement start, including the first period. Partial periods are not prorated.`;
}

/** Render the confirmed server-provided start, in Uganda business time. */
export function agreementStartedLabel(since: string | null): string | null {
  if (!since) return null;
  const start = new Date(since);
  if (!Number.isFinite(start.getTime())) return null;
  return `${new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Kampala" }).format(start)} EAT`;
}

/** Plain-words description of an agreed fee. */
export function describeTerms(t: DealTermsView | null | undefined): string {
  if (!t) return "Standard Peebee split";
  if (t.feeType === "rent") {
    if (t.rentAmount == null || !Number.isFinite(t.rentAmount) || t.rentAmount <= 0 || (t.rentPeriod !== "day" && t.rentPeriod !== "week")) {
      return "Fixed rent — amount or billing period unavailable. Confirm the terms.";
    }
    return `Fixed rent ${ugx(t.rentAmount)} per ${t.rentPeriod} — paid by the driver to the owner. ${rentPeriodDisclosure(t.rentPeriod)}`;
  }
  if (t.ownerSharePercent == null || !Number.isFinite(t.ownerSharePercent) || t.ownerSharePercent < 0 || t.ownerSharePercent > 100) return "Share agreement — percentages unavailable. Confirm the terms.";
  const owner = t.ownerSharePercent;
  return `Owner gets ${owner}%, driver ${100 - owner}% of each ride after Peebee's cut`;
}
