import { withdrawalNumberBlocked } from "../account/number-verification.js";
import { visibleInWorld } from "../practice/people.js";
import { currentDemandRatio } from "../costing/fares.js";
import { trackOnline } from "../offers/incentives.js";
import { Hono } from "hono";
import { z } from "zod";
import { CAR_MODEL_CATALOG } from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { haversineKm } from "../lib/geo.js";
import { newId } from "../lib/ids.js";
import { hashKey } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { resolveCarMatchingMode } from "./matching-choice.js";
import { retainedHire } from "./chauffeur.js";
import { getCarSettings, getMatchingSettings, getPlatformEnvironment, getWalletAccountSettings, isServiceEnabled } from "../lib/settings.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { servicePaused } from "../lib/service-gate.js";
import { isModuleLive } from "../lib/modules.js";
import { isInLine } from "../taxipress/queue.js";
import { computeBidding, loadBiddingContext, validateBid } from "../orders/bidding.js";
import { currentVisibilityRadiusKm, orderMatchPoint } from "../orders/matching.js";
import { createOrderFromInput } from "../orders/routes.js";
import { checkPaymentStatus, prepareWalletDispatch, UnsupportedNetworkError } from "../payments/service.js";
import { ensureProviderWorkWallet, providerWorkWalletBalance, providerWalletCreditStatements, providerWalletDebitStatements } from "../wallet/provider-work-wallet.js";
import { passengerSchema, rideForOtherAvailable } from "../passengers/routes.js";
import { ensureSandboxCarDrivers } from "./sandbox-demo.js";
import { categoryFare, dealOf, endAssignment, MAX_HIRE_HOURS, nearbyCategoryDrivers, quoteFare, resolveShares } from "./service.js";
import { findVipSupply, isVipContract, quoteSelection, quoteWindow, serviceWindow, singlePassenger, supplyQuery, vipInventorySchema, vipRequirementsSchema } from "./vip-fleet.js";
import { vipRecoveryRoutes } from "./vip-recovery.js";
import { hasScheduledMoveConflict, snapshotMoveAgreement, vehicleFitsMoveBooking } from "./move.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { openForDriversSql, readScheduledPickupWatch, scheduledAvailable, toDbTime, validateScheduledFor } from "./scheduled.js";
import { acceptsTier, effectiveKindSql, nearbyTierCounts, standardCategoryOnly, tierFare, tierFareDetail, type CarServiceTier } from "./tiers.js";

type Row = Record<string, unknown>;

/** Customer, owner and driver endpoints for Peebee Car. Everything stays closed
 * until an admin turns Car on (and migration 0065 has been applied). */
export const carRoutes = new Hono();
carRoutes.use("/car/*", requireAuth);

// 503 until the car tables exist, 403 while Car is switched off.
// Self-drive routes manage their own intake vs safe-closure gate in selfdrive.ts.
carRoutes.use("/car/*", async (c, next) => {
  if (c.req.path.startsWith("/v1/car/rentals")) {
    await next();
    return;
  }
  if (!(await hasTable("car_bookings"))) return c.json({ error: "car_unavailable", message: "Peebee Car isn't ready yet." }, 503);
  const settings = await getCarSettings();
  const recoveryRead = c.req.method === "GET" &&
    (/\/car\/bookings\/[^/]+\/info$/.test(c.req.path) || c.req.path.endsWith("/car/driver/active") || c.req.path.endsWith("/car/vip/bookings"));
  const bookingAttempt = c.req.method === "POST" && c.req.path.endsWith("/car/bookings");
  if (!settings.enabled && !recoveryRead && !bookingAttempt && !c.req.path.includes("/car/vip/recovery/")) return c.json({ error: "car_disabled", message: "Peebee Car isn't available right now." }, 403);
  await next();
});
carRoutes.route("/", vipRecoveryRoutes);

/** Luxury and Ambulance stay visible to owners registering a vehicle, but customers stop seeing them while their module is off. */
async function hideSwitchedOffGroups(rows: Row[]): Promise<Row[]> {
  const [luxury, ambulance] = await Promise.all([isModuleLive("ride.luxury"), isModuleLive("ride.ambulance")]);
  return rows.map((r) => (r.service_group === "luxury" && !luxury) || (r.service_group === "ambulance" && !ambulance) ? { ...r, has_vehicles: 0 } : r);
}

carRoutes.get("/car/config", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const settings = await getCarSettings();
  // Luxury and Ambulance groups, hourly rates and descriptions exist once migration 0101 is applied.
  // `has_vehicles` lets the customer app show Luxury / Ambulance only once Peebee has approved at least one such vehicle,
  // while owners can still see the category to register one.
  const world = await getPlatformEnvironment();
  const categoryExtras = (await hasColumn("vehicle_categories", "service_group"))
    ? `, service_group, rate_per_hour, description, EXISTS (SELECT 1 FROM vehicles v WHERE v.category_id = vehicle_categories.id AND v.status = 'approved' AND ${visibleInWorld(world, "v.owner_id")}) AS has_vehicles`
    : "";
  const cargoExtras = (await hasColumn("vehicle_categories", "max_payload_kg"))
    ? ", max_payload_kg, max_volume_m3, max_length_cm, max_width_cm, max_height_cm, road_distance_factor, helpers_supported, max_helpers, helper_fee_per_helper, stairs_fee_per_floor, waiting_fee_per_hour, tariff_version"
    : "";
  const categories = await db.execute(
    `SELECT id, kind, name, seats, cargo_type, size_label, reference_image_key, rate_per_km, minimum_fare${categoryExtras}${cargoExtras}
     FROM vehicle_categories WHERE active = 1 ORDER BY sort ASC, name ASC`,
  );
  const scheduled = (await scheduledAvailable(settings.scheduled))
    ? { maxAdvanceHours: settings.scheduled.maxAdvanceHours, minLeadMinutes: settings.scheduled.minLeadMinutes }
    : null;
  const carpool = settings.carpool.enabled && (await hasTable("carpool_trips"))
    ? { maxSeatsPerBooking: settings.carpool.maxSeatsPerBooking, maxRepeatWeeks: settings.carpool.maxRepeatWeeks }
    : null;
  const selfDrive = settings.selfDrive.enabled && settings.selfDrive.platformPercent != null && (await hasTable("rentals")) ? { maxDays: settings.selfDrive.maxDays } : null;
  const serviceTiers = await hasColumn("car_bookings", "service_tier") && await hasColumn("car_bookings", "vehicle_size") && await hasColumn("vehicles", "accepts_convenient") ? settings.servicePricing : null;
  return c.json({ onDemandEnabled: settings.onDemandEnabled, matchingMode: settings.matchingMode, emergencyNumber: settings.emergencyNumber ?? "999", emergencyNumberConfigured: Boolean(settings.emergencyNumberConfigured), maxHireHours: settings.vipMaxHireHours, scheduled, carpool, selfDrive, serviceTiers, vehiclePhotos: settings.vehiclePhotos, kyc: settings.kyc, deals: settings.deals.enabled && (await hasTable("driver_requests")) && (await hasColumn("vehicle_assignments", "fee_type")) ? { shareEnabled: settings.deals.shareEnabled, rentEnabled: settings.deals.rentEnabled, minOwnerSharePercent: settings.deals.minOwnerSharePercent, maxOwnerSharePercent: settings.deals.maxOwnerSharePercent, maxRentPerDay: settings.deals.maxRentPerDay } : null, categories: await hideSwitchedOffGroups(categories.rows as Row[]) });
});

/** Match the booking's schedule window and fee context without changing tariff policy. */
async function tierQuoteSchedule(scheduledFor: string | undefined, settings: Awaited<ReturnType<typeof getCarSettings>>) {
  if (!scheduledFor) return { scheduledFor: null } as const;
  if (!(await scheduledAvailable(settings.scheduled))) {
    return { error: "scheduling_unavailable", message: "Scheduling a car isn't available right now.", status: 403 } as const;
  }
  const checked = validateScheduledFor(scheduledFor, settings.scheduled);
  if ("error" in checked) return { error: "invalid_time", message: checked.error, status: 400 } as const;
  return { scheduledFor: new Date(`${checked.at.replace(" ", "T")}Z`).toISOString() };
}

function reviewedTierFare(
  distanceKm: number,
  tier: CarServiceTier,
  pricing: NonNullable<Awaited<ReturnType<typeof getCarSettings>>["servicePricing"]>,
  size: "normal" | "large",
  context: Parameters<typeof tierFareDetail>[4],
  scheduled: boolean,
) {
  const now = new Date();
  const current = tierFareDetail(distanceKm, tier, pricing, size, { ...context, now, scheduled });
  // The difference uses final fares with the same premiums, cap and rounding.
  const scheduledAdjustment = scheduled
    ? current.fare - tierFare(distanceKm, tier, pricing, size, { ...context, now, scheduled: false })
    : 0;
  return { ...current, scheduledAdjustment };
}

carRoutes.get("/car/service-options", async (c) => {
  c.header("Cache-Control", "private, no-store");
  if (!(await hasColumn("car_bookings", "service_tier")) || !(await hasColumn("vehicles", "accepts_convenient"))) return c.json({ error: "tiers_unavailable" }, 503);
  if (!(await hasColumn("car_bookings", "vehicle_size"))) return c.json({ error: "vehicle_sizes_unavailable" }, 503);
  const parsed = z.object({ pickupLat: z.coerce.number().min(-90).max(90), pickupLng: z.coerce.number().min(-180).max(180), destinationLat: z.coerce.number().min(-90).max(90), destinationLng: z.coerce.number().min(-180).max(180), scheduledFor: z.string().min(1).max(40).optional() }).safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "invalid_location" }, 400);
  const settings = await getCarSettings();
  const pricing = settings.servicePricing!;
  const t = parsed.data;
  const schedule = await tierQuoteSchedule(t.scheduledFor, settings);
  if ("error" in schedule) return c.json({ error: schedule.error, message: schedule.message }, schedule.status);
  const distanceKm = haversineKm(t.pickupLat, t.pickupLng, t.destinationLat, t.destinationLng);
  await ensureSandboxCarDrivers(t.pickupLat, t.pickupLng);
  const counts = await nearbyTierCounts(t.pickupLat, t.pickupLng, settings.maxPickupKm, pricing.xlMinSeats);
  const where = { pickup: { lat: t.pickupLat, lng: t.pickupLng }, dropoff: { lat: t.destinationLat, lng: t.destinationLng }, demandRatio: pricing.engine?.multipliers.demand.enabled ? await currentDemandRatio({ service: "car_convenient", pickup: { lat: t.pickupLat, lng: t.pickupLng } }) : null };
  const options = (["normal", "large"] as const).flatMap((size) => (["convenient", "comfort"] as const).map((tier) => ({ size, tier, ...reviewedTierFare(distanceKm, tier, pricing, size, where, !!schedule.scheduledFor), nearby: counts[size][tier] })));
  return c.json({ distanceKm: Math.round(distanceKm * 10) / 10, distanceBasis: "straight_line", scheduledFor: schedule.scheduledFor, options });
});

/** How many cars of one category (Luxury, Ambulance, a cargo type…) are online and free near a point. */
carRoutes.get("/car/category-nearby", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const parsed = z.object({ categoryId: z.string().min(1), lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).safeParse(c.req.query());
  if (!parsed.success) return c.json({ error: "invalid_query" }, 400);
  const category = await activeCategory(parsed.data.categoryId);
  if (!category) return c.json({ error: "invalid_category" }, 400);
  const settings = await getCarSettings();
  if (category.service_group === "luxury") {
    const environment = await getPlatformEnvironment();
    if (!(await hasTable("vip_vehicle_inventory")) || (environment === "live" && !settings.vipLiveBookingEnabled)) return c.json({ nearby: 0 });
    const supply = await findVipSupply({
      environment, categoryId: String(category.id), window: serviceWindow(new Date(), 0, 0, settings.scheduled.avgSpeedKmh, settings.vipTurnaroundMinutes!),
      requirements: singlePassenger, customerId: c.get("user").sub, immediate: true, freshnessMinutes: settings.scheduled.noSignalMinutes,
      pickupLat: parsed.data.lat, pickupLng: parsed.data.lng, maxPickupKm: settings.maxPickupKm,
    });
    return c.json({ nearby: supply ? 1 : 0 });
  }
  await ensureSandboxCarDrivers(parsed.data.lat, parsed.data.lng);
  return c.json({ nearby: await nearbyCategoryDrivers(parsed.data.categoryId, parsed.data.lat, parsed.data.lng, settings.maxPickupKm) });
});

// ---- Who am I: owner / driver status, vehicles, current car -----------------

carRoutes.get("/car/me", async (c) => {
  const user = c.get("user");
  const partner = (await db.execute({ sql: "SELECT * FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  const vehicles = await db.execute({
    sql: `SELECT v.*, cat.name AS category_name, a.driver_id, d.name AS driver_name
          FROM vehicles v JOIN vehicle_categories cat ON cat.id = v.category_id
          LEFT JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.status = 'active'
          LEFT JOIN users d ON d.id = a.driver_id
          WHERE v.owner_id = ? ORDER BY v.created_at DESC`,
    args: [user.sub],
  });
  const driving = await db.execute({
    sql: `SELECT v.id, v.plate, v.make, v.model, v.category_id, v.status, cat.name AS category_name
          FROM vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id JOIN vehicle_categories cat ON cat.id = v.category_id
          WHERE a.driver_id = ? AND a.status = 'active'`,
    args: [user.sub],
  });
  const state = (await db.execute({ sql: "SELECT * FROM car_driver_state WHERE driver_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  const photoIds = await vehiclePhotoIds(vehicles.rows.map((v) => String((v as Row).id)));
  const documents = await documentKinds(user.sub);
  return c.json({
    needsVehicle: partner?.needs_vehicle === 1,
    documents,
    ownerStatus: (partner?.owner_status as string) ?? "none",
    driverStatus: (partner?.driver_status as string) ?? "none",
    vehicles: vehicles.rows.map((v) => ({ ...v, photos: photoIds[String((v as Row).id)] ?? [] })),
    assignedVehicles: driving.rows,
    online: state?.online === 1,
    activeVehicleId: (state?.vehicle_id as string | null) ?? null,
  });
});

const applySchema = z.object({
  as: z.enum(["owner", "driver"]),
  licenceExpiry: z.string().max(20).optional(),
  idDocumentKey: z.string().max(300).optional(),
  licenceKey: z.string().max(300).optional(),
  /** A driver who doesn't have a car: Peebee or an owner can provide one. */
  needsVehicle: z.boolean().optional(),
});

/** Apply to be a car owner and/or a driver. A manager approves it in Admin. */
carRoutes.post("/car/partner/apply", async (c) => {
  const user = c.get("user");
  const parsed = applySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const column = parsed.data.as === "owner" ? "owner_status" : "driver_status";
  await db.execute({ sql: "INSERT OR IGNORE INTO car_partners (user_id) VALUES (?)", args: [user.sub] });
  await ensureProviderWorkWallet("car", user.sub, await getPlatformEnvironment());
  const res = await db.execute({
    sql: `UPDATE car_partners SET ${column} = 'pending',
            id_document_key = COALESCE(?, id_document_key), licence_key = COALESCE(?, licence_key), licence_expiry = COALESCE(?, licence_expiry),
            updated_at = datetime('now')
          WHERE user_id = ? AND ${column} IN ('none', 'rejected')`,
    args: [parsed.data.idDocumentKey ?? null, parsed.data.licenceKey ?? null, parsed.data.licenceExpiry ?? null, user.sub],
  });
  if (res.rowsAffected === 0) return c.json({ error: "already_applied", message: "You've already applied — we'll tell you when it's reviewed." }, 409);
  if (parsed.data.as === "driver" && parsed.data.needsVehicle != null && (await hasColumn("car_partners", "needs_vehicle"))) {
    await db.execute({ sql: "UPDATE car_partners SET needs_vehicle = ? WHERE user_id = ?", args: [parsed.data.needsVehicle ? 1 : 0, user.sub] });
  }
  return c.json({ ok: true }, 201);
});

// ---- Owner -----------------------------------------------------------------

const vehicleSchema = z.object({
  categoryId: z.string().min(1),
  plate: z.string().trim().toUpperCase().min(3).max(16),
  make: z.string().trim().max(60).optional(),
  model: z.string().trim().max(60).optional(),
  year: z.number().int().min(1980).max(2100).optional(),
  colour: z.string().trim().max(40).optional(),
  modelCatalogId: z.string().max(80).optional(),
  serviceClass: z.enum(["convenient", "comfort"]).default("convenient"),
  acceptsConvenient: z.boolean().default(false),
  conditionGrade: z.enum(["excellent", "good", "fair"]).default("good"),
  seatCapacity: z.number().int().min(1).max(50).optional(),
  lastServiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  features: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
});

/** An approved owner puts a vehicle up for service; a manager approves it and assigns a driver. */
carRoutes.post("/car/vehicles", async (c) => {
  const user = c.get("user");
  const parsed = vehicleSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (parsed.data.lastServiceDate && parsed.data.lastServiceDate > new Date().toISOString().slice(0, 10)) return c.json({ error: "invalid_service_date", message: "Last service date cannot be in the future." }, 400);
  // Owners can add vehicles; so can drivers (their own car). A driver who isn't an owner yet
  // becomes one, pending, so the car and the owner profile are vetted on their own.
  const partner = (await db.execute({ sql: "SELECT owner_status, driver_status FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  const isOwner = partner?.owner_status === "approved";
  const isDriver = partner?.driver_status === "approved" || partner?.driver_status === "pending";
  if (!isOwner && !isDriver && partner?.owner_status !== "pending") return c.json({ error: "not_a_partner", message: "Apply to be an owner or a driver first." }, 403);
  if (partner?.owner_status === "none" || partner?.owner_status === "rejected") {
    await db.execute({ sql: "UPDATE car_partners SET owner_status = 'pending', updated_at = datetime('now') WHERE user_id = ?", args: [user.sub] });
  }
  const category = (await db.execute({ sql: "SELECT 1 FROM vehicle_categories WHERE id = ? AND active = 1", args: [parsed.data.categoryId] })).rows[0];
  if (!category) return c.json({ error: "invalid_category" }, 400);
  const id = newId("veh");
  const model = parsed.data.modelCatalogId ? CAR_MODEL_CATALOG.find((m) => m.id === parsed.data.modelCatalogId) : undefined;
  if (parsed.data.modelCatalogId && !model) return c.json({ error: "invalid_model" }, 400);
  try {
    const profileColumns = ["model_catalog_id", "service_class", "condition_grade", "seat_capacity", "features_json", "last_service_date"];
    const profileReady = (await Promise.all(profileColumns.map((column) => hasColumn("vehicles", column)))).every(Boolean);
    const make = model?.make ?? parsed.data.make ?? null;
    const modelName = model ? `${model.model}${model.variant ? ` ${model.variant}` : ""}` : parsed.data.model ?? null;
    if (profileReady) {
      const allowsConvenient = parsed.data.serviceClass === "comfort" && parsed.data.acceptsConvenient;
      const hasPreference = await hasColumn("vehicles", "accepts_convenient");
      await db.execute({
        sql: `INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour, model_catalog_id, service_class, condition_grade, seat_capacity, features_json, last_service_date${hasPreference ? ", accepts_convenient" : ""}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${hasPreference ? ", ?" : ""})`,
        args: [id, user.sub, parsed.data.categoryId, parsed.data.plate, make, modelName, parsed.data.year ?? null, parsed.data.colour ?? null, model?.id ?? null, parsed.data.serviceClass, parsed.data.conditionGrade, parsed.data.seatCapacity ?? model?.seats ?? null, JSON.stringify(parsed.data.features), parsed.data.lastServiceDate ?? null, ...(hasPreference ? [allowsConvenient ? 1 : 0] : [])],
      });
    } else {
      await db.execute({ sql: "INSERT INTO vehicles (id, owner_id, category_id, plate, make, model, year, colour) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", args: [id, user.sub, parsed.data.categoryId, parsed.data.plate, make, modelName, parsed.data.year ?? null, parsed.data.colour ?? null] });
    }
  } catch {
    return c.json({ error: "plate_taken", message: "A vehicle with that number plate is already registered." }, 409);
  }
  return c.json({ id }, 201);
});

carRoutes.patch("/car/vehicles/:id/ride-service", async (c) => {
  if (!(await hasColumn("vehicles", "accepts_convenient"))) return c.json({ error: "tiers_unavailable" }, 503);
  const parsed = z.object({ serviceClass: z.enum(["convenient", "comfort"]), acceptsConvenient: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const owner = c.get("user");
  const updated = await db.execute({ sql: "UPDATE vehicles SET service_class = ?, accepts_convenient = ? WHERE id = ? AND owner_id = ?", args: [parsed.data.serviceClass, parsed.data.serviceClass === "comfort" && parsed.data.acceptsConvenient ? 1 : 0, c.req.param("id"), owner.sub] });
  return updated.rowsAffected ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
});

/** The owner's view of rides being taken in their vehicles, current first. */
carRoutes.get("/car/owner/rides", async (c) => {
  const user = c.get("user");
  const res = await db.execute({
    sql: `SELECT b.id, b.order_id, b.status, b.vehicle_id, v.plate, du.name AS driver_name, o.stage, o.pickup_address, o.destination_address,
                 o.estimated_total, o.final_total, b.owner_amount, b.driver_amount, b.platform_amount, b.pool_amount, b.settled_at, b.created_at
          FROM car_bookings b
          JOIN orders o ON o.id = b.order_id
          LEFT JOIN vehicles v ON v.id = b.vehicle_id
          LEFT JOIN users du ON du.id = b.driver_id
          WHERE b.owner_id = ? ORDER BY (b.status = 'requested') DESC, b.created_at DESC LIMIT 100`,
    args: [user.sub],
  });
  const earned = (await db.execute({ sql: "SELECT COALESCE(SUM(owner_amount), 0) AS total FROM car_bookings WHERE owner_id = ? AND status = 'completed'", args: [user.sub] })).rows[0] as Row;
  // What each of their drivers has earned from rides in the owner's cars.
  const drivers = (await db.execute({
    sql: `SELECT b.driver_id, du.name, COUNT(*) AS rides, COALESCE(SUM(b.driver_amount), 0) AS driver_earned, COALESCE(SUM(b.owner_amount), 0) AS owner_earned
          FROM car_bookings b JOIN users du ON du.id = b.driver_id
          WHERE b.owner_id = ? AND b.status = 'completed' AND b.driver_id != ? GROUP BY b.driver_id, du.name ORDER BY driver_earned DESC`,
    args: [user.sub, user.sub],
  })).rows as Row[];
  return c.json({
    rides: res.rows,
    totalEarned: Number(earned.total),
    drivers: drivers.map((d) => ({ driverId: d.driver_id, name: d.name, rides: Number(d.rides), driverEarned: Number(d.driver_earned), ownerEarned: Number(d.owner_earned) })),
  });
});

// ---- Driver ----------------------------------------------------------------

const onlineSchema = z.object({
  online: z.boolean(),
  vehicleId: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

carRoutes.post("/car/driver/online", async (c) => {
  const user = c.get("user");
  const parsed = onlineSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const partner = (await db.execute({ sql: "SELECT driver_status, licence_expiry FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  if (partner?.driver_status !== "approved") return c.json({ error: "not_a_driver", message: "You need to be an approved driver first." }, 403);
  if (parsed.data.online && partner.licence_expiry && Date.parse(`${String(partner.licence_expiry).slice(0, 10)}T23:59:59Z`) < Date.now()) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired. Renew it before going online." }, 403);
  }

  // A driver in a Taxipress line (or on its road) isn't given car rides as well.
  if (parsed.data.online && (await isInLine(user.sub))) {
    return c.json({ error: "in_taxipress_line", message: "You're in the Taxipress line. Leave it before taking car rides." }, 409);
  }

  let vehicleId: string | null = null;
  if (parsed.data.online) {
    const assigned = await db.execute({
      sql: `SELECT v.id FROM vehicle_assignments a JOIN vehicles v ON v.id = a.vehicle_id
            WHERE a.driver_id = ? AND a.status = 'active' AND v.status = 'approved' ${parsed.data.vehicleId ? "AND v.id = ?" : ""}
            ORDER BY a.assigned_at DESC LIMIT 1`,
      args: parsed.data.vehicleId ? [user.sub, parsed.data.vehicleId] : [user.sub],
    });
    vehicleId = (assigned.rows[0]?.id as string | undefined) ?? null;
    if (!vehicleId) return c.json({ error: "no_vehicle", message: parsed.data.vehicleId ? "That car is no longer available to drive. Review your assignments in Driving and choose again." : "No approved vehicle has been assigned to you yet." }, 409);
  }
  await db.execute({
    sql: `INSERT INTO car_driver_state (driver_id, vehicle_id, online, lat, lng) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(driver_id) DO UPDATE SET vehicle_id = excluded.vehicle_id, online = excluded.online,
            lat = COALESCE(excluded.lat, lat), lng = COALESCE(excluded.lng, lng), updated_at = datetime('now')`,
    args: [user.sub, vehicleId, parsed.data.online ? 1 : 0, parsed.data.lat ?? null, parsed.data.lng ?? null],
  });
  await trackOnline(user.sub, parsed.data.online);
  return c.json({ ok: true, online: parsed.data.online, vehicleId });
});

carRoutes.post("/car/driver/location", async (c) => {
  const user = c.get("user");
  const parsed = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  await db.execute({ sql: "UPDATE car_driver_state SET lat = ?, lng = ?, updated_at = datetime('now') WHERE driver_id = ?", args: [parsed.data.lat, parsed.data.lng, user.sub] });
  return c.json({ ok: true });
});

/** The driver's own state: online with an approved, assigned vehicle. */
async function onlineDriver(userId: string): Promise<{
  vehicleId: string; ownerId: string; categoryId: string; categoryKind: unknown; serviceClass: unknown;
  acceptsConvenient: unknown; seatCapacity: unknown; lat: number | null; lng: number | null;
  verifiedPayloadKg: number | null; cargoLengthCm: number | null; cargoWidthCm: number | null;
  cargoHeightCm: number | null; availableHelpers: number | null; maintenanceUntil: string | null;
  insuranceExpiry: string | null;
} | null> {
  const preference = await hasColumn("vehicles", "accepts_convenient");
  const hasFreight = await hasColumn("vehicles", "verified_payload_kg");
  const hasInsurance = await hasColumn("vehicles", "insurance_expiry");
  const kindSql = await effectiveKindSql("cat");
  const environment = await getPlatformEnvironment();
  const freshnessClause = environment === "sandbox" ? "" : "AND s.updated_at >= datetime('now', '-30 minutes')";
  const maintClause = hasFreight ? "AND (v.maintenance_until IS NULL OR datetime(v.maintenance_until) <= datetime('now'))" : "";
  const res = await db.execute({
    sql: `SELECT s.vehicle_id, s.lat, s.lng, v.owner_id, v.category_id, ${kindSql} AS category_kind, v.service_class, v.seat_capacity,
                 ${preference ? "v.accepts_convenient" : "0 AS accepts_convenient"}
                 ${hasFreight ? ", v.verified_payload_kg, v.cargo_length_cm, v.cargo_width_cm, v.cargo_height_cm, v.available_helpers, v.maintenance_until" : ""}
                 ${hasInsurance ? ", v.insurance_expiry" : ""}
          FROM car_driver_state s
          JOIN car_partners p ON p.user_id = s.driver_id AND p.driver_status = 'approved'
            AND (p.licence_expiry IS NULL OR date(p.licence_expiry) >= date('now'))
          JOIN vehicles v ON v.id = s.vehicle_id AND v.status = 'approved' ${maintClause}
          JOIN vehicle_categories cat ON cat.id = v.category_id
          JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.driver_id = s.driver_id AND a.status = 'active'
          WHERE s.driver_id = ? AND s.online = 1 ${freshnessClause}`,
    args: [userId],
  });
  const row = res.rows[0] as Row | undefined;
  if (!row) return null;
  return {
    vehicleId: String(row.vehicle_id), ownerId: String(row.owner_id), categoryId: String(row.category_id),
    categoryKind: row.category_kind, serviceClass: row.service_class, acceptsConvenient: row.accepts_convenient,
    seatCapacity: row.seat_capacity, lat: row.lat as number | null, lng: row.lng as number | null,
    verifiedPayloadKg: row.verified_payload_kg != null ? Number(row.verified_payload_kg) : null,
    cargoLengthCm: row.cargo_length_cm != null ? Number(row.cargo_length_cm) : null,
    cargoWidthCm: row.cargo_width_cm != null ? Number(row.cargo_width_cm) : null,
    cargoHeightCm: row.cargo_height_cm != null ? Number(row.cargo_height_cm) : null,
    availableHelpers: row.available_helpers != null ? Number(row.available_helpers) : null,
    maintenanceUntil: (row.maintenance_until as string | null) ?? null,
    insuranceExpiry: (row.insurance_expiry as string | null) ?? null,
  };
}

/** Open car rides for the driver's vehicle category, nearest first. */
carRoutes.get("/car/driver/jobs", async (c) => {
  const user = c.get("user");
  const driver = await onlineDriver(user.sub);
  if (!driver) return c.json({ jobs: [] });
  const carSettings = await getCarSettings();
  const { maxPickupKm } = carSettings;
  const environment = await getPlatformEnvironment();
  const openSql = await openForDriversSql(carSettings.scheduled.openMinutes);
  const scheduledSelect = (await hasColumn("car_bookings", "scheduled_for")) ? "b.scheduled_for" : "NULL";
  const tiersReady = await hasColumn("car_bookings", "service_tier");
  const sizesReady = await hasColumn("car_bookings", "vehicle_size");
  const notesReady = await hasColumn("car_bookings", "trip_note");
  const vipReady = await hasTable("vip_booking_quotes");
  const vipOnlyDriver = vipReady
    ? "AND (q.id IS NULL OR (q.driver_id = ? AND q.vehicle_id = ? AND q.environment = o.environment))" : "";
  const scheduleVisibility = vipReady && openSql ? `AND (q.id IS NOT NULL OR (${openSql.replace(/^AND /, "")}))` : openSql;
  const hasMoveBookings = await hasTable("move_bookings");
  const jobKindSql = await effectiveKindSql("cc");
  // The pool shows the job but withholds private patient notes (Ambulance) and raw freight notes (Move/cargo).
  // Assigned crew/drivers read full manifest & notes from their active job after accepting.
  const jobNotes = notesReady ? `CASE WHEN (SELECT ${jobKindSql} FROM vehicle_categories cc WHERE cc.id = b.category_id) IN ('ambulance', 'cargo', 'luxury') THEN NULL ELSE b.trip_note END AS trip_note, b.hire_hours` : "NULL AS trip_note, NULL AS hire_hours";
  const moveJoin = hasMoveBookings ? "LEFT JOIN move_bookings mb ON mb.order_id = o.id" : "";
  const moveSelect = hasMoveBookings
    ? ", mb.declared_weight_kg, mb.max_item_length_cm, mb.max_item_width_cm, mb.max_item_height_cm, mb.package_count, mb.fragile, mb.helpers_requested, mb.helpers_accepted, mb.transport_fare, mb.helper_fare, mb.access_fare, mb.estimated_duration_minutes, mb.restricted_review_required, mb.restricted_review_status"
    : "";
  const res = await db.execute({
    sql: `SELECT o.*, b.category_id, (SELECT ${jobKindSql} FROM vehicle_categories cc WHERE cc.id = b.category_id) AS category_kind, (SELECT cc.name FROM vehicle_categories cc WHERE cc.id = b.category_id) AS category_name, ${jobNotes}, ${tiersReady ? "b.service_tier" : "NULL AS service_tier"}, ${sizesReady ? "b.vehicle_size" : "'normal' AS vehicle_size"}, ${scheduledSelect} AS scheduled_for, cu.name AS customer_name${moveSelect},
          ${vipReady ? "q.id AS vip_quote_id, q.starts_at AS vip_start, q.ends_at AS vip_end, q.requirements_json AS vip_requirements, q.extras_json AS vip_extras" : "NULL AS vip_quote_id"}
          FROM car_bookings b
          JOIN orders o ON o.id = b.order_id JOIN users cu ON cu.id = o.customer_id ${moveJoin}
          ${vipReady ? "LEFT JOIN vip_booking_quotes q ON q.order_id = o.id" : ""}
          WHERE ${tiersReady ? "(b.category_id = ? OR b.service_tier IS NOT NULL)" : "b.category_id = ?"} AND b.status = 'requested' AND o.rider_id IS NULL AND o.stage IN ('Create', 'Match')
          AND o.environment = ? ${scheduleVisibility} ${vipOnlyDriver}
          ${hasMoveBookings ? "AND (mb.order_id IS NULL OR mb.restricted_review_required = 0 OR mb.restricted_review_status = 'approved')" : ""}
          AND o.id NOT IN (SELECT order_id FROM order_rider_exclusions WHERE rider_id = ?)`,
    args: [driver.categoryId, environment, ...(vipReady ? [user.sub, driver.vehicleId] : []), user.sub],
  });
  const applied = new Set(
    ((await db.execute({ sql: "SELECT order_id FROM order_applications WHERE rider_id = ? AND status = 'pending'", args: [user.sub] })).rows as Row[]).map((r) => String(r.order_id)),
  );
  const bidCtx = await loadBiddingContext();
  const modes = [...new Set([...bidCtx.enabledModes, "customer_selects" as const])];
  const driverVehicleRow: Row = {
    verified_payload_kg: driver.verifiedPayloadKg,
    cargo_length_cm: driver.cargoLengthCm,
    cargo_width_cm: driver.cargoWidthCm,
    cargo_height_cm: driver.cargoHeightCm,
    available_helpers: driver.availableHelpers,
    maintenance_until: driver.maintenanceUntil,
    insurance_expiry: driver.insuranceExpiry,
  };
  const filteredRows: Row[] = [];
  for (const o of res.rows as Row[]) {
    if (o.service_tier && !(driver.categoryKind === "passenger" && driver.lat != null && driver.lng != null && acceptsTier({ service_class: driver.serviceClass, accepts_convenient: driver.acceptsConvenient, seat_capacity: driver.seatCapacity, lat: driver.lat, lng: driver.lng }, o.service_tier as CarServiceTier, carSettings.servicePricing!.xlMinSeats, o.service_tier === "xl" ? "large" : o.vehicle_size === "large" ? "large" : "normal"))) continue;
    if (hasMoveBookings && o.declared_weight_kg != null) {
      if (!vehicleFitsMoveBooking(driverVehicleRow, o)) continue;
      if (o.scheduled_for && (await hasScheduledMoveConflict(user.sub, environment, String(o.scheduled_for), Number(o.estimated_duration_minutes ?? 90), String(o.id)))) continue;
    }
    filteredRows.push(o);
  }
  const jobs = filteredRows
    .map((o) => {
      const point = orderMatchPoint(o);
      const km = point && driver.lat != null && driver.lng != null ? haversineKm(point.lat, point.lng, driver.lat, driver.lng) : null;
      const radius = currentVisibilityRadiusKm(o.updated_at as string);
      const bidding = computeBidding(o, bidCtx.settings, modes);
      const firstName = typeof o.customer_name === "string" && o.customer_name.trim() ? o.customer_name.trim().split(/\s+/)[0] : null;
      return {
        km,
        job: {
          id: o.id,
          // Unassigned pool withholds full customer name and exact street addresses until a driver/crew claims the job.
          customerName: o.category_kind === "luxury" ? null : firstName,
          pickupAddress: o.pickup_area ?? null,
          destinationAddress: o.destination_area ?? null,
          pickupArea: o.pickup_area ?? null,
          destinationArea: o.destination_area ?? null,
          distanceKm: o.distance_km,
          fare: o.estimated_total,
          serviceTier: o.service_tier ?? null,
          categoryKind: o.category_kind ?? null,
          ...(o.category_kind === "ambulance" ? { requestedCategoryName: o.category_name ?? null } : {}),
          tripNote: o.trip_note ?? null,
          hireHours: o.hire_hours ?? null,
          vehicleSize: o.vehicle_size ?? "normal",
          pickupDistanceKm: km != null ? Math.round(km * 10) / 10 : null,
          matchingMode: o.matching_mode,
          scheduledFor: o.scheduled_for ? new Date(`${String(o.scheduled_for).replace(" ", "T")}Z`).toISOString() : null,
          applied: applied.has(String(o.id)),
          bidding: bidding.active && !o.vip_quote_id ? { appPrice: bidding.appPrice, min: bidding.min, max: bidding.max } : null,
          vipScope: o.vip_quote_id ? {
            startsAt: o.scheduled_for ? o.vip_start : null, estimatedEndAt: o.scheduled_for ? o.vip_end : null,
            passengers: JSON.parse(String(o.vip_requirements)).passengers, luggage: JSON.parse(String(o.vip_requirements)).luggage,
            wheelchairAccessible: JSON.parse(String(o.vip_requirements)).wheelchairAccessible,
            extras: JSON.parse(String(o.vip_extras)),
          } : null,
          ...(hasMoveBookings && o.declared_weight_kg != null ? {
            moveSummary: {
              declaredWeightKg: Number(o.declared_weight_kg),
              packageCount: o.package_count != null ? Number(o.package_count) : null,
              fragile: Number(o.fragile ?? 0) === 1,
              helpersAccepted: Number(o.helpers_accepted ?? 0),
              transportFare: Number(o.transport_fare ?? 0),
              helperFare: Number(o.helper_fare ?? 0),
              accessFare: Number(o.access_fare ?? 0),
              estimatedDurationMinutes: Number(o.estimated_duration_minutes ?? 90),
            },
          } : {}),
        },
        visible: Boolean(o.vip_quote_id && o.scheduled_for) || km == null || (km <= maxPickupKm && (radius == null || km <= radius)),
      };
    })
    .filter((e) => e.visible)
    .sort((a, b) => (driver.serviceClass === "comfort" ? Number(b.job.serviceTier === "comfort") - Number(a.job.serviceTier === "comfort") : 0) || (a.km ?? Infinity) - (b.km ?? Infinity));
  return c.json({ jobs: jobs.map((e) => e.job) });
});

/** The driver's ride in progress (if any) and their recent finished rides. */
carRoutes.get("/car/driver/active", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  // A ride booked for someone else: the driver meets the passenger, not the booker.
  const passengerSelect = (await hasColumn("orders", "passenger_name")) ? "o.passenger_name, o.passenger_phone" : "NULL AS passenger_name, NULL AS passenger_phone";
  const notesSelect = (await hasColumn("car_bookings", "trip_note")) ? "b.trip_note, b.hire_hours" : "NULL AS trip_note, NULL AS hire_hours";
  const activeKindSql = await effectiveKindSql("cc");
  const active = await db.execute({
    sql: `SELECT o.id, o.stage, o.estimated_total, o.final_total, o.pickup_address, o.pickup_lat, o.pickup_lng,
                 o.destination_address, o.destination_lat, o.destination_lng, o.distance_km, o.customer_id, cu.name AS customer_name,
                 (SELECT ${activeKindSql} FROM vehicle_categories cc WHERE cc.id = b.category_id) AS category_kind, (SELECT cc.name FROM vehicle_categories cc WHERE cc.id = b.category_id) AS category_name, ${notesSelect},
                 ${passengerSelect}
          FROM orders o JOIN car_bookings b ON b.order_id = o.id JOIN users cu ON cu.id = o.customer_id
          WHERE o.rider_id = ? AND o.environment = ? AND o.stage NOT IN ('Settle', 'Cancelled')
          ORDER BY CASE WHEN o.stage IN ('Deliver','Arrived','PickedUp','Handover') THEN 0 ELSE 1 END
          ${await hasColumn("car_bookings", "scheduled_for") ? ", b.scheduled_for" : ""}, o.created_at LIMIT 1`,
    args: [user.sub, environment],
  });
  const recent = await db.execute({
    sql: `SELECT b.order_id, b.driver_amount, b.settled_at, o.pickup_address, o.destination_address
          FROM car_bookings b JOIN orders o ON o.id = b.order_id
          WHERE b.driver_id = ? AND b.environment = ? AND b.status = 'completed' ORDER BY b.settled_at DESC LIMIT 20`,
    args: [user.sub, environment],
  });
  const earned = (await db.execute({ sql: "SELECT COALESCE(SUM(driver_amount), 0) AS total FROM car_bookings WHERE driver_id = ? AND environment = ? AND status = 'completed'", args: [user.sub, environment] })).rows[0] as Row;
  const current = active.rows[0];
  const hire = current?.hire_hours ? await retainedHire(String(current.id), environment) : null;
  const vip = current?.category_kind === "luxury" && await hasTable("vip_booking_quotes") ? (await db.execute({
    sql: `SELECT q.requirements_json,q.extras_json FROM vip_booking_quotes q JOIN orders o ON o.id=q.order_id AND o.environment=q.environment
          WHERE o.id=? AND o.environment=? AND o.rider_id=?`,
    args: [String(current.id), environment, user.sub],
  })).rows[0] : undefined;
  return c.json({ active: current ? { ...current, ...(current.category_kind === "luxury" ? { passenger_phone: null } : {}), hire,
    vip_contract: Boolean(vip), vip_requirements: vip ? JSON.parse(String(vip.requirements_json)) : null, vip_extras: vip ? JSON.parse(String(vip.extras_json)) : [],
  } : null, recent: recent.rows, totalEarned: Number(earned.total) });
});

const driverApplySchema = z.object({ bidAmount: z.number().int().positive().optional() });

/** A driver offers to take a car ride — at the app's fare, or with their own price when bidding is on. */
carRoutes.post("/car/orders/:id/apply", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = driverApplySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const driver = await onlineDriver(user.sub);
  if (!driver) return c.json({ error: "not_online", message: "Go online with your assigned vehicle first." }, 409);

  const environment = await getPlatformEnvironment();
  const tierColumn = await hasColumn("car_bookings", "service_tier");
  const sizeColumn = await hasColumn("car_bookings", "vehicle_size");
  const booking = (await db.execute({ sql: `SELECT o.*, b.category_id${tierColumn ? ", b.service_tier" : ""}${sizeColumn ? ", b.vehicle_size" : ""} FROM orders o JOIN car_bookings b ON b.order_id = o.id WHERE o.id = ? AND o.environment = ?`, args: [id, environment] })).rows[0] as Row | undefined;
  const settings = await getCarSettings();
  const eligible = booking && (booking.service_tier
    ? driver.categoryKind === "passenger" && driver.lat != null && driver.lng != null && acceptsTier({ service_class: driver.serviceClass, accepts_convenient: driver.acceptsConvenient, seat_capacity: driver.seatCapacity, lat: driver.lat, lng: driver.lng }, booking.service_tier as CarServiceTier, settings.servicePricing!.xlMinSeats, booking.service_tier === "xl" ? "large" : booking.vehicle_size === "large" ? "large" : "normal")
    : booking.category_id === driver.categoryId);
  const order = eligible ? booking : undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (await isVipContract(id, environment)) return c.json({ error: "vip_acceptance_required" }, 409);
  if (order.rider_id || !["Create", "Match"].includes(String(order.stage))) return c.json({ error: "already_claimed", message: "This ride has already been taken." }, 409);
  if (order.matching_mode !== "customer_selects") return c.json({ error: "wrong_mode", message: "This ride is assigned automatically." }, 409);
  const excluded = await db.execute({ sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?", args: [id, user.sub] });
  if (excluded.rows.length > 0) return c.json({ error: "not_eligible", message: "You previously declined this ride." }, 403);

  if (await hasTable("move_bookings")) {
    const mv = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [id] })).rows[0] as Row | undefined;
    if (mv) {
      if (Number(mv.restricted_review_required) === 1 && mv.restricted_review_status !== "approved") {
        return c.json({ error: "restricted_review_pending", message: "This freight job is pending operations review." }, 409);
      }
      if (!vehicleFitsMoveBooking({ verified_payload_kg: driver.verifiedPayloadKg, cargo_length_cm: driver.cargoLengthCm, cargo_width_cm: driver.cargoWidthCm, cargo_height_cm: driver.cargoHeightCm, available_helpers: driver.availableHelpers, maintenance_until: driver.maintenanceUntil, insurance_expiry: driver.insuranceExpiry }, mv)) {
        return c.json({ error: "vehicle_unsuitable", message: "Your truck's verified capacity or helper count does not meet this Move job's requirements." }, 409);
      }
      if (mv.scheduled_for && (await hasScheduledMoveConflict(user.sub, environment, String(mv.scheduled_for), Number(mv.estimated_duration_minutes ?? 90), id))) {
        return c.json({ error: "schedule_conflict", message: "This Move overlaps another scheduled Move booking on your roster." }, 409);
      }
    }
  }

  const point = orderMatchPoint(order);
  const km = point && driver.lat != null && driver.lng != null ? haversineKm(point.lat, point.lng, driver.lat, driver.lng) : null;
  const applySettings = await getCarSettings();
  const { maxPickupKm } = applySettings;
  if (await hasColumn("car_bookings", "scheduled_for")) {
    const sched = (await db.execute({ sql: "SELECT scheduled_for FROM car_bookings WHERE order_id = ?", args: [id] })).rows[0] as Row | undefined;
    if (sched?.scheduled_for && new Date(`${String(sched.scheduled_for).replace(" ", "T")}Z`).getTime() > Date.now() + applySettings.scheduled.openMinutes * 60000) {
      return c.json({ error: "not_open_yet", message: "This scheduled ride opens to drivers closer to pickup time." }, 409);
    }
  }
  if (km != null && km > maxPickupKm) return c.json({ error: "too_far", message: "This pickup is too far from you." }, 409);

  let bidAmount: number | null = null;
  if (parsed.data.bidAmount != null) {
    if (!(await hasColumn("order_applications", "bid_amount"))) return c.json({ error: "bidding_unavailable", message: "Bidding isn't ready yet — apply at the app price." }, 409);
    const ctx = await loadBiddingContext();
    const bidding = computeBidding(order, ctx.settings, [...new Set([...ctx.enabledModes, "customer_selects" as const])]);
    const checked = validateBid(bidding, parsed.data.bidAmount);
    if ("error" in checked) return c.json({ error: "bid_not_allowed", message: checked.error }, 400);
    bidAmount = checked.bid === bidding.appPrice ? null : checked.bid;
  }

  const bidColumn = await hasColumn("order_applications", "bid_amount");
  const result = await db.execute({
    sql: `INSERT INTO order_applications (id, order_id, rider_id, distance_km, status${bidColumn ? ", bid_amount" : ""})
          SELECT ?, ?, ?, ?, 'pending'${bidColumn ? ", ?" : ""}
          WHERE EXISTS (SELECT 1 FROM orders WHERE id = ? AND rider_id IS NULL AND stage IN ('Create', 'Match'))
            AND NOT EXISTS (SELECT 1 FROM orders WHERE rider_id = ? AND environment = ? AND stage NOT IN ('Settle', 'Cancelled'))
          ON CONFLICT(order_id, rider_id) DO UPDATE SET distance_km = excluded.distance_km, status = 'pending'${bidColumn ? ", bid_amount = excluded.bid_amount" : ""}`,
    args: [newId("app"), id, user.sub, km, ...(bidColumn ? [bidAmount] : []), id, user.sub, String(order.environment)],
  });
  if (result.rowsAffected === 0) return c.json({ error: "driver_unavailable", message: "This ride is no longer available or you already have an active ride." }, 409);

  // Stamp which vehicle (and so which owner) is taking the ride.
  return c.json({ ok: true });
});

/**
 * Genuine independent acceptance for first-to-claim Car and Ambulance dispatches.
 * An eligible online driver/crew actively claims the open job; no silent auto-assignment.
 */
carRoutes.post("/car/orders/:id/claim", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const driver = await onlineDriver(user.sub);
  if (!driver) return c.json({ error: "not_online", message: "Go online with an eligible vehicle and current location first." }, 409);

  const environment = await getPlatformEnvironment();
  const tierColumn = await hasColumn("car_bookings", "service_tier");
  const sizeColumn = await hasColumn("car_bookings", "vehicle_size");
  const booking = (await db.execute({
    sql: `SELECT o.*, b.category_id${tierColumn ? ", b.service_tier" : ""}${sizeColumn ? ", b.vehicle_size" : ""}
          FROM orders o JOIN car_bookings b ON b.order_id = o.id
          WHERE o.id = ? AND o.environment = ?`,
    args: [id, environment],
  })).rows[0] as Row | undefined;
  const settings = await getCarSettings();
  const eligible = booking && (booking.service_tier
    ? driver.categoryKind === "passenger" && driver.lat != null && driver.lng != null && acceptsTier({ service_class: driver.serviceClass, accepts_convenient: driver.acceptsConvenient, seat_capacity: driver.seatCapacity, lat: driver.lat, lng: driver.lng }, booking.service_tier as CarServiceTier, settings.servicePricing!.xlMinSeats, booking.service_tier === "xl" ? "large" : booking.vehicle_size === "large" ? "large" : "normal")
    : booking.category_id === driver.categoryId);
  if (!eligible || !booking) return c.json({ error: "not_found" }, 404);
  if (booking.customer_id === user.sub) return c.json({ error: "self_transaction", message: "You can't accept your own booking." }, 409);
  if (booking.rider_id === user.sub && !["Settle", "Cancelled"].includes(String(booking.stage))) {
    return c.json({ ok: true, orderId: id });
  }
  if (booking.rider_id || !["Create", "Match"].includes(String(booking.stage))) {
    return c.json({ error: "already_claimed", message: "This job has already been accepted." }, 409);
  }
  if (booking.matching_mode !== "first_to_claim") {
    return c.json({ error: "wrong_mode", message: "This ride takes applications — use /apply instead." }, 409);
  }
  const excluded = await db.execute({ sql: "SELECT 1 FROM order_rider_exclusions WHERE order_id = ? AND rider_id = ?", args: [id, user.sub] });
  if (excluded.rows.length > 0) return c.json({ error: "not_eligible", message: "You previously declined this job." }, 403);

  if (await hasTable("move_bookings")) {
    const mv = (await db.execute({ sql: "SELECT * FROM move_bookings WHERE order_id = ?", args: [id] })).rows[0] as Row | undefined;
    if (mv) {
      if (Number(mv.restricted_review_required) === 1 && mv.restricted_review_status !== "approved") {
        return c.json({ error: "restricted_review_pending", message: "This freight job is pending operations review." }, 409);
      }
      if (!vehicleFitsMoveBooking({ verified_payload_kg: driver.verifiedPayloadKg, cargo_length_cm: driver.cargoLengthCm, cargo_width_cm: driver.cargoWidthCm, cargo_height_cm: driver.cargoHeightCm, available_helpers: driver.availableHelpers, maintenance_until: driver.maintenanceUntil, insurance_expiry: driver.insuranceExpiry }, mv)) {
        return c.json({ error: "vehicle_unsuitable", message: "Your truck's verified capacity or helper count does not meet this Move job's requirements." }, 409);
      }
      if (mv.scheduled_for && (await hasScheduledMoveConflict(user.sub, environment, String(mv.scheduled_for), Number(mv.estimated_duration_minutes ?? 90), id))) {
        return c.json({ error: "schedule_conflict", message: "This Move overlaps another scheduled Move booking on your roster." }, 409);
      }
    }
  }
  const vipQuote = (await hasTable("vip_booking_quotes")) ? (await db.execute({
    sql: "SELECT q.*, b.scheduled_for, b.hire_hours FROM vip_booking_quotes q JOIN car_bookings b ON b.order_id = q.order_id WHERE q.order_id = ? AND q.environment = ?",
    args: [id, environment],
  })).rows[0] : undefined;
  if (vipQuote) {
    if (vipQuote.driver_id !== user.sub || vipQuote.vehicle_id !== driver.vehicleId) return c.json({ error: "not_found" }, 404);
    const scheduled = Boolean(vipQuote.scheduled_for);
    const window = scheduled ? quoteWindow(vipQuote) : serviceWindow(new Date(), Number(booking.distance_km ?? 0),
      Number(vipQuote.hire_hours ?? 0), settings.scheduled.avgSpeedKmh, settings.vipTurnaroundMinutes!);
    const spec = {
      environment, categoryId: String(booking.category_id), window,
      requirements: vipRequirementsSchema.parse(JSON.parse(String(vipQuote.requirements_json))),
      customerId: String(booking.customer_id), orderId: id, selection: quoteSelection(vipQuote),
      immediate: !scheduled, freshnessMinutes: settings.scheduled.noSignalMinutes,
      pickupLat: Number(booking.pickup_lat), pickupLng: Number(booking.pickup_lng), maxPickupKm: settings.maxPickupKm,
    };
    const supply = await findVipSupply(spec);
    if (!supply || JSON.stringify(supply.extras) !== vipQuote.extras_json || Date.parse(window.endsAt) <= Date.now()) {
      return c.json({ error: "vip_supply_unavailable", message: "This vehicle or chauffeur can no longer cover the reviewed service." }, 409);
    }
    const check = await supplyQuery(spec);
    const tariff = JSON.parse(String(vipQuote.tariff_json));
    try {
      await executeBatch([
        {
          sql: `UPDATE orders SET rider_id = ?, stage = CASE WHEN EXISTS (SELECT 1 FROM payments p WHERE p.order_id = orders.id AND p.type = 'collection' AND p.status = 'successful') THEN 'Shop' ELSE 'Match' END,
                 updated_at = datetime('now') WHERE id = ? AND environment = ? AND rider_id IS NULL AND stage IN ('Create', 'Match')
                 AND EXISTS (SELECT 1 FROM (${check.sql}) eligible WHERE eligible.extras_json = ?)`,
          args: [user.sub, id, environment, ...check.args, String(supply.row.extras_json)],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO vip_reservations (order_id, environment, driver_id, vehicle_id, owner_id, assignment_id, reserve_from, reserve_until, agreement_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(order_id) DO UPDATE SET driver_id = excluded.driver_id,
                vehicle_id = excluded.vehicle_id, owner_id = excluded.owner_id, assignment_id = excluded.assignment_id,
                reserve_from = excluded.reserve_from, reserve_until = excluded.reserve_until, agreement_json = excluded.agreement_json, accepted_at = datetime('now')`,
          args: [id, environment, user.sub, driver.vehicleId, driver.ownerId, String(vipQuote.assignment_id),
            window.reserveFrom, window.reserveUntil, JSON.stringify({ shares: tariff.shares, deal: dealOf(supply.row), assignedAt: supply.row.assigned_at })],
        },
        {
          sql: "UPDATE car_bookings SET vehicle_id = ?, owner_id = ?, driver_id = ?, updated_at = datetime('now') WHERE order_id = ?",
          args: [driver.vehicleId, driver.ownerId, user.sub, id],
        },
        { sql: "UPDATE chat_messages SET rider_id = ? WHERE order_id = ? AND rider_id IS NULL", args: [user.sub, id] },
        { sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Match', 'Chauffeur accepted the reviewed service and reserved the vehicle', ?)",
          args: [newId("evt"), id, user.sub] },
      ]);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (message.includes("abort_atomic_write") || message.includes("bad JSON path")) return c.json({ error: "vip_supply_unavailable" }, 409);
      throw err;
    }
    return c.json({ ok: true, orderId: id });
  }

  const point = orderMatchPoint(booking);
  const km = point && driver.lat != null && driver.lng != null ? haversineKm(point.lat, point.lng, driver.lat, driver.lng) : null;
  if (km != null && km > settings.maxPickupKm) return c.json({ error: "too_far", message: "This pickup is outside your range." }, 409);

  try {
    await executeBatch([
      {
        sql: `UPDATE orders SET rider_id = ?, stage = 'Match', updated_at = datetime('now')
              WHERE id = ? AND environment = ? AND rider_id IS NULL AND stage IN ('Create', 'Match')
                AND NOT EXISTS (SELECT 1 FROM orders busy WHERE busy.rider_id = ? AND busy.environment = ? AND busy.stage NOT IN ('Settle', 'Cancelled'))`,
        args: [user.sub, id, environment, user.sub, environment],
      },
      requireChangedRow,
      {
        sql: `UPDATE car_bookings SET vehicle_id = ?, owner_id = ?, driver_id = ?, updated_at = datetime('now') WHERE order_id = ?`,
        args: [driver.vehicleId, driver.ownerId, user.sub, id],
      },
      {
        sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, 'Match', 'Driver accepted job', ?)",
        args: [newId("evt"), id, user.sub],
      },
    ]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err ?? "");
    if (msg.includes("abort_atomic_write") || msg.includes("bad JSON path")) {
      return c.json({ error: "already_claimed", message: "This job is no longer available or you already have an active ride." }, 409);
    }
    throw err;
  }
  await snapshotMoveAgreement(id, user.sub, driver.vehicleId).catch(() => undefined);
  return c.json({ ok: true, orderId: id });
});

// ---- Customer: quote and book --------------------------------------------------

const tripFields = z.object({
  categoryId: z.string().min(1).optional(),
  serviceTier: z.enum(["convenient", "comfort", "xl"]).optional(),
  vehicleSize: z.enum(["normal", "large"]).optional(),
  pickupArea: z.string().max(120).optional(),
  pickupAddress: z.string().max(240).optional(),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  destinationArea: z.string().max(120).optional(),
  destinationAddress: z.string().max(240).optional(),
  destinationLat: z.number().min(-90).max(90),
  destinationLng: z.number().min(-180).max(180),
  cargoDescription: z.string().trim().max(300).optional(),
  /** Luxury: hours the car and chauffeur stay with the customer, charged at the category's hourly rate on top of the trip. */
  hireHours: z.number().int().min(1).max(MAX_HIRE_HOURS).optional(),
  /** What is happening (Ambulance) or the occasion (Luxury); shown to the driver. */
  note: z.string().trim().max(300).optional(),
});
const oneService = (t: { categoryId?: string; serviceTier?: CarServiceTier }) => Boolean(t.categoryId) !== Boolean(t.serviceTier);
const tripSchema = tripFields.extend({ scheduledFor: z.string().min(1).max(40).optional() }).refine(oneService, { message: "Choose one car service." });

/** Booking-only: who rides, when it isn't the booker. */
const itinerary = tripFields.extend({
  scheduledFor: z.string().max(40).optional(), passenger: passengerSchema.optional(),
  guestConsent: z.literal(true).optional(), vipRequirements: vipRequirementsSchema.optional(),
});
const bookingSchema = itinerary.extend({ tierExpectedFare: z.number().int().positive().optional(), cargoExpectedFare: z.number().int().positive().optional(), cargoRequestId: z.string().uuid().optional(), vipRequestId: z.string().uuid().optional(), vipExpectedFare: z.number().int().positive().optional(), vipQuoteId: z.string().uuid().optional(), ambulanceRequestId: z.string().uuid().optional() }).refine(oneService, { message: "Choose one car service." });
const VIP_TERMS_VERSION = 1;

async function vipInputFingerprint(input: z.infer<typeof itinerary>) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(itinerary.parse(input))));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function vipTariff(category: Row, settings: Awaited<ReturnType<typeof getCarSettings>>) {
  return JSON.stringify({
    category: category.id, name: category.name, ratePerKm: category.rate_per_km,
    minimumFare: category.minimum_fare, ratePerHour: category.rate_per_hour, avgSpeedKmh: settings.scheduled.avgSpeedKmh,
    shares: resolveShares(category, settings.shares),
    reviewWindowMinutes: settings.vipQuoteMinutes, turnaroundMinutes: settings.vipTurnaroundMinutes,
    maxHireHours: settings.vipMaxHireHours,
  });
}

async function activeCategory(id: string): Promise<Row | undefined> {
  return (await db.execute({ sql: "SELECT * FROM vehicle_categories WHERE id = ? AND active = 1", args: [id] })).rows[0] as Row | undefined;
}

carRoutes.post("/car/vip/quote", requireRole("customer"), async (c) => {
  const parsed = itinerary.refine(oneService).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success || !parsed.data.categoryId) return c.json({ error: "invalid_body" }, 400);
  const input = parsed.data;
  const customerId = c.get("user").sub;
  const environment = await getPlatformEnvironment();
  const settings = await getCarSettings();
  if (!(await isServiceEnabled("ride")) || !(await isModuleLive("ride.luxury")) || (environment === "live" && !settings.vipLiveBookingEnabled)) {
    return c.json({ error: "vip_unavailable", message: "New VIP requests are currently paused." }, 403);
  }
  if (!(await hasTable("vip_booking_quotes"))) return c.json({ error: "vip_unavailable" }, 503);
  const category = await activeCategory(input.categoryId!);
  if (category?.service_group !== "luxury") return c.json({ error: "invalid_category", message: "Choose an available VIP class." }, 409);
  if (input.hireHours && (input.hireHours > settings.vipMaxHireHours! || !(Number(category.rate_per_hour) > 0) || !(await hasColumn("car_bookings", "hire_hours")))) {
    return c.json({ error: "hire_not_offered" }, 409);
  }
  if (input.passenger && (!input.guestConsent || !(await rideForOtherAvailable()))) return c.json({ error: "guest_unavailable", message: "Guest booking requires their consent and an approved guest account setting." }, 409);
  let scheduledFor: string | null = null;
  if (input.scheduledFor) {
    if (!(await scheduledAvailable(settings.scheduled))) return c.json({ error: "scheduling_unavailable" }, 409);
    const checked = validateScheduledFor(input.scheduledFor, settings.scheduled);
    if ("error" in checked) return c.json({ error: "invalid_time", message: checked.error }, 400);
    scheduledFor = new Date(`${checked.at.replace(" ", "T")}Z`).toISOString();
  } else if (!settings.onDemandEnabled) {
    return c.json({ error: "mode_disabled" }, 409);
  }
  const distanceKm = haversineKm(input.pickupLat, input.pickupLng, input.destinationLat, input.destinationLng);
  const requirements = input.vipRequirements ?? singlePassenger;
  const window = serviceWindow(scheduledFor ? new Date(scheduledFor) : new Date(), distanceKm, input.hireHours ?? 0,
    settings.scheduled.avgSpeedKmh, settings.vipTurnaroundMinutes!);
  const supply = await findVipSupply({
    environment, categoryId: String(category.id), window, requirements, customerId,
    immediate: !scheduledFor, freshnessMinutes: settings.scheduled.noSignalMinutes,
    pickupLat: input.pickupLat, pickupLng: input.pickupLng, maxPickupKm: settings.maxPickupKm,
  });
  if (!supply) return c.json({ error: scheduledFor ? "vip_supply_unavailable" : "no_nearby_car",
    message: "No verified vehicle and chauffeur can cover this class, time and set of requirements." }, 409);
  const tripAmount = categoryFare(category, distanceKm);
  const serviceAmount = categoryFare(category, distanceKm, input.hireHours);
  if (serviceAmount <= 0) return c.json({ error: "no_price" }, 409);
  const hireAmount = serviceAmount - tripAmount;
  const fare = serviceAmount + supply.extrasAmount;
  const quoteId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + settings.vipQuoteMinutes! * 60_000).toISOString();
  await db.execute({
    sql: `INSERT INTO vip_booking_quotes (id, customer_id, environment, input_fingerprint, terms_version, tariff_json, trip_amount, hire_amount, extras_amount,
          vehicle_id, driver_id, assignment_id, requirements_json, extras_json, starts_at, ends_at, reserve_from, reserve_until, expires_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [quoteId, customerId, environment, await vipInputFingerprint(input), VIP_TERMS_VERSION, vipTariff(category, settings), tripAmount, hireAmount,
      supply.extrasAmount, String(supply.row.vehicle_id), String(supply.row.driver_id), String(supply.row.assignment_id), JSON.stringify(requirements),
      JSON.stringify(supply.extras), window.startsAt, window.endsAt, window.reserveFrom, window.reserveUntil, expiresAt],
  });
  return c.json({ quoteId, fare, tripAmount, hireAmount, hireHours: input.hireHours ?? 0, expiresAt, scheduledFor,
    estimatedEndAt: scheduledFor ? window.endsAt : null, extras: supply.extras, passengerCapacity: Number(supply.row.passenger_seats),
    distanceKm: Math.round(distanceKm * 10) / 10, distanceBasis: "straight_line", termsVersion: VIP_TERMS_VERSION });
});

carRoutes.get("/car/vip/bookings", requireRole("customer"), async (c) => {
  if (!(await hasTable("vip_booking_quotes"))) return c.json({ bookings: [] });
  const rows = await db.execute({
    sql: `SELECT q.id AS quote_id, q.order_id, q.trip_amount, q.hire_amount, q.extras_amount, o.stage, o.created_at
          FROM vip_booking_quotes q JOIN orders o ON o.id = q.order_id AND o.environment = q.environment
          WHERE q.customer_id = ? AND q.environment = ? AND o.customer_id = q.customer_id ORDER BY o.created_at DESC LIMIT 50`,
    args: [c.get("user").sub, await getPlatformEnvironment()],
  });
  return c.json({ bookings: rows.rows });
});

async function ownedVipVehicle(vehicleId: string, ownerId: string, environment: string) {
  return (await db.execute({
    sql: `SELECT v.id FROM vehicles v JOIN vehicle_categories cat ON cat.id = v.category_id
          JOIN car_partners p ON p.user_id = v.owner_id WHERE v.id = ? AND v.owner_id = ?
          AND cat.service_group = 'luxury' AND p.owner_status = 'approved'
          AND ${visibleInWorld(environment === "sandbox" ? "sandbox" : "live", "v.owner_id")}`,
    args: [vehicleId, ownerId],
  })).rows[0];
}

carRoutes.get("/car/vip/fleet/:id", async (c) => {
  const vehicleId = c.req.param("id");
  const environment = await getPlatformEnvironment();
  if (!(await hasTable("vip_vehicle_inventory"))) return c.json({ error: "vip_unavailable" }, 503);
  if (!(await ownedVipVehicle(vehicleId, c.get("user").sub, environment))) return c.json({ error: "not_found" }, 404);
  const [profile, blackouts, reservations] = await Promise.all([
    db.execute({ sql: "SELECT * FROM vip_vehicle_inventory WHERE vehicle_id = ? AND environment = ?", args: [vehicleId, environment] }),
    db.execute({ sql: "SELECT id, starts_at, ends_at, reason FROM vip_vehicle_blackouts WHERE vehicle_id = ? AND environment = ? AND ends_at >= ? ORDER BY starts_at",
      args: [vehicleId, environment, new Date().toISOString()] }),
    db.execute({ sql: `SELECT r.order_id, r.reserve_from, r.reserve_until, o.stage FROM vip_reservations r JOIN orders o ON o.id = r.order_id
      WHERE r.vehicle_id = ? AND r.environment = ? AND o.stage NOT IN ('Cancelled', 'Settle') ORDER BY r.reserve_from`, args: [vehicleId, environment] }),
  ]);
  return c.json({ profile: profile.rows[0] ?? null, blackouts: blackouts.rows, reservations: reservations.rows });
});

carRoutes.put("/car/vip/fleet/:id", async (c) => {
  const vehicleId = c.req.param("id");
  const environment = await getPlatformEnvironment();
  if (!(await hasTable("vip_vehicle_inventory"))) return c.json({ error: "vip_unavailable" }, 503);
  if (!(await ownedVipVehicle(vehicleId, c.get("user").sub, environment))) return c.json({ error: "not_found" }, 404);
  const parsed = vipInventorySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const p = parsed.data;
  const result = await db.execute({
    sql: `INSERT INTO vip_vehicle_inventory (vehicle_id, environment, passenger_seats, luggage_pieces, wheelchair_accessible, extras_json)
          SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
            SELECT 1 FROM vip_reservations r JOIN orders o ON o.id = r.order_id
            WHERE r.vehicle_id = ? AND r.environment = ? AND o.stage NOT IN ('Cancelled', 'Settle'))
          ON CONFLICT(vehicle_id, environment) DO UPDATE SET passenger_seats = excluded.passenger_seats,
            luggage_pieces = excluded.luggage_pieces, wheelchair_accessible = excluded.wheelchair_accessible,
            extras_json = excluded.extras_json, verified_by = NULL, verification_expires_at = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    args: [vehicleId, environment, p.passengerSeats, p.luggagePieces, Number(p.wheelchairAccessible), JSON.stringify(p.extras), vehicleId, environment],
  });
  if (!result.rowsAffected) return c.json({ error: "vip_vehicle_reserved", message: "Resolve the vehicle’s active reservations before changing its equipment or capacity." }, 409);
  return c.json({ ok: true });
});

carRoutes.post("/car/vip/fleet/:id/blackouts", async (c) => {
  const vehicleId = c.req.param("id");
  const environment = await getPlatformEnvironment();
  if (!(await hasTable("vip_vehicle_blackouts"))) return c.json({ error: "vip_unavailable" }, 503);
  if (!(await ownedVipVehicle(vehicleId, c.get("user").sub, environment))) return c.json({ error: "not_found" }, 404);
  const parsed = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), reason: z.string().trim().min(1).max(200) })
    .refine((v) => Date.parse(v.endsAt) > Date.parse(v.startsAt) && Date.parse(v.endsAt) > Date.now()).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_interval" }, 400);
  const startsAt = new Date(parsed.data.startsAt).toISOString(), endsAt = new Date(parsed.data.endsAt).toISOString();
  const result = await db.execute({
    sql: `INSERT INTO vip_vehicle_blackouts (id, vehicle_id, environment, starts_at, ends_at, reason)
          SELECT ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM vip_reservations r JOIN orders o ON o.id = r.order_id
          WHERE r.vehicle_id = ? AND r.environment = ? AND o.stage NOT IN ('Cancelled', 'Settle')
            AND (o.stage IN ('Deliver', 'Arrived', 'PickedUp', 'Handover') OR (r.reserve_from < ? AND r.reserve_until > ?)))`,
    args: [newId("vbo"), vehicleId, environment, startsAt, endsAt, parsed.data.reason, vehicleId, environment, endsAt, startsAt],
  });
  if (!result.rowsAffected) return c.json({ error: "vip_vehicle_reserved", message: "This blackout conflicts with a confirmed booking. Contact operations to resolve it." }, 409);
  return c.json({ ok: true });
});

carRoutes.post("/car/quote", async (c) => {
  const parsed = tripSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const distanceKm = haversineKm(parsed.data.pickupLat, parsed.data.pickupLng, parsed.data.destinationLat, parsed.data.destinationLng);
  if (parsed.data.serviceTier) {
    if (!(await hasColumn("car_bookings", "service_tier")) || !(await hasColumn("vehicles", "accepts_convenient"))) return c.json({ error: "tiers_unavailable" }, 503);
    if (!(await hasColumn("car_bookings", "vehicle_size"))) return c.json({ error: "vehicle_sizes_unavailable" }, 503);
    const settings = await getCarSettings();
    const pricing = settings.servicePricing!;
    const size = parsed.data.vehicleSize ?? (parsed.data.serviceTier === "xl" ? "large" : "normal");
    const schedule = await tierQuoteSchedule(parsed.data.scheduledFor, settings);
    if ("error" in schedule) return c.json({ error: schedule.error, message: schedule.message }, schedule.status);
    const demandRatio = pricing.engine?.multipliers.demand.enabled ? await currentDemandRatio({ service: "car_convenient", pickup: { lat: parsed.data.pickupLat, lng: parsed.data.pickupLng } }) : null;
    const detail = reviewedTierFare(distanceKm, parsed.data.serviceTier, pricing, size, {
      pickup: { lat: parsed.data.pickupLat, lng: parsed.data.pickupLng }, dropoff: { lat: parsed.data.destinationLat, lng: parsed.data.destinationLng }, demandRatio,
    }, !!schedule.scheduledFor);
    return c.json({ ...detail, distanceBasis: "straight_line", scheduledFor: schedule.scheduledFor, distanceKm: Math.round(distanceKm * 10) / 10 });
  }
  const category = await activeCategory(parsed.data.categoryId!);
  if (!category) return c.json({ error: "invalid_category" }, 400);
  if (parsed.data.hireHours && (category.service_group !== "luxury" || !(Number(category.rate_per_hour) > 0))) {
    return c.json({ error: "hire_not_offered", message: "Hiring by the hour isn't offered for this car." }, 400);
  }
  const isAmbulanceQuote = category.service_group === "ambulance";
  return c.json({
    fare: categoryFare(category, distanceKm, parsed.data.hireHours),
    distanceBasis: "straight_line",
    distanceKm: Math.round(distanceKm * 10) / 10,
    ...(isAmbulanceQuote
      ? {
          provisionalClinicalQuote: true,
          fareNote: "Indicative straight-line transport estimate only; licensed crew, oxygen, equipment, and receiving-facility suitability require provider confirmation.",
        }
      : {}),
  });
});

/** Book a car now. Creates the ride's list and order (same payment, tracking,
 * chat and rating machinery as any ride) plus the car booking that links them. */
carRoutes.post("/car/bookings", requireRole("customer"), async (c) => {
  const user = c.get("user");
  const settings = await getCarSettings();
  const parsed = bookingSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const t = parsed.data;
  let vipQuote: Row | undefined;
  const recoverVipOrder = async (quote: Row) => (await db.execute({
    sql: `SELECT o.* FROM vip_booking_quotes q JOIN orders o ON o.id = q.order_id AND o.environment = q.environment
          WHERE q.customer_id = ? AND q.environment = ? AND o.customer_id = q.customer_id
            AND (q.id = ? OR (q.input_fingerprint = ? AND o.stage NOT IN ('Cancelled','Settle')))
          ORDER BY (q.id = ?) DESC, o.created_at DESC LIMIT 1`,
    args: [user.sub, environment, String(quote.id), String(quote.input_fingerprint), String(quote.id)],
  })).rows[0];
  if (t.vipQuoteId) {
    if (!(await hasTable("vip_booking_quotes"))) return c.json({ error: "vip_unavailable" }, 503);
    vipQuote = (await db.execute({
      sql: "SELECT * FROM vip_booking_quotes WHERE id = ? AND customer_id = ? AND environment = ?",
      args: [t.vipQuoteId, user.sub, environment],
    })).rows[0];
    if (!vipQuote || vipQuote.input_fingerprint !== await vipInputFingerprint(t) || Number(vipQuote.trip_amount) + Number(vipQuote.hire_amount) + Number(vipQuote.extras_amount) !== t.vipExpectedFare) {
      return c.json({ error: "vip_review_required", message: "Review the current VIP itinerary and fare before booking." }, 409);
    }
    const prior = await recoverVipOrder(vipQuote);
    if (prior) return c.json({ order: prior }, 200);
    if (vipQuote.order_id) return c.json({ error: "vip_booking_unavailable" }, 409);
  }
  if (!settings.enabled) return c.json({ error: "car_disabled" }, 403);
  if (!(await isServiceEnabled("ride"))) return servicePaused(c, "ride");
  const isTier = Boolean(parsed.data.serviceTier);
  if (isTier && (!(await hasColumn("car_bookings", "service_tier")) || !(await hasColumn("vehicles", "accepts_convenient")))) return c.json({ error: "tiers_unavailable" }, 503);
  if (isTier && !(await hasColumn("car_bookings", "vehicle_size"))) return c.json({ error: "vehicle_sizes_unavailable" }, 503);
  const vehicleSize = parsed.data.vehicleSize ?? (parsed.data.serviceTier === "xl" ? "large" : "normal");
  const category = isTier
    ? (await db.execute({ sql: `SELECT * FROM vehicle_categories cat WHERE cat.active = 1 AND cat.kind = 'passenger'${await standardCategoryOnly("cat")} AND ${vehicleSize === "large" ? "cat.seats >= 5" : "cat.seats < 5"} ORDER BY cat.sort ASC LIMIT 1`, args: [] })).rows[0] as Row | undefined
    : await activeCategory(parsed.data.categoryId!);
  if (!category) return c.json({ error: "invalid_category", message: "This vehicle is no longer available. Choose another option." }, 400);
  if (parsed.data.cargoRequestId && category.kind !== "cargo") return c.json({ error: "invalid_category", message: "Choose an available Move vehicle." }, 400);
  if (category.kind === "cargo" && !(await isServiceEnabled("cargo"))) return servicePaused(c, "cargo");
  if (category.service_group === "luxury" && !(await isModuleLive("ride.luxury"))) return c.json({ error: "service_paused", service: "ride", message: "Luxury cars are paused right now. Please try again later." }, 403);
  if (category.service_group === "ambulance" && !(await isModuleLive("ride.ambulance"))) return c.json({ error: "service_paused", service: "ride", message: "Ambulance booking is paused right now. If this is an emergency, call the emergency number." }, 403);

  const isCargo = category.kind === "cargo";
  const isVip = category.service_group === "luxury";
  const isAmbulance = category.service_group === "ambulance";
  if ((t.vipRequestId || vipQuote) && !isVip) return c.json({ error: "invalid_category", message: "Choose an available VIP car." }, 400);
  if (t.vipRequirements && !isVip) return c.json({ error: "invalid_category" }, 400);
  if (isVip && environment === "live" && !settings.vipLiveBookingEnabled) {
    return c.json({ error: "vip_unavailable", message: "New VIP requests are currently paused." }, 403);
  }
  if (isVip && (!vipQuote || vipQuote.terms_version !== VIP_TERMS_VERSION || Date.parse(String(vipQuote.expires_at)) <= Date.now() || vipQuote.tariff_json !== vipTariff(category, settings))) {
    return c.json({ error: "vip_review_required", message: "Review a current VIP quote before booking." }, 409);
  }
  if (parsed.data.ambulanceRequestId && !isAmbulance) return c.json({ error: "invalid_category", message: "Choose an ambulance option for this request." }, 400);
  // Bind request keys strictly to (customer, environment, kind, requestId) so same UUID + changed payload returns 409.
  const specialKind = isVip && vipQuote ? "vip" : isAmbulance && parsed.data.ambulanceRequestId ? "ambulance" : null;
  const specialRequestId = specialKind === "vip" ? t.vipQuoteId! : specialKind === "ambulance" ? parsed.data.ambulanceRequestId! : null;
  const specialKey = specialKind && specialRequestId ? `${specialKind}:${specialRequestId}` : null;
  const specialList = specialKey
    ? `list_${specialKind}_${Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([
        user.sub, environment, specialKey,
      ])))), (byte) => byte.toString(16).padStart(2, "0")).join("")}`
    : null;

  // "Later": a pickup time inside the admin's window. "Now": needs book-now switched on.
  let scheduledAt: string | null = null;
  if (parsed.data.scheduledFor) {
    if (!(await scheduledAvailable(settings.scheduled))) return c.json({ error: "scheduling_unavailable", message: "Scheduling a car isn't available right now." }, 403);
    const checked = validateScheduledFor(parsed.data.scheduledFor, settings.scheduled);
    if ("error" in checked) return c.json({ error: "invalid_time", message: checked.error }, 400);
    scheduledAt = checked.at;
  } else if (!settings.onDemandEnabled && category.service_group !== "ambulance") {
    return c.json({ error: "mode_disabled", message: "Booking a car right now isn't available." }, 403);
  }
  const emergencyNumber = settings.emergencyNumber ?? "999";
  // An ambulance is for now: an emergency can't wait for a booked time.
  if (category.service_group === "ambulance" && parsed.data.scheduledFor) return c.json({ error: "emergency_now_only", message: "Ambulance transport can only be requested for now." }, 400);
  if (parsed.data.hireHours) {
    if (category.service_group !== "luxury" || !(Number(category.rate_per_hour) > 0)) return c.json({ error: "hire_not_offered", message: "Hiring by the hour isn't offered for this car." }, 400);
    if (!(await hasColumn("car_bookings", "hire_hours"))) return c.json({ error: "hire_not_offered" }, 409);
  }
  if (isVip && t.passenger && !(await rideForOtherAvailable())) return c.json({ error: "guest_unavailable" }, 409);

  const distanceKm = haversineKm(t.pickupLat, t.pickupLng, t.destinationLat, t.destinationLng);
  const demandRatio = isTier && settings.servicePricing!.engine?.multipliers.demand.enabled ? await currentDemandRatio({ service: "car_convenient", pickup: { lat: t.pickupLat, lng: t.pickupLng } }) : null;
  const fare = vipQuote ? Number(vipQuote.trip_amount) + Number(vipQuote.hire_amount) + Number(vipQuote.extras_amount) : isTier
    ? tierFare(distanceKm, parsed.data.serviceTier!, settings.servicePricing!, vehicleSize, { pickup: { lat: t.pickupLat, lng: t.pickupLng }, dropoff: { lat: t.destinationLat, lng: t.destinationLng }, demandRatio, scheduled: !!scheduledAt })
    : categoryFare(category, distanceKm, parsed.data.hireHours);
  if (fare <= 0) return c.json({ error: "no_price", message: "This car type has no price set yet." }, 409);
  // Scheduled tier bookings must carry the refreshed total shown to the customer.
  // Immediate legacy callers keep their existing contract; current customers send the reviewed fare.
  if (isTier && scheduledAt && t.tierExpectedFare == null) {
    return c.json({ error: "tier_fare_review_required", fare, message: "Review the scheduled ride fare before continuing." }, 409);
  }
  if (isTier && t.tierExpectedFare != null && t.tierExpectedFare !== fare) {
    return c.json({ error: "tier_fare_changed", fare, message: "The car fare changed. Review the updated price before continuing." }, 409);
  }
  if (category.kind === "cargo" && t.cargoExpectedFare != null && t.cargoExpectedFare !== fare) {
    return c.json({ error: "cargo_fare_changed", fare, message: "The fare changed. Review the updated price before continuing." }, 409);
  }
  if (isVip && t.vipExpectedFare != null && t.vipExpectedFare !== fare) {
    return c.json({ error: "vip_fare_changed", fare, message: "The VIP fare changed. Review the updated price before continuing." }, 409);
  }
  if (!isVip) await ensureSandboxCarDrivers(t.pickupLat, t.pickupLng);
  if (vipQuote) {
    const supply = await findVipSupply({
      environment, categoryId: String(category.id), window: quoteWindow(vipQuote), requirements: t.vipRequirements ?? singlePassenger,
      customerId: user.sub, selection: quoteSelection(vipQuote), immediate: !scheduledAt, freshnessMinutes: settings.scheduled.noSignalMinutes,
      pickupLat: t.pickupLat, pickupLng: t.pickupLng, maxPickupKm: settings.maxPickupKm,
    });
    if (!supply || JSON.stringify(supply.extras) !== vipQuote.extras_json) {
      return c.json({ error: "vip_review_required", message: "The selected vehicle or extras changed. Review current availability and terms." }, 409);
    }
  }
  // Luxury and ambulance cars are few: say so up front instead of leaving the customer waiting for nobody.
  if (isAmbulance && !parsed.data.scheduledFor) {
    if ((await nearbyCategoryDrivers(String(category.id), t.pickupLat, t.pickupLng, settings.maxPickupKm)) === 0) {
      return c.json({
        error: "no_nearby_car",
        message: category.service_group === "ambulance"
          ? `No ambulance is available nearby right now. If someone's life is in danger, call ${emergencyNumber} now.`
          : "No car of this type is available nearby right now. Try another type or book it for later.",
      }, 409);
    }
  }
  if (isTier && !parsed.data.scheduledFor) {
    const counts = await nearbyTierCounts(t.pickupLat, t.pickupLng, settings.maxPickupKm, settings.servicePricing!.xlMinSeats);
    if (counts[vehicleSize][parsed.data.serviceTier as "convenient" | "comfort"] === 0 && parsed.data.serviceTier !== "xl") return c.json({ error: "no_nearby_car", message: "No car in this service is nearby. Choose an available service." }, 409);
  }

  const cargoKey = isCargo && t.cargoRequestId ? `move:${t.cargoRequestId}` : null;
  const cargoListDigest = cargoKey
    ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${user.sub}:${environment}:${cargoKey}`))), (n) => n.toString(16).padStart(2, "0")).join("")
    : null;
  const listId = cargoListDigest ? `list_${cargoListDigest}` : specialList ?? newId("list");
  const listTitle = isCargo
    ? String(category.name)
    : category.service_group === "ambulance"
      ? "Ambulance request"
      : `${isTier ? `${parsed.data.serviceTier![0].toUpperCase()}${parsed.data.serviceTier!.slice(1)}` : String(category.name)} ride`;
  await db.execute({
    sql: "INSERT INTO lists (id, customer_id, title, status, environment) VALUES (?, ?, ?, 'draft', ?) ON CONFLICT(id) DO NOTHING",
    args: [listId, user.sub, listTitle, environment],
  });

  const rideMatchingMode = vipQuote ? "first_to_claim" : resolveCarMatchingMode({
    ambulance: category.service_group === "ambulance",
    adminMode: settings.matchingMode,
    followCustomerChoice: settings.followCustomerChoice !== false,
    customerMode: ((await db.execute({ sql: "SELECT default_matching_mode FROM users WHERE id = ?", args: [user.sub] })).rows[0] as Row | undefined)?.default_matching_mode as string | null | undefined,
    enabledModes: (await getMatchingSettings()).enabledModes,
  });
  const noteReady = await hasColumn("car_bookings", "trip_note");
  const hoursReady = await hasColumn("car_bookings", "hire_hours");
  const withSchedule = scheduledAt != null;
  const tripNote = (isCargo ? t.cargoDescription : t.note) ?? null;
  const bookingStatement = (orderId: string) => ({
    sql: `INSERT INTO car_bookings (id, order_id, customer_id, category_id, environment${isTier ? ", service_tier, vehicle_size" : ""}${withSchedule ? ", scheduled_for" : ""}${noteReady ? ", trip_note" : ""}${hoursReady ? ", hire_hours" : ""})
          VALUES (?, ?, ?, ?, ?${isTier ? ", ?, ?" : ""}${withSchedule ? ", ?" : ""}${noteReady ? ", ?" : ""}${hoursReady ? ", ?" : ""}) ON CONFLICT(order_id) DO NOTHING`,
    args: [newId("cbk"), orderId, user.sub, String(category.id), environment, ...(isTier ? [parsed.data.serviceTier!, vehicleSize] : []),
      ...(withSchedule ? [scheduledAt] : []), ...(noteReady ? [tripNote] : []), ...(hoursReady ? [t.hireHours ?? null] : [])],
  });

  const response = await createOrderFromInput(
    c,
    {
      listId,
      type: "parcel",
      isRide: true,
      pickupArea: t.pickupArea,
      pickupAddress: t.pickupAddress,
      pickupLat: t.pickupLat,
      pickupLng: t.pickupLng,
      destinationArea: t.destinationArea,
      destinationAddress: t.destinationAddress,
      destinationLat: t.destinationLat,
      destinationLng: t.destinationLng,
      passenger: t.passenger,
      // Car rides are always paid through escrow (wallet or mobile money): the
      // owner/driver split is paid out of what escrow holds.
      paymentRail: "escrow",
    },
    {
      fare,
      // An ambulance goes to the nearest free one at once; otherwise the customer's own choice in their account decides.
      matchingMode: rideMatchingMode,
      allowConcurrent: Boolean(scheduledAt),
      ...(cargoKey
        ? { request: { key: `${environment}:${cargoKey}`, extra: [String(category.id), t.scheduledFor ?? null, t.cargoDescription ?? null] } }
        : specialKey
          ? { request: {
              key: `${environment}:${specialKey}`,
              extra: [String(category.id), t.scheduledFor ?? null, t.hireHours != null ? String(t.hireHours) : null, t.note ?? null],
              ...(vipQuote ? { bookingStatements: (orderId: string) => [
                { sql: `UPDATE vip_booking_quotes SET order_id = ? WHERE id = ? AND customer_id = ? AND environment = ?
                  AND order_id IS NULL AND julianday(expires_at) > julianday('now')
                  AND NOT EXISTS (SELECT 1 FROM vip_booking_quotes q JOIN orders o ON o.id = q.order_id
                    WHERE q.customer_id = vip_booking_quotes.customer_id AND q.environment = vip_booking_quotes.environment
                      AND q.input_fingerprint = vip_booking_quotes.input_fingerprint AND o.stage NOT IN ('Cancelled','Settle'))`,
                  args: [orderId, t.vipQuoteId!, user.sub, environment] },
                requireChangedRow,
                bookingStatement(orderId),
              ] } : {}),
            } }
          : {}),
      // The customer's pick window starts when the ride opens to drivers, not at booking.
      matchingDeadlineAt:
        scheduledAt && rideMatchingMode === "customer_selects"
          ? new Date(new Date(`${scheduledAt.replace(" ", "T")}Z`).getTime() - settings.scheduled.openMinutes * 60000 + (await getMatchingSettings()).maxAssignmentMinutes * 60000).toISOString()
          : undefined,
    },
  ).catch(async (error: unknown) => {
    if (!vipQuote) throw error;
    const prior = await recoverVipOrder(vipQuote);
    if (prior) return c.json({ order: prior }, 200);
    if (Date.parse(String(vipQuote.expires_at)) <= Date.now()) return c.json({ error: "vip_review_required", message: "The VIP quote expired. Review a new quote." }, 409);
    throw error;
  });
  if (vipQuote) return response;
  if (response.status >= 400 && (!specialList || response.status !== 409)) return response;
  const body = (await response.clone().json()) as { order: Row; error?: string };
  if (response.status >= 400) {
    if (body.error !== "active_order") return response;
    const sameOrder = (await db.execute({
      sql: "SELECT * FROM orders WHERE list_id = ? AND customer_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 1",
      args: [listId, user.sub, environment],
    })).rows[0];
    if (!sameOrder) return response;
    body.order = sameOrder;
  }

  try {
    await db.execute(bookingStatement(String(body.order.id)));
  } catch (err) {
    // Prevent an orphan generic order from leaking into Boda matching if car_bookings fails.
    await db.execute({ sql: "UPDATE orders SET stage = 'Cancelled', updated_at = datetime('now') WHERE id = ? AND stage IN ('Create', 'Scheduled')", args: [String(body.order.id)] }).catch(() => {});
    throw err;
  }
  if (specialList || isAmbulance) return c.json({ order: body.order }, response.status === 200 || response.status >= 400 ? 200 : 201);
  return response;
});

// ---- Earnings wallet: cash-out to mobile money -------------------------------

/**
 * What a person may cash out: only what they EARNED from car rides (their
 * owner and driver shares), minus what they've already withdrawn or have
 * pending — and never more than the wallet holds. Money they topped up
 * themselves is closed-loop store credit and stays that way.
 */
async function withdrawable(userId: string, environment: string): Promise<{ balance: number; earned: number; withdrawn: number; available: number }> {
  const separatedBalance = await providerWorkWalletBalance("car", userId, environment === "sandbox" ? "sandbox" : "live");
  if (separatedBalance !== null) return { balance: separatedBalance, earned: separatedBalance, withdrawn: 0, available: separatedBalance };
  const column = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const balance = Number(((await db.execute({ sql: `SELECT ${column} AS b FROM users WHERE id = ?`, args: [userId] })).rows[0] as Row)?.b ?? 0);
  const earned = Number(
    ((await db.execute({
      sql: `SELECT COALESCE(SUM(CASE WHEN owner_id = ? THEN owner_amount ELSE 0 END), 0)
                 + COALESCE(SUM(CASE WHEN driver_id = ? THEN driver_amount ELSE 0 END), 0) AS total
            FROM car_bookings WHERE status = 'completed' AND environment = ? AND (owner_id = ? OR driver_id = ?)`,
      args: [userId, userId, environment, userId, userId],
    })).rows[0] as Row)?.total ?? 0,
  );
  // Owner payouts from self-drive rentals count as earnings only once actually settled/posted.
  const rentalEarned = (await hasTable("rentals"))
    ? Number(((await db.execute({ sql: "SELECT COALESCE(SUM(owner_amount), 0) AS total FROM rentals WHERE owner_id = ? AND status = 'completed' AND settled_at IS NOT NULL AND environment = ?", args: [userId, environment] })).rows[0] as Row)?.total ?? 0)
    : 0;
  const withdrawn = (await hasTable("car_withdrawals")) ? Number(
    ((await db.execute({
      sql: "SELECT COALESCE(SUM(amount), 0) AS total FROM car_withdrawals WHERE user_id = ? AND environment = ? AND status IN ('pending', 'successful')",
      args: [userId, environment],
    })).rows[0] as Row)?.total ?? 0,
  ) : 0;
  return { balance, earned: earned + rentalEarned, withdrawn, available: Math.max(0, Math.min(balance, earned + rentalEarned - withdrawn)) };
}

async function carCashoutReady(): Promise<boolean> {
  return (await hasTable("car_withdrawals")) && (await hasColumn("car_withdrawals", "wallet_source"))
    && (await hasTable("provider_wallets")) && (await hasTable("provider_wallet_ledger"));
}

function isCarWalletRace(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("abort_atomic_write") || message.includes("bad JSON path");
}

carRoutes.get("/car/wallet", async (c) => {
  const user = c.get("user");
  const [settings, environment, historyReady, walletSettings, personalWalletActive, transferSchemaReady, personalWalletActivationAvailable, cashoutReady] = await Promise.all([
    getCarSettings(), getPlatformEnvironment(), hasTable("car_withdrawals"), getWalletAccountSettings(),
    personalWalletIsActive(user.sub), hasTable("provider_wallet_transfers"), hasTable("personal_wallets"), carCashoutReady(),
  ]);
  const figures = await withdrawable(user.sub, environment);
  const history = historyReady
    ? (await db.execute({ sql: "SELECT id, amount, status, msisdn, created_at FROM car_withdrawals WHERE user_id = ? AND environment = ? ORDER BY (status = 'pending') DESC, created_at DESC LIMIT 20", args: [user.sub, environment] })).rows
    : [];
  return c.json({
    walletType: "car_work",
    balance: figures.balance,
    withdrawable: cashoutReady ? figures.available : 0,
    withdrawalsEnabled: settings.withdrawalsEnabled && cashoutReady,
    personalWalletActive,
    personalWalletActivationAvailable,
    providerWalletTransfersEnabled: walletSettings.providerTransfersEnabled && transferSchemaReady,
    minAmount: settings.withdrawalMinAmount,
    history,
  });
});

const withdrawSchema = z.object({ amount: z.number().int().positive(), mobileNumberId: z.string().optional(), idempotencyKey: z.string().uuid().optional() });

carRoutes.post("/car/wallet/withdraw", async (c) => {
  const user = c.get("user");
  const parsed = withdrawSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  if (!(await carCashoutReady())) return c.json({ error: "withdrawals_unavailable", message: "Cash-out isn't ready yet." }, 503);
  const withdrawalId = parsed.data.idempotencyKey
    ? `cwd_${await hashKey(JSON.stringify([user.sub, environment, parsed.data.idempotencyKey]))}`
    : newId("cwd");
  const read = () => db.execute({ sql: "SELECT id, amount, status FROM car_withdrawals WHERE id=? AND user_id=? AND environment=?", args: [withdrawalId, user.sub, environment] }).then((r) => r.rows[0] as Row | undefined);
  const prior = await read();
  if (prior) return c.json({ withdrawalId, amount: Number(prior.amount), status: String(prior.status) }, 201);
  const settings = await getCarSettings();
  if (!settings.withdrawalsEnabled) return c.json({ error: "withdrawals_off", message: "Cash-out isn't open yet." }, 403);

  const { amount } = parsed.data;
  if (amount < settings.withdrawalMinAmount) {
    return c.json({ error: "below_minimum", message: `The smallest withdrawal is UGX ${settings.withdrawalMinAmount.toLocaleString("en-UG")}.` }, 400);
  }
  const figures = await withdrawable(user.sub, environment);
  if (amount > figures.available) {
    return c.json({ error: "amount_too_high", message: `You can withdraw up to UGX ${figures.available.toLocaleString("en-UG")} of your ride earnings.` }, 409);
  }

  const numbers = (await db.execute({ sql: "SELECT id, phone FROM saved_mobile_numbers WHERE owner_id = ? AND purpose = 'withdrawal' ORDER BY is_primary DESC, created_at ASC", args: [user.sub] })).rows as Row[];
  let msisdn: string | null = null;
  if (numbers.length >= 2) {
    if (!parsed.data.mobileNumberId) return c.json({ error: "mobile_number_required", message: "Choose which mobile money number to withdraw to." }, 400);
    msisdn = (numbers.find((n) => n.id === parsed.data.mobileNumberId)?.phone as string | undefined) ?? null;
    if (!msisdn) return c.json({ error: "invalid_mobile_number" }, 400);
  } else if (numbers.length === 1) {
    msisdn = numbers[0].phone as string;
  }
  if (!msisdn) return c.json({ error: "no_mobile_money", message: "Save a mobile money number for withdrawals first." }, 409);
  const numberBlocked = await withdrawalNumberBlocked(user.sub, msisdn);
  if (numberBlocked) return c.json(numberBlocked, 409);

  let dispatch: Awaited<ReturnType<typeof prepareWalletDispatch>>;
  try {
    dispatch = await prepareWalletDispatch("disbursement", { referenceId: withdrawalId, msisdn, amount, forceMock: environment === "sandbox" }, "Peebee Car earnings withdrawal");
  } catch (err) {
    // Preparation only resolves the adapter and reference; no request or debit has occurred.
    if (err instanceof UnsupportedNetworkError) return c.json({ error: "unsupported_network", message: err.message }, 400);
    return c.json({ error: "withdrawal_request_failed", message: "Cash-out isn't available just now. No money was taken." }, 502);
  }

  const debit = await providerWalletDebitStatements({
    providerType: "car", providerId: user.sub, amount, environment, kind: "withdrawal",
    referenceType: "car_withdrawal", referenceId: withdrawalId, idempotencyKey: `car-withdrawal:${withdrawalId}`,
    actorId: user.sub, note: "Withdrawal to mobile money",
  });
  if (!debit) return c.json({ error: "withdrawals_unavailable", message: "Cash-out isn't ready yet." }, 503);
  try {
    await executeBatch([
      {
        sql: `INSERT INTO car_withdrawals (id,user_id,amount,provider,provider_ref,msisdn,network,status,environment,wallet_source)
              SELECT ?, ?, ?, ?, ?, ?, ?, 'pending', ?, 'provider_work'
              WHERE NOT EXISTS (SELECT 1 FROM car_withdrawals WHERE user_id=? AND environment=? AND status='pending')`,
        args: [withdrawalId, user.sub, amount, dispatch.provider, dispatch.providerRef, msisdn, dispatch.network, environment, user.sub, environment],
      },
      requireChangedRow,
      ...debit,
    ]);
  } catch (error) {
    const existing = await read();
    if (existing) return c.json({ withdrawalId, amount: Number(existing.amount), status: String(existing.status) }, 201);
    if (!isCarWalletRace(error)) throw error;
    const pending = await db.execute({ sql: "SELECT id FROM car_withdrawals WHERE user_id=? AND environment=? AND status='pending' LIMIT 1", args: [user.sub, environment] });
    return pending.rows.length
      ? c.json({ error: "withdrawal_pending", message: "Your earlier withdrawal is still being confirmed. Check its status before starting another." }, 409)
      : c.json({ error: "balance_changed", message: "Your balance just changed — reopen and try again." }, 409);
  }

  try {
    const initiated = await dispatch.start();
    await db.execute({
      sql: "UPDATE car_withdrawals SET provider_ref=?, updated_at=datetime('now') WHERE id=? AND status='pending'",
      args: [initiated.providerRef, withdrawalId],
    });
  } catch {
    // Acceptance is uncertain. Keep the original receipt/funds under reconciliation;
    // automatically refunding or sending again could pay twice.
    console.warn("Car payout awaiting confirmation", { withdrawalId, provider: dispatch.provider });
  }
  return c.json({ withdrawalId, amount, status: "pending" }, 201);
});

/** Commit a confirmed failure and its exact wallet return together. */
async function settleCarWithdrawal(row: Row, status: "successful" | "failed"): Promise<void> {
  const id = String(row.id);
  const userId = String(row.user_id);
  const environment = row.environment === "sandbox" ? "sandbox" : "live";
  const amount = Number(row.amount);
  const note = "Withdrawal failed — returned";
  let credit: DbStatement[] = [];
  if (status === "failed") {
    if (row.wallet_source === "provider_work") {
      const statements = await providerWalletCreditStatements({ providerType: "car", providerId: userId, amount, environment,
        kind: "withdrawal_return", referenceType: "car_withdrawal", referenceId: id, idempotencyKey: `car-withdrawal-return:${id}`,
        actorId: userId, note });
      if (!statements) throw new Error("Car work wallet unavailable for pending return");
      credit = statements;
    } else {
      // Existing pre-0176 receipts must be returned to the wallet originally used.
      const col = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
      credit = [
        { sql: `UPDATE users SET ${col} = ${col} + ?, updated_at=datetime('now') WHERE id=?`, args: [amount, userId] },
        requireChangedRow,
        { sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, environment)
                 SELECT ?, id, 'adjustment', ?, ${col}, ?, ? FROM users WHERE id=?`, args: [newId("wl"), amount, note, environment, userId] },
      ];
    }
  }
  try {
    await executeBatch([
      { sql: "UPDATE car_withdrawals SET status=?, updated_at=datetime('now') WHERE id=? AND status='pending'", args: [status, id] },
      requireChangedRow,
      ...credit,
    ]);
  } catch (error) {
    if (!isCarWalletRace(error)) throw error;
  }
}

carRoutes.get("/car/wallet/withdrawals/:id/refresh", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const read = () => db.execute({ sql: "SELECT * FROM car_withdrawals WHERE id=? AND user_id=? AND environment=?", args: [id, user.sub, environment] }).then((r) => r.rows[0] as Row | undefined);
  const row = await read();
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.status !== "pending") return c.json({ withdrawal: row });
  try {
    const status = await checkPaymentStatus({
      provider: String(row.provider), provider_ref: row.provider_ref as string | null, created_at: String(row.created_at),
      type: "disbursement", expectedAmount: Number(row.amount), expectedCurrency: "UGX", walletExternalReference: id,
    });
    if (status === "successful" || status === "failed") await settleCarWithdrawal(row, status);
    return c.json({ withdrawal: await read() });
  } catch {
    return c.json({ error: "status_check_failed", message: "Couldn't check the payout just now. Your original withdrawal is still pending." }, 502);
  }
});

/**
 * The customer swaps the driver on a ride that hasn't started yet (typically
 * after a "your driver may be late" warning). The driver is excluded, the ride
 * goes back to the pool — keeping any payment already made — and drivers can
 * apply again.
 */
carRoutes.post("/car/bookings/:orderId/rematch", async (c) => {
  const orderId = c.req.param("orderId") as string;
  const user = c.get("user");
  const order = (await db.execute({ sql: "SELECT o.* FROM orders o JOIN car_bookings b ON b.order_id = o.id WHERE o.id = ?", args: [orderId] })).rows[0] as Row | undefined;
  if (!order) return c.json({ error: "not_found" }, 404);
  if (order.customer_id !== user.sub) return c.json({ error: "forbidden" }, 403);
  if (!order.rider_id || !["Match", "Shop", "Substitute", "Approve"].includes(String(order.stage))) {
    return c.json({ error: "invalid_stage", message: "You can only change the driver before the trip starts." }, 409);
  }
  const driverId = String(order.rider_id);
  await db.execute({ sql: "INSERT OR IGNORE INTO order_rider_exclusions (order_id, rider_id) VALUES (?, ?)", args: [orderId, driverId] });
  const paid = await db.execute({ sql: "SELECT id FROM payments WHERE order_id = ? AND type = 'collection' AND status = 'successful' LIMIT 1", args: [orderId] });
  const next = paid.rows.length > 0 ? "Match" : "Create";
  const released = await db.execute({
    sql: `UPDATE orders SET rider_id = NULL, stage = ?, matched_out_of_range = 0, updated_at = datetime('now')
          WHERE id = ? AND rider_id = ? AND stage IN ('Match', 'Shop', 'Substitute', 'Approve')`,
    args: [next, orderId, driverId],
  });
  if (released.rowsAffected === 0) return c.json({ error: "invalid_stage", message: "The ride just changed. Refresh and try again." }, 409);
  await db.execute({ sql: "DELETE FROM rider_order_locks WHERE rider_id = ? AND order_id = ?", args: [driverId, orderId] });
  await db.execute({ sql: "UPDATE car_bookings SET driver_id = NULL, vehicle_id = NULL, owner_id = NULL, updated_at = datetime('now') WHERE order_id = ?", args: [orderId] });
  if (await hasColumn("car_bookings", "scheduled_for")) {
    await db.execute({ sql: "UPDATE car_bookings SET scheduled_notified_at = NULL WHERE order_id = ?", args: [orderId] });
  }
  await db.execute({
    sql: "INSERT INTO order_events (id, order_id, stage, note, actor_id) VALUES (?, ?, ?, 'Customer chose another driver — ride returned to the pool', ?)",
    args: [newId("evt"), orderId, next, user.sub],
  });
  return c.json({ ok: true });
});

/** Whether this is the customer's car ride, and when it's scheduled for (so the app can offer "choose another driver"). */
carRoutes.get("/car/bookings/:orderId/info", async (c) => {
  const orderId = c.req.param("orderId") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const withSchedule = await hasColumn("car_bookings", "scheduled_for");
  const withNotes = await hasColumn("car_bookings", "trip_note");
  const withHours = await hasColumn("car_bookings", "hire_hours");
  const row = (await db.execute({ sql: `SELECT customer_id, category_id, ${withSchedule ? "scheduled_for" : "NULL AS scheduled_for"}, ${withNotes ? "trip_note" : "NULL AS trip_note"}, ${withHours ? "hire_hours" : "NULL AS hire_hours"} FROM car_bookings WHERE order_id = ? AND environment = ?`, args: [orderId, environment] })).rows[0] as Row | undefined;
  if (!row || row.customer_id !== user.sub) return c.json({ error: "not_found" }, 404);
  const at = row.scheduled_for ? new Date(`${String(row.scheduled_for).replace(" ", "T")}Z`).toISOString() : null;
  const withGroup = await hasColumn("vehicle_categories", "service_group");
  const category = (await db.execute({
    sql: `SELECT name, kind, ${withGroup ? "service_group" : "'standard' AS service_group"} FROM vehicle_categories WHERE id = ?`,
    args: [String(row.category_id)],
  })).rows[0] as Row | undefined;
  const moveRow = category?.kind === "cargo" && (await hasTable("move_bookings"))
    ? ((await db.execute({ sql: "SELECT freight_stage, declared_weight_kg, package_count, helpers_requested, helpers_accepted, transport_fare, helper_fare, access_fare, revised_extras_fare, total_agreed_fare, custody_active, loading_code, unloading_code, restricted_review_required, restricted_review_status FROM move_bookings WHERE order_id = ? AND environment = ?", args: [orderId, environment] })).rows[0] as Row | undefined)
    : undefined;
  const hire = row.hire_hours ? await retainedHire(orderId, environment) : null;
  const premium = category?.service_group === "luxury" && await hasTable("vip_reservations") ? (await db.execute({
    sql: `SELECT q.ends_at, q.requirements_json, q.extras_json, q.trip_amount, q.hire_amount,
          r.vehicle_id, v.plate, v.make, v.model, u.name AS driver_name
          FROM vip_booking_quotes q JOIN orders o ON o.id = q.order_id AND o.environment = q.environment
          LEFT JOIN vip_reservations r ON r.order_id = q.order_id AND r.environment = o.environment AND r.driver_id = o.rider_id
          LEFT JOIN vehicles v ON v.id = r.vehicle_id LEFT JOIN users u ON u.id = r.driver_id
          WHERE q.order_id = ? AND q.customer_id = ? AND q.environment = ?`,
    args: [orderId, user.sub, environment],
  })).rows[0] : undefined;
  const photos = premium?.vehicle_id ? await vehiclePhotoIds([String(premium.vehicle_id)]) : {};
  const pickupWatch = at && category?.kind === "passenger" && category.service_group === "standard"
    ? await readScheduledPickupWatch(orderId, environment, at) : null;
  return c.json({ car: true, scheduledFor: at, ...(pickupWatch ? { pickupWatch } : {}), categoryName: category ? String(category.name) : undefined,
    vehicleKind: category?.kind ?? null, serviceGroup: category?.service_group ?? "standard", ...(category?.kind === "cargo" ? { cargoDescription: row.trip_note ?? null, ...(moveRow ? { move: moveRow } : {}) } : {}),
    ...(category?.service_group === "luxury" ? { hireHours: Number(row.hire_hours ?? 0), hire, eventNote: row.trip_note ?? null } : {}),
    ...(premium ? { plate: premium.plate ?? undefined, vehicleName: [premium.make, premium.model].filter(Boolean).join(" "), driverName: premium.driver_name ?? undefined,
      vip: { reserved: Boolean(premium.vehicle_id), plannedEndAt: premium.ends_at, requirements: JSON.parse(String(premium.requirements_json)),
        extras: JSON.parse(String(premium.extras_json)), photoIds: photos[String(premium.vehicle_id)] ?? [], vehicleId: premium.vehicle_id ?? null,
        tripAmount: Number(premium.trip_amount), hireAmount: Number(premium.hire_amount) } } : {}),
  });
});

// ---- Vehicle photos ----------------------------------------------------------

/** Photo ids per vehicle (empty until the photos table exists). */
export async function vehiclePhotoIds(vehicleIds: string[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {};
  if (vehicleIds.length === 0 || !(await hasTable("vehicle_photos"))) return out;
  const marks = vehicleIds.map(() => "?").join(", ");
  const rows = (await db.execute({ sql: `SELECT id, vehicle_id FROM vehicle_photos WHERE vehicle_id IN (${marks}) ORDER BY sort ASC, created_at ASC`, args: vehicleIds })).rows as Row[];
  for (const r of rows) (out[String(r.vehicle_id)] ??= []).push(String(r.id));
  return out;
}

const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
const PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The owner adds a photo of their vehicle (one image per request, up to the admin's maximum). */
carRoutes.post("/car/vehicles/:id/photos", async (c) => {
  const vehicleId = c.req.param("id") as string;
  const user = c.get("user");
  if (!(await hasTable("vehicle_photos"))) return c.json({ error: "photos_unavailable", message: "Vehicle photos aren't ready yet." }, 503);
  const vehicle = (await db.execute({ sql: "SELECT id FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0];
  if (!vehicle) return c.json({ error: "not_found" }, 404);

  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return c.json({ error: "invalid_body", message: "Choose a photo to upload." }, 400);
  if (!PHOTO_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "Photos must be JPEG, PNG or WebP." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "file_too_large", message: "That photo is too large (6 MB at most)." }, 400);

  const { vehiclePhotos } = await getCarSettings();
  const id = newId("vph");
  const key = `vehicles/${vehicleId}/photos/${id}.${extensionForMime(file.type, "jpg")}`;
  // Reserve the slot first so two uploads at once can't go past the maximum.
  const reserved = await db.execute({
    sql: `INSERT INTO vehicle_photos (id, vehicle_id, object_key, sort)
          SELECT ?, ?, ?, COALESCE((SELECT MAX(sort) + 1 FROM vehicle_photos WHERE vehicle_id = ?), 0)
          WHERE (SELECT COUNT(*) FROM vehicle_photos WHERE vehicle_id = ?) < ?`,
    args: [id, vehicleId, key, vehicleId, vehicleId, vehiclePhotos.max],
  });
  if (reserved.rowsAffected === 0) return c.json({ error: "too_many_photos", message: `A vehicle can have up to ${vehiclePhotos.max} photos.` }, 409);
  try {
    await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  } catch (err) {
    await db.execute({ sql: "DELETE FROM vehicle_photos WHERE id = ?", args: [id] });
    console.error("Vehicle photo upload failed:", err);
    return c.json({ error: "upload_failed", message: "Couldn't save that photo. Please try again." }, 502);
  }
  return c.json({ id }, 201);
});

carRoutes.delete("/car/vehicles/:id/photos/:photoId", async (c) => {
  const vehicleId = c.req.param("id") as string;
  const photoId = c.req.param("photoId") as string;
  const user = c.get("user");
  if (!(await hasTable("vehicle_photos"))) return c.json({ error: "photos_unavailable" }, 503);
  const row = (await db.execute({
    sql: `SELECT p.object_key FROM vehicle_photos p JOIN vehicles v ON v.id = p.vehicle_id WHERE p.id = ? AND p.vehicle_id = ? AND v.owner_id = ?`,
    args: [photoId, vehicleId, user.sub],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  await db.execute({ sql: "DELETE FROM vehicle_photos WHERE id = ?", args: [photoId] });
  await getR2Bucket().delete(String(row.object_key)).catch(() => undefined);
  return c.json({ ok: true });
});

/** A vehicle photo: visible to its owner, assigned driver, staff, or renter browsing an active listing. */
carRoutes.get("/car/vehicles/:id/photos/:photoId", async (c) => {
  const vehicleId = c.req.param("id") as string;
  const photoId = c.req.param("photoId") as string;
  const user = c.get("user");
  if (!(await hasTable("vehicle_photos"))) return c.json({ error: "photos_unavailable" }, 503);
  const rentalEnvironment = await hasColumn("rental_listings", "environment");
  const environment = await getPlatformEnvironment();
  const vipPictures = await hasTable("vip_reservations");
  const row = (await db.execute({
    sql: `SELECT p.object_key, v.owner_id,
                 EXISTS (SELECT 1 FROM vehicle_assignments a WHERE a.vehicle_id = v.id AND a.driver_id = ? AND a.status = 'active') AS is_driver,
                 EXISTS (SELECT 1 FROM rental_listings l WHERE l.vehicle_id = v.id AND l.active = 1${rentalEnvironment ? " AND l.environment = ?" : ""}) AS is_listed,
                 ${vipPictures ? `EXISTS (SELECT 1 FROM vip_reservations r JOIN orders o ON o.id = r.order_id AND o.environment = r.environment
                   WHERE r.vehicle_id = v.id AND r.environment = ? AND o.customer_id = ? AND o.rider_id = r.driver_id)` : "0"} AS is_vip_customer
          FROM vehicle_photos p JOIN vehicles v ON v.id = p.vehicle_id WHERE p.id = ? AND p.vehicle_id = ?`,
    args: [user.sub, ...(rentalEnvironment ? [environment] : []), ...(vipPictures ? [environment, user.sub] : []), photoId, vehicleId],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  if (row.owner_id !== user.sub && !row.is_driver && !row.is_listed && !row.is_vip_customer && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  const object = await getR2Bucket().get(String(row.object_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, { headers: uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream") });
});

// ---- A driver who owns a car drives it ------------------------------------------------

/** An approved driver puts themselves in the seat of their own approved vehicle. */
carRoutes.post("/car/vehicles/:id/drive", async (c) => {
  const vehicleId = c.req.param("id") as string;
  const user = c.get("user");
  const partner = (await db.execute({ sql: "SELECT driver_status, licence_expiry FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
  if (partner?.driver_status !== "approved") return c.json({ error: "not_a_driver", message: "You need to be an approved driver first." }, 403);
  if (partner.licence_expiry && Date.parse(`${String(partner.licence_expiry).slice(0, 10)}T23:59:59Z`) < Date.now()) {
    return c.json({ error: "licence_expired", message: "Your driving permit has expired. Renew it before driving." }, 403);
  }
  const vehicle = (await db.execute({ sql: "SELECT status FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0] as Row | undefined;
  if (!vehicle) return c.json({ error: "not_found" }, 404);
  if (vehicle.status !== "approved") return c.json({ error: "vehicle_not_approved", message: "Your vehicle needs Peebee's approval before you can drive it." }, 409);
  const current = (await db.execute({ sql: "SELECT driver_id FROM vehicle_assignments WHERE vehicle_id = ? AND status = 'active'", args: [vehicleId] })).rows[0] as Row | undefined;
  if (current && current.driver_id !== user.sub) return c.json({ error: "has_driver", message: "Another driver is using this vehicle. End that first." }, 409);
  if (!current) {
    await db.execute({ sql: "INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, assigned_by) VALUES (?, ?, ?, ?)", args: [newId("vasg"), vehicleId, user.sub, user.sub] });
  }
  return c.json({ ok: true });
});

/** Stops driving a vehicle (own car or another owner's): ends the assignment, and goes offline if this was the active car. */
carRoutes.post("/car/vehicles/:id/release", async (c) => {
  const vehicleId = c.req.param("id") as string;
  const user = c.get("user");
  const busy = await db.execute({ sql: "SELECT 1 FROM orders WHERE rider_id = ? AND stage NOT IN ('Settle', 'Cancelled') LIMIT 1", args: [user.sub] });
  if (busy.rows.length > 0) return c.json({ error: "ride_in_progress", message: "Finish your current ride first." }, 409);
  if (!(await endAssignment(vehicleId, user.sub, user.sub))) return c.json({ error: "not_found" }, 404);
  return c.json({ ok: true });
});

// ---- Identity documents ----------------------------------------------------------------------

/** Which document kinds a person has on file (never the files themselves). */
export async function documentKinds(userId: string): Promise<{ national_id: boolean; licence: boolean }> {
  const out = { national_id: false, licence: false };
  if (!(await hasTable("car_partner_documents"))) return out;
  const rows = (await db.execute({ sql: "SELECT DISTINCT kind FROM car_partner_documents WHERE user_id = ?", args: [userId] })).rows as Row[];
  for (const r of rows) out[String(r.kind) as "national_id" | "licence"] = true;
  return out;
}

/** The person uploads a photo of their national ID or driving licence (replacing the previous one). */
carRoutes.post("/car/partner/documents", async (c) => {
  const user = c.get("user");
  if (!(await hasTable("car_partner_documents"))) return c.json({ error: "documents_unavailable", message: "Document upload isn't ready yet." }, 503);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  const kind = form?.get("kind");
  if (!(file instanceof File) || (kind !== "national_id" && kind !== "licence")) return c.json({ error: "invalid_body", message: "Choose a photo and what it is." }, 400);
  if (!PHOTO_MIME.has(baseMimeType(file.type))) return c.json({ error: "unsupported_file_type", message: "The photo must be JPEG, PNG or WebP." }, 400);
  if (file.size > MAX_PHOTO_BYTES) return c.json({ error: "file_too_large", message: "That photo is too large (6 MB at most)." }, 400);
  const partner = (await db.execute({ sql: "SELECT 1 FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0];
  if (!partner) return c.json({ error: "not_a_partner", message: "Apply to be an owner or a driver first." }, 403);

  const id = newId("doc");
  const key = `partners/${user.sub}/${kind}-${id}.${extensionForMime(file.type, "jpg")}`;
  await getR2Bucket().put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  const previous = (await db.execute({ sql: "SELECT id, object_key FROM car_partner_documents WHERE user_id = ? AND kind = ?", args: [user.sub, kind] })).rows as Row[];
  await db.execute({ sql: "INSERT INTO car_partner_documents (id, user_id, kind, object_key) VALUES (?, ?, ?, ?)", args: [id, user.sub, kind, key] });
  for (const old of previous) {
    await db.execute({ sql: "DELETE FROM car_partner_documents WHERE id = ?", args: [String(old.id)] });
    await getR2Bucket().delete(String(old.object_key)).catch(() => undefined);
  }
  return c.json({ id }, 201);
});

/** A person's own document, or any partner's for staff. */
carRoutes.get("/car/partner/documents/:userId/:kind", async (c) => {
  const userId = c.req.param("userId") as string;
  const kind = c.req.param("kind") as string;
  const user = c.get("user");
  if (user.sub !== userId && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  if (!(await hasTable("car_partner_documents"))) return c.json({ error: "documents_unavailable" }, 503);
  const row = (await db.execute({ sql: "SELECT object_key FROM car_partner_documents WHERE user_id = ? AND kind = ? ORDER BY created_at DESC LIMIT 1", args: [userId, kind] })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(row.object_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, { headers: uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream") });
});
