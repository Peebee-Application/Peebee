/**
 * Rideshare built around regular routes: drivers publish a route that repeats on set days,
 * the platform turns it into bookable trips (carpool_trips), and passengers browse by route.
 * Types, labels and the Practice world for those screens live here so the customer app,
 * the workers app and the API agree on one shape.
 */
import { carpoolDayBounds, kampalaCarpoolDate } from "./carpool-time.js";

export interface RideshareRouteSummary {
  key: string;
  from: string;
  to: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  /** Lowest seat price on the route, UGX. */
  price: number;
  nextDepartAt: string | null;
  tripsPerWeek: number;
  drivers: number;
  distanceKm: number | null;
  upcountry: boolean;
}

export interface RideshareStop {
  id: string;
  label: string;
  lat: number;
  lng: number;
  order: number;
}

/** Known Uganda RideShare towns and intermediate stops with verified coordinates. */
export const RIDESHARE_KNOWN_STOPS: Record<string, { lat: number; lng: number }> = {
  entebbe: { lat: 0.0512, lng: 32.4637 },
  "entebbe city": { lat: 0.0612, lng: 32.4637 },
  kajjansi: { lat: 0.2147, lng: 32.5489 },
  "freedom city": { lat: 0.2683, lng: 32.5734 },
  kibuye: { lat: 0.2932, lng: 32.5789 },
  kampala: { lat: 0.3136, lng: 32.5811 },
  kireka: { lat: 0.3474, lng: 32.6490 },
  seeta: { lat: 0.3596, lng: 32.7124 },
  mukono: { lat: 0.3533, lng: 32.7553 },
  lugazi: { lat: 0.3765, lng: 32.9317 },
  jinja: { lat: 0.4244, lng: 33.2042 },
  mpigi: { lat: 0.2250, lng: 32.3136 },
  lukaya: { lat: -0.1436, lng: 31.8692 },
  masaka: { lat: -0.3338, lng: 31.7341 },
  lyantonde: { lat: -0.4031, lng: 31.1572 },
  mbarara: { lat: -0.6072, lng: 30.6545 },
  luweero: { lat: 0.8492, lng: 32.4731 },
  karuma: { lat: 2.2442, lng: 32.2389 },
  gulu: { lat: 2.7724, lng: 32.2881 },
  mubende: { lat: 0.5585, lng: 31.3949 },
  kyenjojo: { lat: 0.6328, lng: 30.6214 },
  "fort portal": { lat: 0.6710, lng: 30.2750 },
  tororo: { lat: 0.6928, lng: 34.1808 },
  mbale: { lat: 1.0821, lng: 34.1750 },
};

export function rideshareStopId(label: string, order: number): string {
  const slug = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "stop";
  return `stp-${order}-${slug}`;
}

/**
 * Build ordered, coordinate-backed stops for a specific trip (origin -> intermediate stops -> destination).
 * Never fabricates straight-line interpolated pins for unknown text-only stops:
 * every intermediate stop MUST either provide explicit finite (lat, lng) or match RIDESHARE_KNOWN_STOPS.
 * Returns { stops, invalidStops } when strict validation is needed.
 */
export function resolveVerifiedTripStops(input: {
  originLabel: string;
  originLat: number;
  originLng: number;
  destLabel: string;
  destLat: number;
  destLng: number;
  rawStops?: Array<string | { id?: string; label: string; lat?: number; lng?: number }>;
}): { stops: RideshareStop[]; invalidStops: string[] } {
  const raw = input.rawStops ?? [];
  const origin: RideshareStop = { id: "origin", label: input.originLabel, lat: input.originLat, lng: input.originLng, order: 0 };
  const intermediates: RideshareStop[] = [];
  const invalidStops: string[] = [];
  const seen = new Set<string>([input.originLabel.trim().toLowerCase(), input.destLabel.trim().toLowerCase()]);
  for (const item of raw) {
    const label = (typeof item === "string" ? item : item?.label ?? "").trim();
    if (!label) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const known = RIDESHARE_KNOWN_STOPS[key];
    const explicitLat = typeof item === "object" && item.lat != null && Number.isFinite(Number(item.lat)) ? Number(item.lat) : undefined;
    const explicitLng = typeof item === "object" && item.lng != null && Number.isFinite(Number(item.lng)) ? Number(item.lng) : undefined;
    const lat = explicitLat ?? known?.lat;
    const lng = explicitLng ?? known?.lng;
    if (lat === undefined || lng === undefined || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      invalidStops.push(label);
      continue;
    }
    const order = intermediates.length + 1;
    const id = (typeof item === "object" && item.id) ? String(item.id) : rideshareStopId(label, order);
    intermediates.push({ id, label, lat, lng, order });
  }
  const dest: RideshareStop = { id: "dest", label: input.destLabel, lat: input.destLat, lng: input.destLng, order: intermediates.length + 1 };
  return { stops: [origin, ...intermediates, dest], invalidStops };
}

export function buildTripStops(input: {
  originLabel: string;
  originLat: number;
  originLng: number;
  destLabel: string;
  destLat: number;
  destLng: number;
  rawStops?: Array<string | { id?: string; label: string; lat?: number; lng?: number }>;
}): RideshareStop[] {
  return resolveVerifiedTripStops(input).stops;
}

export interface RideshareDriverTrip {
  tripId: string;
  routeId: string | null;
  departAt: string;
  /** Days the driver runs this route, e.g. "Weekdays". */
  schedule: string | null;
  driverId: string;
  driverName: string;
  driverPhoto: string | null;
  rating: number | null;
  vehicleName: string;
  vehiclePhoto: string | null;
  plate: string | null;
  seatsLeft: number;
  seatsTotal: number;
  seatPrice: number;
  pickup: string;
  dropoff: string;
  durationMin: number | null;
  /** Ordered, coordinate-backed stops served by THIS specific trip. */
  stops?: RideshareStop[];
}

export interface RideshareRouteDetail {
  from: string;
  to: string;
  date: string;
  drivers: number;
  trips: RideshareDriverTrip[];
  pickups: string[];
  dropoffs: string[];
  following: boolean;
  notifyOn: string | null;
  nextTrip: RideshareDriverTrip | null;
  maxSeatsPerBooking?: number;
}

export interface RideshareDriverRoute {
  id: string;
  from: string;
  to: string;
  stops: string[];
  /** 0 = Monday … 6 = Sunday. */
  days: number[];
  /** Kampala time, "HH:MM". */
  departTime: string;
  seats: number;
  seatPrice: number;
  status: "live" | "paused";
  bookedToday: number;
  nextDepartAt: string | null;
}

export interface RideshareMyRoutes {
  routes: RideshareDriverRoute[];
  stats: { routes: number; seatsBooked: number; earnedWeek: number; heldWeek?: number; grossWeek?: number };
}

export type RideshareCheckStatus = "verified" | "pending" | "missing" | "expired";
export interface RideshareDriverChecks {
  permit: { status: RideshareCheckStatus; detail: string | null };
  vehicle: { status: RideshareCheckStatus; detail: string | null };
  /** Seats the assigned car can offer (its size minus the driver). */
  maxSeats: number | null;
}

export interface RideshareUpcomingTrip {
  tripId: string;
  from: string;
  to: string;
  departAt: string;
  arriveAt: string | null;
  seatsTotal: number;
  seatsTaken: number;
  earned: number;
  stops: string[];
  start: string;
  end: string;
  passengers: Array<{ id: string; name: string; photo: string | null; pickup: string; seats: number }>;
}

export interface RideshareRouteInput {
  originLabel: string;
  originLat: number;
  originLng: number;
  destLabel: string;
  destLat: number;
  destLng: number;
  stops: string[];
  days: number[];
  departTime: string;
  seats: number;
  seatPrice: number;
  insuranceConfirmed: boolean;
  termsAccepted: boolean;
}

/** Routes at least this long are listed under Upcountry. */
export const RIDESHARE_UPCOUNTRY_KM = 80;

export const RIDESHARE_DAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function rideshareRouteKey(from: string, to: string): string {
  return `${from.trim().toLowerCase()}→${to.trim().toLowerCase()}`;
}

/** "Weekdays", "Mon–Sat", "Daily", "Weekends" or the days themselves. */
export function rideshareScheduleLabel(days: readonly number[]): string {
  const set = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b);
  const key = set.join("");
  if (key === "0123456") return "Daily";
  if (key === "01234") return "Weekdays";
  if (key === "012345") return "Mon–Sat";
  if (key === "56") return "Weekends";
  return set.map((d) => RIDESHARE_DAY_SHORT[d]).join(" · ");
}

/** Monday-first weekday (0–6) of a Kampala service date. */
export function rideshareWeekday(day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return (d + 6) % 7;
}

/** The departure instant of "HH:MM" Kampala time on a Kampala service date. */
export function rideshareDeparture(day: string, time: string): Date | null {
  const bounds = carpoolDayBounds(day);
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!bounds || !m) return null;
  return new Date(bounds.start.getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000);
}

/** The next `count` Kampala service dates starting today. */
export function rideshareUpcomingDays(count: number, now = new Date()): string[] {
  return Array.from({ length: count }, (_, i) => kampalaCarpoolDate(new Date(now.getTime() + i * 86_400_000)));
}

// ---------------------------------------------------------------- Practice world

type PracticeDriver = { id: string; name: string; photo: string; rating: number; vehicle: string; vehiclePhoto: string; plate: string; seats: number; price: number; time: string; days: number[] };
type PracticeRoute = { from: [string, number, number]; to: [string, number, number]; pickups: string[]; dropoffs: string[]; minutes: number; drivers: PracticeDriver[] };

const P = (n: string) => `/practice-people/${n}.webp`;
const V = (n: string) => `/vehicles/practice/${n}.webp`;
const ENTEBBE: [string, number, number] = ["Entebbe", 0.0612, 32.4637];
const KAMPALA: [string, number, number] = ["Kampala", 0.3136, 32.5811];
const WEEKDAYS = [0, 1, 2, 3, 4];

const PRACTICE_RIDESHARE_ROUTES: PracticeRoute[] = [
  { from: ENTEBBE, to: KAMPALA, minutes: 45, pickups: ["Victoria Mall, Entebbe", "Kitoro, Entebbe", "Abaita Ababiri"], dropoffs: ["Garden City, Kampala", "Kampala Road", "Wandegeya"], drivers: [
    { id: "rsp-daniel", name: "Daniel Kato", photo: P("david-ssemwogerere"), rating: 4.9, vehicle: "Toyota Wish", vehiclePhoto: V("toyota-wish-2013"), plate: "UBM 314A", seats: 3, price: 6_000, time: "06:30", days: WEEKDAYS },
    { id: "rsp-sarah", name: "Sarah Namusoke", photo: P("sarah-nabirye"), rating: 4.8, vehicle: "Range Rover Velar", vehiclePhoto: V("range-rover-velar-2018"), plate: "UBL 220R", seats: 3, price: 7_000, time: "07:15", days: [0, 1, 2, 3, 4, 5] },
  ] },
  { from: KAMPALA, to: ENTEBBE, minutes: 50, pickups: ["Garden City, Kampala", "Kampala Road", "Kibuye"], dropoffs: ["Victoria Mall, Entebbe", "Kitoro, Entebbe", "Entebbe Airport"], drivers: [
    { id: "rsp-peter", name: "Peter Kato", photo: P("peter-kato"), rating: 4.8, vehicle: "Toyota Noah", vehiclePhoto: V("toyota-noah-2013"), plate: "UBK 118N", seats: 6, price: 6_000, time: "17:00", days: WEEKDAYS },
    { id: "rsp-joan", name: "Joan Akello", photo: P("joan-akello"), rating: 4.7, vehicle: "Toyota Voxy", vehiclePhoto: V("toyota-voxy-2014"), plate: "UBJ 506V", seats: 5, price: 6_000, time: "18:00", days: WEEKDAYS },
  ] },
  { from: KAMPALA, to: ["Jinja", 0.4244, 33.2042], minutes: 120, pickups: ["Kampala Road", "Nakawa", "Mukono"], dropoffs: ["Jinja Main Street", "Source of the Nile", "Jinja Taxi Park"], drivers: [
    { id: "rsp-isaac", name: "Isaac Wamala", photo: P("isaac-wamala"), rating: 4.9, vehicle: "Subaru Impreza", vehiclePhoto: V("subaru-impreza-2016"), plate: "UBH 772S", seats: 3, price: 15_000, time: "07:00", days: [1, 2, 3, 4, 5, 6] },
  ] },
  { from: KAMPALA, to: ["Masaka", -0.3338, 31.7341], minutes: 150, pickups: ["Kampala Road", "Busega", "Nateete"], dropoffs: ["Masaka Town", "Nyendo", "Kyabakuza"], drivers: [
    { id: "rsp-hassan", name: "Hassan Mukasa", photo: P("hassan-mukasa"), rating: 4.7, vehicle: "Toyota Harrier", vehiclePhoto: V("toyota-harrier-2014"), plate: "UBG 903H", seats: 4, price: 12_000, time: "14:00", days: [0, 1, 2, 3, 4, 5, 6] },
  ] },
  { from: KAMPALA, to: ["Mbarara", -0.6072, 30.6545], minutes: 270, pickups: ["Kampala Road", "Busega", "Mpigi"], dropoffs: ["Mbarara Town", "Kakoba", "Ruharo"], drivers: [
    { id: "rsp-charles", name: "Charles Okumu", photo: P("charles-okumu"), rating: 4.8, vehicle: "Toyota Prado", vehiclePhoto: V("toyota-prado-ronaldo-2008"), plate: "UBF 441P", seats: 5, price: 30_000, time: "06:00", days: [0, 2, 4, 5, 6] },
  ] },
  { from: KAMPALA, to: ["Gulu", 2.7724, 32.2881], minutes: 330, pickups: ["Kampala Road", "Kawempe", "Bombo"], dropoffs: ["Gulu Town", "Pece", "Layibi"], drivers: [
    { id: "rsp-grace", name: "Grace Atim", photo: P("grace-atim"), rating: 4.7, vehicle: "Toyota Hiace", vehiclePhoto: V("toyota-hiace-high-roof-15"), plate: "UBE 615G", seats: 6, price: 45_000, time: "05:30", days: [1, 2, 6] },
  ] },
];

function kmBetween(a: [string, number, number], b: [string, number, number]) {
  const r = Math.PI / 180;
  const h = Math.sin(((b[1] - a[1]) * r) / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(((b[2] - a[2]) * r) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

type PracticeSeatHold = { tripId: string; seats: number; status: string };
const practiceFollows = new Map<string, string | null>();
const practiceDriverRoutes: RideshareDriverRoute[] = [];

function practiceTrip(route: PracticeRoute, driver: PracticeDriver, day: string, hold?: PracticeSeatHold | null): RideshareDriverTrip | null {
  if (!driver.days.includes(rideshareWeekday(day))) return null;
  const depart = rideshareDeparture(day, driver.time);
  if (!depart) return null;
  const tripId = `rsp-${day}-${driver.id}`;
  const booked = hold?.tripId === tripId && hold.status !== "cancelled" ? hold.seats : 0;
  return {
    tripId, routeId: `route-${driver.id}`, departAt: depart.toISOString(), schedule: rideshareScheduleLabel(driver.days),
    driverId: driver.id, driverName: driver.name, driverPhoto: driver.photo, rating: driver.rating, vehicleName: driver.vehicle,
    vehiclePhoto: driver.vehiclePhoto, plate: driver.plate, seatsLeft: Math.max(0, driver.seats - booked), seatsTotal: driver.seats,
    seatPrice: driver.price, pickup: route.pickups[0]!, dropoff: route.dropoffs[0]!, durationMin: route.minutes,
  };
}

function practiceRouteTrips(route: PracticeRoute, days: string[], hold?: PracticeSeatHold | null): RideshareDriverTrip[] {
  return days.flatMap((day) => route.drivers.map((d) => practiceTrip(route, d, day, hold)).filter((t): t is RideshareDriverTrip => !!t))
    .sort((a, b) => a.departAt.localeCompare(b.departAt));
}

export function practiceRideshareRouteSummaries(now = new Date()): RideshareRouteSummary[] {
  const days = rideshareUpcomingDays(14, now);
  return PRACTICE_RIDESHARE_ROUTES.map((route) => {
    const next = practiceRouteTrips(route, days).find((t) => Date.parse(t.departAt) > now.getTime()) ?? null;
    const km = Math.round(kmBetween(route.from, route.to));
    return {
      key: rideshareRouteKey(route.from[0], route.to[0]), from: route.from[0], to: route.to[0],
      fromLat: route.from[1], fromLng: route.from[2], toLat: route.to[1], toLng: route.to[2],
      price: Math.min(...route.drivers.map((d) => d.price)), nextDepartAt: next?.departAt ?? null,
      tripsPerWeek: route.drivers.reduce((n, d) => n + d.days.length, 0), drivers: route.drivers.length,
      distanceKm: km, upcountry: km >= RIDESHARE_UPCOUNTRY_KM,
    };
  });
}

function findPracticeRoute(from: string | null, to: string | null) {
  return PRACTICE_RIDESHARE_ROUTES.find((r) => rideshareRouteKey(r.from[0], r.to[0]) === rideshareRouteKey(from ?? "", to ?? ""));
}

export function practiceRideshareRouteDetail(from: string, to: string, date: string, now = new Date(), hold?: PracticeSeatHold | null): RideshareRouteDetail | null {
  const route = findPracticeRoute(from, to);
  if (!route) return null;
  const trips = practiceRouteTrips(route, [date], hold).filter((t) => Date.parse(t.departAt) > now.getTime() - 30 * 60_000);
  const after = carpoolDayBounds(date)?.end.getTime() ?? now.getTime();
  const nextTrip = trips.length ? null : practiceRouteTrips(route, rideshareUpcomingDays(21, new Date(Math.max(after, now.getTime()))), hold).find((t) => Date.parse(t.departAt) > Math.max(after - 86_400_000, now.getTime())) ?? null;
  const key = rideshareRouteKey(route.from[0], route.to[0]);
  return {
    from: route.from[0], to: route.to[0], date, drivers: route.drivers.length, trips, maxSeatsPerBooking: 3,
    pickups: route.pickups, dropoffs: route.dropoffs, following: practiceFollows.has(key), notifyOn: practiceFollows.get(key) ?? null, nextTrip,
  };
}

/** Resolve the fixture selected on the route screen for the canonical Practice order simulator. */
export function practiceRideshareBookingOffer(id: string, now = new Date()) {
  const match = /^rsp-(\d{4}-\d{2}-\d{2})-(rsp-[^/]+)$/.exec(id);
  if (!match) return null;
  for (const route of PRACTICE_RIDESHARE_ROUTES) {
    const driver = route.drivers.find((candidate) => candidate.id === match[2]);
    if (!driver) continue;
    const trip = practiceTrip(route, driver, match[1]!);
    if (!trip || Date.parse(trip.departAt) <= now.getTime()) return null;
    return { trip, from: route.from, to: route.to };
  }
  return null;
}

export function practiceRideshareDriver(id: string | null) {
  return PRACTICE_RIDESHARE_ROUTES.flatMap((route) => route.drivers).find((driver) => driver.id === id);
}

export const PRACTICE_RIDESHARE_DRIVER_ROUTES: RideshareDriverRoute[] = [
  { id: "practice-route-1", from: "Entebbe", to: "Kampala", stops: ["Kajjansi", "Freedom City", "Kibuye"], days: WEEKDAYS, departTime: "06:30", seats: 3, seatPrice: 6_000, status: "live", bookedToday: 3, nextDepartAt: null },
  { id: "practice-route-2", from: "Kampala", to: "Entebbe", stops: ["Kibuye", "Kajjansi"], days: WEEKDAYS, departTime: "17:30", seats: 3, seatPrice: 6_000, status: "live", bookedToday: 2, nextDepartAt: null },
  { id: "practice-route-3", from: "Kampala", to: "Jinja", stops: ["Mukono"], days: [5], departTime: "07:00", seats: 4, seatPrice: 15_000, status: "paused", bookedToday: 0, nextDepartAt: null },
];

export function practiceRideshareMyRoutes(now = new Date()): RideshareMyRoutes {
  const routes = [...practiceDriverRoutes, ...PRACTICE_RIDESHARE_DRIVER_ROUTES].map((r) => {
    const day = rideshareUpcomingDays(14, now).find((d) => r.days.includes(rideshareWeekday(d)) && (rideshareDeparture(d, r.departTime)?.getTime() ?? 0) > now.getTime() - 3 * 3_600_000);
    return { ...r, nextDepartAt: day ? rideshareDeparture(day, r.departTime)?.toISOString() ?? null : null };
  });
  return { routes, stats: { routes: routes.length, seatsBooked: 14, earnedWeek: 96_000 } };
}

export const PRACTICE_RIDESHARE_DRIVER_CHECKS: RideshareDriverChecks = {
  permit: { status: "verified", detail: "Class B · saved" },
  vehicle: { status: "verified", detail: "Logbook & insurance" },
  maxSeats: 4,
};

export function practiceRideshareUpcoming(now = new Date()): RideshareUpcomingTrip {
  const today = kampalaCarpoolDate(now);
  const depart = rideshareDeparture(today, "06:30")!;
  return {
    tripId: `practice-up-${today}`, from: "Entebbe", to: "Kampala", departAt: depart.toISOString(), arriveAt: new Date(depart.getTime() + 45 * 60_000).toISOString(),
    seatsTotal: 3, seatsTaken: 3, earned: 18_000, stops: ["Kajjansi", "Freedom City", "Kibuye"], start: "Victoria Mall, Entebbe", end: "Garden City, Kampala",
    passengers: [
      { id: "p1", name: "Aisha Namukasa", photo: P("aisha-namukasa"), pickup: "Victoria Mall", seats: 1 },
      { id: "p2", name: "Brian Lubwama", photo: P("brian-lubwama"), pickup: "Kajjansi", seats: 1 },
      { id: "p3", name: "Grace Atim", photo: P("grace-atim"), pickup: "Freedom City", seats: 1 },
    ],
  };
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** Practice route browsing and driver-management answers. Seat funding uses the canonical order simulator. */
export function practiceRideshareRoutesRequest(path: string, method: string, body: Record<string, unknown>, query: URLSearchParams, hold?: PracticeSeatHold | null): Response | null {
  if (method === "GET" && path === "/v1/car/rideshare/routes") return json({ routes: practiceRideshareRouteSummaries(), nearLabel: "Entebbe" });
  if (method === "GET" && path === "/v1/car/rideshare/route") {
    const detail = practiceRideshareRouteDetail(query.get("from") ?? "", query.get("to") ?? "", query.get("date") || kampalaCarpoolDate(), new Date(), hold);
    return detail ? json(detail) : json({ error: "route_not_found", message: "That route has no drivers yet." }, 404);
  }
  if (path === "/v1/car/rideshare/follows") {
    const key = rideshareRouteKey(String(body.from ?? query.get("from") ?? ""), String(body.to ?? query.get("to") ?? ""));
    if (method === "POST") { practiceFollows.set(key, typeof body.notifyOn === "string" ? body.notifyOn : null); return json({ ok: true }); }
    if (method === "DELETE") { practiceFollows.delete(key); return json({ ok: true }); }
  }
  if (method === "GET" && path === "/v1/car/rideshare/my-routes") return json(practiceRideshareMyRoutes());
  if (method === "GET" && path === "/v1/car/rideshare/driver-checks") return json(PRACTICE_RIDESHARE_DRIVER_CHECKS);
  if (method === "GET" && path === "/v1/car/rideshare/upcoming") return json({ trip: practiceRideshareUpcoming() });
  if (method === "POST" && path === "/v1/car/rideshare/my-routes") {
    const id = `practice-route-${Date.now()}`;
    practiceDriverRoutes.unshift({ id, from: String(body.originLabel ?? ""), to: String(body.destLabel ?? ""), stops: Array.isArray(body.stops) ? body.stops.map(String) : [], days: Array.isArray(body.days) ? body.days.map(Number) : [], departTime: String(body.departTime ?? "06:30"), seats: Number(body.seats ?? 3), seatPrice: Number(body.seatPrice ?? 6_000), status: "live", bookedToday: 0, nextDepartAt: null });
    return json({ id, trips: 10 }, 201);
  }
  const status = /^\/v1\/car\/rideshare\/my-routes\/([^/]+)\/status$/.exec(path);
  if (method === "POST" && status) return json({ ok: true });
  return null;
}
