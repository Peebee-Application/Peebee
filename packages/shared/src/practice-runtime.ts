import type { CarpoolSeatHold, ChatMessage, MerchantPayment, OrderRating, VipBookingQuote, VipRequirements } from "./domain.js";
import { practiceDeliveryPosition } from "./practice-delivery.js";
import { endServerPractice, isServerPractice } from "./practice-server.js";
import { practiceTalentRequest, resetPracticeTalent } from "./practice-talent.js";
import { carpoolDayBounds, kampalaCarpoolDate } from "./carpool-time.js";
import { practiceRideshareBookingOffer, practiceRideshareDriver, practiceRideshareRoutesRequest } from "./rideshare-routes.js";
import { practiceTaxipressRequest, rememberPracticeTaxipressOptions, resetPracticeTaxipress } from "./practice-taxipress.js";
import { practiceAccountsPayload, practiceLookup, practiceWalletExtra } from "./practice-accounts.js";
import { practiceWalletView, practiceWalletBalance, practiceWalletSpend, practiceWalletRefund, resetPracticeWallet } from "./practice-wallet.js";
import { practiceWorkRequest, resetPracticeWork } from "./practice-work.js";
import { PRACTICE_MODE_STORAGE_KEY, type PracticeRole } from "./practice.js";
import { practiceModuleOn } from "./modules.js";
import { roundFare } from "./fare.js";
import { haversineKm } from "./geo.js";
import { demoFoodImage, demoFoodMenu } from "./demo-food.js";
// Practice mode is centred on Entebbe: its shops, food places and riders replace the Kampala-only demo catalogue here.
import {
  PRACTICE_ENTEBBE, PRACTICE_FOOD_RESTAURANTS as DEMO_FOOD_RESTAURANTS, PRACTICE_PRODUCTS as DEMO_MARKETPLACE_PRODUCTS,
  PRACTICE_SPOTLIGHT as DEMO_MARKETPLACE_SPOTLIGHT, PRACTICE_STORES as DEMO_MARKETPLACE_STORES, practiceFoodRestaurant as demoFoodRestaurant, practiceRider,
} from "./practice-entebbe.js";
import { practiceSpotlightPosts } from "./practice-spotlight-posts.js";
import { CAR_MODEL_CATALOG, isVipRate } from "./car-model-catalog.js";
import { EDUCATION_STREAMS } from "./education/types.js";
import { handleStudioSandbox } from "./education/studio-sandbox.js";
import {
  DEMO_INSTITUTIONS,
  DEMO_SPROUTS_ACTIVITIES,
  DEMO_SPROUTS_TIMER,
  DEMO_SPROUTS_COPLAY,
  DEMO_FOUNDATIONS_WORKSHEETS,
  DEMO_FOUNDATIONS_SUBMISSIONS,
  DEMO_FOUNDATIONS_MERITS,
  DEMO_ACADEMY_TIMETABLE,
  DEMO_ACADEMY_EXAM,
  DEMO_ACADEMY_REPORT_CARD,
  DEMO_COMPASS_COURSE,
  DEMO_COMPASS_PEER_REVIEW,
  DEMO_COMPASS_CREDENTIAL,
  DEMO_SKILLS_COURSE,
  DEMO_SKILLS_SUBMISSION,
  DEMO_SKILLS_LOGBOOK,
  DEMO_TUITION_INVOICE,
  DEMO_SUBSCRIPTION_PASSES,
  DEMO_GUARDIAN_ALERTS,
  DEMO_LIVE_MEETINGS,
  DEMO_LIVE_PARTICIPANTS,
  DEMO_TUTOR_CONTACTS,
  DEMO_LIVE_CHAT_MESSAGES,
  DEMO_CREATORS,
  DEMO_CREATOR_COURSES,
} from "./education/demo-data.js";

const PRACTICE_STATE_VERSION = 4;
const PRACTICE_ORDER_ID = "practice-order";
const PRACTICE_LIST_ID = "practice-list";
const PRACTICE_PAYMENT_ID = "mpay_practice";
const PRACTICE_MERCHANT_ID = "merchant-practice";
const PRACTICE_OUTLET_ID = "outlet-practice";
const PRACTICE_CAR_CATEGORY_ID = "practice-car-comfort";
/** Luxury and Ambulance services in practice mode, mirroring the live seeded car types. */
const PRACTICE_SPECIAL_CATEGORIES: readonly {id: string; kind: string; service_group: "luxury" | "ambulance"; name: string; seats: number; rate_per_km: number; minimum_fare: number; rate_per_hour: number; description: string; has_vehicles: number; rider: string}[] = [
  { id: "practice-luxury-sedan", kind: "passenger", service_group: "luxury", name: "Luxury Sedan", seats: 4, rate_per_km: 5_000, minimum_fare: 60_000, rate_per_hour: 40_000, description: "Executive sedan with a professional chauffeur - weddings, airport pickups and VIP events.", has_vehicles: 1, rider: "practice-car-driver-lux-1" },
  { id: "practice-luxury-suv", kind: "passenger", service_group: "luxury", name: "Luxury SUV", seats: 6, rate_per_km: 7_000, minimum_fare: 90_000, rate_per_hour: 60_000, description: "Premium SUV for bridal parties and celebrity transport.", has_vehicles: 1, rider: "practice-car-driver-lux-2" },
  { id: "practice-luxury-limo", kind: "passenger", service_group: "luxury", name: "Stretch Limousine", seats: 8, rate_per_km: 12_000, minimum_fare: 200_000, rate_per_hour: 120_000, description: "Red-carpet arrivals, proms and parties.", has_vehicles: 1, rider: "practice-car-driver-lux-3" },
  { id: "practice-luxury-transfer", kind: "passenger", service_group: "luxury", name: "Executive Transfer", seats: 4, rate_per_km: 4_000, minimum_fare: 45_000, rate_per_hour: 0, description: "Point-to-point chauffeur service only.", has_vehicles: 1, rider: "practice-car-driver-lux-4" },
  { id: "practice-ambulance-basic", kind: "passenger", service_group: "ambulance", name: "Basic Ambulance", seats: 2, rate_per_km: 4_000, minimum_fare: 50_000, rate_per_hour: 0, description: "Patient transport with a trained crew.", has_vehicles: 1, rider: "practice-car-driver-amb-1" },
  { id: "practice-ambulance-icu", kind: "passenger", service_group: "ambulance", name: "ICU Ambulance", seats: 2, rate_per_km: 8_000, minimum_fare: 120_000, rate_per_hour: 0, description: "Fully equipped intensive-care ambulance.", has_vehicles: 1, rider: "practice-car-driver-amb-1" },
];
type PracticeSpecialCategory = (typeof PRACTICE_SPECIAL_CATEGORIES)[number];
function practiceSpecialCategory(id: unknown): PracticeSpecialCategory | null { return PRACTICE_SPECIAL_CATEGORIES.find((category) => category.id === id) ?? null; }
/** Standard Car practice uses its own published 30 minute/72 hour schedule window. */
function practiceStandardCarSchedule(value: unknown) {
  if (value == null) return { scheduledFor: null } as const;
  if (!practiceModuleOn("ride.car.scheduled")) {
    return { error: "scheduling_unavailable", message: "Scheduled practice rides are unavailable.", status: 403 } as const;
  }
  const time = typeof value === "string" ? Date.parse(value) : NaN;
  const lead = (time - Date.now()) / 60_000;
  if (!Number.isFinite(time) || lead < 30 || lead > 72 * 60) {
    return { error: "invalid_time", message: "Choose a pickup 30 minutes to 72 hours ahead.", status: 400 } as const;
  }
  return { scheduledFor: new Date(Math.floor(time / 1000) * 1000).toISOString() };
}
function practiceDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  if (![lat1, lng1, lat2, lng2].every(Number.isFinite)) return 0;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(((lng2 - lng1) * Math.PI) / 360) ** 2));
}
function sampleParcelQuote(lat: number, lng: number, toLat: number, toLng: number) {
  const distanceKm = practiceDistanceKm(lat, lng, toLat, toLng);
  const boda = { distanceKm, fee: practiceDeliveryFee(lat, lng, toLat, toLng) };
  if (distanceKm < 25) return { boda, relay: null };
  const station = { name: "Practice Entebbe Station", address: "Entebbe" };
  const meet = { id: "practice-parcel-meet", name: "Practice Kitoro Stage", distanceKm: 2.5, isStation: false };
  return { boda, relay: {
    planKey: "practice-parcel-relay-v1", routeName: "Practice Kampala–Entebbe", direction: "Practice relay",
    total: 18_000, collectTotal: 14_000, station, dropMode: "station" as const, choiceAtOrder: true, meetStages: [meet],
    legs: [
      { leg: 1 as const, kind: "boda" as const, fromName: "Practice pickup", toName: "Practice loading stage", distanceKm: 4, fee: 5500 },
      { leg: 2 as const, kind: "matatu" as const, fromName: "Practice loading stage", toName: station.name, distanceKm: 26, fee: 8500 },
      { leg: 3 as const, kind: "boda" as const, fromName: station.name, toName: "Practice destination", distanceKm: 3.8, fee: 4000 },
    ],
  } };
}

/** A boda delivery fee from the shop to the customer; a shop in Kampala means the long way (relay). */
function practiceDeliveryFee(fromLat: number | null, fromLng: number | null, toLat: number, toLng: number) {
  if (fromLat == null || fromLng == null) return 5_000;
  const km = practiceDistanceKm(fromLat, fromLng, toLat, toLng);
  if (km > 15) return 18_000;
  return Math.max(3_000, Math.round((3_000 + km * 800) / 500) * 500);
}
/** Deterministic direct/extra-stop math shared by the demo quote and order. */
function practiceFoodQuote(
  current: { name: string; lat: number | null; lng: number | null },
  destination: { lat: number; lng: number } | null,
  first?: { name: string; lat: number | null; lng: number | null; fee?: number },
) {
  if (!destination || current.lat == null || current.lng == null) {
    return first ? null : { deliveryFee: 5_000, distanceKm: null };
  }
  const directKm = practiceDistanceKm(current.lat, current.lng, destination.lat, destination.lng);
  if (!first) return {
    deliveryFee: practiceDeliveryFee(current.lat, current.lng, destination.lat, destination.lng),
    distanceKm: Math.round(directKm * 10) / 10,
  };
  if (first.lat == null || first.lng == null) return null;
  const distanceKm = practiceDistanceKm(first.lat, first.lng, current.lat, current.lng) + directKm;
  const routeFee = distanceKm > 15 ? 18_000 : Math.max(3_000, Math.round((3_000 + distanceKm * 800) / 500) * 500);
  const firstFee = first.fee ?? practiceDeliveryFee(first.lat, first.lng, destination.lat, destination.lng);
  const addedFee = Math.max(0, routeFee - firstFee);
  return {
    deliveryFee: firstFee + addedFee, distanceKm: Math.round(distanceKm * 10) / 10,
    shared: { firstPickup: { name: first.name, fee: firstFee }, addedStop: { name: current.name, fee: addedFee } },
  };
}
const PRACTICE_VIP_OPEN_LEAD_MS = 60 * 60_000;
const practiceVipNearby = (lat: number, lng: number) => practiceDistanceKm(lat, lng, PRACTICE_ENTEBBE.lat, PRACTICE_ENTEBBE.lng) <= 20 ? 1 : 0;

function practiceSpecialFare(category: PracticeSpecialCategory, distanceKm: number, hireHours: unknown) {
  const hours = category.service_group === "luxury" ? Math.min(24, Math.max(0, Math.floor(Number(hireHours) || 0))) : 0;
  return roundFare(distanceKm * category.rate_per_km, category.minimum_fare) + hours * category.rate_per_hour;
}
const PRACTICE_SPECIAL_RIDERS = [
  { id: "practice-car-driver-lux-1", name: "James Kiggundu", make: "Mercedes-Benz", model: "S-Class", size: "normal", tier: "comfort", plate: "UBA 001L" },
  { id: "practice-car-driver-lux-2", name: "Brenda Nalwoga", make: "Range Rover", model: "Vogue", size: "large", tier: "comfort", plate: "UBA 002L" },
  { id: "practice-car-driver-lux-3", name: "Peter Lutaaya", make: "Lincoln", model: "Town Car Stretch Limousine", size: "large", tier: "comfort", plate: "UBA 003L" },
  { id: "practice-car-driver-lux-4", name: "Esther Namuli", make: "Lexus", model: "ES 300h", size: "normal", tier: "comfort", plate: "UBB 004L" },
  { id: "practice-car-driver-amb-1", name: "Dr. Moses Opio", make: "Toyota", model: "HiAce Ambulance", size: "large", tier: "comfort", plate: "UBA 999A" },
] as const;
const PRACTICE_CAR_RIDERS = [
  { id: "practice-car-driver-01", name: "Daniel Kato", make: "Toyota", model: "Wish (2013 Model)", size: "normal", tier: "convenient", plate: "UBM 314A", isVip: false, image: "/vehicles/practice/toyota-wish-2013.webp", townDailyUgx: 120000, upcountryDailyUgx: 180000 },
  { id: "practice-car-driver-02", name: "Sarah Namusoke", make: "Range Rover", model: "Velar (2018 Model)", size: "normal", tier: "comfort", plate: "UBV 001V", isVip: true, image: "/vehicles/practice/range-rover-velar-2018.webp", townDailyUgx: 1000000, upcountryDailyUgx: 1500000 },
  { id: "practice-car-driver-03", name: "Peter Okello", make: "Toyota", model: "Land Cruiser TX Kaweesi", size: "large", tier: "convenient", plate: "UBA 777K", isVip: false, image: "/vehicles/practice/toyota-land-cruiser-tx-kaweesi.webp", townDailyUgx: 450000, upcountryDailyUgx: 500000 },
  { id: "practice-car-driver-04", name: "Amina Nankya", make: "Toyota", model: "Voxy (2014 Model)", size: "large", tier: "comfort", plate: "UBF 112T", isVip: true, image: "/vehicles/practice/toyota-voxy-2014.webp", townDailyUgx: 550000, upcountryDailyUgx: 650000 },
  { id: "practice-car-driver-05", name: "Mark Ssemanda", make: "Toyota", model: "Prado (Ronaldo 2008)", size: "normal", tier: "convenient", plate: "UBK 404R", isVip: false, image: "/vehicles/practice/toyota-prado-ronaldo-2008.webp", townDailyUgx: 300000, upcountryDailyUgx: 350000 },
  { id: "practice-car-driver-06", name: "Joyce Akello", make: "Porsche", model: "Panamera (2013 Model)", size: "normal", tier: "comfort", plate: "UBP 911P", isVip: true, image: "/vehicles/practice/porsche-panamera-2013.webp", townDailyUgx: 1200000, upcountryDailyUgx: 1500000 },
  { id: "practice-car-driver-07", name: "Isaac Mugisha", make: "Mercedes-Benz", model: "Station Wagon (2024)", size: "large", tier: "convenient", plate: "UBW 024M", isVip: true, image: "/vehicles/practice/mercedes-benz-station-wagon-2024.webp", townDailyUgx: 1700000, upcountryDailyUgx: 2500000 },
  { id: "practice-car-driver-08", name: "Ruth Atim", make: "Toyota", model: "Noah (2013 Model)", size: "large", tier: "comfort", plate: "UBP 520B", isVip: true, image: "/vehicles/practice/toyota-noah-2013.webp", townDailyUgx: 500000, upcountryDailyUgx: 600000 },
] as const;
/** Entebbe truck and van drivers for Move / Cargo bookings, one per cargo type. */
const PRACTICE_CARGO_RIDERS = [
  { id: "practice-car-driver-cargo-van", category: "peebee-cargo-van", label: "Cargo Van", name: "Samuel Lwanga", make: "Toyota", model: "Hiace panel van", size: "large", tier: "convenient", plate: "UBM 212V", owner: "Entebbe Haulage Co." },
  { id: "practice-car-driver-cargo-pickup", category: "peebee-cargo-pickup", label: "Pickup Truck (1 Ton)", name: "Paul Kyeyune", make: "Isuzu", model: "D-Max pickup", size: "large", tier: "convenient", plate: "UBN 408P", owner: "Kitoro Movers" },
  { id: "practice-car-driver-cargo-truck-3t", category: "peebee-cargo-truck-3t", label: "Box Truck (3 Ton)", name: "George Mwesigwa", make: "Isuzu", model: "NPR box truck", size: "large", tier: "convenient", plate: "UBP 631T", owner: "Entebbe Haulage Co." },
  { id: "practice-car-driver-cargo-truck-7t", category: "peebee-cargo-truck-7t", label: "Heavy Truck (7 Ton)", name: "Fred Tumusiime", make: "Hino", model: "500 heavy truck", size: "large", tier: "convenient", plate: "UBQ 097H", owner: "Lake Region Transporters" },
] as const;
/** Cargo categories RideModal falls back to (rate per km, minimum fare). */
const PRACTICE_MOVE_DISPATCH_LEAD_MS = 60 * 60_000;
const PRACTICE_CARGO_SIZE = [
  ["van", "Up to 800 kg"], ["pickup", "Up to 1 Ton"], ["truck_3t", "Up to 3 Ton"], ["truck_7t", "Up to 7 Ton"],
] as const;
const PRACTICE_CARGO_RATES: Record<string, readonly [number, number]> = {
  "peebee-cargo-van": [2_500, 15_000],
  "peebee-cargo-pickup": [3_500, 25_000],
  "peebee-cargo-truck-3t": [5_000, 45_000],
  "peebee-cargo-truck-7t": [8_000, 80_000],
};
/** Practice Boda pricing for multi-stop + Name your fare (mirrors the API's defaults). */
const PRACTICE_RIDE = { ratePerKm: 1_000, minimumFare: 3_000, stopFee: 1_000, maxStops: 3, minPercent: 70, maxPercent: 150, offerTtlMs: 10 * 60_000, counterTtlMs: 120_000, maxRaises: 5 };
const PRACTICE_RIDE_JOB_ID = "practice-ride-offer";
const PRACTICE_RIDE_JOB_STOPS: PracticeStop[] = [
  { area: "Garden City", address: "Yusuf Lule Road", lat: 0.3209, lng: 32.5917 },
  { area: "Bugolobi Market", address: "Bandali Rise", lat: 0.3176, lng: 32.6133 },
];

function practiceRideQuote(pickup: { lat: number; lng: number }, destination: { lat: number; lng: number }, stops: Array<{ lat: number; lng: number }>) {
  const points = [pickup, ...stops, destination];
  let km = 0;
  for (let i = 1; i < points.length; i++) km += haversineKm(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  const base = roundFare(km * PRACTICE_RIDE.ratePerKm, PRACTICE_RIDE.minimumFare);
  const stopFees = stops.length * roundFare(PRACTICE_RIDE.stopFee);
  const quote = base + stopFees;
  const min = Math.min(quote, roundFare((quote * PRACTICE_RIDE.minPercent) / 100));
  const max = Math.max(quote, roundFare((quote * PRACTICE_RIDE.maxPercent) / 100));
  return { quote, base, stopFees, km, min, max };
}

function practiceOfferSummary(state: PracticeState) {
  if (state.fareOffer == null || state.fareQuote == null) return null;
  const min = Math.min(state.fareQuote, roundFare((state.fareQuote * PRACTICE_RIDE.minPercent) / 100));
  const max = Math.max(state.fareQuote, roundFare((state.fareQuote * PRACTICE_RIDE.maxPercent) / 100));
  const raises = state.fareRaises ?? 0;
  return {
    amount: state.fareOffer, quote: state.fareQuote, min, max,
    expiresAt: state.offerExpiresAt ? new Date(state.offerExpiresAt).toISOString() : null,
    expired: state.offerExpiresAt != null && state.offerExpiresAt <= Date.now(),
    raises, raisesLeft: Math.max(0, PRACTICE_RIDE.maxRaises - raises),
  };
}

function practiceCounters(state: PracticeState) {
  return (state.counters ?? [])
    .filter((c) => c.status === "pending" && c.expiresAt > Date.now())
    .sort((a, b) => a.amount - b.amount)
    .map((c) => ({ id: c.id, amount: c.amount, offer: state.fareOffer ?? 0, rider_id: `practice-${c.riderName.toLowerCase()}`, rider_name: c.riderName, rider_rating: c.rating, rider_verified: 1, expires_at: new Date(c.expiresAt).toISOString(), created_at: new Date(c.expiresAt - PRACTICE_RIDE.counterTtlMs).toISOString() }));
}

/** Practice stops progress on their own once the passenger is aboard: each stop is reached, then left. */
function practiceStops(state: PracticeState) {
  const stops = state.stops ?? [];
  const elapsed = state.autoAdvanceAt != null ? Date.now() - state.autoAdvanceAt : -1;
  const aboard = ["PickedUp", "Handover", "Settle"].includes(state.stage);
  return stops.map((stop, i) => {
    const arriveAt = 22_000 + i * 14_000;
    const status: "pending" | "arrived" | "done" = !aboard ? "pending" : state.stage !== "PickedUp" || elapsed >= arriveAt + 7_000 ? "done" : elapsed >= arriveAt ? "arrived" : "pending";
    return { position: i + 1, area: stop.area, address: stop.address, lat: stop.lat, lng: stop.lng, status, arrivedAt: status === "pending" ? null : nowIso(), departedAt: status === "done" ? nowIso() : null };
  });
}

function practiceRideJobOrder(job: PracticeRideJob) {
  return {
    id: PRACTICE_RIDE_JOB_ID, list_id: "practice-ride-list", customer_id: "practice-customer", customer_name: "Grace N.",
    rider_id: job.claimed ? "practice-rider" : null, rider_name: job.claimed ? "Daniel" : null,
    matching_mode: "first_to_claim", stage: job.stage, type: "parcel", payment_rail: "escrow", funds_model: "merchant_allocations_v1", currency: "UGX",
    estimated_total: job.total, final_total: job.stage === "Create" ? null : job.total, delivery_fee: job.total,
    pickup_area: "Kololo", pickup_address: "Acacia Avenue", pickup_lat: 0.3337, pickup_lng: 32.5934,
    destination_area: "Ntinda", destination_address: "Ntinda Shopping Centre", destination_lat: 0.3536, destination_lng: 32.6162,
    distance_km: 6.1, matched_out_of_range: 0, voice_note_key: null, pin_code: "1357", eta_minutes: job.stage === "Deliver" ? 6 : null,
    restaurant_id: null, is_ride: 1, rider_lat: null, rider_lng: null, rider_location_updated_at: null,
    fare_offer: 6_000, fare_offer_quote: 7_500, fare_offer_raises: 0, stop_count: job.stops.length,
    created_at: nowIso(-3 * 60_000), updated_at: nowIso(),
  };
}

function freshRideJob(): PracticeRideJob {
  return { claimed: false, stage: "Create", total: 6_000, counter: null, stageAt: Date.now(), stops: PRACTICE_RIDE_JOB_STOPS.map((s) => ({ ...s, status: "pending" as const })) };
}

const PRACTICE_RECENT_PLACES = [
  { area: "Kisementi", address: "Acacia Mall, Kisementi, Kampala", lat: 0.3373, lng: 32.5907 },
  { area: "Lugogo", address: "Garden City, Yusuf Lule Road, Kampala", lat: 0.3201, lng: 32.5924 },
  { area: "Entebbe", address: "Entebbe International Airport, Entebbe", lat: 0.0424, lng: 32.4435 },
];
const PRACTICE_PASSENGERS_KEY = "peebee_practice_passengers_v1";
const PRACTICE_RIDESHARE_TRIPS = [
  { route: "entebbe-kampala", from: ["Entebbe City", 0.0612, 32.4637] as const, to: ["Kampala", 0.3136, 32.5811] as const, driver: PRACTICE_CAR_RIDERS[0], price: 15_000 },
  { route: "kampala-entebbe", from: ["Kampala", 0.3136, 32.5811] as const, to: ["Entebbe City", 0.0612, 32.4637] as const, driver: PRACTICE_CAR_RIDERS[1], price: 15_000 },
  { route: "kampala-mukono", from: ["Kampala", 0.3136, 32.5811] as const, to: ["Mukono", 0.3533, 32.7553] as const, driver: PRACTICE_CAR_RIDERS[3], price: 10_000 },
  { route: "kampala-jinja", from: ["Kampala", 0.3136, 32.5811] as const, to: ["Jinja", 0.4244, 33.2042] as const, driver: PRACTICE_CAR_RIDERS[2], price: 25_000 },
];
const PRACTICE_RIDESHARE_HOURS = [6, 9, 13, 16] as const;
const coordinatePart = (value: number) => `${value < 0 ? "n" : "p"}${String(Math.abs(value)).padStart(4, "0")}`;
const decodeCoordinatePart = (value: string) => (value[0] === "n" ? -1 : 1) * Number(value.slice(1)) / 100;

function practiceRideshareTrip(id: string, nearLabel = "Nearby area") {
  const nearMatch = /^practice-rideshare-near-(\d{4}-\d{2}-\d{2})-([pn]\d{4})-([pn]\d{4})-(\d+)-(6|9|13|16)$/.exec(id);
  if (nearMatch) {
    const index = Number(nearMatch[4]);
    const destination = [
      { label: "City centre", lat: 0.06, lng: 0.04, price: 6_000 },
      { label: "Market district", lat: -0.04, lng: 0.08, price: 7_000 },
      { label: "Transit hub", lat: 0.08, lng: -0.05, price: 8_000 },
      { label: "Neighbouring town", lat: -0.08, lng: -0.07, price: 9_000 },
    ][index];
    const lat = decodeCoordinatePart(nearMatch[2]);
    const lng = decodeCoordinatePart(nearMatch[3]);
    const departure = new Date((carpoolDayBounds(nearMatch[1]!)?.start.getTime() ?? NaN) + Number(nearMatch[5]) * 3_600_000);
    if (!destination || !Number.isFinite(departure.getTime()) || departure.getTime() <= Date.now() + 30 * 60_000) return null;
    return { id, route: `nearby-${index}`, from: [`Near ${nearLabel}`, lat, lng] as const,
      to: [destination.label, lat + destination.lat, lng + destination.lng] as const,
      driver: PRACTICE_CAR_RIDERS[index], price: destination.price, departure };
  }
  const match = /^practice-rideshare-(\d{4}-\d{2}-\d{2})-(.+)-(6|9|13|16)$/.exec(id);
  if (!match) return null;
  const route = PRACTICE_RIDESHARE_TRIPS.find((item) => item.route === match[2]);
  const departure = new Date((carpoolDayBounds(match[1]!)?.start.getTime() ?? NaN) + Number(match[3]) * 3_600_000);
  return route && Number.isFinite(departure.getTime()) && departure.getTime() > Date.now() + 30 * 60_000 ? { ...route, id, departure } : null;
}
function practiceRideshareTrips(query: URLSearchParams, hold?: CarpoolSeatHold | null) {
  const available = (id: string) => 3 - (hold?.tripId === id && hold.status !== "cancelled" ? hold.seats : 0);
  const nearLatValue = query.get("nearLat"), nearLngValue = query.get("nearLng");
  const nearLat = Number(nearLatValue), nearLng = Number(nearLngValue);
  if (nearLatValue !== null && nearLngValue !== null && [nearLat, nearLng].every(Number.isFinite)) {
    const latitude = Math.round(nearLat * 100);
    const longitude = Math.round(nearLng * 100);
    const locationKey = `${coordinatePart(latitude)}-${coordinatePart(longitude)}`;
    const label = (query.get("nearLabel") ?? "Nearby area").replace(/[\u0000-\u001f]/g, " ").slice(0, 100).trim() || "Nearby area";
    const date = query.get("date");
    const today = kampalaCarpoolDate();
    const days = date ? [date] : [today, kampalaCarpoolDate(new Date(Date.now() + 86_400_000)), kampalaCarpoolDate(new Date(Date.now() + 2 * 86_400_000))];
    return days.flatMap((day) => PRACTICE_RIDESHARE_HOURS.flatMap((hour) => PRACTICE_CAR_RIDERS.flatMap((_, index) => {
      const id = `practice-rideshare-near-${day}-${locationKey}-${index}-${hour}`;
      const trip = practiceRideshareTrip(id, label);
      if (!trip || available(id) === 0) return [];
      return [{ id, driverName: trip.driver.name, vehicle: `${trip.driver.make} ${trip.driver.model}`, originLabel: trip.from[0], destLabel: trip.to[0], departAt: trip.departure.toISOString(), seatsLeft: available(id), seatPrice: trip.price, plate: (trip.driver as any).plate, isVip: (trip.driver as any).isVip ?? false, image: (trip.driver as any).image ?? null }];
    })));
  }
  const fromLat = Number(query.get("fromLat")), fromLng = Number(query.get("fromLng"));
  const toLat = Number(query.get("toLat")), toLng = Number(query.get("toLng"));
  if (![fromLat, fromLng, toLat, toLng].every(Number.isFinite)) return [];
  const day = query.get("date");
  const today = kampalaCarpoolDate();
  const days = day ? [day] : [today, kampalaCarpoolDate(new Date(Date.now() + 86_400_000)), kampalaCarpoolDate(new Date(Date.now() + 2 * 86_400_000))];
  return days.flatMap((date) => PRACTICE_RIDESHARE_TRIPS.flatMap((route) => PRACTICE_RIDESHARE_HOURS.flatMap((hour) => {
    const trip = practiceRideshareTrip(`practice-rideshare-${date}-${route.route}-${hour}`);
    if (!trip || available(trip.id) === 0 || Math.abs(fromLat - route.from[1]) > .18 || Math.abs(fromLng - route.from[2]) > .18 || Math.abs(toLat - route.to[1]) > .18 || Math.abs(toLng - route.to[2]) > .18) return [];
    return [{ id: trip.id, driverName: route.driver.name, vehicle: `${route.driver.make} ${route.driver.model}`, originLabel: route.from[0], destLabel: route.to[0], departAt: trip.departure.toISOString(), seatsLeft: available(trip.id), seatPrice: route.price, plate: (route.driver as any).plate, isVip: (route.driver as any).isVip ?? false, image: (route.driver as any).image ?? null }];
  })));
}
const PRACTICE_RENTAL_PLATES = ["UBR 118A", "UBS 340B", "UBT 592C", "UBU 706D", "UBV 214E", "UBW 468F", "UBX 931G", "UAY 175H"] as const;
const PRACTICE_RENTAL_MAX_DAYS = 7;
const PRACTICE_RENTALS_KEY = "peebee_practice_selfdrive_rentals_v1";
function practiceRentalWindow(start: unknown, end: unknown) {
  if (typeof start !== "string" || typeof end !== "string") return null;
  const starts = Date.parse(start);
  const ends = Date.parse(end);
  if (!Number.isFinite(starts) || !Number.isFinite(ends) || ends <= starts) return null;
  const duration = (ends - starts) / 3_600_000;
  return { starts, ends, duration, hours: Math.ceil(duration), days: Math.ceil(duration / 24) };
}
function storedPracticeRentals() {
  return canUseStorage() ? JSON.parse(window.localStorage.getItem(PRACTICE_RENTALS_KEY) ?? "[]") as Array<Record<string, unknown>> : [];
}
function currentPracticeRentals() {
  return storedPracticeRentals().map((rental): Record<string, unknown> =>
    rental.status === "approved" && Date.parse(String(rental.starts_at)) <= Date.now()
      ? { ...rental, status: "active", handed_over_at: rental.starts_at }
      : rental
  );
}
function practiceRentalUnavailable(rentals: Array<Record<string, unknown>>, vehicleId: string, { starts, ends }: NonNullable<ReturnType<typeof practiceRentalWindow>>) {
  return rentals.some((rental) => rental.vehicle_id === vehicleId && ["approved", "active"].includes(String(rental.status))
    && Date.parse(String(rental.starts_at)) < ends && Date.parse(String(rental.ends_at)) > starts);
}

const PRACTICE_RENTAL_CARS = [
  ...CAR_MODEL_CATALOG.map((model, i) => {
    const dailyPrice = model.townDailyUgx ?? model.standardDailyUgx;
    const isVip = model.isVip ?? isVipRate(dailyPrice);
    const townDailyUgx = model.townDailyUgx ?? dailyPrice;
    const upcountryDailyUgx = model.upcountryDailyUgx ?? Math.round(dailyPrice * 1.3);
    const plate = model.pseudoPlate ?? PRACTICE_RENTAL_PLATES[i % PRACTICE_RENTAL_PLATES.length];
    const image = model.image?.replace(/^\/vehicles\/(.+)\.svg$/, "/vehicles/practice/$1.webp");
    const photos = image ? [image] : [];
    const ownerName = isVip
      ? ["Peebee VIP Fleet", "Entebbe VIP Chauffeurs", "Victoria Executive Cars"][i % 3]
      : ["Amina Car Rentals", "Entebbe Family Cars", "Lakeview Van Hire"][i % 3];
    return {
      id: `practice-rent-${model.id}`,
      name: `${model.make} ${model.model}${model.variant ? ` ${model.variant}` : ""}`,
      category: model.bodyType ?? (model.seats >= 7 ? "Family MPV" : "Saloon"),
      bodyType: model.bodyType,
      seats: model.seats,
      dailyPrice,
      townDailyUgx,
      upcountryDailyUgx,
      deposit: Math.round(dailyPrice / 2),
      rent: dailyPrice,
      hourlyPrice: Math.round((dailyPrice * 1.2) / 24),
      halfDayPrice: Math.round(dailyPrice * 0.6),
      notes: `${isVip ? "VIP Fleet" : "Owner"} · ${ownerName} · Entebbe pickup`,
      ownerName,
      plate,
      modelNumber: model.modelYear ? `${model.modelYear} Model` : undefined,
      isVip,
      hourlyEnabled: !isVip,
      halfDayEnabled: !isVip,
      fullDayEnabled: true,
      serviceClass: isVip || dailyPrice > 100_000 ? ("comfort" as const) : ("convenient" as const),
      condition: isVip || dailyPrice > 100_000 ? ("excellent" as const) : ("good" as const),
      fuelLitresPerKm: model.fuelLitresPerKm,
      luggageLitres: model.luggageLitres,
      luggageNote: model.luggageNote,
      standardDailyPrice: dailyPrice,
      features: model.features ?? (dailyPrice > 100_000 ? ["Air conditioning", "Bluetooth"] : ["Air conditioning"]),
      photos,
      image,
      driverPolicy: model.driverPolicy ?? "self_drive",
    };
  }),
  { id: "practice-rent-hiace", image: "/vehicles/practice/toyota-hiace-high-roof-15.webp", photos: ["/vehicles/practice/toyota-hiace-high-roof-15.webp"], name: "White Toyota Hiace 2019", category: "Minibus", seats: 14, dailyPrice: 200_000, deposit: 100_000, rent: 200_000, hourlyPrice: 10_000, halfDayPrice: 120_000, notes: "Owner · Lakeview Van Hire · Entebbe pickup", ownerName: "Lakeview Van Hire", hourlyEnabled: false, halfDayEnabled: false, fullDayEnabled: true },
  { id: "practice-rent-dmax", image: "/vehicles/practice/isuzu-dmax-pickup.webp", photos: ["/vehicles/practice/isuzu-dmax-pickup.webp"], name: "White Isuzu D-Max Double Cab 2021", category: "Pickup", seats: 5, dailyPrice: 220_000, deposit: 110_000, rent: 220_000, hourlyPrice: 11_000, halfDayPrice: 132_000, notes: "Owner · Kitoro Movers · Entebbe pickup", ownerName: "Kitoro Movers", hourlyEnabled: false, halfDayEnabled: true, fullDayEnabled: true },
  { id: "practice-rent-van", image: "/vehicles/practice/toyota-hiace-panel-van.webp", photos: ["/vehicles/practice/toyota-hiace-panel-van.webp"], name: "Toyota Hiace panel van 2018", category: "Van", seats: 2, dailyPrice: 180_000, deposit: 90_000, rent: 180_000, hourlyPrice: 9_000, halfDayPrice: 108_000, notes: "Owner · Entebbe Haulage Co. · Entebbe pickup", ownerName: "Entebbe Haulage Co.", hourlyEnabled: false, halfDayEnabled: true, fullDayEnabled: true },
  { id: "practice-rent-suv", image: "/vehicles/practice/nissan-xtrail-2022.webp", photos: ["/vehicles/practice/nissan-xtrail-2022.webp"], name: "Blue Nissan X-Trail 2022", category: "SUV", seats: 5, dailyPrice: 180_000, deposit: 90_000, rent: 180_000, hourlyPrice: 9_000, halfDayPrice: 108_000, notes: "Owner · Entebbe Family Cars · Entebbe pickup", ownerName: "Entebbe Family Cars", hourlyEnabled: true, halfDayEnabled: false, fullDayEnabled: false },
];

type PracticeItem = { id: string; name: string; quantity: number; unitPrice: number; note: string | null; storeName?: string };

type PracticeState = {
  rideshareHold?: CarpoolSeatHold | null;
  ridesharePaidWithWallet?: boolean;
  version: number;
  role: PracticeRole;
  startedAt: number;
  hasOrder: boolean;
  riderClaimed: boolean;
  stage: string;
  autoAdvanceAt: number | null;
  orderType: "shopping" | "parcel";
  isRide: boolean;
  rideService?: "boda" | "car" | null;
  carCategoryId: string | null;
  moveBooking?: { categoryId: string; scheduledFor: string | null; cargoDescription: string | null; requestId: string | null; fingerprint: string; walletPaid: number; prepaid?: boolean };
  vipBooking?: { categoryId: string; scheduledFor: string | null; hireHours: number; eventNote: string | null; requestId: string | null; fingerprint: string; walletPaid: number; prepaid?: boolean;
    review?: VipBookingQuote; requirements?: VipRequirements; startedAt?: string };
  vipReview?: { quote: VipBookingQuote; fingerprint: string };
  ambulanceRequest?: { categoryId: string; id: string | null; fingerprint: string; requestedAt: number };
  carServiceTier: "convenient" | "comfort";
  carVehicleSize: "normal" | "large";
  demoCarRiderId: string | null;
  paymentRail: "escrow" | "float";
  items: PracticeItem[];
  total: number;
  deliveryFee: number;
  destinationArea: string;
  destinationAddress: string;
  pickupAddress: string | null;
  pickupLat: number | null;
  pickupLng: number | null;
  destinationLat: number | null;
  destinationLng: number | null;
  merchantPaymentStatus: "none" | "awaiting_confirmation" | "available";
  listPurchases?: MerchantPayment[];
  merchantBalance: number;
  settlementStatus: "none" | "successful";
  settlementAmount: number;
  restaurantOpen: boolean;
  /** Multi-stop + Name your fare (customer side). Optional so older snapshots still load. */
  stops?: PracticeStop[];
  fareOffer?: number | null;
  fareQuote?: number | null;
  fareRaises?: number;
  offerAt?: number | null;
  offerExpiresAt?: number | null;
  counters?: PracticeCounter[];
  countersSeeded?: number;
  /** The rider whose counter the customer accepted (Name your fare). */
  acceptedRiderName?: string | null;
  /** Rider side: a practice boda ride with a customer offer and two stops. */
  rideJob?: PracticeRideJob;
  /** Shop or food order: where the rider collects it, and which Entebbe rider took it. */
  vendor?: { kind: "store" | "restaurant"; id: string; name: string; address: string; lat: number | null; lng: number | null } | null;
  riderIdx?: number;
  pickupArea?: string | null;
  listTitle?: string;
  parcelDraftKey?: string;
  parcelRequest?: string;
  parcelRelay?: import("./relay.js").OrderRelay | null;
  stageTimes?: Record<string, number>;
  rating?: OrderRating | null;
  chatMessages?: ChatMessage[];
  /** Fuel attendant: a sample relay parcel arriving by matatu, then collected. */
  relayParcel?: { status: "incoming" | "held" | "collected"; heldAt: string | null; releasedAt: string | null };
};

type PracticeStop = { area: string | null; address: string | null; lat: number; lng: number };
type PracticeCounter = { id: string; amount: number; riderName: string; rating: number; expiresAt: number; status: "pending" | "approved" | "rejected" };
type PracticeRideJob = {
  claimed: boolean;
  stage: string;
  total: number;
  counter: { amount: number; at: number; expiresAt: number } | null;
  stageAt: number;
  stops: Array<PracticeStop & { status: "pending" | "arrived" | "done" }>;
};

const DEFAULT_ITEMS: PracticeItem[] = [
  { id: "practice-item-rice", name: "Rice", quantity: 2, unitPrice: 8_000, note: "2 kg packets" },
  { id: "practice-item-oil", name: "Cooking oil", quantity: 1, unitPrice: 9_000, note: null },
  { id: "practice-item-tomatoes", name: "Tomatoes", quantity: 1, unitPrice: 5_000, note: "Fresh and firm" },
];

function stateKey(role: PracticeRole) {
  return `peebee_practice_state_v${PRACTICE_STATE_VERSION}_${role}`;
}

function canUseStorage() {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function initialState(role: PracticeRole): PracticeState {
  const isRider = role === "rider";
  const isSeller = role === "merchant" || role === "restaurant";
  return {
    version: PRACTICE_STATE_VERSION,
    role,
    startedAt: Date.now(),
    hasOrder: isRider,
    riderClaimed: false,
    stage: isRider ? "Match" : "Create",
    autoAdvanceAt: null,
    orderType: "shopping",
    isRide: false,
    carCategoryId: null,
    carServiceTier: "convenient",
    carVehicleSize: "normal",
    demoCarRiderId: null,
    paymentRail: "escrow",
    items: DEFAULT_ITEMS,
    total: 35_000,
    deliveryFee: 5_000,
    destinationArea: "Entebbe City",
    destinationAddress: "Kitoro Road",
    pickupAddress: null,
    pickupLat: null,
    pickupLng: null,
    destinationLat: null,
    destinationLng: null,
    merchantPaymentStatus: isSeller ? "awaiting_confirmation" : "none",
    merchantBalance: 0,
    settlementStatus: "none",
    settlementAmount: 0,
    restaurantOpen: true,
  };
}

function saveState(state: PracticeState) {
  if (canUseStorage()) window.localStorage.setItem(stateKey(state.role), JSON.stringify(state));
}

function loadState(role: PracticeRole): PracticeState {
  if (!canUseStorage()) return initialState(role);
  try {
    const parsed = JSON.parse(window.localStorage.getItem(stateKey(role)) ?? "null") as PracticeState | null;
    if (parsed?.version === PRACTICE_STATE_VERSION && parsed.role === role) return advanceCustomerState(parsed);
  } catch {
    // A corrupt practice snapshot is disposable by design.
  }
  const state = initialState(role);
  saveState(state);
  return state;
}

function advanceCustomerState(state: PracticeState): PracticeState {
  if (state.role !== "customer" || state.autoAdvanceAt == null || ["Handover", "Settle", "Cancelled"].includes(state.stage)) return state;
  const elapsed = Date.now() - state.autoAdvanceAt;
  if (state.rideshareHold?.status === "paid" && elapsed < 0) return state;
  let stage = state.stage;
  // A shop or food order: the rider shops or waits for the kitchen, rides over, then arrives and rings.
  const [toDeliver, toArrived] = deliveryTimings();
  if (state.isRide) {
    stage = elapsed >= 15_000 ? "PickedUp" : elapsed >= 8_000 ? "Arrived" : "Deliver";
  } else if (elapsed >= toArrived && ["Shop", "Deliver"].includes(stage)) stage = "Arrived";
  else if (elapsed >= toDeliver && stage === "Shop") stage = "Deliver";
  if (stage === state.stage) return state;
  const stageTimes = { ...state.stageTimes };
  if (!state.isRide) {
    if (elapsed >= toDeliver) stageTimes.Deliver ??= state.autoAdvanceAt + toDeliver;
    if (elapsed >= toArrived) stageTimes.Arrived ??= state.autoAdvanceAt + toArrived;
  } else stageTimes[stage] ??= Date.now();
  const next = { ...state, stage, stageTimes };
  saveState(next);
  return next;
}

let practiceDeliveryEtaMinutes = 15;
function rememberPracticeDeliverySettings(settings: unknown) {
  const minutes = (settings as { deliveryDefaultEtaMinutes?: unknown } | null)?.deliveryDefaultEtaMinutes;
  if (typeof minutes === "number" && Number.isFinite(minutes) && minutes > 0) practiceDeliveryEtaMinutes = minutes;
}

// Use the existing admin Delivery ETA setting for each leg. Practice compresses a minute into a second.
function deliveryTimings() {
  const leg = practiceDeliveryEtaMinutes * 1000;
  return [leg, leg * 2];
}

function deliveryLocation(state: PracticeState) {
  if (!state.riderClaimed || state.isRide) return null;
  const pickup = { lat: state.vendor?.lat ?? state.pickupLat ?? PRACTICE_ENTEBBE.lat, lng: state.vendor?.lng ?? state.pickupLng ?? PRACTICE_ENTEBBE.lng };
  const destination = { lat: state.destinationLat ?? PRACTICE_ENTEBBE.lat, lng: state.destinationLng ?? PRACTICE_ENTEBBE.lng };
  const [departAt, arriveAt] = deliveryTimings();
  const elapsed = state.autoAdvanceAt == null ? 0 : Date.now() - state.autoAdvanceAt;
  const arrived = ["Arrived", "Handover", "Settle"].includes(state.stage);
  const travelling = state.stage === "Deliver";
  const progress = arrived ? 1 : travelling ? Math.max(0, Math.min(1, (elapsed - departAt) / (arriveAt - departAt))) : 0;
  return { ...practiceDeliveryPosition(pickup, destination, progress), eta: arrived ? 0 : travelling ? Math.max(1, Math.ceil(practiceDeliveryEtaMinutes * (1 - progress))) : null };
}

export function isPracticeMode(): boolean {
  return canUseStorage() && window.localStorage.getItem(PRACTICE_MODE_STORAGE_KEY) === "1";
}

export function practiceStartPath(role: PracticeRole): string {
  return role === "customer" || role === "rider" || role === "merchant" || role === "restaurant" || role === "gas" || role === "learner" ? "/" : "/account";
}

export function startPracticeMode(role: PracticeRole): string {
  if (canUseStorage()) {
    window.localStorage.setItem(PRACTICE_MODE_STORAGE_KEY, "1");
    resetPracticeTalent();
    resetPracticeWork();
    resetPracticeTaxipress();
    resetPracticeWallet();
    saveState(initialState(role));
  }
  return practiceStartPath(role);
}

export function exitPracticeMode(role: PracticeRole) {
  if (!canUseStorage()) return;
  if (endServerPractice()) return;
  window.localStorage.removeItem(PRACTICE_MODE_STORAGE_KEY);
  window.localStorage.removeItem(stateKey(role));
  resetPracticeTalent();
  resetPracticeWork();
  resetPracticeTaxipress();
  resetPracticeWallet();
}

export function practicePaymentCode() {
  return PRACTICE_PAYMENT_ID;
}

export function isPracticeJourneyComplete(role: PracticeRole): boolean {
  const state = loadState(role);
  if (role === "customer" || role === "rider") return state.stage === "Settle";
  return state.merchantPaymentStatus === "available" || state.settlementStatus === "successful";
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function parseBody(init?: RequestInit): Record<string, unknown> {
  if (typeof init?.body !== "string") return {};
  try {
    return JSON.parse(init.body) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function nowIso(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString();
}

function isPracticeCar(state: PracticeState) {
  // Older snapshots have category identity; an unnamed rider never implies Car.
  return state.isRide && (state.rideService === "car" || (state.rideService == null && !!state.carCategoryId));
}

function orderFor(state: PracticeState) {
  const riderAssigned = state.riderClaimed;
  const location = deliveryLocation(state);
  const car = isPracticeCar(state);
  return {
    id: PRACTICE_ORDER_ID,
    list_id: PRACTICE_LIST_ID,
    customer_id: "practice-customer",
    customer_name: state.isRide ? "Grace N." : "Amina",
    rider_id: riderAssigned ? (car ? (state.demoCarRiderId ?? PRACTICE_CAR_RIDERS[0].id) : "practice-rider") : null,
    rider_name: riderAssigned ? (car ? practiceCar(state.demoCarRiderId).driver : state.acceptedRiderName ?? (state.vendor ? practiceRider(state.riderIdx).name : "Daniel")) : null,
    car_category_name: car ? practiceCar(state.demoCarRiderId).name : null,
    car_make: car ? practiceCar(state.demoCarRiderId).make : null,
    car_model: car ? practiceCar(state.demoCarRiderId).model : null,
    car_plate: car ? practiceCar(state.demoCarRiderId).plate : null,
    car_driver_name: riderAssigned && car ? practiceCar(state.demoCarRiderId).driver : null,
    car_owner_name: car ? practiceCar(state.demoCarRiderId).owner : null,
    matching_mode: "first_to_claim",
    stage: state.stage,
    type: state.orderType,
    payment_rail: state.paymentRail,
    funds_model: "merchant_allocations_v1",
    currency: "UGX",
    estimated_total: state.total,
    final_total: state.stage === "Create" ? null : state.total,
    delivery_fee: state.deliveryFee,
    pickup_area: state.vendor ? state.vendor.address.split(",").pop()!.trim() : state.pickupArea ?? "Entebbe City",
    pickup_address: state.vendor?.address ?? state.pickupAddress ?? "Kitoro Market, Entebbe",
    pickup_lat: state.vendor?.lat ?? state.pickupLat ?? PRACTICE_ENTEBBE.lat,
    pickup_lng: state.vendor?.lng ?? state.pickupLng ?? PRACTICE_ENTEBBE.lng,
    destination_area: state.destinationArea,
    destination_address: state.destinationAddress,
    destination_lat: state.destinationLat ?? PRACTICE_ENTEBBE.lat,
    destination_lng: state.destinationLng ?? PRACTICE_ENTEBBE.lng,
    distance_km: practiceDistanceKm(state.vendor?.lat ?? state.pickupLat ?? PRACTICE_ENTEBBE.lat, state.vendor?.lng ?? state.pickupLng ?? PRACTICE_ENTEBBE.lng, state.destinationLat ?? PRACTICE_ENTEBBE.lat, state.destinationLng ?? PRACTICE_ENTEBBE.lng),
    matched_out_of_range: 0,
    voice_note_key: null,
    pin_code: "2468",
    eta_minutes: location?.eta ?? (state.stage === "Deliver" ? 8 : null),
    restaurant_id: state.vendor?.kind === "restaurant" ? state.vendor.id : null,
    restaurant_name: state.vendor?.kind === "restaurant" ? state.vendor.name : undefined,
    store_name: state.vendor?.kind === "store" ? state.vendor.name : undefined,
    is_ride: state.isRide ? 1 : 0,
    rider_lat: location?.lat ?? null,
    rider_lng: location?.lng ?? null,
    rider_location_updated_at: location ? nowIso() : null,
    fare_offer: state.fareOffer ?? null,
    fare_offer_quote: state.fareQuote ?? null,
    fare_offer_expires_at: state.offerExpiresAt ? new Date(state.offerExpiresAt).toISOString() : null,
    fare_offer_raises: state.fareRaises ?? 0,
    stop_count: (state.stops ?? []).length,
    created_at: new Date(state.startedAt).toISOString(),
    updated_at: new Date(state.stageTimes?.[state.stage] ?? state.startedAt).toISOString(),
  };
}

function practiceCar(riderId: string | null) {
  const routeDriver = practiceRideshareDriver(riderId);
  if (routeDriver) {
    const [make, ...model] = routeDriver.vehicle.split(" ");
    return { name: routeDriver.vehicle, make, model: model.join(" "), plate: routeDriver.plate, owner: "Practice Rideshare", driver: routeDriver.name };
  }
  const cargo = PRACTICE_CARGO_RIDERS.find((entry) => entry.id === riderId);
  if (cargo) return { name: cargo.label, make: cargo.make, model: cargo.model, plate: cargo.plate, owner: cargo.owner, driver: cargo.name };
  const rider = [...PRACTICE_CAR_RIDERS, ...PRACTICE_SPECIAL_RIDERS].find((entry) => entry.id === riderId) ?? PRACTICE_CAR_RIDERS[0];
  return { name: riderId?.startsWith("practice-car-driver-lux-") ? "Luxury" : riderId?.startsWith("practice-car-driver-amb-") ? "Ambulance" : rider.size === "large" ? "Large · 5–7 seats" : "Normal · 3–4 seats", make: rider.make, model: rider.model, plate: rider.plate, owner: "Entebbe Cab Owners", driver: rider.name };
}

function itemsFor(state: PracticeState) {
  return state.items.map((item) => ({
    id: item.id,
    list_id: PRACTICE_LIST_ID,
    name: item.name,
    quantity: item.quantity,
    note: item.note,
    unit_price: item.unitPrice,
  }));
}

function practiceChatMessage(sender: "customer" | "rider", body: string, id: string, at = Date.now()): ChatMessage {
  return { id, order_id: PRACTICE_ORDER_ID, sender_id: sender === "customer" ? "practice-customer" : "practice-rider", sender_role: sender, body, type: "text", media_key: null, created_at: new Date(at).toISOString(), delivered_at: new Date(at).toISOString(), played_at: null, read: true, call_id: null, call_status: null, call_duration_seconds: null, deleted_at: null, deleted_by: null, reply_to_id: null, reply_to_body: null, reply_to_type: null, reply_to_sender_role: null, reply_to_deleted_at: null };
}

function deliveryChat(state: PracticeState): ChatMessage[] {
  if (!state.riderClaimed) return [];
  const updates: Record<string, string> = {
    Match: "Hello, I’m your practice rider. I’ll keep you updated here.",
    Shop: state.orderType === "parcel" ? "I’m at the pickup point collecting your parcel." : state.vendor?.kind === "restaurant" ? "I’m waiting for the kitchen to finish packing your order." : "I’m collecting the items for your order.",
    Deliver: `I’ve collected your order and I’m heading to ${state.destinationAddress}.`,
    Arrived: "I’m at your delivery point. Please check your order before sharing your handover PIN.",
    Settle: "Delivery confirmed. Thank you! You can rate your delivery in the app.",
  };
  return [...Object.entries(state.stageTimes ?? {}).filter(([stage]) => updates[stage]).map(([stage, at]) => practiceChatMessage("rider", updates[stage], `practice-update-${stage}`, at)), ...(state.chatMessages ?? [])].sort((a, b) => a.created_at.localeCompare(b.created_at));
}

const STAGES = ["Create", "Match", "Fund", "Shop", "Deliver", "Arrived", "Handover", "Settle"];

function orderDetail(state: PracticeState) {
  return { ...orderDetailBase(state), ...(state.orderType === "parcel" && !state.isRide && state.parcelRelay ? { relay: state.parcelRelay } : {}), ...((state.stops ?? []).length ? { rideStops: practiceStops(state) } : {}), ...(state.fareOffer != null ? { fareOffer: practiceOfferSummary(state) } : {}) };
}

function orderDetailBase(state: PracticeState) {
  const stageIndex = Math.max(0, STAGES.indexOf(state.stage));
  const events = STAGES.slice(0, stageIndex + 1).map((stage, index) => ({
    id: `practice-event-${stage.toLowerCase()}`,
    order_id: PRACTICE_ORDER_ID,
    stage,
    note: index === 0 ? "Practice order created" : null,
    actor_id: null,
    created_at: new Date(state.stageTimes?.[stage] ?? state.startedAt).toISOString(),
  }));
  return {
    order: orderFor(state),
    items: itemsFor(state),
    events,
    substitutions: [],
    payments: state.stage === "Create" || state.stage === "Match" ? [] : [{
      id: "practice-collection",
      order_id: PRACTICE_ORDER_ID,
      type: "collection",
      provider: "practice",
      provider_ref: "practice-only",
      msisdn: "0700000000",
      network: "mtn",
      amount: state.total,
      currency: "UGX",
      status: "successful",
      created_at: new Date(state.autoAdvanceAt ?? state.startedAt).toISOString(),
    }],
    rating: state.rating ?? null,
    feeProposals: [],
  };
}

function paymentFor(state: PracticeState) {
  return {
    id: PRACTICE_PAYMENT_ID,
    order_id: PRACTICE_ORDER_ID,
    merchant_id: PRACTICE_MERCHANT_ID,
    outlet_id: PRACTICE_OUTLET_ID,
    outlet_name: state.role === "restaurant" ? "Peebee Kitchen" : "Peebee Practice Mart",
    display_name: state.role === "restaurant" ? "Peebee Kitchen" : "Peebee Practice Mart",
    amount: 28_000,
    status: state.merchantPaymentStatus === "none" ? "awaiting_confirmation" : state.merchantPaymentStatus,
    confirmation_mode: "dual_confirm",
    rider_id: "practice-rider",
    rider_confirmed_at: nowIso(-60_000),
    merchant_confirmed_at: state.merchantPaymentStatus === "available" ? nowIso() : null,
    risk_state: state.merchantPaymentStatus === "available" ? "passed" : "pending",
    environment: "sandbox",
    receipt_reference: "PRACTICE-001",
    rider_name: "Daniel",
    created_at: nowIso(-60_000),
    updated_at: nowIso(),
  };
}

function merchantSummary(state: PracticeState) {
  const payment = paymentFor(state);
  return {
    id: payment.id,
    order_id: payment.order_id,
    outlet_id: payment.outlet_id,
    outlet_name: payment.outlet_name,
    amount: payment.amount,
    status: payment.status,
    confirmation_mode: payment.confirmation_mode,
    risk_state: payment.risk_state,
    receipt_reference: payment.receipt_reference,
    rider_id: payment.rider_id,
    rider_name: payment.rider_name,
    created_at: payment.created_at,
    updated_at: payment.updated_at,
  };
}

function sampleMerchant() {
  return {
    id: PRACTICE_MERCHANT_ID,
    legal_name: "Peebee Practice Retail Ltd",
    display_name: "Peebee Practice Mart",
    business_kind: "business",
    status: "active",
    trust_tier: "standard",
    registration_number: "PRACTICE-REG",
    tax_id: "PRACTICE-TIN",
    environment: "sandbox",
    member_role: "owner",
    kyc_status: "approved",
    has_owner_id_document: 1,
    has_business_document: 1,
    created_at: nowIso(-30 * 86_400_000),
    updated_at: nowIso(),
  };
}

function sampleRestaurant(state: PracticeState) {
  return {
    id: "restaurant-practice",
    owner_id: "practice-owner",
    name: "Peebee Kitchen",
    description: "A safe practice restaurant",
    cuisine: "Ugandan",
    phone: "0700000000",
    address: "Kampala Road",
    lat: 0.3136,
    lng: 32.5811,
    logo_key: null,
    cover_key: null,
    status: "active",
    is_open: state.restaurantOpen ? 1 : 0,
    open_time: "08:00",
    close_time: "22:00",
    merchant_id: PRACTICE_MERCHANT_ID,
    outlet_id: PRACTICE_OUTLET_ID,
    created_at: nowIso(-30 * 86_400_000),
    updated_at: nowIso(),
  };
}

function sampleRider(online = true) {
  return {
    user_id: "practice-rider",
    verified: 1,
    is_online: online ? 1 : 0,
    area: "Entebbe City",
    created_at: nowIso(-90 * 86_400_000),
    vehicle_info: "UFP 246P",
    rating: 4.9,
    momo_msisdn: "0700000000",
    first_name: "Daniel",
    last_name: "Kato",
    alt_phone: null,
    stage_address: "Kitoro Stage, Entebbe",
    home_address: "Entebbe City",
    stage_lat: 0.0612,
    stage_lng: 32.4637,
    stage_name: "Kitoro Riders Stage",
    stage_chairman_name: "Practice Chairman",
    stage_chairman_contact: "0700000001",
    emergency_contact_name: "Practice Contact",
    emergency_contact_phone: "0700000002",
    national_id_key: "practice",
    profile_photo_key: "practice",
    profile_completed_at: nowIso(-80 * 86_400_000),
  };
}

function sampleMenu() {
  const category = {
    id: "practice-category",
    restaurant_id: "restaurant-practice",
    name: "Popular meals",
    sort_order: 0,
    created_at: nowIso(-86_400_000),
    updated_at: nowIso(),
  };
  const item = {
    id: "practice-menu-item",
    restaurant_id: "restaurant-practice",
    category_id: category.id,
    name: "Chicken and rice",
    description: "Practice menu item",
    price: 18_000,
    photo_key: null,
    available: 1,
    prep_time_minutes: 25,
    sort_order: 0,
    badge: "trending",
    created_at: nowIso(-86_400_000),
    updated_at: nowIso(),
    options: [],
  };
  return { categories: [{ ...category, items: [item] }], uncategorizedItems: [] };
}

function practiceError(message = "That action is outside this practice scenario. Your live account was not changed.") {
  return jsonResponse({ error: "practice_action_unavailable", message }, 409);
}

/**
 * The Practice switches from admin → Services, applied to the simulated API the way the real API applies the Live ones.
 * Most routes of a switched-off module answer 403 like the live service-paused refusal; the configuration reads that the
 * apps use to decide what to show come back as "off" instead, so tiles disappear rather than error.
 */
const PRACTICE_MODULE_PREFIXES: ReadonlyArray<readonly [prefix: string, module: string, label: string]> = [
  ["/v1/car/rentals", "ride.car.selfdrive", "Self-drive hire"],
  ["/v1/car/carpool", "ride.car.carpool", "Carpool"],
  ["/v1/car/deals", "ride.car.deals", "Owner-driver deals"],
  ["/v1/car/", "ride.car", "Peebee Car"],
  ["/v1/taxipress/", "ride.taxipress", "Taxipress"],
  ["/v1/orders/practice-tp-order-", "ride.taxipress", "Taxipress"],
  ["/v1/relay/", "deliver.relay", "Relay delivery"],
  ["/v1/pharmacy/", "buy.pharmacy", "Pharmacy"],
  ["/v1/marketplace/", "buy.marketplace", "The marketplace"],
  ["/v1/guest/", "buy.guest", "Guest checkout"],
  ["/v1/gas/", "buy.gas", "Fuel"],
  ["/v1/work/", "hive.work", "Home services"],
  ["/v1/talent/", "hive.hire", "Peebee Hire"],
  ["/v1/education/", "learn", "Peebee Learn"],
];

function practiceModuleGate(path: string, method: string, body: Record<string, unknown>): Response | null {
  const paused = (label: string) => jsonResponse({ error: "service_paused", message: `${label} is switched off in Practice right now.` }, 403);
  if (method === "POST" && path === "/v1/orders" && body.isRide && !practiceModuleOn("ride.boda")) return paused("Boda rides");
  if (method === "POST" && path === "/v1/orders" && body.type === "parcel" && !body.isRide && !practiceModuleOn("deliver.parcel")) return paused("Parcel delivery");
  // This endpoint also quotes a direct boda when relay delivery is off.
  if (method === "GET" && path === "/v1/relay/quote") return practiceModuleOn("deliver.parcel") ? null : paused("Parcel delivery");
  for (const [prefix, module, label] of PRACTICE_MODULE_PREFIXES) {
    if (!path.startsWith(prefix) || practiceModuleOn(module)) continue;
    if (path === "/v1/talent/config") return jsonResponse({ enabled: false, workerSearchEnabled: false });
    if (path === "/v1/guest/config") return jsonResponse({ enabled: false, browsingEnabled: false, cardAvailable: false, maxQuantity: 1, suggestAccount: false, codeStatusEnabled: false });
    if (path === "/v1/taxipress/config") return jsonResponse({ enabled: false, routes: [], cashEnabled: false, seatChoiceFeeUgx: 0, returnDiscountPercent: 0, maxSeatsPerBooking: 0, payWithinMinutes: 0, parcelFitText: "", parcelNotAllowed: [] });
    return paused(label);
  }
  return null;
}

const PRACTICE_GUEST_KEY = "peebee_practice_guest_orders_v1";
type PracticeGuestOrder = { code: string; orderId: string; item: string; placedAt: number; total: number };
const readGuestOrders = (): PracticeGuestOrder[] => { try { return canUseStorage() ? JSON.parse(window.localStorage.getItem(PRACTICE_GUEST_KEY) ?? "[]") : []; } catch { return []; } };

/** Guest checkout in practice: a shared product link bought without an account, then tracked by code. Status moves on by itself. */
function practiceGuestRequest(path: string, method: string, body: Record<string, unknown>): Response {
  if (method === "GET" && path === "/v1/guest/config") return jsonResponse({ enabled: true, browsingEnabled: false, cardAvailable: false, maxQuantity: 5, suggestAccount: true, codeStatusEnabled: true });
  if (method === "POST" && path === "/v1/guest/checkout") {
    const productId = String(body.productId ?? "");
    const quantity = Math.floor(Number(body.quantity));
    const product = Object.values(DEMO_MARKETPLACE_PRODUCTS).flat().find((p) => p.id === productId);
    if (!product || !(quantity >= 1 && quantity <= 5)) return practiceError("Choose a practice product and one to five of it.");
    if (!String(body.name ?? "").trim() || !String(body.phone ?? "").trim() || !String(body.address ?? "").trim()) return practiceError("Enter a name, phone number and address.");
    const code = `PB-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
    const total = product.price * quantity + 3_000;
    const order: PracticeGuestOrder = { code, orderId: `practice-guest-${Date.now()}`, item: product.title, placedAt: Date.now(), total };
    if (canUseStorage()) window.localStorage.setItem(PRACTICE_GUEST_KEY, JSON.stringify([order, ...readGuestOrders()].slice(0, 20)));
    return jsonResponse({ orderId: order.orderId, trackingCode: code, token: "practice-guest-token", total, accountCreated: false, existingAccount: false }, 201);
  }
  const track = path.match(/^\/v1\/guest\/track\/([^/]+)$/);
  if (method === "GET" && track) {
    const order = readGuestOrders().find((o) => o.code === decodeURIComponent(track[1]!).toUpperCase());
    if (!order) return jsonResponse({ error: "not_found", message: "We couldn't find that tracking code." }, 404);
    const elapsed = Date.now() - order.placedAt;
    const status = elapsed < 10_000 ? "received" : elapsed < 25_000 ? "preparing" : elapsed < 45_000 ? "on_the_way" : elapsed < 60_000 ? "arrived" : "delivered";
    return jsonResponse({ trackingCode: order.code, placedAt: new Date(order.placedAt).toISOString(), canCreateAccount: true, hasAccount: false, codeStatusEnabled: true, item: order.item, status });
  }
  return practiceError("Creating an account from a guest order isn't part of practice. Your live account was not changed.");
}

export function handlePracticeRequest(role: PracticeRole, path: string, method: string, body: Record<string, unknown>, query = new URLSearchParams()): Response {
  let state = loadState(role);
  const save = (patch: Partial<PracticeState>) => {
    if (patch.hasOrder === true && patch.rideshareHold === undefined) {
      patch = { ...patch, rideshareHold: null, ridesharePaidWithWallet: false };
    }
    // A new simulated checkout must not inherit the previous order's purchases.
    if (patch.hasOrder === true && patch.stage && ["Create", "Match"].includes(patch.stage)) {
      patch = { acceptedRiderName: null, fareOffer: null, fareQuote: null, counters: [], ...patch, listPurchases: [], startedAt: Date.now(), stageTimes: { Create: Date.now(), [patch.stage]: Date.now() }, rating: null, chatMessages: [] };
      if (canUseStorage()) {
        try { window.sessionStorage?.removeItem(`peebee_practice_rider_call_${PRACTICE_ORDER_ID}`); } catch { /* Session storage can be unavailable in embedded browsers. */ }
        window.localStorage.removeItem(`peebee-arrival:practice-customer:${PRACTICE_ORDER_ID}:practice-rider`);
      }
    } else if (patch.stage && patch.stage !== state.stage) {
      patch.stageTimes = { ...state.stageTimes, [patch.stage]: Date.now() };
    }
    state = { ...state, ...patch };
    saveState(state);
  };

  const activeMove = () => state.isRide && state.moveBooking?.categoryId === state.carCategoryId ? state.moveBooking : null;
  const move = activeMove();
  const currentVip = () => state.isRide && state.vipBooking?.categoryId === state.carCategoryId ? state.vipBooking : null;
  const vip = currentVip();
  if (state.hasOrder && state.stage === "Create" && ((move?.scheduledFor && Date.parse(move.scheduledFor) - PRACTICE_MOVE_DISPATCH_LEAD_MS <= Date.now()) || (vip?.scheduledFor && Date.parse(vip.scheduledFor) - PRACTICE_VIP_OPEN_LEAD_MS <= Date.now()))) {
    save({ riderClaimed: true, stage: "Match" });
  }

  const pendingAmbulance = () => state.isRide && state.carCategoryId === state.ambulanceRequest?.categoryId ? state.ambulanceRequest : null;
  const currentAmbulance = pendingAmbulance();
  if (currentAmbulance && state.hasOrder && !state.riderClaimed && state.stage === "Create" && Date.now() - currentAmbulance.requestedAt >= 5_000) {
    save({ riderClaimed: true, stage: "Match" });
  }
  const paused = practiceModuleGate(path, method, body);
  if (state.rideshareHold?.status === "awaiting_payment" && Date.parse(state.rideshareHold.payBy) <= Date.now()) {
    save({ rideshareHold: { ...state.rideshareHold, status: "cancelled" }, stage: "Cancelled", hasOrder: false });
  }

  if (paused) return paused;
  if (path.startsWith("/v1/car/rideshare/")) {
    const response = practiceRideshareRoutesRequest(path, method, body, query, state.rideshareHold);
    if (response) return response;
  }

  if (role === "customer" && method === "GET" && path === "/v1/relay/quote") {
    const coordinates = ["pickupLat", "pickupLng", "destinationLat", "destinationLng"].map((key) => query.has(key) ? Number(query.get(key)) : NaN);
    if (!coordinates.every(Number.isFinite)) return practiceError("Choose the parcel pickup and delivery locations first.");
    const [lat, lng, toLat, toLng] = coordinates;
    return jsonResponse(sampleParcelQuote(lat, lng, toLat, toLng));
  }

  // Public look-and-feel settings: practice uses the built-in defaults instead of the live toolkit.
  if (method === "GET" && path === "/v1/ui-toolkit") return jsonResponse({ scope: query.get("scope") || "customer", config: null, customFonts: [], customIcons: [] });
  if (role === "customer" && path.startsWith("/v1/guest/")) return practiceGuestRequest(path, method, body);
  if (role === "customer" && path.startsWith("/v1/talent/")) return practiceTalentRequest(path, method, body, query);
  if (role === "customer" && path.startsWith("/v1/work/")) return practiceWorkRequest(path, method, body, query);
  if (role === "customer" && (path.startsWith("/v1/taxipress/") || path.startsWith("/v1/taxipress-ticket/") || path.startsWith("/v1/orders/practice-tp-order-") || path.startsWith("/v1/public/receipts/practice-"))) return practiceTaxipressRequest(path, method, body);

  if (role === "customer" && method === "GET") {
    if (path === "/v1/car/rentals/listings") {
      const window = practiceRentalWindow(query.get("startsAt"), query.get("endsAt"));
      if (!window) return jsonResponse({ error: "invalid_dates", message: "Choose a valid pickup and return time." }, 400);
      const rentals = currentPracticeRentals();
      return jsonResponse({ days: window.days, vehicles: PRACTICE_RENTAL_CARS
        .filter((car) => !practiceRentalUnavailable(rentals, car.id, window))
        .map((car) => ({ ...car, rent: car.dailyPrice * window.days })) });
    }
    if (path === "/v1/car/rentals/mine") return jsonResponse({ rentals: currentPracticeRentals() });
    if (path === "/v1/car/rentals/renter-profile") return jsonResponse({ status: "approved", isSimulated: true, ninMasked: "••••••••••0000", residentialAddress: "Practice address · Entebbe", residenceMethod: "bill", hasNationalId: true, hasRentReceipt: false, hasLandlordLetter: false, hasResidenceBill: true, tenancyStart: null, tenancyEnd: null, reviewNotes: null });
    if (path === "/v1/car/config") return jsonResponse({ onDemandEnabled: practiceModuleOn("ride.car.ondemand"), matchingMode: "first_to_claim", emergencyNumber: "999", maxHireHours: 24, scheduled: practiceModuleOn("ride.car.scheduled") ? { maxAdvanceHours: 72, minLeadMinutes: 30 } : null, carpool: practiceModuleOn("ride.car.carpool") ? { maxSeatsPerBooking: 3, maxRepeatWeeks: 0 } : null, selfDrive: practiceModuleOn("ride.car.selfdrive") ? { maxDays: PRACTICE_RENTAL_MAX_DAYS } : null, serviceTiers: { ratePerKm: 2_000, minimumFare: 8_000, comfortPremiumPercent: 30, xlPremiumPercent: 50, xlMinSeats: 6 }, vehiclePhotos: false, kyc: null, deals: null, categories: [
      { id: PRACTICE_CAR_CATEGORY_ID, kind: "passenger", name: "Normal · Saloon", seats: 4, cargo_type: null, size_label: null, reference_image_key: null, rate_per_km: 2_000, minimum_fare: 8_000 },
      { id: "practice-car-large", kind: "passenger", name: "Large · Minivan", seats: 7, cargo_type: null, size_label: null, reference_image_key: null, rate_per_km: 3_000, minimum_fare: 12_000 },
      ...(practiceModuleOn("ride.move") ? PRACTICE_CARGO_RIDERS.map((truck, index) => ({
        id: truck.category, kind: "cargo", name: truck.label, seats: 2, cargo_type: PRACTICE_CARGO_SIZE[index][0],
        size_label: PRACTICE_CARGO_SIZE[index][1], reference_image_key: null, rate_per_km: PRACTICE_CARGO_RATES[truck.category][0], minimum_fare: PRACTICE_CARGO_RATES[truck.category][1],
      })) : []),
      ...PRACTICE_SPECIAL_CATEGORIES.filter((category) => practiceModuleOn(category.service_group === "luxury" ? "ride.luxury" : "ride.ambulance")).map(({ rider: _rider, ...category }) => ({ ...category, cargo_type: null, size_label: null, reference_image_key: null })),
    ] });
    if (path === "/v1/car/category-nearby") {
      const special = practiceSpecialCategory(query.get("categoryId"));
      if (special?.service_group === "luxury") {
        return jsonResponse({ nearby: query.has("lat") && query.has("lng") && practiceModuleOn("ride.luxury") ? practiceVipNearby(Number(query.get("lat")), Number(query.get("lng"))) : 0 });
      }
      return jsonResponse({ nearby: special ? 1 : 2 });
    }
    if (path === "/v1/car/carpool/trips") return jsonResponse({ trips: practiceRideshareTrips(query, state.rideshareHold), maxSeatsPerBooking: 3 });
    if (path === "/v1/car/carpool/my-seats") {
      const orderId = query.get("orderId");
      const hold = state.rideshareHold;
      return jsonResponse({ holds: hold && (orderId ? hold.orderId === orderId : hold.status === "awaiting_payment") ? [hold] : [] });
    }
    if (path === "/v1/car/service-options") {
      const schedule = practiceStandardCarSchedule(query.get("scheduledFor"));
      if ("error" in schedule) return jsonResponse({ error: schedule.error, message: schedule.message }, schedule.status);
      const lat1 = Number(query.get("pickupLat")), lng1 = Number(query.get("pickupLng")), lat2 = Number(query.get("destinationLat")), lng2 = Number(query.get("destinationLng"));
      const valid = [lat1, lng1, lat2, lng2].every(Number.isFinite);
      const distanceKm = valid ? 6371 * 2 * Math.asin(Math.sqrt(Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(((lng2 - lng1) * Math.PI) / 360) ** 2)) : 0;
      const baseFare = roundFare(distanceKm * 2_000, 8_000);
      const options = (["normal", "large"] as const).flatMap((size) => (["convenient", "comfort"] as const).map((tier) => ({ size, tier, fare: roundFare(baseFare * (size === "large" ? 1.5 : 1) * (tier === "comfort" ? 1.3 : 1), 0), scheduledAdjustment: 0, nearby: 2 })));
      return jsonResponse({ distanceKm: Math.round(distanceKm * 10) / 10, scheduledFor: schedule.scheduledFor, options });
    }
    if (path === "/v1/restaurants") return jsonResponse({ restaurants: DEMO_FOOD_RESTAURANTS.map((r) => ({ ...r, demo_checkout_enabled: true })) });
    const detail = path.match(/^\/v1\/restaurants\/(demo-food-[^/]+)$/);
    if (detail && demoFoodRestaurant(detail[1])) return jsonResponse({ restaurant: { ...demoFoodRestaurant(detail[1])!, demo_checkout_enabled: true } });
    const menu = path.match(/^\/v1\/restaurants\/(demo-food-[^/]+)\/menu$/);
    if (menu && demoFoodMenu(menu[1])) return jsonResponse(demoFoodMenu(menu[1]));
    const photo = path.match(/^\/v1\/restaurants\/menu-items\/([^/]+)\/photo$/);
    const image = photo ? demoFoodImage(photo[1]) : undefined;
    if (image) return new Response(image, { headers: { "Content-Type": "image/svg+xml" } });

    if (path === "/v1/groceries/home") {
      return jsonResponse({
        settings: { supermarketsEnabled: true, shopsEnabled: true, marketEnabled: true },
        supermarkets: DEMO_MARKETPLACE_STORES.filter((s) => s.category === "groceries"),
        groceryShops: [],
        markets: [],
      });
    }
    if (path === "/v1/marketplace/stores") {
      const cat = query.get("category");
      let stores = cat ? DEMO_MARKETPLACE_STORES.filter((s) => s.category === cat) : [...DEMO_MARKETPLACE_STORES];
      const latParam = query.get("lat");
      const lngParam = query.get("lng");
      const userLat = latParam != null && latParam !== "" ? parseFloat(latParam) : null;
      const userLng = lngParam != null && lngParam !== "" ? parseFloat(lngParam) : null;
      if (userLat != null && !isNaN(userLat) && userLng != null && !isNaN(userLng)) {
        stores = stores.map((s) => {
          const sLat = typeof s.lat === "number" ? s.lat : null;
          const sLng = typeof s.lng === "number" ? s.lng : null;
          const distanceKm = sLat != null && sLng != null
            ? Math.round(haversineKm(userLat, userLng, sLat, sLng) * 10) / 10
            : null;
          return {
            ...s,
            distance_km: distanceKm,
          };
        });
        stores.sort((a, b) => {
          const distA = typeof a.distance_km === "number" ? a.distance_km : 999999;
          const distB = typeof b.distance_km === "number" ? b.distance_km : 999999;
          return distA - distB;
        });
      }
      return jsonResponse({ stores });
    }
    const storeDetail = path.match(/^\/v1\/marketplace\/stores\/([^/]+)$/);
    if (storeDetail) {
      let store = DEMO_MARKETPLACE_STORES.find((s) => s.id === storeDetail[1] || s.slug === storeDetail[1]);
      if (store) {
        const latParam = query.get("lat");
        const lngParam = query.get("lng");
        const userLat = latParam != null && latParam !== "" ? parseFloat(latParam) : null;
        const userLng = lngParam != null && lngParam !== "" ? parseFloat(lngParam) : null;
        if (userLat != null && !isNaN(userLat) && userLng != null && !isNaN(userLng)) {
          const sLat = typeof store.lat === "number" ? store.lat : null;
          const sLng = typeof store.lng === "number" ? store.lng : null;
          const distanceKm = sLat != null && sLng != null
            ? Math.round(haversineKm(userLat, userLng, sLat, sLng) * 10) / 10
            : null;
          store = { ...store, distance_km: distanceKm };
        }
        return jsonResponse({ store });
      }
    }
    const storeProducts = path.match(/^\/v1\/marketplace\/stores\/([^/]+)\/products$/);
    if (storeProducts) {
      const products = DEMO_MARKETPLACE_PRODUCTS[storeProducts[1]] || [];
      return jsonResponse({ products });
    }
    const productDetail = path.match(/^\/v1\/marketplace\/products\/([^/]+)$/);
    if (productDetail) {
      const pid = productDetail[1];
      for (const [storeId, prods] of Object.entries(DEMO_MARKETPLACE_PRODUCTS)) {
        const prod = prods.find((p) => p.id === pid || p.slug === pid);
        if (prod) {
          const store = DEMO_MARKETPLACE_STORES.find((s) => s.id === storeId);
          return jsonResponse({ product: prod, store });
        }
      }
    }
    if (path === "/v1/marketplace/malls") {
      return jsonResponse({ malls: [], groupingOnly: true });
    }
    if (path === "/v1/marketplace/live") {
      return jsonResponse({ liveChannels: DEMO_MARKETPLACE_STORES.filter((s) => s.is_live === 1) });
    }
    if (path === "/v1/marketplace/spotlight") {
      const cat = query.get("category");
      let spotlight = DEMO_MARKETPLACE_SPOTLIGHT;
      if (cat && cat !== "all") {
        if (cat === "live") {
          spotlight = spotlight.filter((item) => item.type === "live");
        } else {
          spotlight = spotlight.filter((item) => item.store_category === cat);
        }
      }
      return jsonResponse({ spotlight });
    }
  }

  if (role === "customer" && method === "POST" && path === "/v1/car/rentals") {
    const car = PRACTICE_RENTAL_CARS.find((vehicle) => vehicle.id === body.vehicleId);
    if (!car) return practiceError("Choose one of the demo cars to continue.");
    const booked = practiceRentalWindow(body.startsAt, body.endsAt);
    if (!booked || booked.starts < Date.now() - 300_000) return jsonResponse({ error: "invalid_dates", message: "Choose a valid pickup and return time." }, 400);
    const period = body.periodType === "hourly" || body.periodType === "half_day" ? body.periodType : "full_day";
    if ((period === "hourly" && !car.hourlyEnabled) || (period === "half_day" && !car.halfDayEnabled) || (period === "full_day" && !car.fullDayEnabled)) return practiceError("That demo owner does not offer this rental period.");
    if ((period === "hourly" && (booked.duration < 1 || booked.duration > 24.1)) || (period === "half_day" && Math.abs(booked.duration - 6) > 0.1) || (period === "full_day" && (booked.duration < 24 || Math.abs(booked.duration - 24 * Math.round(booked.duration / 24)) > 0.1))) {
      return jsonResponse({ error: "invalid_period", message: "Hourly bookings are 1–24 hours; half-day is 6 hours and full-day rentals use whole 24-hour blocks." }, 400);
    }
    if (booked.days > PRACTICE_RENTAL_MAX_DAYS) return jsonResponse({ error: "too_long", message: `Demo rentals can last up to ${PRACTICE_RENTAL_MAX_DAYS} days.` }, 400);
    const saved = currentPracticeRentals();
    if (practiceRentalUnavailable(saved, car.id, booked)) return jsonResponse({ error: "not_available", message: "That vehicle is booked during this demo rental period." }, 409);
    const rent = period === "hourly" ? car.hourlyPrice * booked.hours : period === "half_day" ? car.halfDayPrice : car.dailyPrice * booked.days;
    if (!practiceWalletSpend(rent + car.deposit, `${car.name}: rent and deposit`)) return jsonResponse({ error: "insufficient_funds", message: `Your practice wallet has UGX ${practiceWalletBalance().toLocaleString("en-UG")}. This rental needs UGX ${(rent + car.deposit).toLocaleString("en-UG")} (rent and a refundable deposit).` }, 409);
    const id = `practice-rental-${crypto.randomUUID()}`;
    const startsAt = new Date(booked.starts).toISOString();
    const endsAt = new Date(booked.ends).toISOString();
    const status = booked.starts <= Date.now() ? "active" : "approved";
    const rental = { id, vehicle_id: car.id, vehicle: car.name, plate: ("plate" in car ? car.plate : null) ?? PRACTICE_RENTAL_PLATES[PRACTICE_RENTAL_CARS.indexOf(car) % PRACTICE_RENTAL_PLATES.length], renter_name: "You", owner_name: car.ownerName, starts_at: startsAt, ends_at: endsAt, days: booked.days, rent_amount: rent, deposit_amount: car.deposit, deposit_status: "held", status, damage_claim: 0, licence_number: "DEMO", licence_expiry: String(body.licenceExpiry ?? ""), owner_amount: null, refund_amount: null, period_type: period, handed_over_at: status === "active" ? startsAt : null, overtime_amount: 0, hourly_price: car.hourlyPrice };
    if (canUseStorage()) window.localStorage.setItem(PRACTICE_RENTALS_KEY, JSON.stringify([rental, ...saved]));
    return jsonResponse({ id, days: booked.days, rent, deposit: car.deposit, periodType: period, status }, 201);
  }
  if (role === "customer" && method === "POST" && path === "/v1/car/rentals/renter-profile") return jsonResponse({ ok: true, status: "approved" }, 201);
  const demoRentalAction = path.match(/^\/v1\/car\/rentals\/(practice-rental-[\da-f-]+)\/(demo-return|cancel)$/);
  if (role === "customer" && method === "POST" && demoRentalAction) {
    const stored = currentPracticeRentals();
    const rental = stored.find((entry) => entry.id === demoRentalAction[1]);
    if (!rental) return jsonResponse({ error: "not_found" }, 404);
    const cancel = demoRentalAction[2] === "cancel";
    const status = cancel ? "cancelled" : "completed";
    if (rental.status === status) return jsonResponse({ ok: true, status });
    if (rental.status !== (cancel ? "approved" : "active")) return jsonResponse({ error: "invalid_status", message: cancel ? "Only an upcoming rental can be cancelled." : "The demo rental must be in progress before you return the car." }, 409);
    const deposit = Number(rental.deposit_amount);
    const rent = Number(rental.rent_amount);
    practiceWalletRefund(deposit + (cancel ? rent : 0), cancel ? "Demo rental and deposit returned" : "Rental deposit returned");
    const updated = { ...rental, status, deposit_status: "released", refund_amount: deposit, owner_amount: cancel ? 0 : rent, ...(!cancel ? { returned_at: nowIso() } : {}) };
    if (canUseStorage()) window.localStorage.setItem(PRACTICE_RENTALS_KEY, JSON.stringify(stored.map((entry) => entry.id === rental.id ? updated : entry)));
    return jsonResponse({ ok: true, status });
  }

  // ---- Name your fare + multi-stop (practice stand-ins) -----------------
  // Customer: riders "answer" an open offer on a timer — counters after a few
  // seconds, and an offer at or above the app fare is simply accepted.
  if (role === "customer" && state.fareOffer != null && state.stage === "Create" && !state.riderClaimed && state.offerAt != null) {
    const elapsed = Date.now() - state.offerAt;
    if (state.fareQuote != null && state.fareOffer >= state.fareQuote && elapsed >= 6_000) {
      save({ riderClaimed: true, stage: "Match", counters: [] });
    } else {
      const summary = practiceOfferSummary(state)!;
      const seeded = state.countersSeeded ?? 0;
      const plan = [
        { at: 4_000, riderName: "Musa", rating: 4.8, bump: 1_000 },
        { at: 9_000, riderName: "Sarah", rating: 4.9, bump: 1_500 },
      ];
      const due = plan.filter((p, i) => i >= seeded && elapsed >= p.at && !summary.expired);
      if (due.length) {
        const counters = [...(state.counters ?? [])];
        for (const p of due) {
          const amount = Math.min(summary.max, roundFare(state.fareOffer + p.bump));
          if (amount > state.fareOffer) counters.push({ id: `practice-counter-${p.riderName.toLowerCase()}-${state.fareRaises ?? 0}`, amount, riderName: p.riderName, rating: p.rating, expiresAt: Date.now() + PRACTICE_RIDE.counterTtlMs, status: "pending" });
        }
        save({ counters, countersSeeded: seeded + due.length });
      }
    }
  }
  // Rider: the practice ride job's customer "accepts" a counter and "pays" on a timer.
  if (role === "rider") {
    const job = state.rideJob ?? freshRideJob();
    let next = job;
    if (!job.claimed && job.counter && Date.now() - job.counter.at >= 6_000) next = { ...job, claimed: true, stage: "Match", total: job.counter.amount, counter: null, stageAt: Date.now() };
    else if (job.claimed && job.stage === "Match" && Date.now() - job.stageAt >= 5_000) next = { ...job, stage: "Shop", stageAt: Date.now() };
    else if (job.stage === "PickedUp" && job.stops.every((st) => st.status === "done") && job.stops.length > 0 && Date.now() - job.stageAt >= 10_000) next = { ...job, stage: "Handover", stageAt: Date.now() };
    if (next !== job || !state.rideJob) save({ rideJob: next });
  }

  if (role === "customer" && method === "GET" && path === "/v1/rides/quote") {
    const num = (k: string) => Number(query.get(k));
    const stopsRaw = (query.get("stops") ?? "").trim();
    const stops = stopsRaw ? stopsRaw.split(";").map((pair) => { const [lat, lng] = pair.split(",").map(Number); return { lat, lng }; }) : [];
    if (stops.length > PRACTICE_RIDE.maxStops) return jsonResponse({ error: "invalid_stops", message: `A ride can have at most ${PRACTICE_RIDE.maxStops} stops.` }, 400);
    const q = practiceRideQuote({ lat: num("pickupLat"), lng: num("pickupLng") }, { lat: num("destinationLat"), lng: num("destinationLng") }, stops);
    return jsonResponse({ quote: q.quote, base: q.base, stopFees: q.stopFees, stopFee: PRACTICE_RIDE.stopFee, stops: stops.length, distanceKm: Math.round(q.km * 10) / 10, maxStops: PRACTICE_RIDE.maxStops, offers: { min: q.min, max: q.max, ttlMinutes: PRACTICE_RIDE.offerTtlMs / 60_000, maxRaises: PRACTICE_RIDE.maxRaises } });
  }
  if (role === "customer" && method === "POST" && path === "/v1/orders" && body.isRide === true && body.pickupLat != null && body.destinationLat != null) {
    const stops = (Array.isArray(body.stops) ? body.stops as Array<Record<string, unknown>> : []).slice(0, PRACTICE_RIDE.maxStops).map((st) => ({ area: typeof st.area === "string" ? st.area : null, address: typeof st.address === "string" ? st.address : null, lat: Number(st.lat), lng: Number(st.lng) }));
    const pickup = { lat: Number(body.pickupLat), lng: Number(body.pickupLng) };
    const destination = { lat: Number(body.destinationLat), lng: Number(body.destinationLng) };
    const q = practiceRideQuote(pickup, destination, stops);
    let total = q.quote;
    let offer: number | null = null;
    if (body.fareOffer != null) {
      offer = roundFare(Number(body.fareOffer));
      if (offer < q.min || offer > q.max) return jsonResponse({ error: "offer_out_of_range", message: `Your offer must be between UGX ${q.min.toLocaleString("en-UG")} and UGX ${q.max.toLocaleString("en-UG")}.` }, 400);
      total = offer;
    }
    if (body.expectedFare != null && Number(body.expectedFare) !== total) return jsonResponse({ error: "fare_changed", message: `The fare is now UGX ${total.toLocaleString("en-UG")}. Review it and confirm again.`, quote: total }, 409);
    save({
      hasOrder: true, riderClaimed: false, acceptedRiderName: null, stage: "Create", orderType: "parcel", isRide: true, rideService: "boda", carCategoryId: null, demoCarRiderId: null, vendor: null, paymentRail: "escrow", total, deliveryFee: total,
      destinationArea: String(body.destinationArea ?? "Destination"), destinationAddress: String(body.destinationAddress ?? ""),
      pickupAddress: typeof body.pickupAddress === "string" ? body.pickupAddress : null, pickupLat: pickup.lat, pickupLng: pickup.lng, destinationLat: destination.lat, destinationLng: destination.lng,
      merchantPaymentStatus: "none", autoAdvanceAt: null, stops,
      fareOffer: offer, fareQuote: offer != null ? q.quote : null, fareRaises: 0, offerAt: offer != null ? Date.now() : null,
      offerExpiresAt: offer != null ? Date.now() + PRACTICE_RIDE.offerTtlMs : null, counters: [], countersSeeded: 0,
    });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  if (role === "customer" && method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/fare-offer`) {
    const summary = practiceOfferSummary(state);
    if (!summary || state.stage !== "Create" || state.riderClaimed) return jsonResponse({ error: "invalid_stage", message: "A rider has already taken this ride." }, 409);
    const amount = body.standard === true ? summary.quote : roundFare(Number(body.amount ?? 0));
    if (amount <= summary.amount) return jsonResponse({ error: "offer_not_higher", message: "You can only raise your offer while riders are deciding." }, 400);
    if (amount > summary.max) return jsonResponse({ error: "offer_out_of_range", message: `Your offer must be at most UGX ${summary.max.toLocaleString("en-UG")}.` }, 400);
    if (summary.raisesLeft <= 0) return jsonResponse({ error: "too_many_raises", message: "You've raised this offer as many times as allowed." }, 409);
    save({
      fareOffer: amount, total: amount, deliveryFee: amount, fareRaises: summary.raises + 1, offerAt: Date.now(), offerExpiresAt: Date.now() + PRACTICE_RIDE.offerTtlMs, countersSeeded: 0,
      counters: (state.counters ?? []).map((c) => (c.status === "pending" && c.amount <= amount ? { ...c, status: "rejected" as const } : c)),
    });
    return jsonResponse({ order: orderFor(state), fareOffer: practiceOfferSummary(state), fareCounters: practiceCounters(state) });
  }
  if (role === "customer" && method === "GET" && path === `/v1/orders/${PRACTICE_ORDER_ID}/fare-counters`) {
    return jsonResponse({ fareOffer: practiceOfferSummary(state), counters: state.stage === "Create" && !state.riderClaimed ? practiceCounters(state) : [] });
  }
  const practiceCounterDecision = path.match(new RegExp(`^/v1/orders/${PRACTICE_ORDER_ID}/fee-proposals/(practice-counter-[^/]+)/decision$`));
  if (role === "customer" && method === "POST" && practiceCounterDecision) {
    const counter = (state.counters ?? []).find((c) => c.id === practiceCounterDecision[1] && c.status === "pending");
    if (!counter) return jsonResponse({ error: "not_found" }, 404);
    if (counter.expiresAt <= Date.now()) return jsonResponse({ error: "counter_expired", message: "That counter has expired. Pick another or raise your offer." }, 410);
    if (body.approve === true) {
      save({ riderClaimed: true, acceptedRiderName: counter.riderName, stage: "Match", total: counter.amount, deliveryFee: counter.amount, fareOffer: counter.amount, counters: (state.counters ?? []).map((c) => ({ ...c, status: c.id === counter.id ? "approved" as const : "rejected" as const })) });
    } else {
      save({ counters: (state.counters ?? []).map((c) => (c.id === counter.id ? { ...c, status: "rejected" as const } : c)) });
    }
    return jsonResponse({ order: orderFor(state), fareCounters: practiceCounters(state) });
  }
  if (role === "customer" && method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/customer-cancel`) {
    if (state.rideshareHold?.status === "paid" && Date.parse(state.rideshareHold.departAt) <= Date.now()) {
      return practiceError("This practice trip has already departed.");
    }
    if (state.rideshareHold?.status === "paid" && state.ridesharePaidWithWallet) {
      practiceWalletRefund(state.rideshareHold.amount, "Practice rideshare cancellation");
    }
    const move = activeMove();
    if (move?.walletPaid && state.hasOrder && !["Cancelled", "Settle"].includes(state.stage)) {
      practiceWalletRefund(move.walletPaid, "Cancelled Move booking");
      save({ moveBooking: { ...move, walletPaid: 0 } });
    }
    const vip = currentVip();
    if (vip?.walletPaid && state.hasOrder && !["Cancelled", "Settle"].includes(state.stage)) {
      practiceWalletRefund(vip.walletPaid, "Cancelled VIP booking");
      save({ vipBooking: { ...vip, walletPaid: 0 } });
    }
    save({ stage: "Cancelled", hasOrder: false, fareOffer: null, fareQuote: null, counters: [], stops: [],
      rideshareHold: state.rideshareHold ? { ...state.rideshareHold, status: "cancelled" } : null, ridesharePaidWithWallet: false });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "GET" && path === `/v1/orders/${PRACTICE_ORDER_ID}/stops`) return jsonResponse({ stops: practiceStops(state) });
  // The customer-side /match poll must not hand an open offer to a rider who never accepted it.
  if (role === "customer" && method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/match` && state.fareOffer != null && !state.riderClaimed) {
    return jsonResponse({ order: orderFor(state) });
  }

  // Rider: the practice ride job (customer offer + two stops).
  if (role === "rider" && path.startsWith(`/v1/orders/${PRACTICE_RIDE_JOB_ID}`) || role === "rider" && path === `/v1/riders/jobs/${PRACTICE_RIDE_JOB_ID}/preview`) {
    const job = state.rideJob ?? freshRideJob();
    const put = (patch: Partial<PracticeRideJob>) => { save({ rideJob: { ...job, ...patch } }); return state.rideJob!; };
    const sub = path.slice(`/v1/orders/${PRACTICE_RIDE_JOB_ID}`.length);
    const stopsOut = (j: PracticeRideJob) => j.stops.map((st, i) => ({ position: i + 1, area: st.area, address: st.address, lat: st.lat, lng: st.lng, status: st.status, arrivedAt: null, departedAt: null }));
    const detail = (j: PracticeRideJob) => ({ order: practiceRideJobOrder(j), items: [], events: [], substitutions: [], payments: [], rating: null, feeProposals: [], bundleStops: [], rideStops: stopsOut(j), fareOffer: null });
    if (path.endsWith("/preview")) return jsonResponse({ items: [] });
    if (method === "GET" && sub === "") return jsonResponse(detail(job));
    if (method === "GET" && sub === "/stops") return jsonResponse({ stops: stopsOut(job) });
    if (method === "POST" && sub === "/fare-counters") {
      if (job.claimed) return jsonResponse({ error: "already_claimed", message: "This job has already been taken" }, 409);
      const amount = roundFare(Number(body.amount ?? 0));
      if (amount <= 6_000 || amount > 11_000) return jsonResponse({ error: "counter_out_of_range", message: "Your counter must be more than UGX 6,000 and at most UGX 11,000." }, 400);
      const j = put({ counter: { amount, at: Date.now(), expiresAt: Date.now() + PRACTICE_RIDE.counterTtlMs } });
      return jsonResponse({ counter: { id: "practice-rider-counter", amount, expiresAt: new Date(j.counter!.expiresAt).toISOString() } }, 201);
    }
    if (method === "POST" && (sub === "/claim" || sub === "/apply")) return jsonResponse({ order: practiceRideJobOrder(put({ claimed: true, stage: "Match", counter: null, stageAt: Date.now() })) });
    if (method === "POST" && sub === "/deliver") return jsonResponse({ order: practiceRideJobOrder(put({ stage: "Deliver", stageAt: Date.now() })) });
    if (method === "POST" && sub === "/arrived") return jsonResponse({ order: practiceRideJobOrder(put({ stage: "Arrived", stageAt: Date.now() })) });
    if (method === "POST" && sub === "/picked-up") return jsonResponse({ order: practiceRideJobOrder(put({ stage: "PickedUp", stageAt: Date.now() })) });
    const stopAction = sub.match(/^\/stops\/(\d+)\/(arrived|continue)$/);
    if (method === "POST" && stopAction) {
      if (job.stage !== "PickedUp") return jsonResponse({ error: "invalid_stage", message: "Stops start once the passenger is picked up." }, 409);
      const index = Number(stopAction[1]) - 1;
      const nextIndex = job.stops.findIndex((st) => st.status !== "done");
      if (index !== nextIndex) return jsonResponse({ error: "out_of_order", message: nextIndex >= 0 ? `Next is stop ${nextIndex + 1}.` : "All stops are done." }, 409);
      const want = stopAction[2] === "arrived" ? "pending" : "arrived";
      if (job.stops[index].status !== want) return jsonResponse({ error: "out_of_order", message: want === "arrived" ? "Mark the stop as arrived first." : "Already here." }, 409);
      const stops = job.stops.map((st, i) => (i === index ? { ...st, status: stopAction[2] === "arrived" ? "arrived" as const : "done" as const } : st));
      const j = put({ stops, stageAt: Date.now() });
      return jsonResponse({ stops: stopsOut(j), order: practiceRideJobOrder(j) });
    }
    if (method === "POST" && sub === "/settle") return jsonResponse({ order: practiceRideJobOrder(put({ stage: "Settle", stageAt: Date.now() })) });
    if (method === "POST" && sub === "/cancel") return jsonResponse({ order: practiceRideJobOrder(put(freshRideJob())) });
    if (method === "POST" && sub === "/location") return jsonResponse({ ok: true });
    if (method === "GET" && sub === "/chat") return jsonResponse({ messages: [] });
    return practiceError();
  }

  if (method === "GET" && path === "/v1/orders/active") {
    const ridesOnly = query.get("scope") === "ride";
    const activeOrder = state.hasOrder && (!ridesOnly || state.isRide) && !["Settle", "Cancelled"].includes(state.stage) ? orderFor(state) : null;
    return jsonResponse({
      activeOrder,
      pendingFeeProposal: null,
      ...(activeOrder && (state.stops ?? []).length ? { rideStops: practiceStops(state) } : {}),
      ...(activeOrder && state.fareOffer != null ? { fareOffer: practiceOfferSummary(state), fareCounters: state.stage === "Create" && !state.riderClaimed ? practiceCounters(state) : [] } : {}),
    });
  }
  if (method === "GET" && path.startsWith("/v1/lists/recent")) {
    const driver = isPracticeCar(state) ? practiceCar(state.demoCarRiderId) : null;
    return jsonResponse({ lists: state.hasOrder ? [{ id: PRACTICE_LIST_ID, listId: PRACTICE_LIST_ID, title: state.isRide ? (isPracticeCar(state) ? "Practice car ride" : "Practice boda ride") : state.vendor?.name ?? state.listTitle ?? (state.orderType === "parcel" ? "Parcel delivery" : "Shopping list"), status: state.stage === "Settle" ? "delivered" : "active", itemCount: state.items.length, updatedAt: orderFor(state).updated_at, riderFirstName: state.riderClaimed || role === "customer" ? state.acceptedRiderName ?? driver?.driver ?? "Daniel" : null, riderId: state.riderClaimed || role === "customer" ? (isPracticeCar(state) ? state.demoCarRiderId : null) ?? "practice-rider" : null, riderHasPhoto: false, area: state.destinationArea, orderId: PRACTICE_ORDER_ID }] : [] });
  }
  if (method === "POST" && path === "/v1/lists") {
    const rawItems = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
    const items = rawItems.length > 0 ? rawItems.map((item, index) => ({ id: `practice-item-${index + 1}`, name: String(item.name ?? `Item ${index + 1}`), quantity: Number(item.quantity ?? 1), unitPrice: Number(item.unitCost ?? 0), note: typeof item.note === "string" ? item.note : null })) : DEFAULT_ITEMS;
    if (typeof body.parcelDraftKey === "string") {
      if (state.parcelDraftKey !== body.parcelDraftKey) save({ items: rawItems.length ? items : [], parcelDraftKey: body.parcelDraftKey, listTitle: "Parcel delivery" });
    } else {
      save({ items, parcelDraftKey: undefined, listTitle: String(body.title ?? "Shopping list") });
    }
    return jsonResponse({ id: PRACTICE_LIST_ID, listId: PRACTICE_LIST_ID, title: String(body.title ?? "Practice shopping list"), status: "draft", itemCount: items.length, createdAt: nowIso(), nextPath: `/orders/lists/${PRACTICE_LIST_ID}` });
  }
  if (method === "POST" && path === "/v1/orders") {
    const type = body.type === "parcel" ? "parcel" : "shopping";
    const estimated = Number(body.estimatedTotal ?? 30_000);
    let deliveryFee = type === "parcel" ? roundFare(estimated, 3_000) : 5_000;
    const coordinate = (value: unknown) => value != null && Number.isFinite(Number(value)) ? Number(value) : null;
    const review = type === "parcel" && !body.isRide ? body.parcelReview as { amount: number; relayPlanKey?: string; lastMile?: string } | undefined : undefined;
    const parcelRequest = review ? JSON.stringify([state.parcelDraftKey, body]) : undefined;
    if (parcelRequest && state.parcelRequest === parcelRequest && state.hasOrder) return jsonResponse({ order: orderFor(state) });
    let parcelRelay: PracticeState["parcelRelay"] = null;
    if (review) {
      const lat = coordinate(body.pickupLat), lng = coordinate(body.pickupLng);
      const toLat = coordinate(body.destinationLat), toLng = coordinate(body.destinationLng);
      const quote = lat == null || lng == null || toLat == null || toLng == null ? null : sampleParcelQuote(lat, lng, toLat, toLng);
      const relay = body.deliveryMode === "relay" ? quote?.relay : null;
      const meet = review.lastMile === "meet" ? relay?.meetStages.find(s => s.id === body.relayMeetStageId) : null;
      const collect = review.lastMile === "collect" || !!meet;
      deliveryFee = relay ? (collect ? relay.collectTotal : relay.total) : quote?.boda.fee ?? deliveryFee;
      if (review.amount !== deliveryFee || (body.deliveryMode === "relay" && (!relay || review.relayPlanKey !== relay.planKey || (review.lastMile === "meet" && !meet)))) {
        return jsonResponse({ error: "parcel_quote_changed", message: "Review the latest practice parcel price and route." }, 409);
      }
      if (relay) parcelRelay = {
        routeName: relay.routeName, direction: relay.direction, dropMode: "station", lastMile: collect ? "collect" : "door",
        station: { ...relay.station, lat: null, lng: null, phone: null },
        meetStage: meet ? { name: meet.name, lat: null, lng: null } : null,
        legs: relay.legs.filter(l => !collect || l.leg < 3).map(l => ({
          ...l, toName: l.leg === 2 && meet ? meet.name : l.toName, id: `practice-parcel-leg-${l.leg}`,
          fromLat: null, fromLng: null, toLat: null, toLng: null, status: "waiting", providerName: null, vehiclePlate: null, startedAt: null, handedOverAt: null,
        })),
      };
    }
    save({ hasOrder: true, riderClaimed: false, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, vendor: null, carCategoryId: null, demoCarRiderId: null, stage: "Create", orderType: type, isRide: body.isRide === true, rideService: body.isRide === true ? "boda" : null, paymentRail: body.paymentRail === "float" ? "float" : "escrow", total: type === "shopping" ? estimated + deliveryFee : deliveryFee, deliveryFee, destinationArea: String(body.destinationArea ?? "Entebbe City"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road"), pickupArea: body.pickupArea == null ? null : String(body.pickupArea), pickupAddress: body.pickupAddress == null ? null : String(body.pickupAddress), pickupLat: coordinate(body.pickupLat), pickupLng: coordinate(body.pickupLng), destinationLat: coordinate(body.destinationLat), destinationLng: coordinate(body.destinationLng), items: type === "parcel" && !review ? [] : state.items, parcelRequest, parcelRelay, merchantPaymentStatus: "none", autoAdvanceAt: null });
    return jsonResponse({ order: orderFor(state) });
  }
  // Quote and simulated submission share catalogue prices and fee allocation.
  if (role === "customer" && method === "POST" && (path === "/v1/marketplace/checkout/quote" || path === "/v1/marketplace/checkout")) {
    const rawItems = Array.isArray(body.items) ? body.items as Array<Record<string, unknown>> : [];
    const toLat = typeof body.destinationLat === "number" ? body.destinationLat : null;
    const toLng = typeof body.destinationLng === "number" ? body.destinationLng : null;
    if (!rawItems.length || toLat == null || toLng == null || !Number.isFinite(toLat) || !Number.isFinite(toLng)) {
      return practiceError("Add items and choose a practice delivery location.");
    }
    const items: PracticeItem[] = [];
    const stores = new Map<string, {storeId: string; storeName: string; itemsTotal: number; deliveryFee: number; lat: number | null; lng: number | null}>();
    for (const [index, row] of rawItems.entries()) {
      const store = DEMO_MARKETPLACE_STORES.find((entry) => entry.id === row.storeId);
      const product = store && DEMO_MARKETPLACE_PRODUCTS[store.id]?.find((entry) => entry.id === row.productId);
      const variant = product?.variants.find((entry) => entry.id === row.variantId);
      const quantity = Number(row.quantity);
      if (!store || !product || (row.variantId && !variant) ||
          (product.variants.length > 0 && !variant) || !Number.isInteger(quantity) || quantity < 1) {
        return practiceError("Check the items and options in your practice bag.");
      }
      const unitPrice = variant?.price ?? product.price;
      items.push({ id: `practice-item-${index + 1}`, name: product.title, quantity, unitPrice, note: variant?.title ?? null, storeName: store.name });
      const stop = stores.get(store.id) ?? { storeId: store.id, storeName: store.name, itemsTotal: 0, deliveryFee: 0, lat: store.lat ?? null, lng: store.lng ?? null };
      stop.itemsTotal += unitPrice * quantity;
      stores.set(store.id, stop);
    }
    const estimated = items.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
    const stops = [...stores.values()];
    const round1 = (value: number) => Math.round(value * 10) / 10;
    const distanceToDoor = (stop: typeof stops[number]) => practiceDistanceKm(stop.lat!, stop.lng!, toLat, toLng);
    let trip = null;
    let deliveryFee = 5_000;
    if (stops.every((stop) => stop.lat != null && stop.lng != null)) {
      // Demo routes use fixture coordinates and never call a directions service.
      stops.sort((a, b) => distanceToDoor(b) - distanceToDoor(a) || a.storeId.localeCompare(b.storeId));
      const legs = stops.map((stop, i) => {
        const next = stops[i + 1];
        return { fromName: stop.storeName, toName: next?.storeName ?? "You", km: next
          ? practiceDistanceKm(stop.lat!, stop.lng!, next.lat!, next.lng!) : distanceToDoor(stop) };
      });
      const directKm = distanceToDoor(stops[0]!);
      const totalKm = legs.reduce((sum, leg) => sum + leg.km, 0);
      const directFee = practiceDeliveryFee(stops[0]!.lat, stops[0]!.lng, toLat, toLng);
      deliveryFee = Math.max(directFee, totalKm > 15 ? 18_000 : Math.max(3_000, Math.round((3_000 + totalKm * 800) / 500) * 500));
      const addedFee = deliveryFee - directFee;
      const additionalKm = legs.slice(0, -1).reduce((sum, leg) => sum + leg.km, 0);
      let assignedExtra = 0;
      stops.forEach((stop, i) => {
        stop.deliveryFee = i === 0 ? directFee : i === stops.length - 1 ? addedFee - assignedExtra
          : additionalKm > 0 ? Math.floor((addedFee * legs[i - 1]!.km) / additionalKm / 500) * 500 : 0;
        if (i > 0) assignedExtra += stop.deliveryFee;
      });
      trip = { legs: legs.map((leg) => ({ ...leg, km: round1(leg.km) })), totalKm: round1(totalKm), directKm: round1(directKm),
        directFee, addedKm: round1(Math.max(0, totalKm - directKm)), addedFee, fee: deliveryFee };
    } else {
      stops[0]!.deliveryFee = deliveryFee;
    }
    if (path.endsWith("/quote")) {
      return jsonResponse({ itemsTotal: estimated, rawItemsTotal: estimated, discountAmount: 0, deliveryFee, total: estimated + deliveryFee,
        deliveryMode: "rider", options: { rider: deliveryFee, relay: null }, stores: stops.map(({ storeId, storeName, itemsTotal, deliveryFee }) => ({ storeId, storeName, itemsTotal, deliveryFee })), trip, relay: null });
    }
    const storeId = stops[0]!.storeId;
    const demoStore = DEMO_MARKETPLACE_STORES.find((store) => store.id === storeId)!;
    const vendor = { kind: "store" as const, id: storeId, name: demoStore.name, address: demoStore.address ?? "Entebbe", lat: demoStore.lat ?? null, lng: demoStore.lng ?? null };
    // The rider is found for you, as in the live app, so the order is ready to pay straight away.
    save({
      items,
      hasOrder: true,
      riderClaimed: true,
      riderIdx: Math.floor(Math.random() * 1000),
      vendor,
      stage: "Match",
      orderType: "shopping",
      isRide: false,
      paymentRail: body.paymentRail === "float" ? "float" : "escrow",
      total: estimated + deliveryFee,
      deliveryFee,
      destinationArea: String(body.destinationArea ?? "Entebbe"),
      destinationAddress: String(body.destinationAddress ?? "Kitoro Road, Entebbe"),
      destinationLat: toLat,
      destinationLng: toLng,
      merchantPaymentStatus: "none",
      autoAdvanceAt: null,
    });
    const order = {
      ...orderFor(state),
      store_id: storeId,
      store_name: demoStore?.name ?? "Marketplace Store",
      store_category: demoStore?.category ?? "stores",
    };
    return jsonResponse({ ok: true, orders: [order], order }, 201);
  }
  const foodQuote = path.match(/^\/v1\/restaurants\/(demo-food-[^/]+)\/delivery-quote$/);
  if (role === "customer" && method === "GET" && foodQuote) {
    const restaurant = demoFoodRestaurant(foodQuote[1]!);
    if (!restaurant) return practiceError("Choose a practice restaurant.");
    const alsoFrom = query.get("alsoFrom");
    const bundleWith = query.get("bundleWith");
    const other = alsoFrom && alsoFrom !== restaurant.id ? demoFoodRestaurant(alsoFrom) : null;
    const lead = bundleWith === PRACTICE_ORDER_ID && state.hasOrder && state.stage === "Match" && state.vendor?.kind === "restaurant" && state.vendor.id !== restaurant.id
      ? { ...state.vendor, fee: state.deliveryFee } : null;
    const first = bundleWith ? lead : other;
    if ((alsoFrom || bundleWith) && !first) return practiceError("Choose an available second practice pickup.");
    const lat = Number(query.get("lat")), lng = Number(query.get("lng"));
    const destination = query.get("lat")?.trim() && query.get("lng")?.trim() && Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null;
    const quote = practiceFoodQuote(restaurant, destination, first ?? undefined);
    return quote ? jsonResponse(quote) : practiceError("Choose a map location for both practice pickups.");
  }
  const foodOrder = path.match(/^\/v1\/restaurants\/(demo-food-[^/]+)\/order$/);
  if (role === "customer" && method === "POST" && foodOrder) {
    const restaurant = demoFoodRestaurant(foodOrder[1]!);
    const menu = demoFoodMenu(foodOrder[1]!);
    if (!restaurant || !menu) return practiceError("Choose one of the practice restaurants to continue.");
    const menuItems = [...menu.categories.flatMap((category) => category.items), ...menu.uncategorizedItems];
    const rawItems = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    const items = rawItems.flatMap((line, index) => {
      const dish = menuItems.find((entry) => entry.id === line.menuItemId);
      if (!dish) return [];
      const picked = new Set(Array.isArray(line.choiceIds) ? (line.choiceIds as string[]) : []);
      const choices = (dish.options ?? []).flatMap((option) => option.choices.filter((choice) => picked.has(choice.id)));
      const unitPrice = dish.price + choices.reduce((sum, choice) => sum + choice.price_delta, 0);
      return [{ id: `practice-item-${restaurant.id}-${index + 1}`, name: dish.name, quantity: Math.max(1, Number(line.quantity) || 1), unitPrice, note: choices.length ? choices.map((choice) => choice.name).join(", ") : null }];
    });
    if (!items.length) return practiceError("Add something from the menu first.");
    const vendor = { kind: "restaurant" as const, id: restaurant.id, name: restaurant.name, address: restaurant.address ?? "Entebbe", lat: restaurant.lat ?? null, lng: restaurant.lng ?? null };
    const toLat = typeof body.destinationLat === "number" ? body.destinationLat : PRACTICE_ENTEBBE.lat;
    const toLng = typeof body.destinationLng === "number" ? body.destinationLng : PRACTICE_ENTEBBE.lng;
    const first = body.bundleWithOrderId === PRACTICE_ORDER_ID && state.hasOrder && state.stage === "Match" && state.vendor?.kind === "restaurant" && state.vendor.id !== vendor.id
      ? { ...state.vendor, fee: state.deliveryFee } : null;
    if (body.bundleWithOrderId && !first) return practiceError("The first practice pickup is no longer available.");
    const destination = typeof body.destinationLat === "number" && typeof body.destinationLng === "number" ? { lat: toLat, lng: toLng } : null;
    const quote = practiceFoodQuote(vendor, destination, first ?? undefined);
    if (!quote) return practiceError("Choose a map location for both practice pickups.");
    const deliveryFee = quote.deliveryFee;
    if (first && state.items.some((item) => item.id.startsWith(`practice-item-${restaurant.id}-`))) {
      return jsonResponse({ order: orderFor(state) }, 201);
    }
    const combined = first ? [...state.items, ...items] : items;
    save({
      items: combined, hasOrder: true, riderClaimed: true, riderIdx: Math.floor(Math.random() * 1000), vendor: first ?? vendor, stage: "Match", orderType: "shopping", isRide: false,
      paymentRail: body.paymentRail === "float" ? "float" : "escrow", total: combined.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0) + deliveryFee, deliveryFee,
      destinationArea: String(body.destinationArea ?? "Entebbe"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road, Entebbe"),
      destinationLat: toLat, destinationLng: toLng, merchantPaymentStatus: "none", autoAdvanceAt: null,
    });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  if (role === "customer" && method === "POST" && path === "/v1/car/quote") {
    const cargo = PRACTICE_CARGO_RATES[String(body.categoryId)];
    if (cargo) {
      const km = practiceDistanceKm(Number(body.pickupLat), Number(body.pickupLng), Number(body.destinationLat), Number(body.destinationLng));
      return jsonResponse({ fare: roundFare(km * cargo[0], cargo[1]), distanceKm: Math.round(km * 10) / 10 });
    }
    const category = practiceSpecialCategory(body.categoryId);
    if (!category) return practiceError("Choose one of the demo car types to continue.");
    const km = practiceDistanceKm(Number(body.pickupLat), Number(body.pickupLng), Number(body.destinationLat), Number(body.destinationLng));
    return jsonResponse({ fare: practiceSpecialFare(category, km, body.hireHours), distanceKm: Math.round(km * 10) / 10 });
  }
  if (role === "customer" && method === "GET" && path === "/v1/car/vip/bookings") {
    const booking = currentVip();
    return jsonResponse({ bookings: booking && state.hasOrder ? [{
      order_id: PRACTICE_ORDER_ID, stage: state.stage,
      trip_amount: booking.review?.tripAmount ?? state.total, hire_amount: booking.review?.hireAmount ?? 0,
      extras_amount: booking.review?.extras.reduce((sum, extra) => sum + extra.unitPrice * extra.quantity, 0) ?? 0,
    }] : [] });
  }
  if (role === "customer" && method === "POST" && path === "/v1/car/vip/quote") {
    const category = practiceSpecialCategory(body.categoryId);
    if (!practiceModuleOn("ride.luxury") || category?.service_group !== "luxury") return practiceError("Choose an offered Practice VIP class.");
    const points = [body.pickupLat, body.pickupLng, body.destinationLat, body.destinationLng];
    if (!points.every((point) => typeof point === "number" && Number.isFinite(point))) return practiceError("Choose both locations on the map.");
    const requirements = body.vipRequirements as VipRequirements | undefined;
    const maxSeats = Number(category.seats);
    if (requirements && (!Number.isInteger(requirements.passengers) || requirements.passengers < 1 || requirements.passengers > maxSeats
      || !Number.isInteger(requirements.luggage) || requirements.luggage < 0 || requirements.luggage > maxSeats
      || !Array.isArray(requirements.extras) || requirements.extras.some((extra) => !["child_seat", "flowers", "airport_meet", "water"].includes(extra.kind)
        || !Number.isInteger(extra.quantity) || extra.quantity < 1 || extra.quantity > (extra.kind === "water" ? maxSeats : 1)))) {
      return practiceError("The sample vehicle cannot cover these requirements.");
    }
    if (body.passenger && body.guestConsent !== true) return practiceError("Confirm the guest’s consent first.");
    const distanceKm = practiceDistanceKm(Number(body.pickupLat), Number(body.pickupLng), Number(body.destinationLat), Number(body.destinationLng));
    const hireHours = Number(body.hireHours ?? 0);
    if (!Number.isInteger(hireHours) || hireHours < 0 || hireHours > 24 || (hireHours > 0 && category.rate_per_hour <= 0)) return practiceError("Select an offered Practice hire duration.");
    const scheduled = typeof body.scheduledFor === "string" ? Date.parse(body.scheduledFor) : null;
    if (scheduled != null && (!Number.isFinite(scheduled) || !practiceModuleOn("ride.car.scheduled") || scheduled < Date.now() + 30 * 60_000 || scheduled > Date.now() + 72 * 3_600_000)) {
      return practiceError("Choose a valid Practice pickup time.");
    }
    if (scheduled == null && !practiceVipNearby(Number(body.pickupLat), Number(body.pickupLng))) return jsonResponse({ error: "no_nearby_car", message: "The sample VIP vehicle is outside this pickup's Practice range." }, 409);
    const tripAmount = practiceSpecialFare(category, distanceKm, 0);
    const hireAmount = practiceSpecialFare(category, distanceKm, hireHours) - tripAmount;
    const extras = (requirements?.extras ?? []).map((extra) => ({ ...extra, unitPrice: extra.kind === "flowers" ? 15_000 : extra.kind === "child_seat" ? 5_000 : 0 }));
    const quote: VipBookingQuote = {
      quoteId: crypto.randomUUID(), tripAmount, hireAmount, hireHours, extras, passengerCapacity: maxSeats,
      fare: tripAmount + hireAmount + extras.reduce((sum, extra) => sum + extra.unitPrice * extra.quantity, 0),
      scheduledFor: scheduled == null ? null : new Date(scheduled).toISOString(),
      estimatedEndAt: scheduled == null ? null : new Date(scheduled + (distanceKm / 25 + hireHours) * 3_600_000).toISOString(),
      distanceKm: Math.round(distanceKm * 10) / 10, distanceBasis: "straight_line", termsVersion: 1,
      expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
    };
    save({ vipReview: { quote, fingerprint: JSON.stringify(body) } });
    return jsonResponse(quote);
  }
  if (role === "customer" && method === "POST" && path === "/v1/car/bookings" && practiceSpecialCategory(body.categoryId)) {
    const category = practiceSpecialCategory(body.categoryId)!;
    const km = practiceDistanceKm(Number(body.pickupLat), Number(body.pickupLng), Number(body.destinationLat), Number(body.destinationLng));
    let fare = practiceSpecialFare(category, km, body.hireHours);
    if (category.service_group === "luxury") {
      const previous = currentVip();
      if (!practiceModuleOn("ride.luxury")) return jsonResponse({ error: "service_paused", message: "VIP is switched off in Practice." }, 403);
      const reviewedId = typeof body.vipQuoteId === "string" ? body.vipQuoteId : null;
      const requestId = reviewedId ?? (typeof body.vipRequestId === "string" ? body.vipRequestId : null);
      const fingerprint = JSON.stringify({ ...body, vipExpectedFare: undefined, vipQuoteId: undefined });
      if (requestId && previous?.requestId === requestId) {
        return previous.fingerprint === fingerprint ? jsonResponse({ order: orderFor(state) }, 200)
          : jsonResponse({ error: "idempotency_key_reused", message: "This VIP request already has a different booking." }, 409);
      }
      const coords = [body.pickupLat, body.pickupLng, body.destinationLat, body.destinationLng];
      if (!coords.every((coord) => typeof coord === "number" && Number.isFinite(coord))) return practiceError("Choose both locations on the map.");
      const hours = body.hireHours == null ? 0 : Number(body.hireHours);
      if (!Number.isInteger(hours) || hours < 0 || hours > 24 || (hours > 0 && category.rate_per_hour <= 0)) {
        return jsonResponse({ error: "hire_not_offered", message: "This option doesn’t offer the requested hire time." }, 400);
      }
      let review: VipBookingQuote | undefined;
      if (reviewedId) {
        const reviewed = state.vipReview;
        if (!reviewed || reviewed.quote.quoteId !== reviewedId || reviewed.fingerprint !== fingerprint || Date.parse(reviewed.quote.expiresAt) <= Date.now()) {
          return jsonResponse({ error: "vip_review_required", message: "Review a current quote for the Practice itinerary." }, 409);
        }
        review = reviewed.quote;
        fare = review.fare;
      }
      if (typeof body.vipExpectedFare === "number" && body.vipExpectedFare !== fare) {
        return jsonResponse({ error: "vip_fare_changed", fare, message: "The VIP fare changed. Review the updated price before continuing." }, 409);
      }
      const time = typeof body.scheduledFor === "string" ? Date.parse(body.scheduledFor) : null;
      const delta = time == null ? null : time - Date.now();
      if (delta != null && (!Number.isFinite(delta) || delta < 30 * 60_000 || delta > 72 * 3_600_000 || !practiceModuleOn("ride.car.scheduled"))) {
        return practiceError("Choose a valid Practice pickup time.");
      }
      if (time == null && !practiceVipNearby(Number(body.pickupLat), Number(body.pickupLng))) {
        return jsonResponse({ error: "no_nearby_car", message: "No VIP car of this type is free near your pickup." }, 409);
      }
      const scheduledFor = time == null ? null : new Date(time).toISOString();
      const matchNow = delta == null || delta <= PRACTICE_VIP_OPEN_LEAD_MS;
      const eventNote = typeof body.note === "string" ? body.note.trim().slice(0, 300) || null : null;
      save({ hasOrder: true, riderClaimed: matchNow, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, vendor: null, stage: matchNow ? "Match" : "Create", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: category.id, carVehicleSize: "normal", carServiceTier: "comfort", demoCarRiderId: category.rider, paymentRail: "escrow", total: fare, deliveryFee: fare, autoAdvanceAt: null, listTitle: category.name, items: [],
        vipBooking: { categoryId: category.id, scheduledFor, hireHours: hours, eventNote, requestId, fingerprint, walletPaid: 0,
          ...(review ? { review, requirements: body.vipRequirements as VipRequirements | undefined } : {}) },
        pickupArea: typeof body.pickupArea === "string" ? body.pickupArea : null,
        pickupAddress: typeof body.pickupAddress === "string" ? body.pickupAddress : null,
        pickupLat: Number(body.pickupLat), pickupLng: Number(body.pickupLng),
        destinationArea: String(body.destinationArea ?? "Entebbe City"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road"), destinationLat: Number(body.destinationLat), destinationLng: Number(body.destinationLng),
      });
      return jsonResponse({ order: orderFor(state) }, 201);
    }
    if (category.service_group === "ambulance") {
      if (!practiceModuleOn("ride.ambulance")) return jsonResponse({ error: "service_paused", message: "Practice ambulance transport is switched off." }, 403);
      if (body.scheduledFor) return jsonResponse({ error: "emergency_now_only", message: "Practice ambulance transport can only be requested for now." }, 400);
      if (![body.pickupLat, body.pickupLng, body.destinationLat, body.destinationLng].every((v) => typeof v === "number" && Number.isFinite(v))) {
        return practiceError("Choose both locations for the simulated route.");
      }
      const id = typeof body.ambulanceRequestId === "string" ? body.ambulanceRequestId : null;
      const { note: _patientNote, ...safeInput } = body;
      const fingerprint = JSON.stringify(safeInput);
      const previous = pendingAmbulance();
      if (id && previous?.id === id) return previous.fingerprint === fingerprint
        ? jsonResponse({ order: orderFor(state) }, 200)
        : jsonResponse({ error: "request_changed", message: "This Practice transport request was already saved." }, 409);
      save({
        hasOrder: true, riderClaimed: false, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null,
        stage: "Create", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: category.id, carVehicleSize: "normal", carServiceTier: "comfort",
        demoCarRiderId: category.rider, paymentRail: "escrow", total: fare, deliveryFee: fare, vendor: null, items: [], listTitle: "Practice ambulance request",
        ambulanceRequest: { categoryId: category.id, id, fingerprint, requestedAt: Date.now() },
        pickupArea: typeof body.pickupArea === "string" ? body.pickupArea : null, pickupAddress: typeof body.pickupAddress === "string" ? body.pickupAddress : null,
        pickupLat: Number(body.pickupLat), pickupLng: Number(body.pickupLng),
        destinationArea: String(body.destinationArea ?? "Entebbe"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road"),
        destinationLat: Number(body.destinationLat), destinationLng: Number(body.destinationLng), autoAdvanceAt: null,
      });
      return jsonResponse({ order: orderFor(state) }, 201);
    }
    save({ hasOrder: true, riderClaimed: true, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, stage: "Match", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: category.id, carVehicleSize: "normal", carServiceTier: "comfort", demoCarRiderId: category.rider, paymentRail: "escrow", total: fare, deliveryFee: fare, destinationArea: String(body.destinationArea ?? "Entebbe City"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road"), autoAdvanceAt: null });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  const cargoTruck = PRACTICE_CARGO_RIDERS.find((entry) => entry.category === body.categoryId);
  if (role === "customer" && method === "POST" && path === "/v1/car/bookings" && cargoTruck) {
    if (!practiceModuleOn("ride.move")) return jsonResponse({ error: "service_paused", message: "Move is switched off in Practice right now." }, 403);
    const prior = activeMove();
    const requestId = typeof body.cargoRequestId === "string" ? body.cargoRequestId : null;
    const fingerprint = JSON.stringify(body);
    if (requestId && requestId === prior?.requestId) {
      return fingerprint === prior.fingerprint ? jsonResponse({ order: orderFor(state) }, 200)
        : jsonResponse({ error: "idempotency_key_reused", message: "This Move request already has a different booking." }, 409);
    }
    const rate = PRACTICE_CARGO_RATES[cargoTruck.category]!;
    const coords = [body.pickupLat, body.pickupLng, body.destinationLat, body.destinationLng];
    if (!coords.every((coord) => typeof coord === "number" && Number.isFinite(coord))) return practiceError("Choose both locations on the map.");
    const km = practiceDistanceKm(Number(body.pickupLat), Number(body.pickupLng), Number(body.destinationLat), Number(body.destinationLng));
    const fare = roundFare(km * rate[0], rate[1]);
    if (typeof body.cargoExpectedFare === "number" && body.cargoExpectedFare !== fare) {
      return jsonResponse({ error: "cargo_fare_changed", fare, message: "The fare changed. Review the updated price before continuing." }, 409);
    }
    const time = typeof body.scheduledFor === "string" ? Date.parse(body.scheduledFor) : null;
    if (time != null && (!Number.isFinite(time) || time <= Date.now())) return practiceError("Choose a future pickup time.");
    const scheduledFor = time == null ? null : new Date(time).toISOString();
    const matchNow = time == null || time - PRACTICE_MOVE_DISPATCH_LEAD_MS <= Date.now();
    const load = String(body.cargoDescription ?? "").trim().slice(0, 300);
    save({ hasOrder: true, riderClaimed: matchNow, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, vendor: null, stage: matchNow ? "Match" : "Create", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: cargoTruck.category, carVehicleSize: "large", carServiceTier: "convenient", demoCarRiderId: cargoTruck.id, paymentRail: "escrow", total: fare, deliveryFee: fare,
      moveBooking: { categoryId: cargoTruck.category, scheduledFor, cargoDescription: load || null, requestId, fingerprint, walletPaid: 0 },
      items: [], listTitle: cargoTruck.label, pickupArea: typeof body.pickupArea === "string" ? body.pickupArea : null,
      pickupAddress: typeof body.pickupAddress === "string" ? body.pickupAddress : null, pickupLat: Number(body.pickupLat), pickupLng: Number(body.pickupLng),
      destinationArea: String(body.destinationArea ?? "Entebbe"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road, Entebbe"),
      destinationLat: Number(body.destinationLat), destinationLng: Number(body.destinationLng), autoAdvanceAt: null });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  if (role === "customer" && method === "POST" && path === "/v1/car/bookings") {
    if (body.cargoRequestId || String(body.categoryId ?? "").startsWith("peebee-cargo-")) {
      return jsonResponse({ error: "invalid_category", message: "Choose an available Move vehicle." }, 400);
    }
    if (body.vipRequestId || String(body.categoryId ?? "").startsWith("practice-luxury-")) return jsonResponse({ error: "invalid_category", message: "Choose an available VIP car." }, 400);
    const vehicleSize = body.vehicleSize === "large" ? "large" : "normal";
    const serviceTier = body.serviceTier === "comfort" ? "comfort" : "convenient";
    const lat1 = Number(body.pickupLat), lng1 = Number(body.pickupLng), lat2 = Number(body.destinationLat), lng2 = Number(body.destinationLng);
    const validCoords = [lat1, lng1, lat2, lng2].every(Number.isFinite);
    const distanceKm = validCoords ? 6371 * 2 * Math.asin(Math.sqrt(Math.sin(((lat2 - lat1) * Math.PI) / 360) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(((lng2 - lng1) * Math.PI) / 360) ** 2)) : 0;
    const baseFare = roundFare(distanceKm * 2_000, 8_000);
    const fare = roundFare(baseFare * (vehicleSize === "large" ? 1.5 : 1) * (serviceTier === "comfort" ? 1.3 : 1), 0);
    const schedule = practiceStandardCarSchedule(body.scheduledFor);
    if ("error" in schedule) return jsonResponse({ error: schedule.error, message: schedule.message }, schedule.status);
    if (schedule.scheduledFor && body.tierExpectedFare == null) {
      return jsonResponse({ error: "tier_fare_review_required", fare, message: "Review the scheduled practice fare before continuing." }, 409);
    }
    if (body.tierExpectedFare != null && body.tierExpectedFare !== fare) {
      return jsonResponse({ error: "tier_fare_changed", fare, message: "The practice car fare changed. Review it before continuing." }, 409);
    }
    const eligible = PRACTICE_CAR_RIDERS.filter((rider) => rider.size === vehicleSize && rider.tier === serviceTier);
    const demoRider = eligible[Math.floor(Math.random() * eligible.length)] ?? PRACTICE_CAR_RIDERS[0];
    save({ hasOrder: true, riderClaimed: true, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, stage: "Match", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: vehicleSize === "large" ? "practice-car-large" : PRACTICE_CAR_CATEGORY_ID, carVehicleSize: vehicleSize, carServiceTier: serviceTier, demoCarRiderId: demoRider.id, paymentRail: "escrow", total: fare, deliveryFee: fare, destinationArea: String(body.destinationArea ?? "Entebbe City"), destinationAddress: String(body.destinationAddress ?? "Kitoro Road"), autoAdvanceAt: null });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  const rideshareBooking = path.match(/^\/v1\/car\/carpool\/trips\/((?:practice-rideshare-|rsp-)[^/]+)\/seats$/);
  if (role === "customer" && method === "POST" && rideshareBooking) {
    const label = typeof body.nearLabel === "string" ? body.nearLabel.slice(0, 100).trim() : undefined;
    const routeOffer = practiceRideshareBookingOffer(rideshareBooking[1]!);
    const trip = routeOffer ? {
      id: routeOffer.trip.tripId,
      from: [routeOffer.trip.pickup, routeOffer.from[1], routeOffer.from[2]] as const,
      to: [routeOffer.trip.dropoff, routeOffer.to[1], routeOffer.to[2]] as const,
      departure: new Date(routeOffer.trip.departAt),
      price: routeOffer.trip.seatPrice,
      driver: { id: routeOffer.trip.driverId, size: routeOffer.trip.seatsTotal > 4 ? "large" : "normal" },
    } : practiceRideshareTrip(rideshareBooking[1]!, label);
    const seats = Number(body.seats);
    if (!trip || !Number.isInteger(seats) || seats < 1 || seats > Math.min(routeOffer?.trip.seatsTotal ?? 3, 3)) return practiceError("Choose an available demo trip and one to three seats.");
    if (state.rideshareHold?.status === "awaiting_payment") {
      if (state.rideshareHold.tripId === trip.id && state.rideshareHold.seats === seats) return jsonResponse({ order: orderFor(state), repeated: true });
      return practiceError("Resume or cancel your current practice seat hold before booking another.");
    }
    if (state.rideshareHold?.status === "paid" && state.rideshareHold.tripId === trip.id) return practiceError("You already paid for seats on this practice trip.");
    if (routeOffer && (body.pickupLabel !== trip.from[0] || body.dropoffLabel !== trip.to[0])) return practiceError("Review the listed Practice pickup and drop-off before booking.");
    if ((routeOffer || body.expectedSeatPrice != null) && body.expectedSeatPrice !== trip.price) return practiceError("The practice fare changed. Review it before booking.");
    const rideshareHold: CarpoolSeatHold = { orderId: PRACTICE_ORDER_ID, tripId: trip.id, originLabel: trip.from[0], destLabel: trip.to[0],
      departAt: trip.departure.toISOString(), seats, seatPrice: trip.price, amount: trip.price * seats,
      payBy: new Date(Math.min(Date.now() + 15 * 60_000, trip.departure.getTime())).toISOString(), status: "awaiting_payment" };
    save({ hasOrder: true, riderClaimed: true, fareOffer: null, fareQuote: null, counters: [], stops: [], acceptedRiderName: null, stage: "Match", orderType: "parcel", isRide: true, rideService: "car", carCategoryId: PRACTICE_CAR_CATEGORY_ID,
      carVehicleSize: trip.driver.size === "large" ? "large" : "normal", carServiceTier: "convenient", demoCarRiderId: trip.driver.id,
      paymentRail: "escrow", total: trip.price * seats, deliveryFee: trip.price * seats, pickupAddress: trip.from[0], pickupLat: trip.from[1], pickupLng: trip.from[2],
      destinationArea: trip.to[0], destinationAddress: trip.to[0], destinationLat: trip.to[1], destinationLng: trip.to[2], autoAdvanceAt: null,
      rideshareHold, ridesharePaidWithWallet: false });
    return jsonResponse({ order: orderFor(state) }, 201);
  }
  if (method === "GET" && path === `/v1/orders/${PRACTICE_ORDER_ID}`) return jsonResponse(orderDetail(state));
  if (role === "customer" && method === "GET" && path === `/v1/orders/${PRACTICE_ORDER_ID}/breakdown` && state.hasOrder && state.vendor?.kind === "store") {
    const items = state.items.map((item) => ({
      orderId: PRACTICE_ORDER_ID, storeName: item.storeName ?? state.vendor!.name, name: item.name,
      quantity: item.quantity, price: item.unitPrice * item.quantity, note: item.note,
    }));
    const itemsSubtotal = items.reduce((sum, item) => sum + item.price, 0);
    return jsonResponse({ items, itemsSubtotal, delivery: { total: state.deliveryFee, mode: "rider", pickups: [...new Set(items.map((item) => item.storeName))], marketplace: true }, total: itemsSubtotal + state.deliveryFee });
  }
  // Practice has no card rail: cards stay on the hosted-page path, which practice never opens.
  if (method === "GET" && path === "/v1/payments/options") return jsonResponse({ card: { available: false, direct: false }, mobileMoney: { direct: true } });
  if (method === "GET" && path === `/v1/orders/${PRACTICE_ORDER_ID}/checkout`) return jsonResponse({ baseAmount: state.total, mobileMoney: state.total, wallet: state.total, cash: state.total });
  if (method === "GET" && path === `/v1/car/vip/recovery/${PRACTICE_ORDER_ID}`) return jsonResponse({ available: false });
  if (method === "GET" && path === `/v1/car/bookings/${PRACTICE_ORDER_ID}/info`) {
    // A Name-your-fare ride is a boda, not a car booking (the live API answers 404 too).
    if (!isPracticeCar(state)) return jsonResponse({ error: "not_found" }, 404);
    const car = practiceCar(state.demoCarRiderId);
    if (pendingAmbulance() && !state.riderClaimed) return jsonResponse({ car: true, scheduledFor: null, serviceGroup: "ambulance", vehicleKind: "passenger", categoryName: practiceSpecialCategory(state.carCategoryId)?.name });
    const vipInfo = currentVip();
    const endsAt = vipInfo?.startedAt ? new Date(Date.parse(vipInfo.startedAt) + vipInfo.hireHours * 3_600_000).toISOString() : null;
    const completed = endsAt != null && Date.parse(endsAt) <= Date.now();
    if (vipInfo) return jsonResponse({
      car: true, scheduledFor: vipInfo.scheduledFor, serviceGroup: "luxury", vehicleKind: "passenger", categoryName: practiceSpecialCategory(vipInfo.categoryId)?.name,
      hireHours: vipInfo.hireHours, eventNote: vipInfo.eventNote,
      ...(vipInfo.review ? {
        vip: { reserved: state.riderClaimed, plannedEndAt: vipInfo.review.estimatedEndAt,
          requirements: vipInfo.requirements ?? { passengers: 1, luggage: 0, wheelchairAccessible: false, extras: [] },
          extras: vipInfo.review.extras, photoIds: [], vehicleId: null, tripAmount: vipInfo.review.tripAmount, hireAmount: vipInfo.review.hireAmount },
        hire: vipInfo.hireHours ? { hours: vipInfo.hireHours, startedAt: vipInfo.startedAt ?? null, endsAt,
          remainingSeconds: endsAt ? Math.max(0, Math.ceil((Date.parse(endsAt) - Date.now()) / 1000)) : vipInfo.hireHours * 3600,
          driverConfirmedAt: completed ? endsAt : null } : null,
      } : {}),
      ...(state.riderClaimed ? { vehicleName: `${car.make} ${car.model}`, plate: car.plate, ownerName: car.owner, driverName: car.driver } : {}),
    });
    const moveInfo = activeMove();
    const isCargo = PRACTICE_CARGO_RIDERS.some((rider) => rider.id === state.demoCarRiderId || rider.category === state.carCategoryId);
    return jsonResponse({ car: true, scheduledFor: moveInfo?.scheduledFor ?? state.rideshareHold?.departAt ?? null, serviceGroup: practiceSpecialCategory(state.carCategoryId)?.service_group ?? "standard", vehicleKind: isCargo ? "cargo" : "passenger",
      categoryName: car.name, ...(isCargo ? { cargoDescription: moveInfo?.cargoDescription ?? null } : {}),
      ...(!isCargo || state.riderClaimed ? { vehicleName: `${car.make} ${car.model}`, plate: car.plate, ownerName: car.owner, driverName: car.driver } : {}) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/match`) {
    if ((pendingAmbulance() || activeMove()?.scheduledFor || currentVip()?.scheduledFor) && !state.riderClaimed) return jsonResponse({ order: orderFor(state) });
    save({ riderClaimed: true, stage: "Match" });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/claim`) {
    save({ riderClaimed: true, stage: "Shop" });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/fund`) {
    if (state.rideshareHold?.status === "cancelled") return practiceError("This practice seat hold has ended.");
    // Scheduled VIP and Move bookings are paid up front in the step-by-step flows; matching still waits for pickup.
    const move = activeMove();
    const vip = currentVip();
    if (pendingAmbulance() && state.hasOrder && !state.riderClaimed) return jsonResponse({ error: "crew_not_accepted", message: "Wait for a simulated crew to accept before trying payment." }, 409);
    const scheduledBooking = move?.scheduledFor ? move : vip?.scheduledFor ? vip : null;
    // Already paid up front: never charge twice, whether or not the driver has been matched yet.
    if (scheduledBooking?.prepaid && state.hasOrder) return jsonResponse({ order: orderFor(state), funded: true, rail: state.paymentRail });
    if (scheduledBooking && state.hasOrder && !state.riderClaimed) {
      // Pay up front but stay in Create, so the driver is still matched nearer pickup.
      if (role === "customer" && body.paymentMethod === "wallet") {
        const label = move?.scheduledFor ? "Peebee move" : "Peebee ride";
        if (!practiceWalletSpend(state.total, label)) return jsonResponse({ error: "insufficient_funds", message: "Your practice wallet has UGX " + practiceWalletBalance().toLocaleString("en-UG") + ". This order needs UGX " + state.total.toLocaleString("en-UG") + "." }, 409);
      }
      const paidUpFront = { ...scheduledBooking, prepaid: true, walletPaid: role === "customer" && body.paymentMethod === "wallet" ? state.total : scheduledBooking.walletPaid };
      save({ ...(move?.scheduledFor ? { moveBooking: paidUpFront } : { vipBooking: paidUpFront }), paymentRail: body.paymentMethod === "cash" ? "float" : "escrow" } as Partial<PracticeState>);
      return jsonResponse({ order: orderFor(state), funded: true, rail: state.paymentRail, payment: { id: "practice-collection", status: "successful", network: "mtn" } });
    }
    if (state.autoAdvanceAt != null || !["Create", "Match", "Fund"].includes(state.stage)) return jsonResponse({ order: orderFor(state), funded: true, rail: state.paymentRail });
    if (role === "customer" && body.paymentMethod === "wallet") {
      // Anything paid from the wallet really spends the practice wallet: shop and food orders, rides, cars and trucks.
      const label = state.vendor ? `${state.vendor.name} order` : state.isRide ? (state.carCategoryId?.startsWith("peebee-cargo-") ? "Peebee move" : "Peebee ride") : "Peebee order";
      if (!practiceWalletSpend(state.total, label)) return jsonResponse({ error: "insufficient_funds", message: `Your practice wallet has UGX ${practiceWalletBalance().toLocaleString("en-UG")}. This order needs UGX ${state.total.toLocaleString("en-UG")}.` }, 409);
    }
    if (vip && role === "customer" && body.paymentMethod === "wallet") save({ vipBooking: { ...vip, walletPaid: state.total } });
    if (move && role === "customer" && body.paymentMethod === "wallet") save({ moveBooking: { ...move, walletPaid: state.total } });
    save({ stage: state.rideshareHold ? "Fund" : state.isRide ? "Deliver" : "Shop", paymentRail: body.paymentMethod === "cash" ? "float" : "escrow", autoAdvanceAt: state.rideshareHold ? Date.parse(state.rideshareHold.departAt) : Date.now(),
      rideshareHold: state.rideshareHold ? { ...state.rideshareHold, status: "paid" } : null, ridesharePaidWithWallet: !!state.rideshareHold && body.paymentMethod === "wallet" });
    return jsonResponse({ order: orderFor(state), funded: true, rail: state.paymentRail, payment: { id: "practice-collection", status: "successful", network: "mtn" } });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/deliver`) {
    if (state.isRide) { save({ stage: "Deliver" }); return jsonResponse({ order: orderFor(state) }); }
    if(state.listPurchases?.some(p=>p.purchase_status!=='cancelled')) {
      const bought=new Set(state.listPurchases.filter(p=>p.purchase_status==='pending_delivery'||p.purchase_status==='released').flatMap(p=>p.items?.map(item=>item.list_item_id)??[]));
      if(itemsFor(state).some(item=>!bought.has(item.id)))return practiceError("Record the remaining practice item purchases before delivery.");
    }
    if (state.listPurchases?.some(p=>p.status==='awaiting_confirmation')) return practiceError("A practice merchant still needs to confirm a purchase.");
    if (state.orderType === "shopping" && state.merchantPaymentStatus !== "available") return practiceError("Confirm the practice merchant purchase first, just as you must in a live shopping job.");
    save({ stage: "Deliver" });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/arrived`) {
    save({ stage: role === "rider" ? "Handover" : "Arrived" });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/handover`) {
    if (state.stage === "Settle") return jsonResponse({ order: orderFor(state) });
    if (!state.isRide && !["Arrived", "Handover"].includes(state.stage)) return practiceError("Wait until your practice rider arrives before confirming receipt.");
    if (String(body.pin ?? "") !== "2468") return practiceError("The handover PIN does not match. Use the PIN shown on your order.");
    const vip = currentVip();
    if (vip?.review && vip.hireHours > 0) {
      if (!vip.startedAt) {
        if (state.stage !== "PickedUp") return practiceError("Wait until the simulated transfer reaches its destination.");
        save({ vipBooking: { ...vip, startedAt: nowIso() }, autoAdvanceAt: null });
        return jsonResponse({ order: orderFor(state) });
      }
      if (Date.now() < Date.parse(vip.startedAt) + vip.hireHours * 3_600_000 || body.confirmChauffeurService !== true) {
        return practiceError("Confirm completion after the simulated retained service period.");
      }
    }
    const listPurchases=(state.listPurchases??[]).map(p=>p.purchase_status==='pending_delivery'?{...p,status:'available' as const,purchase_status:'released' as const,delivery_pending:false}:p);
    const received=(state.listPurchases??[]).filter(p=>p.purchase_status==='pending_delivery').reduce((sum,p)=>sum+p.amount,0);
    save({ stage: "Settle",listPurchases,merchantBalance:state.merchantBalance+received });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/settle`) {
    const vip = currentVip();
    if (vip?.review && vip.hireHours > 0 && state.stage !== "Settle") return practiceError("The Practice customer must confirm retained service first.");
    const listPurchases=(state.listPurchases??[]).map(p=>p.purchase_status==='pending_delivery'?{...p,status:'available' as const,purchase_status:'released' as const,delivery_pending:false}:p);
    const received=(state.listPurchases??[]).filter(p=>p.purchase_status==='pending_delivery').reduce((sum,p)=>sum+p.amount,0);
    save({ stage: "Settle",listPurchases,merchantBalance:state.merchantBalance+received });
    return jsonResponse({ order: orderFor(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/rate`) {
    const rating = Number(body.rating);
    if (state.stage !== "Settle") return practiceError("Complete the delivery before rating your rider.");
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) return practiceError("Choose one to five stars.");
    save({ rating: { rating, comment: typeof body.comment === "string" ? body.comment : null, recommended: body.recommended === true } });
    return jsonResponse({ ok: true, ...state.rating });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/location`) return jsonResponse({ ok: true });

  if (method === "GET" && path === "/v1/riders/me") return jsonResponse({ rider: sampleRider(true) });
  if (method === "POST" && path === "/v1/riders/status") return jsonResponse({ rider: sampleRider(body.online !== false) });
  if (method === "GET" && path === "/v1/riders/me/orders") {
    const rideJob = role === "rider" && state.rideJob?.claimed && state.rideJob.stage !== "Settle" ? [practiceRideJobOrder(state.rideJob)] : [];
    return jsonResponse({ orders: [...(state.riderClaimed ? [orderFor(state)] : []), ...rideJob] });
  }
  if (method === "GET" && path === "/v1/riders/jobs/available") {
    const order = orderFor(state);
    const job = state.rideJob;
    const rideOffer = role === "rider" && job && !job.claimed
      ? [{
          ...practiceRideJobOrder(job), customer_name: "Grace", restaurant_name: null, distanceKm: 0.9, outOfServiceRange: false, applied: false, bidding: null,
          fareOffer: {
            amount: 6_000, quote: 7_500, min: 5_000, max: 11_000, expiresAt: new Date(Date.now() + 8 * 60_000).toISOString(), expired: false,
            myCounter: job.counter ? { id: "practice-rider-counter", amount: job.counter.amount, expiresAt: new Date(job.counter.expiresAt).toISOString() } : null,
          },
        }]
      : [];
    return jsonResponse({ jobs: [...rideOffer, ...(state.riderClaimed ? [] : [{ ...order, customer_name: "Amina", restaurant_name: null, distanceKm: 1.8, outOfServiceRange: false, applied: false }])] });
  }
  if (method === "GET" && path === `/v1/riders/jobs/${PRACTICE_ORDER_ID}/preview`) return jsonResponse({ items: itemsFor(state) });
  if (method === "GET" && path === "/v1/riders/me/subscription") return jsonResponse({ subscription: { required: false, mode: "recurring", amount: 0, cadence: "weekly", status: "active", current: true, paidThrough: null } });
  if (method === "GET" && path === "/v1/riders/me/wallet") return jsonResponse({ balance: state.stage === "Settle" ? 45_000 : 40_000, withdrawals: [], depositRequired: false, requiredDeposit: 0, depositShortfall: 0 });

  if (method === "GET" && path === "/v1/wallet") return jsonResponse(role === "customer" ? practiceWalletView() : { balance: 12_000, cap: 2_000_000, verified: true, ledger: [] });
  if (method === "GET" && path === "/v1/wallet/shares") return jsonResponse({ granted: [], received: [] });
  if (method === "GET" && path === "/v1/wallets") return jsonResponse(role === "customer" ? practiceAccountsPayload(practiceWalletBalance()) : { wallets: [{ id: "primary", name: "Primary", balance: 12_000, isPrimary: true, frozen: false }], suggestedNames: ["Home", "Office", "Travel"], maxWallets: 5, features: { freeze: true, requests: true, sendFromShared: false, nicknames: true, contactsMax: 50, requestContactsOnly: false, requestAllowCancel: true, requestNotify: true } });
  if (role === "customer" && method === "GET" && path === "/v1/wallet/lookup") { const found = practiceLookup(query.get("q") ?? ""); return jsonResponse(found.body, found.status as 200); }
  if (role === "customer" && (path.startsWith("/v1/wallet/") || path === "/v1/wallets" || path.startsWith("/v1/wallets/"))) {
    const extra = practiceWalletExtra(method, path, body);
    if (extra) return jsonResponse(extra.body, extra.status as 200);
  }
  if (method === "GET" && /^\/v1\/wallets\/[^/]+\/ledger$/.test(path)) return jsonResponse({ ledger: [] });
  if (method === "GET" && /^\/v1\/wallets\/[^/]+\/report$/.test(path)) return jsonResponse({ period: "month", totalIn: 12_000, totalOut: 0, net: 12_000, byType: [] });
  if (method === "GET" && path.startsWith("/v1/mobile-numbers")) return jsonResponse({ numbers: [{ id: "practice-number", owner_id: "practice-user", purpose: path.includes("withdrawal") ? "withdrawal" : "payment", phone: "0700000000", label: "Practice number", is_primary: 1, created_at: nowIso(-86_400_000), updated_at: nowIso() }] });
  if (method === "GET" && path === "/v1/locations") return jsonResponse({ locations: [
    { id: "practice-location", user_id: "practice-user", label: "Practice home", area: "Entebbe City", address: "Kitoro Road", lat: 0.0612, lng: 32.4637, created_at: nowIso(-86_400_000) },
    { id: "practice-work", user_id: "practice-user", label: "Work", area: "Nakasero", address: "Nakasero Road, Kampala", lat: 0.3242, lng: 32.5806, created_at: nowIso(-172_800_000) },
  ] });
  // Recent ride destinations and saved passengers for the Ride home — browser-local only.
  if (role === "customer" && method === "GET" && path === "/v1/orders/recent-places") return jsonResponse({ places: PRACTICE_RECENT_PLACES.map((p, i) => ({ ...p, last_at: nowIso(-(i + 1) * 86_400_000) })) });
  if (role === "customer" && path === "/v1/passengers") {
    const list = (): Array<Record<string, unknown>> => (canUseStorage() ? JSON.parse(window.localStorage.getItem(PRACTICE_PASSENGERS_KEY) ?? "null") : null) ?? [{ id: "practice-passenger", user_id: "practice-user", name: "Mum", phone: "0772000111", created_at: nowIso(-86_400_000) }];
    if (method === "GET") return jsonResponse({ enabled: true, passengers: list() });
    if (method === "POST") {
      const passenger = { id: `practice-passenger-${Date.now()}`, user_id: "practice-user", name: String(body.name ?? "Passenger"), phone: String(body.phone ?? ""), created_at: nowIso() };
      if (canUseStorage()) window.localStorage.setItem(PRACTICE_PASSENGERS_KEY, JSON.stringify([passenger, ...list()]));
      return jsonResponse({ passenger }, 201);
    }
  }
  const practicePassenger = path.match(/^\/v1\/passengers\/([^/]+)$/);
  if (role === "customer" && method === "DELETE" && practicePassenger) {
    if (canUseStorage()) {
      const rows = JSON.parse(window.localStorage.getItem(PRACTICE_PASSENGERS_KEY) ?? "[]") as Array<{ id: string }>;
      window.localStorage.setItem(PRACTICE_PASSENGERS_KEY, JSON.stringify(rows.filter((r) => r.id !== practicePassenger[1])));
    }
    return jsonResponse({ ok: true });
  }

  if (method === "GET" && path.startsWith("/v1/rider/merchant-outlets/")) {
    if(decodeURIComponent(path.split('/').pop()??'').toUpperCase()!=='PEEBEE-DEMO') return practiceError("Use the practice merchant code PEEBEE-DEMO.");
    return jsonResponse({outlets:[{id:PRACTICE_OUTLET_ID,code:"PEEBEE-DEMO",name:"Practice outlet",display_name:"Peebee Practice Mart",address:"Entebbe City"}]});
  }
  if (method === "GET" && path===`/v1/rider/orders/${PRACTICE_ORDER_ID}/merchant-purchases`) {
    const purchases=state.listPurchases??[],funded=state.total-state.deliveryFee;
    const allocated=purchases.filter(p=>p.purchase_status==='pending_delivery'||p.purchase_status==='released').reduce((sum,p)=>sum+p.amount,0);
    const reserved=purchases.filter(p=>p.status==='awaiting_confirmation').reduce((sum,p)=>sum+p.amount,0);
    return jsonResponse({purchases,budget:{funded,allocated,reserved,remaining:Math.max(0,funded-allocated-reserved)}});
  }
  const practicePurchase=(state.listPurchases??[]).find(p=>path===`/v1/merchant-payments/${p.id}`||path===`/v1/merchant-payments/${p.purchase_code}`||path===`/v1/merchant-payments/${p.id}/merchant-confirm`||path===`/v1/merchant-payments/${p.id}/rider-cancel`);
  if(practicePurchase){
    if(method==='GET')return jsonResponse({payment:practicePurchase});
    if(method==='POST'&&path.endsWith('/merchant-confirm')){
      if(practicePurchase.status!=='awaiting_confirmation'||Number(body.amount)!==practicePurchase.amount)return practiceError("Check the practice purchase amount and status.");
      const updated:MerchantPayment={...practicePurchase,status:'held',purchase_status:'pending_delivery',delivery_pending:true,merchant_confirmed_at:nowIso(),risk_state:'passed'};
      save({listPurchases:state.listPurchases!.map(p=>p.id===updated.id?updated:p),merchantPaymentStatus:'available'});return jsonResponse({payment:updated});
    }
    if(method==='POST'&&path.endsWith('/rider-cancel')){
      if(practicePurchase.status!=='awaiting_confirmation')return practiceError("This purchase is already confirmed.");
      save({listPurchases:state.listPurchases!.map(p=>p.id===practicePurchase.id?{...p,status:'declined',purchase_status:'cancelled'}:p)});return jsonResponse({ok:true});
    }
  }
  if(method==='POST'&&path==='/v1/merchant-payments'&&Array.isArray(body.items)){
    const selections=body.items as Array<{itemId:string;amount:number}>,purchases=state.listPurchases??[];
    const used=new Set(purchases.filter(p=>p.purchase_status!=='cancelled').flatMap(p=>p.items?.map(item=>item.list_item_id)??[]));
    const lines=selections.map(selection=>{const item=itemsFor(state).find(item=>item.id===selection.itemId);return item?{list_item_id:item.id,name:item.name,quantity:item.quantity,amount:Number(selection.amount)}:null;});
    if(!lines.length||lines.some(item=>!item||used.has(item.list_item_id)||!Number.isSafeInteger(item.amount)||item.amount<=0)||new Set(selections.map(item=>item.itemId)).size!==lines.length)return practiceError("Choose unpaid list items and whole-UGX amounts.");
    const amount=lines.reduce((sum,item)=>sum+item!.amount,0),spent=purchases.filter(p=>p.purchase_status!=='cancelled').reduce((sum,p)=>sum+p.amount,0);
    if(amount!==Number(body.amount)||amount+spent>state.total-state.deliveryFee)return practiceError("The purchase exceeds the practice list budget.");
    const payment:MerchantPayment={id:`practice-purchase-${crypto.randomUUID()}`,order_id:PRACTICE_ORDER_ID,merchant_id:PRACTICE_MERCHANT_ID,outlet_id:PRACTICE_OUTLET_ID,outlet_name:'Peebee Practice Mart',amount,status:'awaiting_confirmation',purchase_status:'awaiting_merchant',purchase_code:`LP-${crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase()}`,items:lines.filter((item):item is NonNullable<typeof item>=>!!item),confirmation_mode:'dual_confirm',rider_id:'practice-rider',rider_confirmed_at:nowIso(),merchant_confirmed_at:null,risk_state:'passed',environment:'sandbox',created_at:nowIso()};
    save({listPurchases:[...purchases,payment]});return jsonResponse({payment});
  }
  if (method === "POST" && path === "/v1/merchant-payments") {
    save({ merchantPaymentStatus: "awaiting_confirmation" });
    return jsonResponse({ payment: paymentFor(state) });
  }
  if (method === "GET" && path === `/v1/merchant-payments/${PRACTICE_PAYMENT_ID}`) {
    if (role === "rider" && state.merchantPaymentStatus === "awaiting_confirmation") save({ merchantPaymentStatus: "available" });
    return jsonResponse({ payment: paymentFor(state) });
  }
  if (method === "POST" && path === `/v1/merchant-payments/${PRACTICE_PAYMENT_ID}/merchant-confirm`) {
    save({ merchantPaymentStatus: "available", merchantBalance: 28_000 });
    return jsonResponse({ payment: paymentFor(state) });
  }

  if (method === "GET" && path === "/v1/merchants/me") return jsonResponse({ merchants: [sampleMerchant()] });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/balance$/.test(path)) return jsonResponse({ balance: { held: 0, available: state.merchantBalance, settling: 0, updated_at: nowIso() }, currency: "UGX", environment: "sandbox" });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/payments$/.test(path)) return jsonResponse({ payments: [merchantSummary(state)] });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/transactions$/.test(path)) return jsonResponse({ transactions: state.merchantBalance > 0 ? [{ id: "practice-transaction", kind: "merchant_purchase", reference_type: "merchant_payment", reference_id: PRACTICE_PAYMENT_ID, description: "Practice goods handover", created_at: nowIso(), amount: 28_000, purpose: "payable_available", currency: "UGX", environment: "sandbox" }] : [] });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/disputes$/.test(path)) return jsonResponse({ disputes: [] });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/outlets$/.test(path)) return jsonResponse({ outlets: [{ id: PRACTICE_OUTLET_ID, merchant_id: PRACTICE_MERCHANT_ID, category_id: "cat-retail", category_name: "Retail Shop", category_slug: "retail-shop", name: "Peebee Practice Outlet", code: "PEEBEE-DEMO", phone: "0700000000", address: "Kampala Road", lat: 0.3136, lng: 32.5811, status: "active", created_at: nowIso(-86_400_000), updated_at: nowIso() }] });
  if (method === "GET" && path === "/v1/merchant-categories") return jsonResponse({ categories: [{ id: "cat-retail", slug: "retail-shop", name: "Retail Shop" }] });
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/settlement-accounts$/.test(path)) return jsonResponse({ settlementAccounts: [{ id: "practice-settlement-account", type: "momo", provider: "mtn", account_name: "Peebee Practice Mart", network_or_bank: "MTN", status: "verified", is_primary: 1, verified_at: nowIso(-86_400_000), cooling_until: null, masked_account_ref: "070***0000" }] });
  if (method === "POST" && /^\/v1\/merchants\/[^/]+\/settlement-quotes$/.test(path)) {
    const amount = Number(body.amount ?? 0);
    return jsonResponse({ quote: { id: "practice-quote", amount, fee: 500, totalDebit: amount + 500, currency: "UGX", expiresInSeconds: 120 } });
  }
  if (method === "GET" && /^\/v1\/merchants\/[^/]+\/settlements$/.test(path)) return jsonResponse({ settlements: state.settlementStatus === "successful" ? [{ id: "practice-settlement", amount: state.settlementAmount, fee: 500, total_debit: state.settlementAmount + 500, mode: "instant", status: "successful", provider: "practice", provider_ref: "practice-only", failure_code: null }] : [] });
  if (method === "POST" && /^\/v1\/merchants\/[^/]+\/settlements$/.test(path)) {
    const amount = Math.max(0, state.merchantBalance - 500);
    save({ settlementStatus: "successful", settlementAmount: amount, merchantBalance: 0 });
    return jsonResponse({ settlement: { id: "practice-settlement", amount, fee: 500, total_debit: amount + 500, mode: "instant", status: "successful", provider: "practice", provider_ref: "practice-only", failure_code: null } });
  }
  if (method === "POST" && /\/v1\/merchants\/[^/]+\/settlements\/[^/]+\/refresh$/.test(path)) return jsonResponse({ settlement: { id: "practice-settlement", amount: state.settlementAmount, fee: 500, total_debit: state.settlementAmount + 500, mode: "instant", status: "successful", provider: "practice", provider_ref: "practice-only", failure_code: null } });

  if (method === "GET" && path === "/v1/restaurants/me") return jsonResponse({ restaurant: sampleRestaurant(state) });
  if (method === "PATCH" && path === "/v1/restaurants/me") {
    if (typeof body.isOpen === "boolean") save({ restaurantOpen: body.isOpen });
    return jsonResponse({ restaurant: sampleRestaurant(state) });
  }
  if (method === "GET" && path === "/v1/restaurants/me/menu") return jsonResponse(sampleMenu());
  if (role === "restaurant" && method === "GET" && path === "/v1/restaurants/me/orders") {
    const completed = state.settlementStatus === "successful";
    const history = query.get("view") === "history";
    const order = { id: PRACTICE_ORDER_ID, stage: completed ? "Settle" : state.merchantPaymentStatus === "available" ? "Deliver" : "Shop", customerId: "practice-customer", customerName: "Amina", riderName: "Daniel", createdAt: new Date(state.startedAt).toISOString(), updatedAt: nowIso(), items: state.items.map(item => ({ name: item.name, quantity: item.quantity, unitPrice: item.unitPrice })), itemsTotal: state.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0) };
    return jsonResponse({ orders: history === completed && !query.has("cursor") ? [order] : [], counts: { active: completed ? 0 : 1, history: completed ? 1 : 0 }, nextCursor: null });
  }

  // Pharmacy prescriptions: kept in this browser only, never sent anywhere.
  if (role === "customer" && path.startsWith("/v1/pharmacy/")) {
    const rxKey = "peebee_practice_prescriptions_v1";
    const readRx = (): Array<Record<string, unknown>> => (canUseStorage() ? JSON.parse(window.localStorage.getItem(rxKey) ?? "[]") : []);
    const writeRx = (rows: Array<Record<string, unknown>>) => { if (canUseStorage()) window.localStorage.setItem(rxKey, JSON.stringify(rows)); };
    const pharmacies = DEMO_MARKETPLACE_STORES.filter((s) => s.category === "pharmacy").map((s) => ({ id: s.id, name: s.name, address: s.address ?? null, phone: s.phone ?? null }));
    if (method === "GET" && path === "/v1/pharmacy/pharmacies") return jsonResponse({ pharmacies });
    if (method === "POST" && path === "/v1/pharmacy/uploads") return jsonResponse({ key: `rx/practice-user/practice-${Date.now()}.jpg` }, 201);
    if (method === "GET" && path === "/v1/pharmacy/prescriptions") return jsonResponse({ prescriptions: readRx() });
    if (method === "POST" && path === "/v1/pharmacy/prescriptions") {
      const pharmacy = pharmacies.find((p) => p.id === body.pharmacyId) ?? pharmacies[0];
      const prescription = {
        id: `rx_practice_${Date.now()}`, customerName: "You", customerPhone: null, pharmacyId: pharmacy?.id ?? "", pharmacyName: pharmacy?.name ?? "Practice pharmacy",
        hasImage: true, imagePath: null, patientNotes: String(body.patientNotes ?? ""), patientAge: typeof body.patientAge === "number" ? body.patientAge : null,
        patientGender: typeof body.patientGender === "string" ? body.patientGender : null, status: "pending_review", pharmacistNotes: "", dosageInstructions: "",
        quotedItems: [], quotedTotalUgx: 0, deliveryAddress: String(body.deliveryAddress ?? ""), deliveryFeeUgx: 5_000, createdAt: nowIso(), updatedAt: nowIso(),
      };
      writeRx([prescription, ...readRx()]);
      return jsonResponse({ ok: true, prescription }, 201);
    }
    const rxCancel = path.match(/^\/v1\/pharmacy\/prescriptions\/([^/]+)\/cancel$/);
    if (method === "POST" && rxCancel) {
      writeRx(readRx().map((rx) => (rx.id === rxCancel[1] ? { ...rx, status: "cancelled", updatedAt: nowIso() } : rx)));
      return jsonResponse({ ok: true });
    }
  }

  if (role === "gas" && path.startsWith("/v1/gas/relay/")) return practiceRelayParcel(path, method, body, state, save);
  if (path.startsWith("/v1/education/")) return practiceEducationRequest(path, method, body, query);

  if (path === `/v1/orders/${PRACTICE_ORDER_ID}/chat`) {
    if (method === "POST") {
      const text = typeof body.body === "string" ? body.body.trim() : "";
      if (!text) return practiceError("Write a message to your practice rider.");
      const id = `practice-message-${crypto.randomUUID()}`;
      const reply = state.stage === "Arrived" ? "I’m here at your delivery point. Take your time checking the delivery; share the PIN when you’re ready." : state.stage === "Settle" ? "Thank you for confirming your delivery!" : "Thanks for the directions. I’ll follow your delivery instructions and call when I arrive.";
      save({ chatMessages: [...(state.chatMessages ?? []), practiceChatMessage("customer", text, id), practiceChatMessage("rider", reply, `${id}-reply`)] });
      return jsonResponse({ id }, 201);
    }
    if (method === "GET") return jsonResponse({ messages: deliveryChat(state), ...orderDetail(state) });
  }
  if (method === "POST" && path === `/v1/orders/${PRACTICE_ORDER_ID}/chat/read`) return jsonResponse({ ok: true });
  if (method === "GET" && path === "/v1/chat/threads/practice-rider") return jsonResponse({ orderId: PRACTICE_ORDER_ID, counterpartName: orderFor(state).rider_name ?? "Daniel", counterpartHasPhoto: false, messages: deliveryChat(state) });
  if (method === "GET" && path === "/v1/chat/threads") {
    const last = deliveryChat(state).at(-1);
    return jsonResponse({ threads: last ? [{ counterpartId: "practice-rider", counterpartName: orderFor(state).rider_name ?? "Daniel", counterpartHasPhoto: false, lastMessagePreview: last.body, lastMessageAt: last.created_at, unread: false }] : [] });
  }
  if (method === "GET" && path === "/v1/restaurants/me/chat") return jsonResponse({ threads: [] });
  if (method === "GET" && path.startsWith("/v1/calls/incoming")) return jsonResponse({ call: null });
  // Calling a practice driver or rider: they answer at once, on a call with no audio, and the call ends when you hang up.
  const practiceCall = (status: "accepted" | "ended", id: string, extra: { calleeId?: string; orderId?: string | null } = {}) => ({
    call: { id, caller_id: "practice-customer", callee_id: extra.calleeId ?? "practice-rider", order_id: extra.orderId ?? PRACTICE_ORDER_ID, restaurant_id: null, provider: "mock" as const, status,
      caller_session_id: null, callee_session_id: null, offer_sdp: null, answer_sdp: null, created_at: nowIso(-2_000), answered_at: nowIso(-1_000), ended_at: status === "ended" ? nowIso() : null, duration_seconds: status === "ended" ? 1 : null },
  });
  if (method === "POST" && path === "/v1/calls") {
    return jsonResponse(practiceCall("accepted", `practice-call-${Date.now()}`, { calleeId: typeof body.calleeId === "string" ? body.calleeId : undefined, orderId: typeof body.orderId === "string" ? body.orderId : null }), 201);
  }
  const callId = path.match(/^\/v1\/calls\/(practice-call-\d+)(\/end)?$/);
  if (callId && method === "GET" && !callId[2]) return jsonResponse(practiceCall("accepted", callId[1]));
  if (callId && method === "POST" && callId[2]) return jsonResponse(practiceCall("ended", callId[1]));

  return practiceError();
}

// Relay parcels at the station: the attendant receives a sample parcel with the
// matatu's code and hands it over with the customer's. The codes are shown on
// the sample parcel so the journey can be completed without anyone else.
const PRACTICE_PARCEL_ID = "ord_practice_relay_parcel";
const PRACTICE_MATATU_CODE = "246810";
const PRACTICE_COLLECT_CODE = "135790";

function practiceRelayParcel(path: string, method: string, body: Record<string, unknown>, state: PracticeState, save: (patch: Partial<PracticeState>) => void): Response {
  const parcel = state.relayParcel ?? { status: "incoming" as const, heldAt: null, releasedAt: null };
  const code = String(body.code ?? "");
  if (method === "POST" && path === "/v1/gas/relay/receive") {
    if (parcel.status !== "incoming" || code !== PRACTICE_MATATU_CODE) return jsonResponse({ error: "not_found", message: `No parcel with that code. In practice, the matatu's code is ${PRACTICE_MATATU_CODE}.` }, 404);
    save({ relayParcel: { ...parcel, status: "held", heldAt: nowIso() } });
    return jsonResponse({ orderId: PRACTICE_PARCEL_ID });
  }
  if (method === "POST" && path === "/v1/gas/relay/release") {
    if (parcel.status !== "held" || code !== PRACTICE_COLLECT_CODE) return jsonResponse({ error: "not_found", message: parcel.status === "incoming" ? "Receive the parcel from the matatu first." : `No parcel with that code. In practice, the customer's code is ${PRACTICE_COLLECT_CODE}.` }, 404);
    save({ relayParcel: { ...parcel, status: "collected", releasedAt: nowIso() } });
    return jsonResponse({ orderId: PRACTICE_PARCEL_ID });
  }
  const customerName = `Amina (practice) · code ${PRACTICE_COLLECT_CODE}`;
  if (method === "GET" && path === "/v1/gas/relay/parcels") {
    return jsonResponse({
      incoming: parcel.status === "incoming"
        ? [{ order_id: PRACTICE_PARCEL_ID, from_name: "Kampala Old Taxi Park", matatu_status: "arrived", vehicle_plate: "PRACTICE 14", operator_name: `Practice matatu · code ${PRACTICE_MATATU_CODE}`, started_at: nowIso(-40 * 60_000) }]
        : [],
      held: parcel.status === "held"
        ? [{ order_id: PRACTICE_PARCEL_ID, last_mile: "collect", held_at: parcel.heldAt ?? nowIso(), customer_name: customerName, customer_phone: "0700000000", rider_status: null, rider_name: null, release_code: null }]
        : [],
      recent: parcel.status === "collected"
        ? [{ order_id: PRACTICE_PARCEL_ID, released_to: "customer", released_at: parcel.releasedAt ?? nowIso(), customer_name: "Amina (practice)" }]
        : [],
    });
  }
  if (method === "GET" && path === `/v1/gas/relay/parcels/${PRACTICE_PARCEL_ID}`) {
    const leg = (n: 1 | 2, kind: "boda" | "matatu", fromName: string, toName: string, providerName: string, vehiclePlate: string, startedMin: number, handedMin: number | null) => ({
      id: `practice-relay-leg-${n}`, leg: n, kind, fromName, fromLat: null, fromLng: null, toName, toLat: null, toLng: null, distanceKm: null, fee: 0,
      status: handedMin == null ? "arrived" : "done", providerName, vehiclePlate, startedAt: nowIso(-startedMin * 60_000), handedOverAt: handedMin == null ? null : nowIso(-handedMin * 60_000),
    });
    return jsonResponse({
      order: { id: PRACTICE_PARCEL_ID, stage: parcel.status === "collected" ? "Settle" : "Deliver", destinationArea: "Entebbe" },
      relay: {
        routeName: "Kampala - Entebbe (practice)", direction: "KLA - EBB", routeCode: "KLA ⇄ EBB", dropMode: "station", lastMile: "collect",
        station: { name: "Peebee Practice Station", address: null, lat: null, lng: null, phone: null },
        heldAt: parcel.heldAt, releasedAt: parcel.releasedAt, releasedTo: parcel.status === "collected" ? "customer" : null,
        legs: [
          leg(1, "boda", "Nakasero", "Kampala Old Taxi Park", "Daniel", "PRACTICE 02", 75, 60),
          leg(2, "matatu", "Kampala Old Taxi Park", "Peebee Practice Station", "Practice matatu", "PRACTICE 14", 60, parcel.status === "incoming" ? null : 1),
        ],
      },
      events: [
        { stage: "Deliver", note: "Picked up from the sender", created_at: nowIso(-75 * 60_000) },
        { stage: "Deliver", note: "On the matatu to Entebbe", created_at: nowIso(-60 * 60_000) },
        ...(parcel.heldAt ? [{ stage: "Deliver", note: "Received at the station", created_at: parcel.heldAt }] : []),
        ...(parcel.releasedAt ? [{ stage: "Settle", note: "Collected by the customer", created_at: parcel.releasedAt }] : []),
      ],
    });
  }
  return practiceError();
}

function practiceEducationRequest(path: string, method: string, body: Record<string, unknown>, searchParams: URLSearchParams): Response {
  const studio = handleStudioSandbox(path, method, body);
  if (studio) return studio;
  if (method === "GET" && path === "/v1/education/streams") return jsonResponse({ ok: true, streams: EDUCATION_STREAMS });
  if (method === "GET" && path === "/v1/education/institutions") return jsonResponse({ ok: true, institutions: DEMO_INSTITUTIONS });
  if (method === "GET" && path.startsWith("/v1/education/institutions/")) return jsonResponse({ ok: true, institution: DEMO_INSTITUTIONS[0] });
  if (method === "GET" && path === "/v1/education/creators") return jsonResponse({ ok: true, creators: DEMO_CREATORS });
  if (method === "GET" && path === "/v1/education/courses") return jsonResponse({ ok: true, courses: DEMO_CREATOR_COURSES });

  // 1. Sprouts
  if (method === "GET" && path === "/v1/education/sprouts/activities") {
    return jsonResponse({
      ok: true,
      activities: DEMO_SPROUTS_ACTIVITIES,
      screenTimer: DEMO_SPROUTS_TIMER,
      coPlayPrompt: DEMO_SPROUTS_COPLAY,
    });
  }
  if (method === "POST" && path === "/v1/education/sprouts/timer/unlock") {
    return jsonResponse({ ok: true, unlocked: true, message: "Screen timer unlocked by parent PIN." });
  }

  // 2. Foundations
  if (method === "GET" && path === "/v1/education/foundations/worksheets") {
    return jsonResponse({
      ok: true,
      worksheets: DEMO_FOUNDATIONS_WORKSHEETS,
      submissions: DEMO_FOUNDATIONS_SUBMISSIONS,
      meritWallet: DEMO_FOUNDATIONS_MERITS,
    });
  }
  if (method === "POST" && path === "/v1/education/foundations/worksheets/submit") {
    const newSubmission = {
      id: `sub_practice_${Date.now()}`,
      worksheetId: String(body.worksheetId ?? DEMO_FOUNDATIONS_WORKSHEETS[0].id),
      worksheetTitle: DEMO_FOUNDATIONS_WORKSHEETS[0].title,
      subject: DEMO_FOUNDATIONS_WORKSHEETS[0].subject,
      studentId: "stud_timothy",
      studentName: "Timothy Mukasa",
      scannedPhotoUrls: ["/sample-homework-scan.jpg"],
      parentSigned: true,
      parentSignerName: String(body.parentSignerName ?? "Grace Mukasa"),
      parentSignedAt: "Just now",
      status: "graded",
      meritPointsEarned: 25,
      teacherRemarks: "Sample practice worksheet verified! Parent signature confirmed.",
      submittedAt: "Just now",
    };
    return jsonResponse({ ok: true, submission: newSubmission });
  }

  // 3. Academy
  if (method === "GET" && path === "/v1/education/academy/dashboard") {
    return jsonResponse({
      ok: true,
      timetable: DEMO_ACADEMY_TIMETABLE,
      activeExam: DEMO_ACADEMY_EXAM,
      reportCard: DEMO_ACADEMY_REPORT_CARD,
    });
  }
  if (method === "POST" && path === "/v1/education/academy/exam/submit") {
    return jsonResponse({
      ok: true,
      scorePercent: 88,
      passed: true,
      message: "Practice UNEB examination graded successfully. Report card generated.",
    });
  }

  // 4. Compass
  if (method === "GET" && path === "/v1/education/compass/course") {
    return jsonResponse({
      ok: true,
      course: DEMO_COMPASS_COURSE,
      peerReview: DEMO_COMPASS_PEER_REVIEW,
      credential: DEMO_COMPASS_CREDENTIAL,
    });
  }
  if (method === "POST" && path === "/v1/education/compass/notes") {
    return jsonResponse({ ok: true, noteId: `note_practice_${Date.now()}` });
  }
  if (method === "POST" && path === "/v1/education/compass/peer-review/submit") {
    return jsonResponse({ ok: true, isComplete: true });
  }

  // 5. Skills
  if (method === "GET" && path === "/v1/education/skills/course") {
    return jsonResponse({
      ok: true,
      course: DEMO_SKILLS_COURSE,
      submission: DEMO_SKILLS_SUBMISSION,
      logbook: DEMO_SKILLS_LOGBOOK,
    });
  }
  if (method === "POST" && path === "/v1/education/skills/practical/submit") {
    return jsonResponse({ ok: true, submission: DEMO_SKILLS_SUBMISSION });
  }
  if (method === "POST" && path === "/v1/education/skills/critiques") {
    return jsonResponse({
      ok: true,
      critique: {
        id: `crit_practice_${Date.now()}`,
        timestampSeconds: Number(body.timestampSeconds) || 30,
        instructorName: "Master Alex Mukasa",
        critiqueText: String(body.critiqueText || "Practice technique correction."),
        severity: "technique_correction",
        resolved: true,
      },
    });
  }
  if (method === "POST" && path === "/v1/education/skills/logbook") {
    return jsonResponse({
      ok: true,
      entry: {
        id: `log_practice_${Date.now()}`,
        studentId: "stud_denis",
        studentName: "Denis Kigozi",
        date: new Date().toISOString().slice(0, 10),
        practicalHours: Number(body.practicalHours) || 4.0,
        taskPerformed: String(body.taskPerformed || "Practice workshop haircut"),
        workshopLocation: "Peebee Barber Studio",
        supervisorName: "Master Alex Mukasa",
        supervisorSignatureRecorded: true,
        supervisorSignedAt: "Just now",
      },
    });
  }

  // Tuition & Billing
  if (method === "GET" && path === "/v1/education/tuition") {
    return jsonResponse({
      ok: true,
      invoice: DEMO_TUITION_INVOICE,
      passes: DEMO_SUBSCRIPTION_PASSES,
      guardianAlerts: DEMO_GUARDIAN_ALERTS,
    });
  }
  if (method === "POST" && path === "/v1/education/tuition/pay") {
    return jsonResponse({
      ok: true,
      receiptId: `REC_PRACTICE_${Date.now()}`,
      newBalanceUgx: 0,
      status: "paid",
    });
  }

  // Live Meetings & Classroom Video
  if (method === "GET" && path === "/v1/education/live/meetings") {
    const stream = searchParams.get("stream");
    const filtered = stream ? DEMO_LIVE_MEETINGS.filter((m) => m.stream === stream) : DEMO_LIVE_MEETINGS;
    return jsonResponse({ ok: true, meetings: filtered, activeMeeting: DEMO_LIVE_MEETINGS[0] });
  }
  if (method === "GET" && path.startsWith("/v1/education/live/meetings/")) {
    const id = path.split("/").pop();
    const meeting = DEMO_LIVE_MEETINGS.find((m) => m.id === id || m.roomCode === id) || DEMO_LIVE_MEETINGS[0];
    return jsonResponse({
      ok: true,
      meeting,
      participants: DEMO_LIVE_PARTICIPANTS,
      messages: DEMO_LIVE_CHAT_MESSAGES,
    });
  }

  // Live Tutor Chat
  if (method === "GET" && path === "/v1/education/chat/tutors") {
    return jsonResponse({ ok: true, tutors: DEMO_TUTOR_CONTACTS });
  }
  if (method === "GET" && path === "/v1/education/chat/messages") {
    return jsonResponse({ ok: true, messages: DEMO_LIVE_CHAT_MESSAGES });
  }
  if (method === "POST" && path === "/v1/education/chat/send") {
    return jsonResponse({
      ok: true,
      message: {
        id: `msg_practice_${Date.now()}`,
        roomId: body.roomId,
        channelId: body.channelId,
        senderId: "part_denis",
        senderName: "Denis Kigozi",
        senderRole: "student",
        text: String(body.text || ""),
        timestamp: "Just now",
        isQuestion: Boolean(body.isQuestion),
        upvotes: 0,
      },
    });
  }

  return practiceError();
}

/** A fail-closed fetch adapter. While practice is active, only settings and
 * identity reads reach the real API. Operational requests are answered from
 * browser-local sample state or rejected before leaving the device. */
const PLATFORM_ENVIRONMENT_KEY = "peebee_platform_environment";

/**
 * True while staff have the whole platform in sandbox (Admin). That is the developer's switch: every app then works on the
 * same demo data practice mode uses, but without the practice bar, because nobody chose practice. It is not practice mode;
 * a person switches that on for themselves and it adds the bar.
 */
export function isSandboxDemo(): boolean {
  return canUseStorage() && window.localStorage.getItem(PLATFORM_ENVIRONMENT_KEY) === "sandbox";
}

/** Remembers which environment the platform is in (read from the settings the app fetches anyway). */
function rememberPlatformEnvironment(environment: unknown) {
  if (!canUseStorage() || (environment !== "sandbox" && environment !== "live")) return;
  const before = window.localStorage.getItem(PLATFORM_ENVIRONMENT_KEY);
  if (before === environment) return;
  window.localStorage.setItem(PLATFORM_ENVIRONMENT_KEY, environment);
  // What is on screen was loaded the other way round: reload once so it shows the data for the new environment.
  if ((before === "sandbox") !== (environment === "sandbox") && typeof window.location?.reload === "function") window.location.reload();
}

/** Everything the Channels feature serves. */
const CHANNELS_PATHS = /^\/v1\/(clarion\/projects|channels|posts|comments|spotlight\/feed|public\/(channels|causes|donations|media)|creator|live|airings|subscriptions|tiers|ads|video|admin\/(channels|video|ads))(\/|$|\?)/;

const TAXIPRESS_STAFF_SETTINGS = [
  "luggageEnabled", "luggageTypes", "luggagePrices", "assistanceEnabled", "languageEnabled", "languages", "bookForOthersEnabled", "ticketSharingEnabled", "maxLapChildren", "childSeatFarePercent",
  "cashEnabled", "seatChoiceFeeUgx", "returnDiscountPercent", "maxSeatsPerBooking", "payWithinMinutes", "parcelFitText", "parcelNotAllowed",
] as const;

async function overlayTaxipressSettings(sample: Response, real: () => Promise<Response>): Promise<Response> {
  try {
    const live = (await (await real()).json()) as Record<string, unknown>;
    const base = (await sample.clone().json()) as Record<string, unknown>;
    for (const key of TAXIPRESS_STAFF_SETTINGS) if (live[key] !== undefined) base[key] = live[key];
    rememberPracticeTaxipressOptions(base);
    return jsonResponse(base);
  } catch {
    // Offline or refused: the sample's own defaults apply.
    rememberPracticeTaxipressOptions({});
    return sample;
  }
}

export function createPracticeFetch(role: PracticeRole, realFetch: typeof fetch = fetch, isolated?: { settings: unknown; user: unknown }): typeof fetch {
  if (isolated) rememberPracticeDeliverySettings(isolated.settings);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    // Practising against the shared world: the server answers, nothing is simulated here.
    if (!isolated && isServerPractice()) return realFetch(input, init);
    const request = input instanceof Request ? input : null;
    const url = new URL(request?.url ?? String(input), typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const method = (init?.method ?? request?.method ?? "GET").toUpperCase();
    const practice = !!isolated || isPracticeMode();
    const sandbox = !practice && isSandboxDemo();

    // The settings are always the real ones; they also tell this app whether staff have put the platform in sandbox.
    if (url.pathname === "/v1/settings") {
      if (isolated) return jsonResponse({ settings: isolated.settings });
      const response = await realFetch(input, init);
      if (method === "GET") void response.clone().json().then((body: { settings?: { platformEnvironment?: unknown; deliveryDefaultEtaMinutes?: unknown } }) => { rememberPlatformEnvironment(body?.settings?.platformEnvironment); rememberPracticeDeliverySettings(body?.settings); }).catch(() => undefined);
      return response;
    }
    if (!practice && !sandbox) return realFetch(input, init);
    if (isolated && url.pathname === "/v1/auth/me") return jsonResponse({ user: isolated.user });
    if (isolated && url.pathname.startsWith("/v1/practice/")) return jsonResponse({ ok: true, available: true, practice: { shouldPrompt: false, completed: false } });
    if (url.pathname.startsWith("/v1/practice/") || (url.pathname === "/v1/auth/me" && method === "GET")) return realFetch(input, init);
    // Signing in and out stays real in sandbox: the developer still uses their own account.
    if (sandbox && url.pathname.startsWith("/v1/auth/")) return realFetch(input, init);
    if (url.pathname === "/v1/auth/logout" && method === "POST") return jsonResponse({ ok: true });
    if (!url.pathname.startsWith("/v1/")) return isolated ? jsonResponse({ error: "practice_external_request", message: "This request is simulated in practice." }, 503) : realFetch(input, init);
    // Channels, creator video and ads. Sandbox talks to the real sandbox data; practice mode never creates anything real.
    if (CHANNELS_PATHS.test(url.pathname)) {
      if (sandbox) return realFetch(input, init);
      // Spotlight shows demo posts from every kind of publisher; everything else in Channels stays off.
      const demoPosts = practiceSpotlightPosts(url.pathname, method, url.searchParams);
      if (demoPosts) return jsonResponse(demoPosts);
      if (url.pathname === "/v1/channels/config") return jsonResponse({ enabled: false });
      if (method === "GET") return jsonResponse({ error: "channels_unavailable", message: "Channels are not part of practice mode." }, 503);
      return jsonResponse({ error: "channels_unavailable", message: "Channels are not part of practice mode." }, 503);
    }
    // Actual platform Sandbox uses the authenticated Circle API for durable
    // finance and member workflow. Browser-local/UI Practice remains isolated.
    // Match only Circle APIs, not unrelated Clarion modules or similar names.
    if (role === "customer" && sandbox && /^\/v1\/clarion\/(?:circles(?:\/|$)|circle-invitations(?:\/|$)|circle-finance\/former$|circle-cash\/former$)/.test(url.pathname)) {
      return realFetch(input, init);
    }
    // Institutional Schools has its own authenticated, sandbox-only records.
    // Keep browser-local and isolated UI Practice on the local simulator, but
    // send actual Admin-selected Sandbox school operations to the API where
    // verified roles, current school, workflow states and safety gates live.
    // This does not forward the unrelated education/AI Learn namespaces.
    if ((role === "customer" || role === "learner") && sandbox && /^\/v1\/(?:schools(?:\/|$)|school-staff\/me(?:\/|$)|academic(?:\/|$)|sprouts(?:\/|$))/.test(url.pathname)) {
      return realFetch(input, init);
    }
    // Rider platform Sandbox uses authenticated synthetic stage records.
    // Browser-local Practice still uses its fixture transport; server
    // enforces the rider/stage environment and rejects real-stage writes.
    if (role === "rider" && sandbox && /^\/v1\/stages(?:\/|$)/.test(url.pathname)) {
      return realFetch(input, init);
    }
    // Order photos: practice keeps them on the phone. Uploads "succeed" without leaving the device.
    if (url.pathname === "/v1/order-photos/config") return jsonResponse({ available: true, maxPhotos: 4, maxMb: 6, noteMax: 80 });
    if (url.pathname === "/v1/order-photos/uploads" && method === "POST") return jsonResponse({ key: `order-photos/practice/${Math.random().toString(36).slice(2)}.jpg` }, 201);
    if (/^\/v1\/orders\/[^/]+\/photos$/.test(url.pathname)) return method === "POST" ? jsonResponse({ photos: [] }, 201) : jsonResponse({ photos: [], available: true });
    // Route-based Rideshare: the routes, drivers and seats are the Practice world's own.
    if (sandbox && (url.pathname.startsWith("/v1/car/rideshare/") || /^\/v1\/car\/carpool\/trips\/rsp-|^\/v1\/orders\/practice-rs-/.test(url.pathname))) return realFetch(input, init);
    const sample = handlePracticeRequest(role, url.pathname, method, parseBody(init), url.searchParams);
    // Taxipress's routes and taxis are the sample's, but the options staff control (luggage, assistance, languages, cash, limits)
    // are the platform's real settings, so what admin changes shows up here too.
    if (!isolated && role === "customer" && method === "GET" && url.pathname === "/v1/taxipress/config") return overlayTaxipressSettings(sample, () => realFetch(input, init));
    return sample;
  }) as typeof fetch;
}
