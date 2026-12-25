import { getSetting, setSetting } from "../lib/settings.js";

/**
 * Relay delivery (boda -> matatu -> boda) is controlled from Admin: whether it
 * runs at all, how long a delivery must be before it is relayed, how far the
 * pickup and drop-off may be from a matatu stage, and when each leg is paid.
 */
export type RelaySettings = {
  enabled: boolean;
  /** Straight-line pickup-to-destination distance from which a parcel is relayed. */
  minDistanceKm: number;
  /** Furthest the pickup may be from the boarding stage, and the destination from the drop stage. */
  maxAccessKm: number;
  /** Riders within this distance of the drop stage are told about the last-mile leg. */
  lastMileRadiusKm: number;
  /** Pay each leg at its handoff instead of all legs when the order settles. */
  releasePerLeg: boolean;
  /** Petrol-station drop: the customer picks door delivery or collection when ordering, or once the parcel arrives. */
  lastMileChoice: "order" | "arrival";
  /** Furthest a drop station may be from the customer. */
  stationMaxKm: number;
  /** Customers may choose to meet the matatu at a stage on its route. */
  stagePickup: boolean;
  /** A customer who isn't at the stage gets the parcel at the petrol station instead. */
  stageFallback: boolean;
  /** Average matatu speed, for arrival times. */
  matatuSpeedKmh: number;
  /** "Arriving in about N minutes" goes out at this many minutes away. */
  arrivalNoticeMinutes: number;
  /** Sandbox only: demo riders, a demo matatu and demo petrol stations play every role a tester leaves. */
  sandboxDemo: boolean;
  /** How long each demo step waits for a real tester to act first. */
  sandboxDemoStepSeconds: number;
  /** A relay order may be paid as soon as it is placed, before any rider accepts (on by default). */
  payBeforeRider: boolean;
  /** "Direct" (one rider all the way) is promised in under this many hours (whole hours, 1-24). */
  directMaxHours: number;
  /** Require the rider to confirm the sender's 6-digit pickup code before starting parcel delivery. */
  requireParcelPickupCode: boolean;
  /** Maximum wrong handoff/collection code attempts before locking out a code (3-20). */
  maxCodeAttempts: number;
  /** How many hours a handoff code remains valid before expiring (1-168). */
  handoffCodeTtlHours: number;
};

const num = (value: string | null, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

export async function getRelaySettings(): Promise<RelaySettings> {
  const [enabled, minKm, accessKm, radiusKm, perLeg, choice, stationKm, stagePickup, fallback, speed, notice, demo, demoStep, payFirst, directHours, reqPickupCode, maxAttempts, codeTtl] = await Promise.all([
    getSetting("relay_enabled"),
    getSetting("relay_min_distance_km"),
    getSetting("relay_max_access_km"),
    getSetting("relay_last_mile_radius_km"),
    getSetting("relay_release_per_leg"),
    getSetting("relay_last_mile_choice"),
    getSetting("relay_station_max_km"),
    getSetting("relay_stage_pickup"),
    getSetting("relay_stage_fallback"),
    getSetting("relay_matatu_speed_kmh"),
    getSetting("relay_arrival_notice_minutes"),
    getSetting("relay_sandbox_demo"),
    getSetting("relay_sandbox_demo_step_seconds"),
    getSetting("relay_pay_before_rider"),
    getSetting("direct_delivery_max_hours"),
    getSetting("parcel_require_pickup_code"),
    getSetting("relay_max_code_attempts"),
    getSetting("relay_handoff_code_ttl_hours"),
  ]);
  const hours = Math.round(Number(directHours));
  const attempts = Math.round(Number(maxAttempts));
  const ttl = Math.round(Number(codeTtl));
  return {
    enabled: enabled === "1",
    minDistanceKm: num(minKm, 25),
    maxAccessKm: num(accessKm, 10),
    lastMileRadiusKm: num(radiusKm, 5),
    releasePerLeg: perLeg === "1",
    lastMileChoice: choice === "arrival" ? "arrival" : "order",
    stationMaxKm: num(stationKm, 10),
    stagePickup: stagePickup === "1",
    stageFallback: fallback !== "0",
    matatuSpeedKmh: num(speed, 30),
    arrivalNoticeMinutes: num(notice, 10),
    sandboxDemo: demo !== "0",
    sandboxDemoStepSeconds: num(demoStep, 20),
    payBeforeRider: payFirst !== "0",
    directMaxHours: hours >= 1 && hours <= 24 ? hours : 3,
    requireParcelPickupCode: reqPickupCode === "1",
    maxCodeAttempts: attempts >= 3 && attempts <= 20 ? attempts : 5,
    handoffCodeTtlHours: ttl >= 1 && ttl <= 168 ? ttl : 48,
  };
}

export async function setRelaySettings(next: Partial<RelaySettings>): Promise<void> {
  if (next.enabled != null) await setSetting("relay_enabled", next.enabled ? "1" : "0");
  if (next.minDistanceKm != null) await setSetting("relay_min_distance_km", String(next.minDistanceKm));
  if (next.maxAccessKm != null) await setSetting("relay_max_access_km", String(next.maxAccessKm));
  if (next.lastMileRadiusKm != null) await setSetting("relay_last_mile_radius_km", String(next.lastMileRadiusKm));
  if (next.lastMileChoice != null) await setSetting("relay_last_mile_choice", next.lastMileChoice);
  if (next.stationMaxKm != null) await setSetting("relay_station_max_km", String(next.stationMaxKm));
  if (next.stagePickup != null) await setSetting("relay_stage_pickup", next.stagePickup ? "1" : "0");
  if (next.stageFallback != null) await setSetting("relay_stage_fallback", next.stageFallback ? "1" : "0");
  if (next.matatuSpeedKmh != null) await setSetting("relay_matatu_speed_kmh", String(next.matatuSpeedKmh));
  if (next.arrivalNoticeMinutes != null) await setSetting("relay_arrival_notice_minutes", String(next.arrivalNoticeMinutes));
  if (next.sandboxDemo != null) await setSetting("relay_sandbox_demo", next.sandboxDemo ? "1" : "0");
  if (next.sandboxDemoStepSeconds != null) await setSetting("relay_sandbox_demo_step_seconds", String(next.sandboxDemoStepSeconds));
  if (next.releasePerLeg != null) await setSetting("relay_release_per_leg", next.releasePerLeg ? "1" : "0");
  if (next.payBeforeRider != null) await setSetting("relay_pay_before_rider", next.payBeforeRider ? "1" : "0");
  if (next.directMaxHours != null) await setSetting("direct_delivery_max_hours", String(next.directMaxHours));
  if (next.requireParcelPickupCode != null) await setSetting("parcel_require_pickup_code", next.requireParcelPickupCode ? "1" : "0");
  if (next.maxCodeAttempts != null) await setSetting("relay_max_code_attempts", String(next.maxCodeAttempts));
  if (next.handoffCodeTtlHours != null) await setSetting("relay_handoff_code_ttl_hours", String(next.handoffCodeTtlHours));
}
