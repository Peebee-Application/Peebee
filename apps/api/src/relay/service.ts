import { reservedFare, releaseLegacyReserve } from "../orders/bundle-resolution.js";
import { visibleHere } from "../practice/people.js";
import { primeDemoAccounts, ridersForThisWorld } from "../practice/people.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { isGuestOrder } from "../guest/service.js";
import { roundFare } from "@peebee/shared";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { roadKm } from "../lib/road-distance.js";
import { newId } from "../lib/ids.js";
import { riderPayout } from "../lib/monetization.js";
import { randomInt } from "../lib/random.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getDeliverySettings, getPlatformEnvironment } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";
import { ensureProviderWorkWallet } from "../wallet/provider-work-wallet.js";
import { ledgerBalance, postLedgerTransaction } from "../ledger/service.js";
import { getRelaySettings } from "./settings.js";
import { beyondRiderRange, riderRangeKm } from "../orders/matching.js";
import { directionFrom, directionLabel, legDirections, routeCodeLabel, type RouteEnd } from "./direction.js";

/**
 * Relay delivery: a parcel too far for one boda goes boda -> matatu -> boda.
 *
 *  leg 1  first rider: pickup -> boarding stage, hands the parcel to the matatu
 *  leg 2  matatu operator: boarding stage -> drop stage
 *  leg 3  last rider: drop stage -> customer, who gives the usual 4-digit PIN
 *
 * On a "station" route the matatu doesn't stop for a rider: it drops the
 * parcel at the Peebee Gas station nearest the customer, where the pump
 * attendant keeps it. From there the customer collects it with their code,
 * or a rider takes it to the door (leg 3, paid up front or added later).
 *
 * Each handoff is confirmed by the receiver entering (or scanning) the giver's
 * code, which stamps the time and who took it. Each leg is priced at its own
 * normal rate and the customer pays the sum. The order's rider_id always names
 * whoever is carrying it on a boda; while it rides the matatu it is NULL.
 */

type Row = Record<string, unknown>;

export type RelayLegPlan = {
  leg: 1 | 2 | 3;
  kind: "boda" | "matatu";
  fromName: string;
  fromLat: number;
  fromLng: number;
  toName: string;
  toLat: number;
  toLng: number;
  distanceKm: number;
  fee: number;
};

export type RelayDropMode = "stage" | "station";
/** A stop on a route: its two end stages and the stages between, any of which may be a petrol station. */
export type RouteStage = { id: string; name: string; lat: number; lng: number; outletId: string | null };
export type RelayLastMile = "door" | "collect" | "pending";

export type RelayPlan = {
  routeId: string;
  /** The route's full name, kept for older clients; what people see is `direction`. */
  routeName: string;
  /** This trip's direction, written like a ticket: "KLA - EBB" (stage A to B) or "EBB - KLA". */
  direction: string;
  /** The end the matatu leg starts from. */
  directionFrom: RouteEnd;
  /** The route both ways: "KLA ⇄ EBB". */
  routeCode: string;
  legs: RelayLegPlan[];
  /** Every leg, to the door. */
  total: number;
  dropMode: RelayDropMode;
  /** Station routes: the drop station, and what the customer pays to collect there (legs 1 and 2). */
  station?: { outletId: string; name: string; address: string | null; lat: number; lng: number };
  collectTotal?: number;
  /** Stages near the customer where they can meet the matatu instead (when admin allows it). */
  meetStages?: Array<RouteStage & { distanceKm: number }>;
};

type Point = { lat: number; lng: number; name?: string | null };

export async function relayReady(): Promise<boolean> {
  return (await hasTable("order_relay_legs")) && (await hasTable("relay_routes")) && (await hasTable("relay_operators"));
}

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * The lowest priced eligible door-to-door relay estimate, or null when it should go on one boda as usual.
 * Compare all candidates using available road routing (or the configured distance estimate).
 * A rider collecting from several stores first starts at `opts.start` and rides `opts.leadInKm` before `pickup` (the last store); `opts.tripKm`
 * is the whole one-rider trip, which decides whether a relay is worth offering.
 */
export async function planRelay(
  pickup: Point,
  destination: Point,
  opts: { start?: Point; leadInKm?: number; tripKm?: number } = {},
): Promise<RelayPlan | null> {
  const settings = await getRelaySettings();
  if (!settings.enabled || !(await relayReady())) return null;
  const leadInKm = opts.leadInKm ?? 0;
  const start = opts.start ?? pickup;
  // Use the same routing/fallback implementation for the direct trip and every
  // candidate boda leg. Cache identical legs while evaluating multiple routes.
  const distances = new Map<string, Promise<number>>();
  const road = (a: Point, b: Point) => {
    const key = JSON.stringify([a.lat, a.lng, b.lat, b.lng]);
    let distance = distances.get(key);
    if (!distance) {
      distance = roadKm(a, b);
      distances.set(key, distance);
    }
    return distance;
  };
  const directKm = opts.tripKm ?? (leadInKm + await road(pickup, destination));
  if (!Number.isFinite(directKm) || directKm < settings.minDistanceKm) return null;

  const relayWorld = await getPlatformEnvironment();
  const routes = ((await db.execute("SELECT * FROM relay_routes WHERE active = 1")).rows as Row[]).filter((r) => visibleHere(relayWorld, String(r.id)));
  const { deliveryRatePerKm, minimumDeliveryFee } = await getDeliverySettings();
  const stationsReady = await relayStationsReady();
  const boda = (km: number) => roundFare(km * deliveryRatePerKm, minimumDeliveryFee);
  let best: RelayPlan | null = null;
  const stagePickup = settings.stagePickup && (await relayMeetReady());
  for (const route of routes) {
    const stages = await routeStages(route);
    // A route drops only at its own stations (its stops that are petrol stations). With none open
    // near the customer, it hands over at the stage instead.
    const station = stationsReady && route.drop_mode === "station" ? await nearestDropStation(route, stages, destination, settings.stationMaxKm) : null;
    const dropMode: RelayDropMode = station ? "station" : "stage";
    // Board at the route's stage nearest the pickup.
    const board = nearestStage(stages, pickup);
    if (!board || board.km > settings.maxAccessKm) continue;
    const rest = stages.filter((stage) => stage.id !== board.stage.id);
    // A stage drop hands over at the stage nearest the customer; a station drop at the station nearest them.
    const stageEnd = nearestStage(rest, destination);
    if (dropMode === "stage" && (!stageEnd || stageEnd.km > settings.maxAccessKm)) continue;
    const alight = dropMode === "station" ? station! : stageEnd!.stage;
    // Which way the matatu runs: by stop order when both ends are known stops (a station that
    // is a stop, or a sandbox demo station beside one, takes that stop's place), else by
    // which end is nearer stage A.
    const alightIndex = dropMode === "station"
      ? stages.findIndex((stage) => stage.outletId === station!.outletId || (!stage.outletId && demoOutletId(route, stage) === station!.outletId))
      : stages.indexOf(stageEnd!.stage);
    const fromEnd = directionFrom(
      stages[0],
      { lat: board.stage.lat, lng: board.stage.lng, index: stages.indexOf(board.stage) },
      { lat: alight.lat, lng: alight.lng, index: alightIndex },
    );
    // Refine every geographically eligible candidate BEFORE comparing prices.
    // A longer access leg on the road can reverse the straight-line ranking.
    const [toBoard, toDoor] = await Promise.all([road(pickup, board.stage), road(alight, destination)]);
    const firstKm = leadInKm + toBoard;
    const lastKm = toDoor;
    // The two boda legs must be shorter than taking one boda all the way.
    if (!Number.isFinite(firstKm) || !Number.isFinite(lastKm) || firstKm < 0 || lastKm < 0 || firstKm + lastKm >= directKm) continue;
    const legs: RelayLegPlan[] = [
      {
        leg: 1, kind: "boda", fromName: start.name || pickup.name || "Pickup", fromLat: start.lat, fromLng: start.lng,
        toName: board.stage.name, toLat: board.stage.lat, toLng: board.stage.lng, distanceKm: round1(firstKm), fee: boda(firstKm),
      },
      {
        leg: 2, kind: "matatu", fromName: board.stage.name, fromLat: board.stage.lat, fromLng: board.stage.lng,
        toName: alight.name, toLat: alight.lat, toLng: alight.lng,
        distanceKm: round1(haversineKm(board.stage.lat, board.stage.lng, alight.lat, alight.lng)),
        fee: Math.max(0, Math.round(Number(route.parcel_fare) || 0)),
      },
      {
        leg: 3, kind: "boda", fromName: alight.name, fromLat: alight.lat, fromLng: alight.lng,
        toName: destination.name || "Destination", toLat: destination.lat, toLng: destination.lng, distanceKm: round1(lastKm), fee: boda(lastKm),
      },
    ];
    const total = legs.reduce((sum, leg) => sum + leg.fee, 0);
    if (!best || total < best.total || (total === best.total && String(route.id) < best.routeId)) {
      const meetStages = dropMode === "station" && stagePickup
        ? rest
            .map((stage) => ({ ...stage, distanceKm: round1(haversineKm(stage.lat, stage.lng, destination.lat, destination.lng)) }))
            .filter((stage) => stage.distanceKm <= settings.maxAccessKm)
            .sort((x, y) => x.distanceKm - y.distanceKm)
            .slice(0, 5)
        : [];
      best = {
        routeId: String(route.id), routeName: String(route.name), legs, total, dropMode,
        direction: directionLabel(route, fromEnd), directionFrom: fromEnd, routeCode: routeCodeLabel(route),
        ...(dropMode === "station" ? { station: station!, collectTotal: legs[0].fee + legs[1].fee, meetStages } : {}),
      };
    }
  }
  return best;
}

/** Migration 0106 adds defined route stages and meeting the matatu. */
export async function relayMeetReady(): Promise<boolean> {
  return (await hasTable("relay_route_stages")) && (await hasColumn("order_relay", "meet_stage_id"));
}

/** A route's stops in order: stage A, the stages admin defined between, then stage B. */
export async function routeStages(route: Row): Promise<RouteStage[]> {
  const a: RouteStage = { id: `${String(route.id)}:a`, name: String(route.stage_a_name), lat: Number(route.stage_a_lat), lng: Number(route.stage_a_lng), outletId: null };
  const b: RouteStage = { id: `${String(route.id)}:b`, name: String(route.stage_b_name), lat: Number(route.stage_b_lat), lng: Number(route.stage_b_lng), outletId: null };
  if (!(await hasTable("relay_route_stages"))) return [a, b];
  const rows = (await db.execute({
    sql: "SELECT * FROM relay_route_stages WHERE route_id = ? AND active = 1 ORDER BY seq, created_at",
    args: [String(route.id)],
  })).rows as Row[];
  const middle = rows.map((row) => ({ id: String(row.id), name: String(row.name), lat: Number(row.lat), lng: Number(row.lng), outletId: (row.outlet_id as string | null) ?? null }));
  return [a, ...middle, b];
}

function nearestStage(stages: RouteStage[], point: Point): { stage: RouteStage; km: number } | null {
  let best: { stage: RouteStage; km: number } | null = null;
  for (const stage of stages) {
    const km = haversineKm(stage.lat, stage.lng, point.lat, point.lng);
    if (!best || km < best.km) best = { stage, km };
  }
  return best;
}

/** Migration 0105 adds petrol-station drops. Until then every route drops at a stage. */
export async function relayStationsReady(): Promise<boolean> {
  return (await hasTable("order_relay")) && (await hasColumn("relay_routes", "drop_mode")) && (await hasColumn("fuel_station_outlets", "relay_drop"));
}

/**
 * How a station takes relay parcels, as staff set it: 0 not at all, 1 always,
 * 2 only in sandbox (and practice), for stations still being trialled.
 */
export const RELAY_DROP_OFF = 0;
export const RELAY_DROP_LIVE = 1;
export const RELAY_DROP_SANDBOX = 2;
/**
 * Sandbox demo petrol stations are stored 'closed' (so no live list shows them) under ids
 * with this prefix; sandbox relay planning recognises them by it.
 */
export const DEMO_OUTLET_PREFIX = "demo-relay-out-";

/**
 * A station's display name: "Shell Kitoro" from brand "Shell" and outlet "Kitoro", but just
 * "Shell Akright" when the outlet's own name already starts with the brand.
 */
export function stationDisplayName(brand: unknown, outlet: unknown): string {
  const b = typeof brand === "string" ? brand.trim() : "";
  const o = typeof outlet === "string" ? outlet.trim() : "";
  const word = b.split(/[\s(]+/)[0]?.toLowerCase();
  if (o && word && o.toLowerCase().startsWith(word)) return o;
  return [b, o].filter(Boolean).join(" ");
}

/** The sandbox demo station the simulator keeps beside a route stop (see sandbox-demo.ts). */
export function demoOutletId(route: Row, stage: RouteStage): string {
  const end = stage.id === `${String(route.id)}:a` ? "a" : stage.id === `${String(route.id)}:b` ? "b" : null;
  return `${DEMO_OUTLET_PREFIX}${end ? `${String(route.id)}-${end}` : stage.id}`;
}

/**
 * The route's station that accepts relay parcels nearest the customer, within the admin's limit.
 * Relay is rolled out route by route: a route only uses the stations that are its stops.
 */
async function nearestDropStation(route: Row, stages: RouteStage[], destination: Point, maxKm: number): Promise<RelayPlan["station"] | null> {
  const sandbox = (await getPlatformEnvironment()) === "sandbox";
  const modes = sandbox ? [RELAY_DROP_LIVE, RELAY_DROP_SANDBOX] : [RELAY_DROP_LIVE];
  const ids = stages.map((stage) => stage.outletId).filter((id): id is string => !!id);
  // Sandbox also uses the route's demo stations, which are stored closed so no live list shows them.
  const demoIds = sandbox ? stages.filter((stage) => !stage.outletId).map((stage) => demoOutletId(route, stage)) : [];
  if (!ids.length && !demoIds.length) return null;
  const outlets = (await db.execute({
    sql: `SELECT o.id, o.name, o.address, o.lat, o.lng, s.brand_name AS station_name
          FROM fuel_station_outlets o JOIN fuel_stations s ON s.id = o.station_id
          WHERE o.relay_drop IN (${modes.map(() => "?").join(",")})
            AND ((o.status = 'active' AND o.id IN (${ids.map(() => "?").join(",") || "NULL"}))
                 OR o.id IN (${demoIds.map(() => "?").join(",") || "NULL"}))
            AND o.lat IS NOT NULL AND o.lng IS NOT NULL`,
    args: [...modes, ...ids, ...demoIds],
  })).rows as Row[];
  let best: { row: Row; km: number } | null = null;
  for (const row of outlets) {
    const km = haversineKm(Number(row.lat), Number(row.lng), destination.lat, destination.lng);
    if (km <= maxKm && (!best || km < best.km)) best = { row, km };
  }
  if (!best) return null;
  const name = stationDisplayName(best.row.station_name, best.row.name) || "Petrol station";
  return { outletId: String(best.row.id), name, address: (best.row.address as string | null) ?? null, lat: Number(best.row.lat), lng: Number(best.row.lng) };
}

/** A revision of the reviewed itinerary, not an authorization token. The
 * server prices the parcel again and compares the current plan before writing. */
export async function parcelPlanKey(plan: RelayPlan, choiceAtOrder: boolean): Promise<string> {
  const snapshot = JSON.stringify([
    plan.routeId, plan.direction, plan.dropMode, choiceAtOrder, plan.total, plan.collectTotal ?? null,
    plan.station ? [plan.station.outletId, plan.station.name, plan.station.address, plan.station.lat, plan.station.lng] : null,
    plan.legs.map(l => [l.leg, l.kind, l.fromName, l.fromLat, l.fromLng, l.toName, l.toLat, l.toLng, l.fee]),
    (plan.meetStages ?? []).map(s => [s.id, s.name, s.lat, s.lng]),
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

/** What the customer is charged for a plan, given how the last mile goes. */
export function relayChargeFor(plan: RelayPlan, lastMile: RelayLastMile): number {
  return plan.dropMode === "station" && lastMile !== "door" ? plan.collectTotal ?? plan.total : plan.total;
}

/**
 * Explicit quote breakdown (PL-DA04): distinguishes an unavailable station collection estimate
 * (`collectTotal: null`, `lastMileUpgradeAmount: null`) from a genuinely zero last-mile upgrade fee.
 */
export function relayQuoteBreakdown(plan: RelayPlan, lastMile: RelayLastMile): {
  initialAmount: number;
  doorTotal: number;
  collectTotal: number | null;
  collectTotalAvailable: boolean;
  lastMileUpgradeAmount: number | null;
  upgradeAvailable: boolean;
} {
  const collectTotal = plan.collectTotal ?? null;
  const collectTotalAvailable = collectTotal !== null;
  const initialAmount = relayChargeFor(plan, lastMile);
  const lastMileUpgradeAmount =
    plan.dropMode === "station" && collectTotalAvailable ? Math.max(0, plan.total - collectTotal) : null;
  const upgradeAvailable =
    plan.dropMode === "station" && lastMile !== "door" && collectTotalAvailable;
  return { initialAmount, doorTotal: plan.total, collectTotal, collectTotalAvailable, lastMileUpgradeAmount, upgradeAvailable };
}

export type RelayMeet = RouteStage;

/** The last-mile choice an order starts with: stage routes always go to the door. */
export async function initialLastMile(plan: RelayPlan, requested: "door" | "collect" | "meet" | undefined): Promise<RelayLastMile> {
  return (await resolveLastMile(plan, requested)).lastMile;
}

/**
 * How the parcel reaches the customer. On a station route they may meet the
 * matatu at a stage (when admin allows it), which is paid like collecting at
 * the station; if they miss it, the parcel goes on to the station.
 */
export async function resolveLastMile(
  plan: RelayPlan,
  requested: "door" | "collect" | "meet" | undefined,
  meetStageId?: string,
): Promise<{ lastMile: RelayLastMile; meet: RelayMeet | null }> {
  if (plan.dropMode !== "station") return { lastMile: "door", meet: null };
  if (requested === "meet") {
    const meet = plan.meetStages?.find((stage) => stage.id === meetStageId) ?? plan.meetStages?.[0];
    if (meet) return { lastMile: "collect", meet };
  }
  if ((await getRelaySettings()).lastMileChoice === "arrival") return { lastMile: "pending", meet: null };
  return { lastMile: requested === "collect" ? "collect" : "door", meet: null };
}

function newHandoffCode(): string {
  return String(100000 + randomInt(900000));
}

export async function relayLegStatements(orderId: string, plan: RelayPlan, lastMile: RelayLastMile, meet: RelayMeet | null): Promise<import("../db/client.js").DbStatement[]> {
  const statements: import("../db/client.js").DbStatement[] = [];
  if (await relayStationsReady()) {
    statements.push({
      sql: `INSERT INTO order_relay (order_id, drop_mode, outlet_id, last_mile, collect_code, release_code) VALUES (?, ?, ?, ?, ?, ?)`,
      args: [orderId, plan.dropMode, plan.station?.outletId ?? null, lastMile,
        plan.dropMode === "station" ? newHandoffCode() : null, plan.dropMode === "station" ? newHandoffCode() : null],
    });
    if (meet && (await relayMeetReady())) {
      statements.push({
        sql: "UPDATE order_relay SET meet_stage_id = ?, meet_stage_name = ?, meet_lat = ?, meet_lng = ? WHERE order_id = ?",
        args: [meet.id, meet.name, meet.lat, meet.lng, orderId],
      });
    }
  }
  const legs = plan.legs.map(leg => leg.leg === 2 && meet
    ? { ...leg, toName: meet.name, toLat: meet.lat, toLng: meet.lng, distanceKm: round1(haversineKm(leg.fromLat, leg.fromLng, meet.lat, meet.lng)) }
    : leg);
  statements.push(...legs.map((leg) => ({
    sql: `INSERT INTO order_relay_legs (id, order_id, leg, kind, route_id, from_name, from_lat, from_lng, to_name, to_lat, to_lng, distance_km, fee, status, handoff_code)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)`,
    args: [
      newId("rleg"), orderId, leg.leg, leg.kind, plan.routeId, leg.fromName, leg.fromLat, leg.fromLng,
      leg.toName, leg.toLat, leg.toLng, leg.distanceKm, leg.fee, leg.leg === 3 ? null : newHandoffCode(),
    ],
  })));
  return statements;
}

export async function insertRelayLegs(orderId: string, plan: RelayPlan, lastMile: RelayLastMile = "door", meet: RelayMeet | null = null): Promise<void> {
  await executeBatch(await relayLegStatements(orderId, plan, lastMile, meet));
}

export async function relayRow(orderId: string): Promise<Row | null> {
  if (!(await hasTable("order_relay"))) return null;
  return ((await db.execute({ sql: "SELECT * FROM order_relay WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined) ?? null;
}

/** Legs the customer paid for: the last boda leg only counts when it goes to the door. */
function boughtLegs(legs: Row[], relay: Row | null): Row[] {
  return relay && relay.last_mile !== "door" ? legs.filter((leg) => Number(leg.leg) < 3) : legs;
}

export async function relayLegs(orderId: string): Promise<Row[]> {
  if (!(await hasTable("order_relay_legs"))) return [];
  return (await db.execute({ sql: "SELECT * FROM order_relay_legs WHERE order_id = ? ORDER BY leg", args: [orderId] })).rows as Row[];
}

/**
 * A relay order the customer may pay before any rider accepts it: admin's
 * "pay before rider" switch is on, it is an escrow order still waiting for its
 * first-leg rider (Create, or Match with no rider), and it rides a relay. The
 * payment is held in escrow exactly as today; when the first rider is assigned
 * the order goes straight to Shop (see assignRider in ../orders/routes.ts).
 */
export async function relayPaysBeforeRider(order: Row): Promise<boolean> {
  if (order.rider_id || order.payment_rail !== "escrow" || !["Create", "Match"].includes(String(order.stage))) return false;
  // A guest has no wallet and no rider to front the money: they always pay first.
  if (await isGuestOrder(String(order.id))) return true;
  if (!(await hasTable("order_relay_legs"))) return false;
  if (!(await getRelaySettings()).payBeforeRider) return false;
  const legs = await db.execute({ sql: "SELECT 1 FROM order_relay_legs WHERE order_id = ? LIMIT 1", args: [String(order.id)] });
  return legs.rows.length > 0;
}

/** Whether the order's current boda rider may act as the final rider (arrive, take the PIN). */
export async function relayBlocksFinalSteps(orderId: string): Promise<boolean> {
  const legs = await relayLegs(orderId);
  if (!legs.length) return false;
  const last = legs.find((leg) => Number(leg.leg) === 3);
  return !last || !["in_transit", "done"].includes(String(last.status));
}

/** The last rider has taken the leg but not yet collected the parcel from the matatu. */
export async function relayAwaitingCollection(orderId: string): Promise<boolean> {
  const legs = await relayLegs(orderId);
  return legs.some((leg) => Number(leg.leg) === 3 && leg.status === "assigned");
}

/** What the order page shows about the relay. Handoff codes only go to whoever is handing over. */
export async function relayView(order: Row, viewerId: string): Promise<Row | null> {
  const legs = await relayLegs(String(order.id));
  if (!legs.length) return null;
  const route = (await db.execute({ sql: "SELECT * FROM relay_routes WHERE id = ?", args: [String(legs[0].route_id)] })).rows[0] as Row | undefined;
  // The direction comes from the matatu leg's ends against the route's stops (not stored).
  const matatuLeg = legs.find((leg) => Number(leg.leg) === 2);
  const direction = matatuLeg ? (await legDirections([matatuLeg])).get(String(matatuLeg.id)) ?? null : null;
  const providers = legs.map((leg) => leg.provider_id).filter(Boolean) as string[];
  const names = new Map<string, Row>();
  if (providers.length) {
    const res = await db.execute({
      sql: `SELECT u.id, u.name, ro.vehicle_plate FROM users u LEFT JOIN relay_operators ro ON ro.user_id = u.id
            WHERE u.id IN (${providers.map(() => "?").join(",")})`,
      args: providers,
    });
    for (const row of res.rows as Row[]) names.set(String(row.id), row);
  }
  const relay = await relayRow(String(order.id));
  const station = relay?.outlet_id
    ? (await db.execute({
        sql: `SELECT o.name, o.address, o.lat, o.lng, o.phone, s.brand_name AS station_name FROM fuel_station_outlets o
              JOIN fuel_stations s ON s.id = o.station_id WHERE o.id = ?`,
        args: [String(relay.outlet_id)],
      })).rows[0] as Row | undefined
    : undefined;
  const isCustomer = order.customer_id === viewerId;
  const leg3 = legs.find((leg) => Number(leg.leg) === 3);
  const atStation = relay?.drop_mode === "station";
  const stillHeld = atStation && !relay?.released_at;
  return {
    routeName: route?.name ?? null,
    direction,
    routeCode: route ? routeCodeLabel(route) : null,
    dropMode: relay?.drop_mode ?? "stage",
    lastMile: relay?.last_mile ?? "door",
    station: station
      ? {
          name: stationDisplayName(station.station_name, station.name),
          address: station.address ?? null, lat: station.lat ?? null, lng: station.lng ?? null, phone: station.phone ?? null,
        }
      : null,
    heldAt: relay?.held_at ?? null,
    releasedAt: relay?.released_at ?? null,
    releasedTo: relay?.released_to ?? null,
    // The customer's code to collect at the station, and the price of sending a rider instead.
    collectCode: isCustomer && stillHeld && relay?.last_mile !== "door" ? relay?.collect_code ?? null : undefined,
    // Meeting the matatu at a stage instead of the station (until missed).
    meetStage: relay?.meet_stage_id ? { name: relay.meet_stage_name, lat: relay.meet_lat, lng: relay.meet_lng } : null,
    missedAt: relay?.missed_at ?? null,
    etaMinutes: await relayEtaMinutes(order),
    sendRiderFee: isCustomer && stillHeld && relay?.last_mile !== "door" ? Number(leg3?.fee ?? 0) : undefined,
    legs: legs.map((leg) => {
      const provider = leg.provider_id ? names.get(String(leg.provider_id)) : undefined;
      const showCode = Number(leg.leg) === 1 && leg.status !== "done" && order.rider_id === viewerId;
      return {
        id: leg.id,
        leg: Number(leg.leg),
        kind: leg.kind,
        fromName: leg.from_name,
        fromLat: leg.from_lat,
        fromLng: leg.from_lng,
        toName: leg.to_name,
        toLat: leg.to_lat,
        toLng: leg.to_lng,
        distanceKm: leg.distance_km,
        fee: leg.fee,
        status: leg.status,
        providerName: provider?.name ?? null,
        vehiclePlate: leg.kind === "matatu" ? provider?.vehicle_plate ?? null : null,
        startedAt: leg.started_at,
        handedOverAt: leg.handed_over_at,
        handoffCode: showCode ? leg.handoff_code : undefined,
      };
    }),
  };
}

// ---------------------------------------------------------------------------
// Payouts
// ---------------------------------------------------------------------------

const MERCHANT_MODEL = "merchant_allocations_v1";

/** Money records name a user as the actor; station staff aren't users, so their actions carry none. */
const userActor = (actorId: string): string | undefined => (actorId.includes(":") ? undefined : actorId);

/** What the riders and operator share between them: the same amount a single
 * rider would get for this order. Escrow orders: what was collected, less the
 * platform fees locked in at Fund. Merchant-funded store orders: the delivery
 * fee less commission, as settle works it out. */
export async function relayPayoutPool(order: Row): Promise<number> {
  const orderId = String(order.id);
  const reserve = order.store_id ? await reservedFare(orderId) : 0;
  const fees = (await db.execute({ sql: "SELECT * FROM order_fees WHERE order_id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (order.funds_model === MERCHANT_MODEL) {
    return Math.max(0, Number(order.delivery_fee ?? 0) + reserve - Number(fees?.delivery_commission ?? 0) - Number(fees?.processing_fee_rider ?? 0));
  }
  const collected = await db.execute({
    sql: "SELECT COALESCE(SUM(CASE WHEN type='refund' THEN -amount ELSE amount END), 0) AS collected FROM payments WHERE order_id = ? AND type IN ('collection','refund') AND status = 'successful'",
    args: [orderId],
  });
  const released = reserve + Number((collected.rows[0] as Row)?.collected ?? 0);
  if (!fees) return released;
  const serviceFee = Number(fees.service_fee) || 0;
  const processingFeeCustomer = Number(fees.processing_fee_customer) || 0;
  return riderPayout(released, {
    serviceFee,
    processingFeeCustomer,
    processingFeeRider: Number(fees.processing_fee_rider) || 0,
    deliveryCommission: Number(fees.delivery_commission) || 0,
    totalSurcharge: serviceFee + processingFeeCustomer,
  });
}

function shareOf(pool: number, legs: Row[], leg: number): number {
  const total = legs.reduce((sum, row) => sum + Number(row.fee), 0);
  const row = legs.find((r) => Number(r.leg) === leg);
  if (!row || total <= 0) return 0;
  return Math.floor((pool * Number(row.fee)) / total);
}

/** A rider who bought merchandise advances its cost. Only the delivery part
 * belongs in the revenue split between transport providers. */
function relayLegShare(order:Row,pool:number,legs:Row[],leg:number) {
  const goods = order.store_id && order.funds_model!==MERCHANT_MODEL
    ? Math.min(pool,Math.max(0,Number(order.final_total??order.estimated_total)-Number(order.delivery_fee))) : 0;
  return (leg===1 ? goods : 0)+shareOf(pool-goods,legs,leg);
}

/** Pays one leg once. A boda leg goes to the rider's wallet, the matatu leg to the operator's.
 * On a merchant-funded store order the money moves through the ledger from the order's escrow. */
async function payLeg(order: Row, leg: Row, amount: number, actorId: string): Promise<number> {
  if (leg.paid_at) return Number(leg.paid_amount ?? 0);
  if (amount > 0 && !leg.provider_id) throw new Error("Relay leg has no provider to pay");
  const environment = order.environment === "sandbox" ? "sandbox" : "live";
  const providerId = String(leg.provider_id);
  const isBoda = leg.kind === "boda";
  const relayWalletReady = !isBoda && amount > 0 && await hasTable("provider_wallets");
  if (relayWalletReady) await ensureProviderWorkWallet("relay", providerId, environment);
  const hasSettlement = await hasColumn("order_relay_legs", "settlement_status");
  const mark = {
    sql: hasSettlement
      ? "UPDATE order_relay_legs SET paid_amount = ?, paid_at = datetime('now'), settlement_status = 'settled', settlement_error = NULL, settlement_attempts = COALESCE(settlement_attempts, 0) + 1 WHERE id = ? AND paid_at IS NULL"
      : "UPDATE order_relay_legs SET paid_amount = ?, paid_at = datetime('now') WHERE id = ? AND paid_at IS NULL",
    args: [amount, String(leg.id)],
  };
  if (amount <= 0) {
    await db.execute(mark);
    return 0;
  }
  const relayWalletStatements = isBoda
      ? [
          { sql: `UPDATE riders SET ${environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"} = ${environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"} + ?, updated_at = datetime('now') WHERE user_id = ?`, args: [amount, providerId] },
          requireChangedRow,
        ]
      : relayWalletReady
        ? [
            { sql: "UPDATE provider_wallets SET balance=balance+?, updated_at=datetime('now') WHERE provider_type='relay' AND provider_id=? AND environment=?", args: [amount, providerId, environment] },
            requireChangedRow,
            {
              sql: `INSERT INTO provider_wallet_ledger
                    (id, provider_type, provider_id, environment, kind, amount, balance_after, reference_type, reference_id, idempotency_key, actor_id, note)
                    SELECT ?, 'relay', ?, ?, 'earning', ?, balance, 'relay_leg', ?, ?, ?, 'Relay parcel carried by matatu'
                    FROM provider_wallets WHERE provider_type='relay' AND provider_id=? AND environment=?`,
              args: [newId("pwl"), providerId, environment, amount, String(leg.id), `relay-leg:${String(leg.id)}`, userActor(actorId) ?? null, providerId, environment],
            },
          ]
        : [
            { sql: `UPDATE users SET ${environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"} = ${environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"} + ?, updated_at = datetime('now') WHERE id = ?`, args: [amount, providerId] },
            requireChangedRow,
            { sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, order_id, note, actor_id, environment) SELECT ?, id, 'adjustment', ?, ${environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance"}, ?, 'Relay parcel carried by matatu', ?, ? FROM users WHERE id = ?`, args: [newId("wl"), amount, String(order.id), userActor(actorId) ?? null, environment, providerId] },
          ];
  try {
    if (order.funds_model === MERCHANT_MODEL) {
      const result = await postLedgerTransaction({
        kind: "relay_leg_paid",
        idempotencyKey: `relay-leg:${String(leg.id)}`,
        environment,
        referenceType: "order",
        referenceId: String(order.id),
        actorId: userActor(actorId),
        postings: [
          { ownerType: "order", ownerId: String(order.id), purpose: "settlement_escrow", environment, amount: -amount },
          isBoda
            ? { ownerType: "rider", ownerId: providerId, purpose: "earnings_available", environment, amount }
            : relayWalletReady
              ? { ownerType: "provider", ownerId: providerId, purpose: "relay_work_wallet", environment, amount }
              : { ownerType: "customer", ownerId: providerId, purpose: "wallet_payable", environment, amount },
        ],
        additionalStatements: [mark, requireChangedRow, ...relayWalletStatements],
      });
      if (!result.duplicate) return amount;
      const existing = (await db.execute({ sql: "SELECT paid_amount FROM order_relay_legs WHERE id=?", args: [String(leg.id)] })).rows[0];
      return Number(existing?.paid_amount ?? 0);
    }
    await executeBatch([mark, requireChangedRow, ...relayWalletStatements]);
    return amount;
  } catch (error) {
    const current = (await db.execute({ sql: "SELECT paid_at,paid_amount FROM order_relay_legs WHERE id=?", args: [String(leg.id)] })).rows[0];
    if (current?.paid_at) return Number(current.paid_amount ?? 0);
    if (hasSettlement) {
      await db.execute({
        sql: "UPDATE order_relay_legs SET settlement_status = 'retry_pending', settlement_error = ?, settlement_attempts = COALESCE(settlement_attempts, 0) + 1 WHERE id = ? AND paid_at IS NULL",
        args: [error instanceof Error ? error.message.slice(0, 500) : String(error).slice(0, 500), String(leg.id)],
      }).catch(() => {});
    }
    throw error;
  }
}

async function payLegAtHandoff(orderId: string, legNumber: number, actorId: string): Promise<{ settled: boolean; pending: boolean; error?: string }> {
  const order = (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order || order.payment_rail !== "escrow" || !(await getRelaySettings()).releasePerLeg) return { settled: false, pending: false };
  const legs = boughtLegs(await relayLegs(String(order.id)), await relayRow(String(order.id)));
  const leg = legs.find((row) => Number(row.leg) === legNumber);
  if (!leg) return { settled: false, pending: false };
  try {
    await payLeg(order, leg, relayLegShare(order, await relayPayoutPool(order), legs, legNumber), actorId);
    return { settled: true, pending: false };
  } catch (err) {
    // Physical custody is already durably recorded — never undo custody to repair finance.
    const message = err instanceof Error ? err.message : String(err);
    await logOrderEvent(orderId, `Leg ${legNumber} settlement queued for retry (${message.slice(0, 120)})`, actorId).catch(() => {});
    return { settled: false, pending: true, error: message };
  }
}

/** Idempotent recovery for any relay legs or station-collected orders whose physical custody completed
 * while financial settlement failed or remained pending. Never re-pays a settled leg. */
export async function retryPendingRelaySettlement(orderId: string, actorId: string): Promise<{
  orderId: string;
  legsSettled: number;
  orderSettled: boolean;
  remainingPending: number;
}> {
  const order = await orderRow(orderId);
  if (!order) throw new RelayError(404, "not_found", "Order not found.");
  const all = await relayLegs(orderId);
  if (!all.length) throw new RelayError(404, "not_relayed", "This order is not a relay order.");
  const relay = await relayRow(orderId);
  const legs = boughtLegs(all, relay);
  let legsSettled = 0;
  let orderSettled = false;

  // If the customer already collected at station/stage, finish the full collected settlement idempotently.
  if (relay?.released_at && relay.released_to === "customer" && order.stage !== "Settle") {
    const res = await finishCollectedOrder(orderId, actorId);
    orderSettled = res.settled;
  } else if (order.payment_rail === "escrow") {
    const pool = await relayPayoutPool(order);
    const last = legs.find((row) => Number(row.leg) === 3);
    let paid = legs.filter((r) => r.paid_at).reduce((s, r) => s + Number(r.paid_amount ?? 0), 0);
    for (const leg of legs) {
      if (leg.paid_at || leg.status !== "done") continue;
      const share = !last && Number(leg.leg) === 2
        ? Math.max(0, pool - paid)
        : Number(leg.leg) === 3
          ? Math.max(0, pool - paid)
          : relayLegShare(order, pool, legs, Number(leg.leg));
      const amount = await payLeg(order, { ...leg, provider_id: leg.provider_id ?? (Number(leg.leg) === 3 ? order.rider_id : null) }, share, actorId);
      paid += amount;
      legsSettled += 1;
    }
  }
  const refreshed = boughtLegs(await relayLegs(orderId), relay);
  const remainingPending = refreshed.filter((l) => l.status === "done" && !l.paid_at).length;
  return { orderId, legsSettled, orderSettled, remainingPending };
}

/** At settle: pays any leg not paid at its handoff, then the last rider (if
 * the customer bought the last leg) the rest of the pool. A merchant-funded
 * order's leftover escrow goes to the platform, as a normal settle does. */
export async function settleRelayPayouts(order: Row, pool: number, actorId: string): Promise<boolean> {
  const all = await relayLegs(String(order.id));
  if (!all.length) return false;
  const relay = await relayRow(String(order.id));
  const legs = boughtLegs(all, relay);
  const last = legs.find((row) => Number(row.leg) === 3);
  let paid = 0;
  for (const leg of legs.filter((row) => Number(row.leg) < 3)) {
    // Without a last leg, the matatu leg takes what's left so the pool is paid out exactly.
    const share = !last && Number(leg.leg) === 2 ? Math.max(0, pool - paid) : relayLegShare(order,pool, legs, Number(leg.leg));
    paid += leg.paid_at ? Number(leg.paid_amount ?? 0) : await payLeg(order, leg, share, actorId);
  }
  if (last) {
    await payLeg(order, { ...last, provider_id: last.provider_id ?? order.rider_id }, Math.max(0, pool - paid), actorId);
    await db.execute({ sql: "UPDATE order_relay_legs SET status = 'done', handed_over_at = datetime('now') WHERE id = ?", args: [String(last.id)] });
  }
  if (order.funds_model === MERCHANT_MODEL) await closeMerchantEscrow(order, actorId);
  else if(order.store_id) await releaseLegacyReserve(order,await reservedFare(String(order.id)));
  return true;
}

async function closeMerchantEscrow(order: Row, actorId: string): Promise<void> {
  const environment = order.environment === "sandbox" ? "sandbox" : "live";
  const orderId = String(order.id);
  const escrow = await ledgerBalance({ ownerType: "order", ownerId: orderId, purpose: "settlement_escrow", environment });
  const statements = [
    { sql: "UPDATE order_budgets SET status = 'closed', updated_at = datetime('now') WHERE order_id = ?", args: [orderId] },
    { sql: "DELETE FROM rider_order_locks WHERE order_id = ?", args: [orderId] },
  ];
  if (escrow > 0) {
    await postLedgerTransaction({
      kind: "merchant_order_settled",
      idempotencyKey: `merchant-order:${orderId}:settle`,
      environment,
      referenceType: "order",
      referenceId: orderId,
      actorId: userActor(actorId),
      postings: [
        { ownerType: "order", ownerId: orderId, purpose: "settlement_escrow", environment, amount: -escrow },
        { ownerType: "platform", ownerId: "peebee", purpose: "order_revenue", environment, amount: escrow },
      ],
      additionalStatements: statements,
    });
  } else {
    for (const statement of statements) await db.execute(statement);
  }
}

// ---------------------------------------------------------------------------
// Handoffs
// ---------------------------------------------------------------------------

export class RelayError extends Error {
  constructor(public status: 400 | 403 | 404 | 409 | 429, public code: string, message: string) {
    super(message);
  }
}

export type BagPropagationResult = {
  total: number;
  succeeded: number;
  failed: Array<{ orderId: string; error: string }>;
  partialException: boolean;
};

// ---------------------------------------------------------------------------
// A multi-store bag on a relay: every store's order has its own legs, but they
// travel together. A handoff made with any one of their codes moves all of them,
// and the people involved hear about it once. Any partial failure is recorded in
// relay_bag_transitions and parcel_incidents rather than silently swallowed.
// ---------------------------------------------------------------------------

const alongForTheRide = new AsyncLocalStorage<true>();

/** A notification, sent once per bag: orders that move along with another stay quiet. */
function tell(userId: string, payload: Parameters<typeof notifyUser>[1]): Promise<void> {
  return alongForTheRide.getStore() ? Promise.resolve() : notifyUser(userId, payload);
}

/** The other orders of the same bag riding this relay — scoped to the same customer and environment. */
export async function relayMates(orderId: string): Promise<string[]> {
  if (!(await hasColumn("orders", "delivery_bundle_id"))) return [];
  const rows = (await db.execute({
    sql: `SELECT o.id FROM orders o JOIN orders me ON me.id = ?
          WHERE me.delivery_bundle_id IS NOT NULL AND o.delivery_bundle_id = me.delivery_bundle_id AND o.id != me.id
            AND o.customer_id = me.customer_id AND o.environment = me.environment
            AND o.stage != 'Cancelled' AND EXISTS (SELECT 1 FROM order_relay_legs l WHERE l.order_id = o.id)
          ORDER BY o.created_at, o.id`,
    args: [orderId],
  })).rows as Row[];
  return rows.map((row) => String(row.id));
}

/** Repeats a handoff for the bag's other orders (only from the first call, never from theirs).
 * Records durable transition state and opens a bag_partial_exception incident on any partial failure. */
async function alongWithMates(
  orderId: string,
  action: string,
  actorId: string,
  step: (mateId: string) => Promise<unknown>,
): Promise<BagPropagationResult | undefined> {
  if (alongForTheRide.getStore()) return undefined;
  const mates = await relayMates(orderId);
  if (!mates.length) return undefined;
  const lead = await orderRow(orderId);
  const bundleId = lead?.delivery_bundle_id ? String(lead.delivery_bundle_id) : orderId;
  const env = lead?.environment === "sandbox" ? "sandbox" : "live";
  const trackTransitions = await hasTable("relay_bag_transitions");
  const transitionId = newId("rbt");
  if (trackTransitions) {
    await db.execute({
      sql: `INSERT INTO relay_bag_transitions (id, bundle_id, lead_order_id, action, status, total_children, succeeded_children, actor_id)
            VALUES (?, ?, ?, ?, 'in_progress', ?, 1, ?)`,
      args: [transitionId, bundleId, orderId, action, mates.length + 1, actorId],
    }).catch(() => {});
  }
  const failed: Array<{ orderId: string; error: string }> = [];
  let succeeded = 1; // lead order already succeeded
  for (const mateId of mates) {
    try {
      await alongForTheRide.run(true, () => step(mateId));
      succeeded += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      failed.push({ orderId: mateId, error: msg });
      console.warn(`Relay bag order ${mateId} didn't follow ${orderId} (${action}):`, msg);
    }
  }
  const partialException = failed.length > 0;
  if (trackTransitions) {
    await db.execute({
      sql: `UPDATE relay_bag_transitions SET status = ?, succeeded_children = ?, failed_children_json = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [partialException ? "partial_exception" : "completed", succeeded, failed.length ? JSON.stringify(failed) : null, transitionId],
    }).catch(() => {});
  }
  if (partialException && (await hasTable("parcel_incidents"))) {
    await db.execute({
      sql: `INSERT INTO parcel_incidents (id, order_id, environment, kind, status, custodian_type, custodian_id, reported_by, evidence_json, notes)
            VALUES (?, ?, ?, 'bag_partial_exception', 'open', 'unknown', ?, ?, ?, ?)`,
      args: [
        newId("pinc"),
        orderId,
        env,
        actorId,
        actorId,
        JSON.stringify({ bundleId, action, transitionId, failed }),
        `Multi-store bag ${bundleId} partial exception during ${action}: ${failed.length} of ${mates.length + 1} child orders failed.`,
      ],
    }).catch(() => {});
  }
  return { total: mates.length + 1, succeeded, failed, partialException };
}

const legOf = async (orderId: string, leg: number) =>
  (await db.execute({ sql: "SELECT * FROM order_relay_legs WHERE order_id = ? AND leg = ?", args: [orderId, leg] })).rows[0] as Row | undefined;

async function logOrderEvent(orderId: string, note: string, actorId: string) {
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Deliver', ?, ?)",
    args: [newId("evt"), orderId, note, actorId],
  });
}

async function setCustodyState(orderId: string, state: string): Promise<void> {
  if (!(await hasColumn("orders", "parcel_custody_state"))) return;
  await db.execute({
    sql: "UPDATE orders SET parcel_custody_state = ?, updated_at = datetime('now') WHERE id = ?",
    args: [state, orderId],
  }).catch(() => {});
}

async function assertUserNotSuspended(userId: string): Promise<void> {
  const row = (await db.execute({ sql: "SELECT status FROM users WHERE id = ?", args: [userId] })).rows[0] as Row | undefined;
  if (!row || row.status === "suspended") {
    throw new RelayError(403, "account_suspended", "Your account is suspended. Contact support.");
  }
}

async function assertOrderMatchesWorld(order: Row | undefined): Promise<Row> {
  if (!order) throw new RelayError(404, "not_found", "Order not found.");
  const currentEnv = await getPlatformEnvironment();
  const orderEnv = order.environment === "sandbox" ? "sandbox" : "live";
  if (orderEnv !== currentEnv) throw new RelayError(404, "not_found", "Order not found.");
  return order;
}

/** Records a failed code attempt and blocks brute-force guessing once attempts reach maxCodeAttempts. */
async function recordFailedCodeAttempt(
  table: "order_relay_legs" | "order_relay",
  whereCol: "id" | "order_id",
  whereVal: string,
  attemptCol: "handoff_code_attempts" | "collect_code_attempts" | "release_code_attempts",
): Promise<void> {
  if (!(await hasColumn(table, attemptCol))) return;
  const { maxCodeAttempts } = await getRelaySettings();
  await db.execute({
    sql: `UPDATE ${table} SET ${attemptCol} = COALESCE(${attemptCol}, 0) + 1 WHERE ${whereCol} = ?`,
    args: [whereVal],
  });
  const row = (await db.execute({
    sql: `SELECT ${attemptCol} AS attempts FROM ${table} WHERE ${whereCol} = ?`,
    args: [whereVal],
  })).rows[0] as Row | undefined;
  if (Number(row?.attempts ?? 0) >= maxCodeAttempts) {
    throw new RelayError(429, "too_many_attempts", "Too many wrong code attempts. Contact support or request a fresh code.");
  }
}

async function assertCodeNotLockedOrExpired(
  row: Row,
  attemptCol: "handoff_code_attempts" | "collect_code_attempts" | "release_code_attempts",
): Promise<void> {
  const { maxCodeAttempts } = await getRelaySettings();
  if (row[attemptCol] != null && Number(row[attemptCol]) >= maxCodeAttempts) {
    throw new RelayError(429, "too_many_attempts", "Too many wrong code attempts. Contact support or request a fresh code.");
  }
  if (row.handoff_code_expires_at) {
    const exp = Date.parse(String(row.handoff_code_expires_at).replace(" ", "T") + (String(row.handoff_code_expires_at).includes("Z") ? "" : "Z"));
    if (Number.isFinite(exp) && Date.now() > exp) {
      throw new RelayError(400, "code_expired", "This handoff code has expired. Request a fresh code.");
    }
  }
}

/** Rotates handoff/release codes on last-mile rider reassignment so a previous rider cannot reuse a stale code. */
export async function rotateRelayCodesOnReassign(orderId: string): Promise<void> {
  const relay = await relayRow(orderId);
  const freshCode = newHandoffCode();
  const hasRevoked = await hasColumn("order_relay_legs", "handoff_code_revoked_at");
  const hasRelAttempts = await hasColumn("order_relay", "release_code_attempts");
  if (relay?.drop_mode === "station") {
    await db.execute({
      sql: hasRelAttempts
        ? "UPDATE order_relay SET release_code = ?, release_code_attempts = 0 WHERE order_id = ? AND released_at IS NULL"
        : "UPDATE order_relay SET release_code = ? WHERE order_id = ? AND released_at IS NULL",
      args: [freshCode, orderId],
    });
  } else {
    await db.execute({
      sql: hasRevoked
        ? "UPDATE order_relay_legs SET handoff_code = ?, handoff_code_attempts = 0, handoff_code_revoked_at = datetime('now') WHERE order_id = ? AND leg = 2 AND status IN ('in_transit', 'arrived')"
        : "UPDATE order_relay_legs SET handoff_code = ? WHERE order_id = ? AND leg = 2 AND status IN ('in_transit', 'arrived')",
      args: [freshCode, orderId],
    });
  }
}

/** Safely releases an uncollected last-mile relay leg when the assigned rider cancels BEFORE collecting the parcel.
 * Keeps orders.stage = 'Deliver', rotates handoff/release codes, and returns leg 3 to 'open'. */
export async function releaseUncollectedLastMileLeg(orderId: string, riderId: string): Promise<boolean> {
  const leg3 = await legOf(orderId, 3);
  if (!leg3 || leg3.provider_id !== riderId || leg3.status !== "assigned") return false;
  const changes = await executeBatch([
    {
      sql: "UPDATE order_relay_legs SET status = 'open', provider_id = NULL WHERE id = ? AND status = 'assigned' AND provider_id = ?",
      args: [String(leg3.id), riderId],
    },
    {
      sql: "UPDATE orders SET rider_id = NULL, updated_at = datetime('now') WHERE id = ? AND rider_id = ? AND stage = 'Deliver'",
      args: [orderId, riderId],
    },
  ]);
  if (!changes[0] || !changes[1]) return false;
  await rotateRelayCodesOnReassign(orderId);
  await logOrderEvent(orderId, "Last-mile rider released uncollected pickup — code rotated and leg reopened", riderId);
  return true;
}

export async function approvedOperator(userId: string): Promise<Row | null> {
  if (!(await relayReady())) return null;
  const row = (await db.execute({
    sql: `SELECT ro.* FROM relay_operators ro JOIN users u ON u.id = ro.user_id
          WHERE ro.user_id = ? AND ro.status = 'approved' AND COALESCE(u.status, 'active') != 'suspended'`,
    args: [userId],
  })).rows[0] as Row | undefined;
  return row ?? null;
}

/** Allows a suspended operator to retain scoped read/handover access ONLY for parcels already in their physical custody. */
export async function operatorWithActiveCustody(userId: string): Promise<Row | null> {
  if (!(await relayReady())) return null;
  const row = (await db.execute({
    sql: `SELECT ro.* FROM relay_operators ro
          WHERE ro.user_id = ? AND EXISTS (
            SELECT 1 FROM order_relay_legs l JOIN orders o ON o.id = l.order_id
            WHERE l.leg = 2 AND l.provider_id = ro.user_id AND l.status IN ('in_transit', 'arrived') AND o.environment = ?
          )`,
    args: [userId, await getPlatformEnvironment()],
  })).rows[0] as Row | undefined;
  return row ?? null;
}

/** Handoff 1: the matatu operator enters the first rider's code and takes the parcel. */
export async function receiveAtMatatu(operatorId: string, code: string): Promise<{ orderId: string; settlementPending?: boolean; bagStatus?: BagPropagationResult }> {
  const operator = await approvedOperator(operatorId);
  if (!operator) throw new RelayError(403, "not_operator", "Only an approved matatu operator can receive relay parcels.");
  const route = (await db.execute({ sql: "SELECT active FROM relay_routes WHERE id = ?", args: [String(operator.route_id)] })).rows[0] as Row | undefined;
  if (!route || !route.active) throw new RelayError(403, "route_inactive", "Your assigned relay route is currently inactive.");
  const currentEnv = await getPlatformEnvironment();
  const leg1 = (await db.execute({
    sql: `SELECT l.*, o.rider_id, o.stage, o.customer_id, o.environment, o.payment_rail
          FROM order_relay_legs l JOIN orders o ON o.id = l.order_id
          WHERE l.leg = 1 AND l.status != 'done' AND l.handoff_code = ? AND l.route_id = ? AND o.environment = ?`,
    args: [code.trim(), String(operator.route_id), currentEnv],
  })).rows[0] as Row | undefined;
  if (!leg1) throw new RelayError(404, "code_not_found", "That code doesn't match a parcel for your route.");
  await assertCodeNotLockedOrExpired(leg1, "handoff_code_attempts");
  if (leg1.stage !== "Deliver" || !leg1.rider_id) {
    throw new RelayError(409, "not_on_the_way", "The rider hasn't set off with this parcel yet.");
  }
  const orderId = String(leg1.order_id);
  const firstRider = String(leg1.rider_id);
  // A bag from several stores goes on the matatu whole: the rider has collected from every store.
  if (!alongForTheRide.getStore()) {
    for (const mateId of await relayMates(orderId)) {
      const mate = (await db.execute({ sql: "SELECT stage, rider_id FROM orders WHERE id = ?", args: [mateId] })).rows[0] as Row | undefined;
      if (mate && (mate.stage !== "Deliver" || mate.rider_id !== leg1.rider_id)) {
        throw new RelayError(409, "bag_not_complete", "The rider hasn't collected from every store in this bag yet.");
      }
    }
  }
  const relay = await relayRow(orderId);
  const toStation = relay?.drop_mode === "station";
  const clearLocation = (await hasColumn("orders", "rider_location_updated_at"))
    ? ", rider_lat = NULL, rider_lng = NULL, rider_location_updated_at = NULL" : "";
  const changes = await executeBatch([
    {
      sql: `UPDATE order_relay_legs SET status = 'done', provider_id = ?, handed_over_at = datetime('now'), handed_over_to = ?
            WHERE id = ? AND status != 'done'`,
      args: [firstRider, operatorId, String(leg1.id)],
    },
    {
      sql: `UPDATE order_relay_legs SET status = 'in_transit', provider_id = ?, started_at = datetime('now')
            WHERE order_id = ? AND leg = 2 AND EXISTS (SELECT 1 FROM order_relay_legs WHERE id = ? AND handed_over_to = ?)`,
      args: [operatorId, orderId, String(leg1.id), operatorId],
    },
    // A stage drop opens the last leg now; a station drop opens it once the parcel is at the station.
    {
      sql: `UPDATE order_relay_legs SET status = 'open' WHERE order_id = ? AND leg = 3 AND status = 'waiting' AND ${toStation ? "0" : "1"}`,
      args: [orderId],
    },
    {
      sql: `UPDATE orders SET rider_id = NULL${clearLocation}, updated_at = datetime('now') WHERE id = ? AND rider_id = ?`,
      args: [orderId, firstRider],
    },
    // A store order's first rider is free for their next shop.
    { sql: "DELETE FROM rider_order_locks WHERE rider_id = ? AND order_id = ?", args: [firstRider, orderId] },
  ]);
  if (!changes[0]) throw new RelayError(409, "already_received", "This parcel has already been handed over.");
  await setCustodyState(orderId, "with_operator");
  await logOrderEvent(orderId, `Parcel handed to matatu ${operator.vehicle_plate} at ${leg1.to_name}`, operatorId);
  const payout = await payLegAtHandoff(orderId, 1, operatorId);

  const notes: Promise<unknown>[] = [
    tell(firstRider, { title: "Handoff confirmed", body: `The matatu took the parcel at ${leg1.to_name}. You're free for your next job.`, url: "/", tag: `relay-${orderId}` }),
  ];
  if (leg1.customer_id) {
    notes.push(tell(String(leg1.customer_id), {
      title: "Your parcel is on the matatu",
      body: toStation
        ? `It left ${leg1.to_name} for the petrol station near you.`
        : `It left ${leg1.to_name}. A rider will bring it to your door.`,
      url: `/orders/${orderId}`,
      tag: `order-${orderId}`,
    }));
  }
  await Promise.allSettled([...notes, ...(toStation ? [] : [notifyRidersOfLastMile(orderId)])]);
  const bagStatus = await alongWithMates(orderId, "receive_matatu", operatorId, async (mateId) => {
    const mateLeg = await legOf(mateId, 1);
    if (mateLeg?.handoff_code) await receiveAtMatatu(operatorId, String(mateLeg.handoff_code));
  });
  return { orderId, ...(payout.pending ? { settlementPending: true } : {}), ...(bagStatus ? { bagStatus } : {}) };
}

/** Riders near the drop stage hear about the last-mile leg as soon as the parcel is on the matatu. */
async function notifyRidersOfLastMile(orderId: string): Promise<void> {
  const leg3 = (await db.execute({
    sql: "SELECT l.*, o.environment FROM order_relay_legs l JOIN orders o ON o.id = l.order_id WHERE l.order_id = ? AND l.leg = 3",
    args: [orderId],
  })).rows[0] as Row | undefined;
  if (!leg3) return;
  const { lastMileRadiusKm } = await getRelaySettings();
  const atStation = (await relayRow(orderId))?.drop_mode === "station";
  await primeDemoAccounts();
  const riders = (await db.execute(`SELECT user_id, stage_lat, stage_lng FROM riders WHERE verified = 1 AND is_online = 1 AND stage_lat IS NOT NULL AND stage_lng IS NOT NULL AND ${ridersForThisWorld("user_id")}`)).rows as Row[];
  const near = riders
    .filter((r) => haversineKm(Number(r.stage_lat), Number(r.stage_lng), Number(leg3.from_lat), Number(leg3.from_lng)) <= lastMileRadiusKm)
    .slice(0, 25);
  await Promise.allSettled(near.map((r) => tell(String(r.user_id), {
    title: "Relay pickup near you",
    body: atStation
      ? `Collect a parcel at ${leg3.from_name} and deliver ${leg3.distance_km} km.`
      : `Meet a matatu at ${leg3.from_name} and deliver ${leg3.distance_km} km.`,
    url: "/",
    tag: `relay-open-${orderId}`,
  })));
}

/** A rider takes the last-mile leg. They become the order's rider straight away
 * but can't arrive or take the PIN until they've collected the parcel. */
async function claimLastMileOne(riderId: string, legId: string, opts: { demo?: boolean } = {}): Promise<{ orderId: string }> {
  const leg = (await db.execute({
    sql: "SELECT l.*, o.environment FROM order_relay_legs l JOIN orders o ON o.id = l.order_id WHERE l.id = ? AND l.leg = 3",
    args: [legId],
  })).rows[0] as Row | undefined;
  if (!leg) throw new RelayError(404, "not_found", "This relay pickup no longer exists.");
  if (!opts.demo) {
    const currentEnv = await getPlatformEnvironment();
    const legEnv = leg.environment === "sandbox" ? "sandbox" : "live";
    if (legEnv !== currentEnv) throw new RelayError(404, "not_found", "This relay pickup no longer exists.");
    await assertUserNotSuspended(riderId);
  }
  if (leg.status !== "open") throw new RelayError(409, "already_claimed", "Another rider already took this pickup.");
  const rider = (await db.execute({ sql: "SELECT verified, is_online, stage_lat, stage_lng FROM riders WHERE user_id = ?", args: [riderId] })).rows[0] as Row | undefined;
  if (!rider?.verified) throw new RelayError(403, "not_verified", "Only verified riders can take relay pickups.");
  // A sandbox demo rider stays offline (so live matching never sees it) and has no range.
  // The bag's other orders follow the rider who took the first (who is now, of course, busy).
  const following = !!alongForTheRide.getStore();
  if (!opts.demo && !following && !rider.is_online) throw new RelayError(409, "not_online", "Go online to take jobs.");
  if (!opts.demo && !following && rider.stage_lat != null && rider.stage_lng != null) {
    const distanceKm = haversineKm(Number(rider.stage_lat), Number(rider.stage_lng), Number(leg.from_lat), Number(leg.from_lng));
    if (beyondRiderRange(distanceKm, await riderRangeKm(riderId))) throw new RelayError(403, "out_of_range", "This pickup is outside your range.");
  }
  const orderId = String(leg.order_id);
  const environment = String(leg.environment);
  const changes = await executeBatch([
    {
      sql: `UPDATE orders SET rider_id = ?, updated_at = datetime('now')
            WHERE id = ? AND rider_id IS NULL AND stage = 'Deliver'
            AND (? OR NOT EXISTS (SELECT 1 FROM orders busy WHERE busy.rider_id = ? AND busy.environment = ? AND busy.stage NOT IN ('Settle', 'Cancelled')))`,
      args: [riderId, orderId, following ? 1 : 0, riderId, environment],
    },
    {
      sql: `UPDATE order_relay_legs SET status = 'assigned', provider_id = ?
            WHERE id = ? AND status = 'open' AND EXISTS (SELECT 1 FROM orders WHERE id = ? AND rider_id = ?)`,
      args: [riderId, legId, orderId, riderId],
    },
  ]);
  if (!changes[0] || !changes[1]) {
    throw new RelayError(409, "rider_unavailable", "This pickup is gone, or you already have an active job.");
  }
  await logOrderEvent(orderId, `Last-mile rider assigned to meet the matatu at ${leg.from_name}`, riderId);
  const operatorLeg = (await db.execute({ sql: "SELECT provider_id FROM order_relay_legs WHERE order_id = ? AND leg = 2", args: [orderId] })).rows[0] as Row | undefined;
  if (operatorLeg?.provider_id) {
    await tell(String(operatorLeg.provider_id), {
      title: "Rider coming for a parcel",
      body: `A rider will meet you at ${leg.from_name} to collect it.`,
      url: "/relay",
      tag: `relay-${orderId}`,
    }).catch(() => {});
  }
  return { orderId };
}

/** Handoff 2: the last rider enters the operator's code and takes the parcel. */
async function collectFromMatatuOne(riderId: string, legId: string, code: string): Promise<{ orderId: string; settlementPending?: boolean }> {
  const leg3 = (await db.execute({ sql: "SELECT * FROM order_relay_legs WHERE id = ? AND leg = 3", args: [legId] })).rows[0] as Row | undefined;
  if (!leg3) throw new RelayError(404, "not_found", "This relay pickup no longer exists.");
  if (leg3.provider_id !== riderId || leg3.status !== "assigned") {
    throw new RelayError(403, "not_your_pickup", "This pickup isn't assigned to you.");
  }
  const orderId = String(leg3.order_id);
  const order = await assertOrderMatchesWorld(await orderRow(orderId));
  const relay = await relayRow(orderId);
  if (relay?.drop_mode === "station") return collectFromStation(riderId, leg3, relay, code);
  const leg2 = (await db.execute({ sql: "SELECT * FROM order_relay_legs WHERE order_id = ? AND leg = 2", args: [orderId] })).rows[0] as Row | undefined;
  if (!leg2 || !["in_transit", "arrived"].includes(String(leg2.status))) {
    throw new RelayError(409, "not_on_matatu", "The parcel isn't on the matatu yet.");
  }
  await assertCodeNotLockedOrExpired(leg2, "handoff_code_attempts");
  if (String(leg2.handoff_code) !== code.trim()) {
    await recordFailedCodeAttempt("order_relay_legs", "id", String(leg2.id), "handoff_code_attempts");
    throw new RelayError(400, "code_mismatch", "That code doesn't match. Ask the matatu operator for theirs.");
  }
  const changes = await executeBatch([
    {
      sql: `UPDATE order_relay_legs SET status = 'done', handed_over_at = datetime('now'), handed_over_to = ?
            WHERE id = ? AND status IN ('in_transit', 'arrived')`,
      args: [riderId, String(leg2.id)],
    },
    {
      sql: "UPDATE order_relay_legs SET status = 'in_transit', started_at = datetime('now') WHERE id = ? AND status = 'assigned' AND provider_id = ?",
      args: [legId, riderId],
    },
  ]);
  if (!changes[0]) throw new RelayError(409, "already_collected", "This parcel was already collected.");
  await setCustodyState(orderId, "with_last_rider");
  await logOrderEvent(orderId, `Last-mile rider collected the parcel from the matatu at ${leg3.from_name}`, riderId);
  const payout = await payLegAtHandoff(orderId, 2, riderId);
  if (order.customer_id) {
    await tell(String(order.customer_id), {
      title: "Your parcel is on the last stretch",
      body: "A rider collected it from the matatu and is bringing it to you.",
      url: `/orders/${orderId}`,
      tag: `order-${orderId}`,
    }).catch(() => {});
  }
  return { orderId, ...(payout.pending ? { settlementPending: true } : {}) };
}

// ---------------------------------------------------------------------------
// Petrol-station drop
// ---------------------------------------------------------------------------

export type StationStaff = { kind: "attendant" | "manager"; id: string; outletId: string; name: string };

async function orderRow(orderId: string): Promise<Row> {
  return (await db.execute({ sql: "SELECT * FROM orders WHERE id = ?", args: [orderId] })).rows[0] as Row;
}

/** The matatu drops the parcel: the attendant enters the operator's code and keeps it in the shop. */
async function receiveAtStationOne(staff: StationStaff, code: string): Promise<{ orderId: string; settlementPending?: boolean }> {
  const currentEnv = await getPlatformEnvironment();
  const isDemoOutlet = staff.outletId.startsWith(DEMO_OUTLET_PREFIX);
  const outlet = (await db.execute({
    sql: "SELECT * FROM fuel_station_outlets WHERE id = ?",
    args: [staff.outletId],
  })).rows[0] as Row | undefined;
  if (!outlet) throw new RelayError(403, "station_not_found", "Station outlet not found.");
  const allowedModes = currentEnv === "sandbox" ? [RELAY_DROP_LIVE, RELAY_DROP_SANDBOX] : [RELAY_DROP_LIVE];
  if (!allowedModes.includes(Number(outlet.relay_drop)) || (!isDemoOutlet && outlet.status !== "active")) {
    throw new RelayError(403, "station_not_eligible", "This station is not currently accepting new relay parcels in this environment.");
  }
  if (outlet.relay_max_parcels != null && Number(outlet.relay_max_parcels) > 0) {
    const heldCount = Number((await db.execute({
      sql: "SELECT COUNT(*) AS n FROM order_relay r JOIN orders o ON o.id = r.order_id WHERE r.outlet_id = ? AND r.held_at IS NOT NULL AND r.released_at IS NULL AND o.environment = ?",
      args: [staff.outletId, currentEnv],
    })).rows[0]?.n ?? 0);
    if (heldCount >= Number(outlet.relay_max_parcels)) {
      throw new RelayError(409, "station_at_capacity", "This station has reached its parcel storage capacity.");
    }
  }
  const leg2 = (await db.execute({
    sql: `SELECT l.*, r.last_mile, r.outlet_id FROM order_relay_legs l
          JOIN order_relay r ON r.order_id = l.order_id
          JOIN orders o ON o.id = l.order_id
          WHERE l.leg = 2 AND l.status IN ('in_transit', 'arrived') AND l.handoff_code = ? AND r.drop_mode = 'station' AND r.outlet_id = ? AND o.environment = ?`,
    args: [code.trim(), staff.outletId, currentEnv],
  })).rows[0] as Row | undefined;
  if (!leg2) throw new RelayError(404, "code_not_found", "That code doesn't match a parcel coming to this station.");
  await assertCodeNotLockedOrExpired(leg2, "handoff_code_attempts");
  const orderId = String(leg2.order_id);
  const meeting = await relayRow(orderId);
  if (meeting?.meet_stage_id && !meeting.missed_at) {
    throw new RelayError(409, "meeting_customer", `This parcel is for the customer to collect from the matatu at ${meeting.meet_stage_name}.`);
  }
  const holder = `${staff.kind}:${staff.id}`;
  const changes = await executeBatch([
    {
      sql: "UPDATE order_relay_legs SET status = 'done', handed_over_at = datetime('now'), handed_over_to = ? WHERE id = ? AND status IN ('in_transit', 'arrived')",
      args: [holder, String(leg2.id)],
    },
    { sql: "UPDATE order_relay SET held_at = datetime('now'), held_by = ? WHERE order_id = ? AND held_at IS NULL", args: [holder, orderId] },
    // Door delivery is already paid for: the rider is called straight away.
    { sql: "UPDATE order_relay_legs SET status = 'open' WHERE order_id = ? AND leg = 3 AND status = 'waiting' AND ? = 'door'", args: [orderId, String(leg2.last_mile)] },
  ]);
  if (!changes[0]) throw new RelayError(409, "already_received", "This parcel is already at the station.");
  await setCustodyState(orderId, "at_station");
  await logOrderEvent(orderId, `Parcel dropped at ${leg2.to_name} and kept by ${staff.name}`, holder);
  const payout = await payLegAtHandoff(orderId, 2, holder);

  const order = await orderRow(orderId);
  const relay = await relayRow(orderId);
  const notes: Promise<unknown>[] = [];
  if (order.customer_id) {
    notes.push(tell(String(order.customer_id), relay?.last_mile === "door"
      ? { title: "Your parcel is at the petrol station", body: `It's at ${leg2.to_name}. A rider is being called to bring it to you.`, url: `/orders/${orderId}`, tag: `order-${orderId}` }
      : relay?.last_mile === "collect"
        ? { title: "Ready to collect", body: `Collect it at ${leg2.to_name}. Show your code at the shop.`, url: `/orders/${orderId}`, tag: `order-${orderId}` }
        : { title: "Your parcel is at the petrol station", body: `It's at ${leg2.to_name}. Collect it, or send a rider to bring it to you.`, url: `/orders/${orderId}`, tag: `order-${orderId}` }));
  }
  if (leg2.provider_id) {
    notes.push(tell(String(leg2.provider_id), { title: "Drop confirmed", body: `The station took the parcel at ${leg2.to_name}.`, url: "/relay", tag: `relay-${orderId}` }));
  }
  if (relay?.last_mile === "door") notes.push(notifyRidersOfLastMile(orderId));
  await Promise.allSettled(notes);
  return { orderId, ...(payout.pending ? { settlementPending: true } : {}) };
}

/** A rider collects at the station: they enter the code the attendant shows them. */
async function collectFromStation(riderId: string, leg3: Row, relay: Row, code: string): Promise<{ orderId: string }> {
  const orderId = String(leg3.order_id);
  if (!relay.held_at) throw new RelayError(409, "not_at_station", "The parcel hasn't reached the station yet.");
  if (relay.released_at) throw new RelayError(409, "already_collected", "This parcel was already collected.");
  await assertCodeNotLockedOrExpired(relay, "release_code_attempts");
  if (String(relay.release_code) !== code.trim()) {
    await recordFailedCodeAttempt("order_relay", "order_id", orderId, "release_code_attempts");
    throw new RelayError(400, "code_mismatch", "That code doesn't match. Ask the pump attendant for the parcel's code.");
  }
  const changes = await executeBatch([
    {
      sql: "UPDATE order_relay SET released_at = datetime('now'), released_to = 'rider', released_by = ? WHERE order_id = ? AND released_at IS NULL",
      args: [riderId, orderId],
    },
    {
      sql: "UPDATE order_relay_legs SET status = 'in_transit', started_at = datetime('now') WHERE id = ? AND status = 'assigned' AND provider_id = ?",
      args: [String(leg3.id), riderId],
    },
  ]);
  if (!changes[0]) throw new RelayError(409, "already_collected", "This parcel was already collected.");
  await setCustodyState(orderId, "with_last_rider");
  await logOrderEvent(orderId, `Rider collected the parcel at ${leg3.from_name}`, riderId);
  const order = await orderRow(orderId);
  if (order.customer_id) {
    await tell(String(order.customer_id), {
      title: "Your parcel is on the last stretch",
      body: `A rider collected it at ${leg3.from_name} and is bringing it to you.`,
      url: `/orders/${orderId}`,
      tag: `order-${orderId}`,
    }).catch(() => {});
  }
  return { orderId };
}

/** The customer collects in person: the attendant enters the customer's code. The order is done.
 * Existing held parcels can always be released even if the station stops accepting new drops. */
async function releaseToCustomerOne(staff: StationStaff, code: string): Promise<{ orderId: string; settlementPending?: boolean }> {
  const currentEnv = await getPlatformEnvironment();
  const relay = (await db.execute({
    sql: `SELECT r.* FROM order_relay r JOIN orders o ON o.id = r.order_id
          WHERE r.collect_code = ? AND r.outlet_id = ? AND r.drop_mode = 'station'
            AND r.held_at IS NOT NULL AND r.released_at IS NULL AND r.last_mile != 'door' AND o.environment = ?`,
    args: [code.trim(), staff.outletId, currentEnv],
  })).rows[0] as Row | undefined;
  if (!relay) throw new RelayError(404, "code_not_found", "That code doesn't match a parcel waiting here for collection.");
  await assertCodeNotLockedOrExpired(relay, "collect_code_attempts");
  const orderId = String(relay.order_id);
  const holder = `${staff.kind}:${staff.id}`;
  const released = await db.execute({
    sql: "UPDATE order_relay SET released_at = datetime('now'), released_to = 'customer', released_by = ? WHERE order_id = ? AND released_at IS NULL",
    args: [holder, orderId],
  });
  if (!released.rowsAffected) throw new RelayError(409, "already_collected", "This parcel was already collected.");
  await setCustodyState(orderId, "delivered");
  await logOrderEvent(orderId, `Customer collected the parcel at the station (${staff.name})`, holder);
  const settled = await finishCollectedOrder(orderId, holder);
  const order = await orderRow(orderId);
  if (order.customer_id) {
    await tell(String(order.customer_id), { title: "Collected — thank you!", body: "Your parcel was handed to you at the petrol station.", url: `/orders/${orderId}`, tag: `order-${orderId}` }).catch(() => {});
  }
  return { orderId, ...(settled.pending ? { settlementPending: true } : {}) };
}

/** Settles an order the customer collected at the station: pays the legs they bought and closes it.
 * If payout fails, physical custody remains delivered and settlement is safely retryable via retryPendingRelaySettlement. */
async function finishCollectedOrder(orderId: string, actorId: string): Promise<{ settled: boolean; pending: boolean }> {
  const order = await orderRow(orderId);
  try {
    if (order.payment_rail === "escrow") {
      if (order.funds_model === MERCHANT_MODEL) {
        const { refundUnusedOrderPrincipal } = await import("../merchants/service.js");
        await refundUnusedOrderPrincipal(orderId, userActor(actorId) ?? String(order.customer_id));
      }
      await settleRelayPayouts(order, await relayPayoutPool(order), actorId);
    }
    const total = Number(order.final_total ?? order.estimated_total ?? 0);
    await db.execute({ sql: "UPDATE orders SET stage = 'Settle', final_total = ?, updated_at = datetime('now') WHERE id = ?", args: [total, orderId] });
    await db.execute({ sql: "UPDATE lists SET status = 'delivered', updated_at = datetime('now') WHERE id = ?", args: [String(order.list_id)] });
    await db.execute({
      sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Settle', ?, ?)",
      args: [newId("evt"), orderId, "Order complete — collected at the petrol station", actorId],
    });
    return { settled: true, pending: false };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    await logOrderEvent(orderId, `Collection recorded; financial settlement pending retry (${msg.slice(0, 120)})`, actorId).catch(() => {});
    return { settled: false, pending: true };
  }
}

/** The customer chose to collect (or hasn't chosen) and now wants a rider to bring it.
 * Uses an explicit recoverable intent (relay_last_mile_intents) so collection remains valid until funded,
 * never double-debits on retry, and refunds automatically if the parcel was concurrently collected. */
async function sendRiderFromStationOne(
  customerId: string,
  orderId: string,
  opts: { idempotencyKey?: string; expectedFee?: number } = {},
): Promise<{ orderId: string; charged: number; intentId?: string; status?: string }> {
  const order = await assertOrderMatchesWorld(await orderRow(orderId));
  if (order.customer_id !== customerId) throw new RelayError(404, "not_found", "Order not found.");
  if (["Cancelled", "Settle"].includes(String(order.stage))) {
    throw new RelayError(409, "invalid_stage", "This order can no longer be changed.");
  }
  const relay = await relayRow(orderId);
  if (relay?.drop_mode !== "station") throw new RelayError(409, "not_available", "A rider is already arranged for this parcel.");
  const leg3 = (await relayLegs(orderId)).find((leg) => Number(leg.leg) === 3);
  if (!leg3) throw new RelayError(409, "not_available", "This parcel can't be sent with a rider.");
  const fee = Number(leg3.fee);
  if (opts.expectedFee != null && opts.expectedFee !== fee) {
    throw new RelayError(409, "quote_changed", `The last-mile fee is UGX ${fee.toLocaleString("en-UG")}. Review and confirm again.`);
  }
  const environment = order.environment === "sandbox" ? "sandbox" : "live";
  const hasIntents = await hasTable("relay_last_mile_intents");
  const explicitKey = opts.idempotencyKey?.trim() || null;
  const idempotencyKey = explicitKey ?? `send-rider:${orderId}:${newId("k")}`;

  if (hasIntents) {
    const existing = (await db.execute({
      sql: explicitKey
        ? "SELECT * FROM relay_last_mile_intents WHERE order_id = ? AND (idempotency_key = ? OR status IN ('funded', 'committed')) ORDER BY created_at DESC LIMIT 1"
        : "SELECT * FROM relay_last_mile_intents WHERE order_id = ? AND status IN ('pending', 'funded', 'committed') ORDER BY created_at DESC LIMIT 1",
      args: explicitKey ? [orderId, explicitKey] : [orderId],
    })).rows[0] as Row | undefined;
    if (existing?.status === "committed") {
      return { orderId, charged: Number(existing.quoted_fee), intentId: String(existing.id), status: "committed" };
    }
    if (existing?.status === "funded") {
      // Resume atomic commit without charging the wallet a second time.
      return commitFundedLastMileIntent(order, relay, leg3, existing, customerId, environment);
    }
    if (existing?.status === "pending") {
      throw new RelayError(409, "upgrade_in_progress", "A last-mile rider request is already in progress for this parcel.");
    }
  }

  if (relay.last_mile === "door") throw new RelayError(409, "not_available", "A rider is already arranged for this parcel.");
  if (relay.released_at) throw new RelayError(409, "already_collected", "This parcel was already collected.");

  const intentId = newId("rlmi");
  if (hasIntents) {
    await db.execute({
      sql: `INSERT INTO relay_last_mile_intents (id, order_id, bundle_id, customer_id, environment, version, quoted_fee, status, idempotency_key)
            VALUES (?, ?, ?, ?, ?, 1, ?, 'pending', ?)
            ON CONFLICT(idempotency_key) DO UPDATE SET status = 'pending', quoted_fee = excluded.quoted_fee, error_message = NULL, updated_at = datetime('now')
            WHERE relay_last_mile_intents.status = 'failed'`,
      args: [intentId, orderId, order.delivery_bundle_id ? String(order.delivery_bundle_id) : null, customerId, environment, fee, idempotencyKey],
    }).catch(() => {
      throw new RelayError(409, "upgrade_in_progress", "A last-mile rider request is already in progress for this parcel.");
    });
  }

  const { payFromWallet } = await import("../wallet/service.js");
  const paymentId = fee > 0
    ? await payFromWallet({ userId: customerId, amount: fee, orderId, environment, note: `Rider from the petrol station, order ${orderId}` })
    : "free";
  if (!paymentId) {
    if (hasIntents) {
      await db.execute({
        sql: "UPDATE relay_last_mile_intents SET status = 'failed', error_message = 'insufficient_wallet_balance', updated_at = datetime('now') WHERE id = ?",
        args: [intentId],
      }).catch(() => {});
    }
    throw new RelayError(409, "insufficient_wallet_balance", `Top up your wallet with at least UGX ${fee.toLocaleString("en-UG")} to send a rider.`);
  }

  if (hasIntents) {
    await db.execute({
      sql: "UPDATE relay_last_mile_intents SET status = 'funded', payment_id = ?, updated_at = datetime('now') WHERE id = ?",
      args: [paymentId, intentId],
    });
  }

  const intentRow: Row = { id: intentId, quoted_fee: fee, payment_id: paymentId };
  return commitFundedLastMileIntent(order, relay, leg3, intentRow, customerId, environment);
}

async function commitFundedLastMileIntent(
  order: Row,
  relay: Row,
  leg3: Row,
  intent: Row,
  customerId: string,
  environment: "live" | "sandbox",
): Promise<{ orderId: string; charged: number; intentId?: string; status: string }> {
  const orderId = String(order.id);
  const fee = Number(intent.quoted_fee);
  const hasIntents = await hasTable("relay_last_mile_intents");
  const commitStatements: import("../db/client.js").DbStatement[] = [
    {
      sql: "UPDATE order_relay SET last_mile = 'door' WHERE order_id = ? AND last_mile != 'door' AND released_at IS NULL",
      args: [orderId],
    },
    requireChangedRow,
    {
      sql: "UPDATE orders SET estimated_total = COALESCE(estimated_total, 0) + ?, delivery_fee = COALESCE(delivery_fee, 0) + ?, updated_at = datetime('now') WHERE id = ?",
      args: [fee, fee, orderId],
    },
    ...(relay.held_at ? [{
      sql: "UPDATE order_relay_legs SET status = 'open' WHERE id = ? AND status = 'waiting'",
      args: [String(leg3.id)],
    }] : []),
    ...(hasIntents ? [{
      sql: "UPDATE relay_last_mile_intents SET status = 'committed', updated_at = datetime('now') WHERE id = ?",
      args: [String(intent.id)],
    }] : []),
  ];

  try {
    if (fee > 0 && order.funds_model === MERCHANT_MODEL) {
      await postLedgerTransaction({
        kind: "relay_last_leg_funded",
        idempotencyKey: `relay-last-leg:${orderId}`,
        environment,
        referenceType: "order",
        referenceId: orderId,
        actorId: customerId,
        postings: [
          { ownerType: "provider", ownerId: "collections", purpose: "clearing", environment, amount: -fee },
          { ownerType: "order", ownerId: orderId, purpose: "settlement_escrow", environment, amount: fee },
        ],
        additionalStatements: commitStatements,
      });
    } else {
      await executeBatch(commitStatements);
    }
  } catch (err) {
    // If the parcel was concurrently collected or already switched to door, refund the newly debited wallet amount!
    const freshRelay = await relayRow(orderId);
    if (freshRelay?.released_at || freshRelay?.last_mile === "door") {
      if (fee > 0) {
        const { refundToWallet } = await import("../wallet/service.js");
        await refundToWallet(customerId, fee, {
          orderId,
          environment,
          note: `Automatic refund: parcel ${orderId} changed before last-mile dispatch`,
          actorId: customerId,
        });
      }
      if (hasIntents) {
        await db.execute({
          sql: "UPDATE relay_last_mile_intents SET status = 'refunded', error_message = 'concurrent_state_change', updated_at = datetime('now') WHERE id = ?",
          args: [String(intent.id)],
        }).catch(() => {});
      }
      throw new RelayError(409, freshRelay?.released_at ? "already_collected" : "not_available",
        freshRelay?.released_at ? "This parcel was already collected. Your wallet was refunded." : "A rider is already arranged. Your wallet was refunded.");
    }
    throw err;
  }

  await logOrderEvent(orderId, `Customer sent for a rider from the station (UGX ${fee.toLocaleString("en-UG")})`, customerId);
  if (relay.held_at) {
    await notifyRidersOfLastMile(orderId);
  }
  return { orderId, charged: fee, ...(hasIntents ? { intentId: String(intent.id) } : {}), status: "committed" };
}

/** Who may watch a relayed order: the customer, everyone who carries or holds it, the seller, and staff.
 * Non-admin actors are strictly scoped to the active platform environment. */
export async function canWatchRelay(order: Row, userId: string, role: string): Promise<boolean> {
  if (role === "admin") return true;
  const currentEnv = await getPlatformEnvironment();
  const orderEnv = order.environment === "sandbox" ? "sandbox" : "live";
  if (orderEnv !== currentEnv) return false;
  if (order.customer_id === userId || order.rider_id === userId) return true;
  const legs = await relayLegs(String(order.id));
  if (legs.some((leg) => leg.provider_id === userId)) return true;
  if (order.restaurant_id) {
    const owner = await db.execute({ sql: "SELECT 1 FROM restaurants WHERE id = ? AND owner_id = ?", args: [String(order.restaurant_id), userId] });
    if (owner.rows.length) return true;
  }
  if (order.store_id && (await hasTable("stores"))) {
    const member = await db.execute({
      sql: `SELECT 1 FROM stores s JOIN merchant_members mm ON mm.merchant_id = s.merchant_id
            WHERE s.id = ? AND mm.user_id = ? AND mm.status = 'active'`,
      args: [String(order.store_id), userId],
    });
    if (member.rows.length) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Meeting the matatu, the station fallback, and arrival alerts
// ---------------------------------------------------------------------------

/** Where the matatu is heading with this parcel: the customer's stage, or the station/stage at the end of its leg. */
async function matatuTarget(orderId: string): Promise<{ name: string; lat: number; lng: number; meeting: boolean } | null> {
  const relay = await relayRow(orderId);
  if (relay?.meet_stage_id && !relay.missed_at && relay.meet_lat != null && relay.meet_lng != null) {
    return { name: String(relay.meet_stage_name), lat: Number(relay.meet_lat), lng: Number(relay.meet_lng), meeting: true };
  }
  const leg2 = (await relayLegs(orderId)).find((leg) => Number(leg.leg) === 2);
  if (!leg2 || leg2.to_lat == null || leg2.to_lng == null) return null;
  return { name: String(leg2.to_name), lat: Number(leg2.to_lat), lng: Number(leg2.to_lng), meeting: false };
}

/** Minutes until the matatu reaches the customer's stage or the station, from its last shared position. */
export async function relayEtaMinutes(order: Row): Promise<number | null> {
  if (order.rider_id || order.rider_lat == null || order.rider_lng == null) return null;
  const leg2 = (await relayLegs(String(order.id))).find((leg) => Number(leg.leg) === 2);
  if (!leg2 || leg2.status !== "in_transit") return null;
  const target = await matatuTarget(String(order.id));
  if (!target) return null;
  const { matatuSpeedKmh } = await getRelaySettings();
  const km = haversineKm(Number(order.rider_lat), Number(order.rider_lng), target.lat, target.lng);
  return Math.max(1, Math.round((km / matatuSpeedKmh) * 60));
}

/** After each matatu position: tell the customer once when it's a few minutes away. */
export async function noticeMatatuApproach(orderId: string): Promise<void> {
  if (!(await relayMeetReady())) return;
  const order = await orderRow(orderId);
  const eta = await relayEtaMinutes(order);
  const { arrivalNoticeMinutes } = await getRelaySettings();
  if (eta == null || eta > arrivalNoticeMinutes || !order.customer_id) return;
  const marked = await db.execute({ sql: "UPDATE order_relay SET soon_notified_at = datetime('now') WHERE order_id = ? AND soon_notified_at IS NULL", args: [orderId] });
  if (!marked.rowsAffected) return;
  const target = await matatuTarget(orderId);
  const relay = await relayRow(orderId);
  await tell(String(order.customer_id), {
    title: `Your parcel arrives in about ${eta} minutes`,
    body: target?.meeting
      ? `Head to ${target.name} now and have your code ready. The matatu can't wait long.`
      : relay?.last_mile === "door"
        ? `It's nearly at ${target?.name ?? "the station"}. A rider will bring it to you.`
        : `It's nearly at ${target?.name ?? "the station"}.`,
    url: `/orders/${orderId}`,
    tag: `order-${orderId}-soon`,
  }).catch(() => {});
}

/** Tell the customer the matatu has reached their stage or the station. */
export async function noticeMatatuArrived(orderId: string): Promise<void> {
  const order = await orderRow(orderId);
  if (!order?.customer_id) return;
  const target = await matatuTarget(orderId);
  if (!target?.meeting) return;
  await tell(String(order.customer_id), {
    title: "The matatu is at your stage",
    body: `It's at ${target.name} now. Show your code to the conductor to collect your parcel.`,
    url: `/orders/${orderId}`,
    tag: `order-${orderId}`,
  }).catch(() => {});
}

/** Handoff at the stage: the operator enters the customer's code and gives them the parcel. The order is done. */
async function handToCustomerAtStageOne(operatorId: string, code: string): Promise<{ orderId: string; settlementPending?: boolean }> {
  const currentEnv = await getPlatformEnvironment();
  const relay = (await db.execute({
    sql: `SELECT r.*, l.id AS leg2_id FROM order_relay r
          JOIN order_relay_legs l ON l.order_id = r.order_id AND l.leg = 2
          JOIN orders o ON o.id = r.order_id
          WHERE r.collect_code = ? AND r.meet_stage_id IS NOT NULL AND r.missed_at IS NULL AND r.released_at IS NULL
            AND l.provider_id = ? AND l.status IN ('in_transit', 'arrived') AND o.environment = ?`,
    args: [code.trim(), operatorId, currentEnv],
  })).rows[0] as Row | undefined;
  if (!relay) throw new RelayError(404, "code_not_found", "That code doesn't match a customer meeting your matatu.");
  await assertCodeNotLockedOrExpired(relay, "collect_code_attempts");
  const orderId = String(relay.order_id);
  const changes = await executeBatch([
    { sql: "UPDATE order_relay SET released_at = datetime('now'), released_to = 'customer', released_by = ? WHERE order_id = ? AND released_at IS NULL", args: [operatorId, orderId] },
    { sql: "UPDATE order_relay_legs SET status = 'done', handed_over_at = datetime('now'), handed_over_to = ? WHERE id = ?", args: [`customer:${orderId}`, String(relay.leg2_id)] },
  ]);
  if (!changes[0]) throw new RelayError(409, "already_collected", "This parcel was already collected.");
  await setCustodyState(orderId, "delivered");
  await logOrderEvent(orderId, `Customer collected the parcel from the matatu at ${relay.meet_stage_name}`, operatorId);
  const settled = await finishCollectedOrder(orderId, operatorId);
  const order = await orderRow(orderId);
  if (order.customer_id) {
    await tell(String(order.customer_id), { title: "Collected — thank you!", body: `You collected your parcel at ${relay.meet_stage_name}.`, url: `/orders/${orderId}`, tag: `order-${orderId}` }).catch(() => {});
  }
  return { orderId, ...(settled.pending ? { settlementPending: true } : {}) };
}

/** The customer wasn't at the stage. If admin allows it, the parcel goes on to the petrol station near them. */
async function customerMissedMatatuOne(operatorId: string, legId: string): Promise<{ orderId: string; station: string }> {
  const currentEnv = await getPlatformEnvironment();
  const leg2 = (await db.execute({
    sql: `SELECT l.* FROM order_relay_legs l JOIN orders o ON o.id = l.order_id
          WHERE l.id = ? AND l.leg = 2 AND l.provider_id = ? AND l.status IN ('in_transit', 'arrived') AND o.environment = ?`,
    args: [legId, operatorId, currentEnv],
  })).rows[0] as Row | undefined;
  if (!leg2) throw new RelayError(404, "not_found", "This parcel isn't on your matatu.");
  const orderId = String(leg2.order_id);
  const relay = await relayRow(orderId);
  if (!relay?.meet_stage_id || relay.missed_at || relay.released_at) throw new RelayError(409, "not_meeting", "This parcel isn't waiting for the customer at a stage.");
  if (!(await getRelaySettings()).stageFallback) {
    throw new RelayError(409, "fallback_off", "Call the customer. Leaving parcels at the petrol station is switched off.");
  }
  const station = relay.outlet_id
    ? (await db.execute({
        sql: "SELECT o.name, o.lat, o.lng, s.brand_name FROM fuel_station_outlets o JOIN fuel_stations s ON s.id = o.station_id WHERE o.id = ?",
        args: [String(relay.outlet_id)],
      })).rows[0] as Row | undefined
    : undefined;
  if (!station) throw new RelayError(409, "no_station", "There's no petrol station set for this parcel. Call the customer.");
  const stationName = stationDisplayName(station.brand_name, station.name);
  await executeBatch([
    { sql: "UPDATE order_relay SET missed_at = datetime('now'), soon_notified_at = NULL WHERE order_id = ? AND missed_at IS NULL", args: [orderId] },
    // The matatu leg now ends at the station, where the attendant receives it with the usual code.
    { sql: "UPDATE order_relay_legs SET status = 'in_transit', to_name = ?, to_lat = ?, to_lng = ? WHERE id = ?", args: [stationName, station.lat, station.lng, legId] },
  ]);
  await logOrderEvent(orderId, `Customer wasn't at ${relay.meet_stage_name}; parcel going on to ${stationName}`, operatorId);
  const order = await orderRow(orderId);
  if (order.customer_id) {
    await tell(String(order.customer_id), {
      title: "You missed the matatu",
      body: `No problem — your parcel will be at ${stationName}. Collect it there or send a rider.`,
      url: `/orders/${orderId}`,
      tag: `order-${orderId}`,
    }).catch(() => {});
  }
  return { orderId, station: stationName };
}

// The handoffs, each moving a whole multi-store bag when its orders share the relay.

export async function claimLastMile(riderId: string, legId: string, opts: { demo?: boolean } = {}): Promise<{ orderId: string; bagStatus?: BagPropagationResult }> {
  const result = await claimLastMileOne(riderId, legId, opts);
  const bagStatus = await alongWithMates(result.orderId, "claim_last_mile", riderId, async (mateId) => {
    const leg = await legOf(mateId, 3);
    if (leg?.status === "open") await claimLastMileOne(riderId, String(leg.id), opts);
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function collectFromMatatu(riderId: string, legId: string, code: string): Promise<{ orderId: string; settlementPending?: boolean; bagStatus?: BagPropagationResult }> {
  const result = await collectFromMatatuOne(riderId, legId, code);
  const bagStatus = await alongWithMates(result.orderId, "collect_matatu", riderId, async (mateId) => {
    const leg = await legOf(mateId, 3);
    if (!leg || leg.status !== "assigned" || leg.provider_id !== riderId) return;
    const relay = await relayRow(mateId);
    const mateCode = relay?.drop_mode === "station" ? relay.release_code : (await legOf(mateId, 2))?.handoff_code;
    if (mateCode) await collectFromMatatuOne(riderId, String(leg.id), String(mateCode));
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function receiveAtStation(staff: StationStaff, code: string): Promise<{ orderId: string; settlementPending?: boolean; bagStatus?: BagPropagationResult }> {
  const result = await receiveAtStationOne(staff, code);
  const bagStatus = await alongWithMates(result.orderId, "receive_station", `${staff.kind}:${staff.id}`, async (mateId) => {
    const leg = await legOf(mateId, 2);
    if (leg?.handoff_code) await receiveAtStationOne(staff, String(leg.handoff_code));
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function releaseToCustomer(staff: StationStaff, code: string): Promise<{ orderId: string; settlementPending?: boolean; bagStatus?: BagPropagationResult }> {
  const result = await releaseToCustomerOne(staff, code);
  const bagStatus = await alongWithMates(result.orderId, "release_customer", `${staff.kind}:${staff.id}`, async (mateId) => {
    const relay = await relayRow(mateId);
    if (relay?.collect_code) await releaseToCustomerOne(staff, String(relay.collect_code));
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function sendRiderFromStation(
  customerId: string,
  orderId: string,
  opts: { idempotencyKey?: string; expectedFee?: number } = {},
): Promise<{ orderId: string; charged: number; intentId?: string; status?: string; bagStatus?: BagPropagationResult }> {
  const result = await sendRiderFromStationOne(customerId, orderId, opts);
  const bagStatus = await alongWithMates(orderId, "send_rider", customerId, (mateId) =>
    sendRiderFromStationOne(customerId, mateId, opts.idempotencyKey ? { idempotencyKey: `${opts.idempotencyKey}:${mateId}` } : {}),
  );
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function handToCustomerAtStage(operatorId: string, code: string): Promise<{ orderId: string; settlementPending?: boolean; bagStatus?: BagPropagationResult }> {
  const result = await handToCustomerAtStageOne(operatorId, code);
  const bagStatus = await alongWithMates(result.orderId, "hand_stage", operatorId, async (mateId) => {
    const relay = await relayRow(mateId);
    if (relay?.collect_code) await handToCustomerAtStageOne(operatorId, String(relay.collect_code));
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

export async function customerMissedMatatu(operatorId: string, legId: string): Promise<{ orderId: string; station: string; bagStatus?: BagPropagationResult }> {
  const result = await customerMissedMatatuOne(operatorId, legId);
  const bagStatus = await alongWithMates(result.orderId, "missed_matatu", operatorId, async (mateId) => {
    const leg = await legOf(mateId, 2);
    if (leg && leg.provider_id === operatorId && ["in_transit", "arrived"].includes(String(leg.status))) await customerMissedMatatuOne(operatorId, String(leg.id));
  });
  return { ...result, ...(bagStatus ? { bagStatus } : {}) };
}

// ---------------------------------------------------------------------------
// Parcel & Relay Incidents, Exceptions & Bag Reconciliation
// ---------------------------------------------------------------------------

export const PARCEL_INCIDENT_KINDS = [
  "return_requested",
  "returned",
  "lost",
  "damaged",
  "refused",
  "unclaimed",
  "bag_partial_exception",
  "support_escalation",
] as const;

export type ParcelIncidentKind = (typeof PARCEL_INCIDENT_KINDS)[number];

const CUSTODY_FOR_INCIDENT: Partial<Record<ParcelIncidentKind, string>> = {
  return_requested: "return_pending",
  returned: "returned",
  lost: "lost",
  damaged: "damaged",
  refused: "refused",
  unclaimed: "unclaimed",
  support_escalation: "escalated",
};

/** Infers the accountable custodian of an order from its current relay/order state. */
async function inferCustodian(order: Row): Promise<{ type: string; id: string | null }> {
  const orderId = String(order.id);
  const relay = await relayRow(orderId);
  if (relay?.held_at && !relay.released_at) return { type: "station", id: String(relay.outlet_id ?? "") || null };
  const legs = await relayLegs(orderId);
  const leg2 = legs.find((l) => Number(l.leg) === 2 && ["in_transit", "arrived"].includes(String(l.status)));
  if (leg2?.provider_id) return { type: "operator", id: String(leg2.provider_id) };
  if (order.rider_id) return { type: "rider", id: String(order.rider_id) };
  return { type: "customer", id: String(order.customer_id ?? "") || null };
}

export async function reportParcelIncident(input: {
  orderId: string;
  actorId: string;
  actorRole: string;
  kind: ParcelIncidentKind;
  notes?: string;
  evidence?: Record<string, unknown>;
}): Promise<Row> {
  if (!(await hasTable("parcel_incidents"))) {
    throw new RelayError(409, "incidents_unavailable", "Apply migration 0346 first to record parcel incidents.");
  }
  const order = await orderRow(input.orderId);
  if (!order) throw new RelayError(404, "not_found", "Order not found.");
  if (input.actorRole !== "admin") {
    await assertOrderMatchesWorld(order);
    const allowed = await canWatchRelay(order, input.actorId, input.actorRole);
    if (!allowed) throw new RelayError(403, "forbidden", "You are not part of this delivery.");
  }
  const custodian = await inferCustodian(order);
  const id = newId("pinc");
  const env = order.environment === "sandbox" ? "sandbox" : "live";
  await db.execute({
    sql: `INSERT INTO parcel_incidents (id, order_id, environment, kind, status, custodian_type, custodian_id, reported_by, evidence_json, notes)
          VALUES (?, ?, ?, ?, 'open', ?, ?, ?, ?, ?)`,
    args: [id, input.orderId, env, input.kind, custodian.type, custodian.id, input.actorId, input.evidence ? JSON.stringify(input.evidence) : null, input.notes ?? null],
  });
  const nextCustody = CUSTODY_FOR_INCIDENT[input.kind];
  if (nextCustody) await setCustodyState(input.orderId, nextCustody);
  await logOrderEvent(input.orderId, `Parcel incident recorded: ${input.kind}${input.notes ? ` — ${input.notes.slice(0, 120)}` : ""}`, input.actorId);
  return (await db.execute({ sql: "SELECT * FROM parcel_incidents WHERE id = ?", args: [id] })).rows[0] as Row;
}

export async function resolveParcelIncident(input: {
  incidentId: string;
  actorId: string;
  status: "investigating" | "resolved" | "closed";
  resolutionNote: string;
}): Promise<Row> {
  if (!(await hasTable("parcel_incidents"))) {
    throw new RelayError(409, "incidents_unavailable", "Apply migration 0346 first.");
  }
  const existing = (await db.execute({ sql: "SELECT * FROM parcel_incidents WHERE id = ?", args: [input.incidentId] })).rows[0] as Row | undefined;
  if (!existing) throw new RelayError(404, "not_found", "Incident not found.");
  const resolvedAt = input.status === "investigating" ? null : new Date().toISOString();
  await db.execute({
    sql: `UPDATE parcel_incidents SET status = ?, resolution_note = ?, resolved_by = ?, resolved_at = COALESCE(?, resolved_at), updated_at = datetime('now') WHERE id = ?`,
    args: [input.status, input.resolutionNote, input.actorId, resolvedAt, input.incidentId],
  });
  await logOrderEvent(String(existing.order_id), `Parcel incident ${input.incidentId} updated to ${input.status}: ${input.resolutionNote.slice(0, 120)}`, input.actorId);
  return (await db.execute({ sql: "SELECT * FROM parcel_incidents WHERE id = ?", args: [input.incidentId] })).rows[0] as Row;
}

/** Finance-only approval for refund/compensation on a parcel incident. Credits the customer wallet once. */
export async function approveIncidentCompensation(input: {
  incidentId: string;
  financeActorId: string;
  amount: number;
  note: string;
}): Promise<Row> {
  if (!(await hasTable("parcel_incidents"))) {
    throw new RelayError(409, "incidents_unavailable", "Apply migration 0346 first.");
  }
  const existing = (await db.execute({ sql: "SELECT * FROM parcel_incidents WHERE id = ?", args: [input.incidentId] })).rows[0] as Row | undefined;
  if (!existing) throw new RelayError(404, "not_found", "Incident not found.");
  if (existing.compensation_approved_at) {
    throw new RelayError(409, "already_compensated", "Compensation has already been approved for this incident.");
  }
  const order = await orderRow(String(existing.order_id));
  if (!order) throw new RelayError(404, "not_found", "Order not found.");
  const orderId = String(order.id);
  const env = order.environment === "sandbox" ? "sandbox" : "live";
  const [collectedRes, refundedRes] = await Promise.all([
    db.execute({ sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful'", args: [orderId] }),
    db.execute({ sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE order_id = ? AND type = 'refund' AND status = 'successful'", args: [orderId] }),
  ]);
  const collected = Number((collectedRes.rows[0] as Row | undefined)?.total ?? 0);
  const alreadyRefunded = Number((refundedRes.rows[0] as Row | undefined)?.total ?? 0);
  const remainingEscrow = Math.max(0, collected - alreadyRefunded);
  if (input.amount > 0 && collected > 0 && input.amount > remainingEscrow) {
    throw new RelayError(409, "compensation_exceeds_escrow", `Compensation cannot exceed remaining collected escrow (UGX ${remainingEscrow.toLocaleString("en-UG")}).`);
  }
  const claimed = await db.execute({
    sql: `UPDATE parcel_incidents SET compensation_amount = ?, compensation_approved_by = ?, compensation_approved_at = datetime('now'),
          resolution_note = COALESCE(resolution_note || ' | ', '') || ?, status = 'resolved', updated_at = datetime('now')
          WHERE id = ? AND compensation_approved_at IS NULL`,
    args: [input.amount, input.financeActorId, input.note, input.incidentId],
  });
  if (!claimed.rowsAffected) throw new RelayError(409, "already_compensated", "Compensation has already been approved for this incident.");
  if (input.amount > 0 && order.customer_id) {
    // Record the refund payment row first so sponsored travel_charges trigger
    // `travel_payment_refund` returns funds to the issuer instead of silently dropping.
    await db.execute({
      sql: `INSERT INTO payments (id, order_id, type, provider, provider_ref, amount, currency, status)
            VALUES (?, ?, 'refund', 'wallet', ?, ?, 'UGX', 'successful')`,
      args: [newId("pay"), orderId, `parcel-incident:${input.incidentId}`, input.amount],
    });
    const { refundToWallet } = await import("../wallet/service.js");
    await refundToWallet(String(order.customer_id), input.amount, {
      orderId,
      environment: env,
      note: `Parcel incident compensation (${input.incidentId}): ${input.note}`,
      actorId: input.financeActorId,
    });
  }
  await logOrderEvent(orderId, `Finance approved compensation of UGX ${input.amount.toLocaleString("en-UG")} for incident ${input.incidentId}`, input.financeActorId);
  return (await db.execute({ sql: "SELECT * FROM parcel_incidents WHERE id = ?", args: [input.incidentId] })).rows[0] as Row;
}

/** Inspects and marks reconciled any multi-store bag relay transition exceptions. */
export async function reconcileRelayBag(bundleId: string, actorId: string): Promise<{
  bundleId: string;
  children: Array<{ orderId: string; stage: string; leg1Status: string | null; leg2Status: string | null; leg3Status: string | null }>;
  reconciledTransitions: number;
}> {
  const rows = (await db.execute({
    sql: `SELECT o.id, o.stage,
                 (SELECT status FROM order_relay_legs WHERE order_id = o.id AND leg = 1) AS leg1_status,
                 (SELECT status FROM order_relay_legs WHERE order_id = o.id AND leg = 2) AS leg2_status,
                 (SELECT status FROM order_relay_legs WHERE order_id = o.id AND leg = 3) AS leg3_status
          FROM orders o WHERE o.delivery_bundle_id = ? ORDER BY o.created_at, o.id`,
    args: [bundleId],
  })).rows as Row[];
  let reconciledTransitions = 0;
  if (await hasTable("relay_bag_transitions")) {
    const res = await db.execute({
      sql: "UPDATE relay_bag_transitions SET status = 'reconciled', updated_at = datetime('now') WHERE bundle_id = ? AND status = 'partial_exception'",
      args: [bundleId],
    });
    reconciledTransitions = res.rowsAffected;
  }
  if (rows.length) {
    await logOrderEvent(String(rows[0].id), `Admin reconciled multi-store relay bag ${bundleId}`, actorId).catch(() => {});
  }
  return {
    bundleId,
    children: rows.map((r) => ({
      orderId: String(r.id),
      stage: String(r.stage),
      leg1Status: (r.leg1_status as string | null) ?? null,
      leg2Status: (r.leg2_status as string | null) ?? null,
      leg3Status: (r.leg3_status as string | null) ?? null,
    })),
    reconciledTransitions,
  };
}

/** The matatu reached the drop: the bag's other orders arrive with it (the route handler tells people once). */
export async function markMatesArrived(orderId: string, operatorId: string): Promise<void> {
  for (const mateId of await relayMates(orderId)) {
    await db.execute({
      sql: "UPDATE order_relay_legs SET status = 'arrived' WHERE order_id = ? AND leg = 2 AND provider_id = ? AND status = 'in_transit'",
      args: [mateId, operatorId],
    });
  }
}

/** The matatu's live position, for every order of the bag it carries. */
export async function shareMatatuPosition(orderId: string, lat: number, lng: number): Promise<void> {
  if (!(await hasColumn("orders", "rider_location_updated_at"))) return;
  for (const mateId of await relayMates(orderId)) {
    await db.execute({
      sql: "UPDATE orders SET rider_lat = ?, rider_lng = ?, rider_location_updated_at = datetime('now') WHERE id = ? AND rider_id IS NULL",
      args: [lat, lng, mateId],
    });
  }
}
