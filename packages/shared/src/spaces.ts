export const spacesDefaults = {
  enabled: false,
  ugxPerUsd: 0,
  pickupServiceId: "",
  cutleryProductId: "",
  bedsheetsProductId: "",
  mattressProductId: "",
  gasBurnerProductId: "",
  reviewMonths: 6,
  halfDayHours: 4,
  dayHours: 8,
  viewingMinutes: 30,
  feeBps: 0,
  remindersDays: 3,
  sandboxPayment: false,
  smsFallback: false,
  accessLeadMinutes: 60,
};
export type SpacesConfig = typeof spacesDefaults;
export type Cluster = "homes" | "offices" | "storage" | "stay";
export type Values = Record<string, string>;
export type Fields = Record<string, string | readonly string[]>;
export const commonFields: Fields = {
  title: "text",
  description: "textarea",
  photos: "Category and WebP/AVIF media key per line, e.g. Kitchen:abc.webp",
  house_rules: "textarea",
  district: "text",
  division: "text",
  parish: "text",
  zone: "text",
  public_radius_meters: "positive",
  power_tier: ["solar_inverter_backup", "standby_generator", "grid_only"],
  internet_tier: "text",
  water_reserve: "text",
  security_tier: "text",
  pricing_currency: ["UGX", "USD"],
  is_efris_ready: ["yes", "no"],
  rate: "positive",
};
export const privateFields: Fields = {
  exact_lat: "decimal",
  exact_lng: "decimal",
  plot_unit: "text",
  access_notes: "textarea",
  owner_type: ["individual", "company"],
  legal_name: "text",
  identity_reference: "NIN or passport verification reference",
  phone: "tel",
  email: "email",
  ownership_proof: "Private document reference",
  bank_account: "Verified bank account token",
  manager_id: "?Pbee user ID",
  title_reference: "?Volume/folio or county/block/plot",
};
export const companyFields: Fields = {
  ursb_document: "Private document reference",
  tin: "text",
  representative_proof: "Private document reference",
};
export const formats: Record<Cluster, Fields> = {
  stay: { stay_id: "Existing Stay listing ID" },
  homes: {
    furnishing: ["furnished", "semi_furnished", "unfurnished"],
    sleeping: ["no_bed", "frame_only", "bed_and_mattress", "complete_bedding"],
    kitchen: ["empty_fitted", "gas_only", "cooker_and_gas", "full_kitchenware_and_cutlery"],
    bath: ["fixtures_only", "starter_kit"],
    bulky_inventory: "textarea",
    tenant_brings: "textarea",
    yaka: ["independent_prepaid", "shared_prepaid"],
    water_billing: "text",
    garbage_security: "text",
    internet: ["fibre_ready_tenant_activates", "active_wifi_tenant_tops_up"],
    cleaning: ["tenant", "included"],
    move_out_cleaning: "number",
    minimum_months: ["1", "3", "6", "12"],
    deposit: "number",
  },
  offices: {
    format: [
      "meeting_room",
      "interview",
      "training",
      "studio",
      "hot_desk",
      "private_suite",
      "serviced_office",
      "commercial_unit",
    ],
    unit: ["hour", "half_day", "day", "month"],
    sqm: "positive",
    seats: "positive",
    fibre_mbps: "number",
    cooling: ["air_conditioned", "ventilation"],
    security_24h: ["yes", "no"],
    access_hours: "text",
    parking_slots: "number",
    projector: "number",
    refreshments: "number",
    extra_hour: "number",
  },
  storage: {
    environment: ["dry_ambient", "chilled_refrigerated", "freezer"],
    unit: ["day", "week", "month"],
    capacity_unit: ["shelf", "crate_box", "pallet_rack", "cubic_space", "full_room"],
    capacity: "positive",
    temperature_range: "text",
    monitoring: "text",
    security_24h: ["yes", "no"],
    cctv: ["yes", "no"],
    locks: "text",
    access_hours: "text",
  },
};
const check = ["pending", "passed", "failed", "not_applicable"];
export const reviewFields: Fields = {
  independent_phone: "tel",
  ownership: ["no", "yes"],
  authorized: ["no", "yes"],
  available_and_price: ["no", "yes"],
  payout_match: ["no", "yes"],
  nira_id_check_status: check,
  ursb_company_check_status: check,
  mlhud_ugnlis_title_check: check,
  proprietor_match: check,
  caveats: "text",
  utb_licence_status: check,
  trading_licence: "text",
  physical_site_verification_status: check,
  notes: "Call notes or recording reference",
  off_platform_collection: ["no", "yes"],
};
export type Space = {
  id: string;
  cluster: Cluster;
  data: Values;
  status: string;
  revision: number;
  privateData?: Values;
  history?: Values[];
};
export type SpaceEvent = {
  id: string;
  kind: string;
  payload: Values;
  recorded_at: string;
  confirmed_at?: string;
  mine: boolean;
};
export type Reservation = {
  id: string;
  role: "owner" | "customer" | "manager";
  cluster: Cluster;
  title: string;
  status: string;
  starts: number;
  ends: number;
  detail: Values;
  access?: Values;
  occupancyStatus?: string;
  initialPaymentRefunded?: boolean;
  events: SpaceEvent[];
};

export const goods = [
  "packaged_retail",
  "general_merchandise",
  "produce",
  "dairy",
  "processed_food",
  "meat",
  "fish",
  "frozen_food",
] as const;
export const kits = ["cutlery", "bedsheets", "mattress", "gas_burner"] as const;
export const methods = [
  "MTN MoMo",
  "Airtel Money",
  "Visa USD",
  "Visa GBP",
  "Mastercard USD",
  "Mastercard GBP",
  "Bank EFT",
] as const;

/** The booking agreement uses Uganda wall-clock times, independent of the device timezone. */
export function spaceBookingStart(local: string): number {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local)) return NaN;
  const start = Date.parse(local + ":00+03:00");
  return Number.isFinite(start) && new Date(start + 10_800_000).toISOString().slice(0, 16) === local ? start : NaN;
}

export function addSpaceMonths(start: number, count: number): number {
  const date = new Date(start + 10_800_000);
  const day = date.getUTCDate();
  date.setUTCMonth(date.getUTCMonth() + count, 1);
  const last = new Date(date);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  date.setUTCDate(Math.min(day, last.getUTCDate()));
  return date.getTime() - 10_800_000;
}

type ReservationTerms = { kind: string; units: number; quantity: number; extra: number; projector?: string; refreshments?: string };

export function spaceBookingTerms(cluster: Cluster, data: Values, input: ReservationTerms, start: number, config: SpacesConfig, fx: number) {
  const home = cluster === "homes";
  const office = cluster === "offices";
  const viewing = input.kind === "viewing";
  const unit = home ? "month" : data.unit;
  const quantity = cluster === "storage" ? input.quantity : 1;
  const hours = unit === "hour" ? 1 : unit === "half_day" ? config.halfDayHours : office ? config.dayHours : unit === "week" ? 168 : 24;
  const extra = office ? input.extra : 0;
  const end = viewing ? start + config.viewingMinutes * 60_000
    : (unit === "month" ? addSpaceMonths(start, input.units) : start + input.units * hours * 3_600_000) + extra * 3_600_000;
  const periodRate = fx * Number(data.rate) * quantity;
  const base = viewing ? 0 : periodRate * (home ? 1 : input.units);
  const deposit = home && !viewing ? fx * Number(data.deposit) : 0;
  const projector = office && input.projector ? fx * Number(data.projector) : 0;
  const refreshments = office && input.refreshments ? fx * Number(data.refreshments) : 0;
  const extraHours = office ? fx * extra * Number(data.extra_hour ?? 0) : 0;
  const subtotal = base + projector + refreshments + extraHours;
  const fee = Math.round((subtotal * config.feeBps) / 10_000);
  return { unit, quantity, extra, end, periodRate, base, deposit, projector, refreshments, extraHours, subtotal, fee, total: subtotal + deposit };
}
