export const DEFAULT_STAY_SETTINGS = { catalogueEnabled: false, hostFeeBps: 700 };
export type StaySettings = typeof DEFAULT_STAY_SETTINGS;
export const STAY_AREAS = ["Entebbe", "Kampala", "Jinja", "Mukono", "Wakiso", "Mbarara", "Fort Portal", "Gulu"] as const;
export type StayArea = typeof STAY_AREAS[number];
export type StayExtra = { label: string; unit: "booking" | "hour" | "night" | "guest"; priceUgx: number };
export type StayListingInput = {
  title: string; area: StayArea; capacity: number; hourlyUgx: number | null; nightlyUgx: number | null;
  minimumHours: number; checkIn: string; checkOut: string; bufferMinutes: number;
  weeklyDiscountPercent: number; monthlyDiscountPercent: number; extras: StayExtra[];
};
export type StayListing = StayListingInput & { id: string };
export type HostStayListing = StayListing & { status: "draft" | "published" };
export type StaySelection = {
  mode: "hourly" | "nightly"; arrival: string; departure: string; time?: string; hours?: number;
  guests: number; extras: number[];
};
export type StayQuote = { startsAt: number; endsAt: number; lines: { label: string; amountUgx: number }[]; totalUgx: number };

export type StayBlock = { id: string; startsAt: number; endsAt: number };
export type StayBlockInput = { startDate: string; startTime: string; endDate: string; endTime: string };
