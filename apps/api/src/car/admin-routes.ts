import { Hono } from "hono";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { completeRental, recoverRentalSettlement, rentalSettlementPending } from "./selfdrive.js";
import { cancelCarpoolPassengerBooking, releaseStaleSeats, releaseTripScheduleSlots } from "./carpool.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { documentKinds, vehiclePhotoIds } from "./routes.js";
import { endAssignment } from "./service.js";
import { visibleInWorld } from "../practice/people.js";

type Row = Record<string, unknown>;

/** Peebee managers' side of Peebee Car: what can be booked, who may drive/own,
 * which vehicles are on the road and who drives them. */
export const carAdminRoutes = new Hono();
carAdminRoutes.use("/admin/car/*", requireAuth, requireRole("admin"));

carAdminRoutes.get("/admin/car/vip", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("vip_vehicle_inventory"))) return c.json({ inventory: [], bookings: [], ready: false });
  const environment = await getPlatformEnvironment();
  const [inventory, bookings] = await Promise.all([
    db.execute({ sql: `SELECT i.*, v.plate, v.make, v.model, cat.name AS category FROM vip_vehicle_inventory i
      JOIN vehicles v ON v.id = i.vehicle_id JOIN vehicle_categories cat ON cat.id = v.category_id
      WHERE i.environment = ? AND ${visibleInWorld(environment, "v.owner_id")} ORDER BY i.updated_at DESC LIMIT 200`, args: [environment] }),
    db.execute({ sql: `SELECT o.id, o.stage, q.starts_at, q.ends_at, q.trip_amount, q.hire_amount, q.extras_amount,
      r.accepted_at, r.reserve_until, cat.name AS category, v.plate,
      (SELECT e.created_at FROM order_events e WHERE e.id = 'chauffeur-start:' || o.id) AS service_started_at,
      (SELECT e.created_at FROM order_events e WHERE e.id = 'chauffeur-finish:' || o.id) AS service_confirmed_at,
      a.id AS adjustment_id, a.kind AS adjustment_kind, a.amount AS adjustment_amount
      FROM vip_booking_quotes q JOIN orders o ON o.id = q.order_id AND o.environment = q.environment
      JOIN car_bookings b ON b.order_id = o.id JOIN vehicle_categories cat ON cat.id = b.category_id
      LEFT JOIN vip_reservations r ON r.order_id = o.id AND r.environment = o.environment LEFT JOIN vehicles v ON v.id = r.vehicle_id
      LEFT JOIN vip_hire_adjustments a ON a.order_id = o.id AND a.environment = o.environment AND a.status = 'review'
      WHERE o.environment = ? ORDER BY o.created_at DESC LIMIT 200`, args: [environment] }),
  ]);
  return c.json({ ready: true, inventory: inventory.rows, bookings: bookings.rows });
});

carAdminRoutes.post("/admin/car/vip/:id/verify", requirePermission("car.manage"), async (c) => {
  if (!(await hasTable("vip_vehicle_inventory"))) return c.json({ error: "vip_unavailable" }, 503);
  const environment = await getPlatformEnvironment();
  const actor = c.get("user");
  const id = c.req.param("id") as string;
  const parsed = z.object({ revision: z.string().min(1).max(35), expiresAt: z.iso.datetime(), evidence: z.string().trim().min(1).max(500) })
    .refine((v) => Date.parse(v.expiresAt) > Date.now()).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_verification" }, 400);
  const result = await db.execute({
    sql: `UPDATE vip_vehicle_inventory SET verified_by = ?, verification_expires_at = ?
          WHERE vehicle_id = ? AND environment = ? AND updated_at = ?
          AND EXISTS (SELECT 1 FROM vehicles v JOIN vehicle_categories cat ON cat.id = v.category_id
            WHERE v.id = ? AND v.status = 'approved' AND cat.service_group = 'luxury' AND ${visibleInWorld(environment, "v.owner_id")}
              AND v.condition_grade IS NOT NULL AND v.seat_capacity >= vip_vehicle_inventory.passenger_seats
              AND EXISTS (SELECT 1 FROM vehicle_photos p WHERE p.vehicle_id = v.id))`,
    args: [actor.sub, new Date(parsed.data.expiresAt).toISOString(), id, environment, parsed.data.revision, id],
  });
  if (!result.rowsAffected) return c.json({ error: "vip_verification_unavailable", message: "Verify the current profile, approved vehicle, actual seats, condition and uploaded photos." }, 409);
  await logActivity({ actor, action: "car.vip.verify", entityType: "vehicle", entityId: id, summary: "Verified VIP vehicle equipment and condition", after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

const shareField = z.number().int().min(0).max(100).nullable().optional();
const categorySchema = z
  .object({
    kind: z.enum(["passenger", "cargo"]),
    /** "luxury" and "ambulance" are passenger categories kept out of the ordinary taxi matching. */
    serviceGroup: z.enum(["standard", "luxury", "ambulance"]).default("standard"),
    name: z.string().trim().min(1).max(80),
    seats: z.number().int().min(1).max(60).nullable().optional(),
    cargoType: z.string().trim().max(80).nullable().optional(),
    sizeLabel: z.string().trim().max(80).nullable().optional(),
    referenceImageKey: z.string().max(300).nullable().optional(),
    ratePerKm: z.number().int().min(0).max(1_000_000),
    minimumFare: z.number().int().min(0).max(10_000_000),
    ownerSharePercent: shareField,
    driverSharePercent: shareField,
    platformSharePercent: shareField,
    active: z.boolean().default(true),
    sort: z.number().int().min(0).max(10_000).default(0),
    /** Luxury hire: UGX per hour of hire, added to the trip fare. */
    ratePerHour: z.number().int().min(0).max(10_000_000).default(0),
    description: z.string().trim().max(240).nullable().optional(),
    /** Cargo/Move numeric capacity & freight tariffs (migration 0349). */
    maxPayloadKg: z.number().int().min(1).max(50_000).nullable().optional(),
    maxVolumeM3: z.number().positive().max(200).nullable().optional(),
    maxLengthCm: z.number().int().min(10).max(2000).nullable().optional(),
    maxWidthCm: z.number().int().min(10).max(600).nullable().optional(),
    maxHeightCm: z.number().int().min(10).max(600).nullable().optional(),
    roadDistanceFactor: z.number().min(1).max(3).optional(),
    helpersSupported: z.boolean().optional(),
    maxHelpers: z.number().int().min(0).max(6).optional(),
    helperFeePerHelper: z.number().int().min(0).max(500_000).optional(),
    stairsFeePerFloor: z.number().int().min(0).max(200_000).optional(),
    waitingFeePerHour: z.number().int().min(0).max(500_000).optional(),
  })
  .refine((c) => c.serviceGroup === "standard" || c.kind === "passenger", { message: "Luxury and Ambulance categories carry passengers." })
  .refine(
    (c) => {
      const given = [c.ownerSharePercent, c.driverSharePercent, c.platformSharePercent].filter((n) => n != null);
      if (given.length === 0) return true;
      return given.length === 3 && c.ownerSharePercent! + c.driverSharePercent! + c.platformSharePercent! === 100;
    },
    { message: "Set all three shares totalling 100%, or leave them all empty to use the default split." },
  );

const categoryArgs = (c: z.infer<typeof categorySchema>) => [
  c.kind,
  c.name,
  c.seats ?? null,
  c.cargoType ?? null,
  c.sizeLabel ?? null,
  c.referenceImageKey ?? null,
  c.ratePerKm,
  c.minimumFare,
  c.ownerSharePercent ?? null,
  c.driverSharePercent ?? null,
  c.platformSharePercent ?? null,
  c.active ? 1 : 0,
  c.sort,
];

carAdminRoutes.get("/admin/car/categories", requirePermission("car.view"), async (c) => {
  const res = await db.execute("SELECT * FROM vehicle_categories ORDER BY sort ASC, name ASC");
  return c.json({ categories: res.rows });
});

/** Luxury and ambulance categories, the hourly rate and the description need migration 0101. */
async function categoryUpgradeNeeded(d: z.infer<typeof categorySchema>): Promise<boolean> {
  if (await hasColumn("vehicle_categories", "service_group")) return false;
  return d.serviceGroup !== "standard" || d.ratePerHour > 0 || !!d.description;
}

carAdminRoutes.post("/admin/car/categories", requirePermission("car.manage"), async (c) => {
  const parsed = categorySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (await categoryUpgradeNeeded(parsed.data)) return c.json({ error: "upgrade_pending", message: "Luxury and Ambulance categories need a database update first." }, 503);
  const id = newId("vcat");
  const extras = await hasColumn("vehicle_categories", "service_group");
  const cargoCols = await hasColumn("vehicle_categories", "max_payload_kg");
  const d = parsed.data;
  await db.execute({
    sql: `INSERT INTO vehicle_categories (id, kind, name, seats, cargo_type, size_label, reference_image_key, rate_per_km, minimum_fare,
            owner_share_percent, driver_share_percent, platform_share_percent, active, sort${extras ? ", service_group, rate_per_hour, description" : ""}${cargoCols ? ", max_payload_kg, max_volume_m3, max_length_cm, max_width_cm, max_height_cm, road_distance_factor, helpers_supported, max_helpers, helper_fee_per_helper, stairs_fee_per_floor, waiting_fee_per_hour" : ""})
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${extras ? ", ?, ?, ?" : ""}${cargoCols ? ", ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?" : ""})`,
    args: [
      id, ...categoryArgs(d),
      ...(extras ? [d.serviceGroup, d.ratePerHour, d.description ?? null] : []),
      ...(cargoCols ? [d.maxPayloadKg ?? null, d.maxVolumeM3 ?? null, d.maxLengthCm ?? null, d.maxWidthCm ?? null, d.maxHeightCm ?? null, d.roadDistanceFactor ?? 1.25, d.helpersSupported ? 1 : 0, d.maxHelpers ?? 0, d.helperFeePerHelper ?? 0, d.stairsFeePerFloor ?? 0, d.waitingFeePerHour ?? 0] : []),
    ],
  });
  await logActivity({ actor: c.get("user"), action: "car.category.create", entityType: "vehicle_category", entityId: id, summary: `Added car category ${d.name}`, after: d, ip: clientIp(c) });
  return c.json({ id }, 201);
});

carAdminRoutes.put("/admin/car/categories/:id", requirePermission("car.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const parsed = categorySchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (await categoryUpgradeNeeded(parsed.data)) return c.json({ error: "upgrade_pending", message: "Luxury and Ambulance categories need a database update first." }, 503);
  const extras = await hasColumn("vehicle_categories", "service_group");
  const cargoCols = await hasColumn("vehicle_categories", "max_payload_kg");
  const d = parsed.data;
  const res = await db.execute({
    sql: `UPDATE vehicle_categories SET kind = ?, name = ?, seats = ?, cargo_type = ?, size_label = ?, reference_image_key = ?,
            rate_per_km = ?, minimum_fare = ?, owner_share_percent = ?, driver_share_percent = ?, platform_share_percent = ?,
            active = ?, sort = ?${extras ? ", service_group = ?, rate_per_hour = ?, description = ?" : ""}${cargoCols ? ", max_payload_kg = COALESCE(?, max_payload_kg), max_volume_m3 = COALESCE(?, max_volume_m3), max_length_cm = COALESCE(?, max_length_cm), max_width_cm = COALESCE(?, max_width_cm), max_height_cm = COALESCE(?, max_height_cm), road_distance_factor = COALESCE(?, road_distance_factor), helpers_supported = COALESCE(?, helpers_supported), max_helpers = COALESCE(?, max_helpers), helper_fee_per_helper = COALESCE(?, helper_fee_per_helper), stairs_fee_per_floor = COALESCE(?, stairs_fee_per_floor), waiting_fee_per_hour = COALESCE(?, waiting_fee_per_hour), tariff_version = COALESCE(tariff_version, 1) + 1" : ""}, updated_at = datetime('now') WHERE id = ?`,
    args: [
      ...categoryArgs(d),
      ...(extras ? [d.serviceGroup, d.ratePerHour, d.description ?? null] : []),
      ...(cargoCols ? [d.maxPayloadKg ?? null, d.maxVolumeM3 ?? null, d.maxLengthCm ?? null, d.maxWidthCm ?? null, d.maxHeightCm ?? null, d.roadDistanceFactor ?? null, d.helpersSupported !== undefined ? (d.helpersSupported ? 1 : 0) : null, d.maxHelpers ?? null, d.helperFeePerHelper ?? null, d.stairsFeePerFloor ?? null, d.waitingFeePerHour ?? null] : []),
      id,
    ],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  await logActivity({ actor: c.get("user"), action: "car.category.update", entityType: "vehicle_category", entityId: id, summary: `Updated car category ${d.name}`, after: d, ip: clientIp(c) });
  return c.json({ ok: true });
});

// ---- Owners & drivers -----------------------------------------------------

carAdminRoutes.get("/admin/car/partners", requirePermission("car.view"), async (c) => {
  const status = c.req.query("status");
  const res = await db.execute({
    sql: `SELECT p.*, u.name, u.phone FROM car_partners p JOIN users u ON u.id = p.user_id
          ${status ? "WHERE p.owner_status = ? OR p.driver_status = ?" : ""} ORDER BY p.updated_at DESC LIMIT 200`,
    args: status ? [status, status] : [],
  });
  const partners = [];
  for (const p of res.rows as Row[]) partners.push({ ...p, documents: await documentKinds(String(p.user_id)) });
  return c.json({ partners });
});

const decisionSchema = z.object({
  role: z.enum(["owner", "driver"]),
  status: z.enum(["approved", "rejected", "suspended"]),
  notes: z.string().max(500).optional(),
});

carAdminRoutes.post("/admin/car/partners/:userId/decision", requirePermission("car.manage"), async (c) => {
  const userId = c.req.param("userId") as string;
  const user = c.get("user");
  const parsed = decisionSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const column = parsed.data.role === "owner" ? "owner_status" : "driver_status";
  // Approval needs the documents the admin has made mandatory.
  // (Until the documents table exists nobody can upload, so nothing is required yet.)
  if (parsed.data.status === "approved" && (await hasTable("car_partner_documents"))) {
    const { kyc } = await getCarSettings();
    const have = await documentKinds(userId);
    const missing: string[] = [];
    if (parsed.data.role === "owner" && kyc.ownerIdRequired && !have.national_id) missing.push("national ID");
    if (parsed.data.role === "driver") {
      if (kyc.driverIdRequired && !have.national_id) missing.push("national ID");
      if (kyc.driverLicenceRequired && !have.licence) missing.push("driving licence");
    }
    if (missing.length > 0) return c.json({ error: "documents_required", message: `Missing ${missing.join(" and ")}. Ask them to upload it first.` }, 409);
  }
  const res = await db.execute({
    sql: `UPDATE car_partners SET ${column} = ?, notes = COALESCE(?, notes), reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now')
          WHERE user_id = ? AND ${column} != 'none'`,
    args: [parsed.data.status, parsed.data.notes ?? null, user.sub, userId],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  // A driver who is no longer approved stops taking rides and loses their vehicle.
  if (parsed.data.role === "driver" && parsed.data.status !== "approved") {
    await db.execute({ sql: "UPDATE car_driver_state SET online = 0, updated_at = datetime('now') WHERE driver_id = ?", args: [userId] });
    const held = (await db.execute({ sql: "SELECT vehicle_id FROM vehicle_assignments WHERE driver_id = ? AND status = 'active'", args: [userId] })).rows as Row[];
    for (const h of held) await endAssignment(String(h.vehicle_id), userId, user.sub);
  }
  await logActivity({ actor: user, action: "car.partner.decision", entityType: "car_partner", entityId: userId, summary: `Car ${parsed.data.role} ${parsed.data.status}`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

// ---- Vehicles & assignments ----------------------------------------------

carAdminRoutes.get("/admin/car/vehicles", requirePermission("car.view"), async (c) => {
  const status = c.req.query("status");
  const res = await db.execute({
    sql: `SELECT v.*, o.name AS owner_name, cat.name AS category_name,
                 a.driver_id, d.name AS driver_name
          FROM vehicles v
          JOIN users o ON o.id = v.owner_id
          JOIN vehicle_categories cat ON cat.id = v.category_id
          LEFT JOIN vehicle_assignments a ON a.vehicle_id = v.id AND a.status = 'active'
          LEFT JOIN users d ON d.id = a.driver_id
          ${status ? "WHERE v.status = ?" : ""} ORDER BY v.created_at DESC LIMIT 200`,
    args: status ? [status] : [],
  });
  const photoIds = await vehiclePhotoIds(res.rows.map((v) => String((v as Row).id)));
  return c.json({ vehicles: res.rows.map((v) => ({ ...v, photos: photoIds[String((v as Row).id)] ?? [] })) });
});

carAdminRoutes.post("/admin/car/vehicles/:id/decision", requirePermission("car.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ status: z.enum(["approved", "rejected", "suspended"]), notes: z.string().max(500).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  // A vehicle needs the admin's minimum number of photos before it can be approved.
  if (parsed.data.status === "approved") {
    const { vehiclePhotos } = await getCarSettings();
    if (vehiclePhotos.minRequired > 0) {
      const have = (await vehiclePhotoIds([id]))[id]?.length ?? 0;
      if (have < vehiclePhotos.minRequired) {
        return c.json({ error: "photos_required", message: `This vehicle needs at least ${vehiclePhotos.minRequired} photos before it can be approved (it has ${have}).` }, 409);
      }
    }
  }
  const res = await db.execute({
    sql: "UPDATE vehicles SET status = ?, notes = COALESCE(?, notes), reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?",
    args: [parsed.data.status, parsed.data.notes ?? null, user.sub, id],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found" }, 404);
  if (parsed.data.status !== "approved") {
    await db.execute({ sql: "UPDATE car_driver_state SET online = 0, updated_at = datetime('now') WHERE vehicle_id = ?", args: [id] });
  }
  await logActivity({ actor: user, action: "car.vehicle.decision", entityType: "vehicle", entityId: id, summary: `Vehicle ${parsed.data.status}`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

carAdminRoutes.post("/admin/car/vehicles/:id/assign", requirePermission("car.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ driverId: z.string().min(1).nullable() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const vehicle = (await db.execute({ sql: "SELECT status FROM vehicles WHERE id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!vehicle) return c.json({ error: "not_found" }, 404);

  // Unassigning (driverId null) just ends the current assignment.
  if (parsed.data.driverId === null) {
    const current = (await db.execute({ sql: "SELECT driver_id FROM vehicle_assignments WHERE vehicle_id = ? AND status = 'active'", args: [id] })).rows[0] as Row | undefined;
    if (current) await endAssignment(id, String(current.driver_id), user.sub);
    await logActivity({ actor: user, action: "car.vehicle.unassign", entityType: "vehicle", entityId: id, summary: "Driver removed from vehicle", ip: clientIp(c) });
    return c.json({ ok: true });
  }

  if (vehicle.status !== "approved") return c.json({ error: "vehicle_not_approved", message: "Approve the vehicle before assigning a driver." }, 409);
  const driver = (await db.execute({ sql: "SELECT driver_status FROM car_partners WHERE user_id = ?", args: [parsed.data.driverId] })).rows[0] as Row | undefined;
  if (driver?.driver_status !== "approved") return c.json({ error: "driver_not_approved", message: "That person isn't an approved driver." }, 409);

  const replaced = (await db.execute({ sql: "SELECT driver_id FROM vehicle_assignments WHERE vehicle_id = ? AND status = 'active'", args: [id] })).rows[0] as Row | undefined;
  if (replaced) await endAssignment(id, String(replaced.driver_id), user.sub);
  await db.execute({
    sql: "INSERT INTO vehicle_assignments (id, vehicle_id, driver_id, assigned_by) VALUES (?, ?, ?, ?)",
    args: [newId("vasg"), id, parsed.data.driverId, user.sub],
  });
  await logActivity({ actor: user, action: "car.vehicle.assign", entityType: "vehicle", entityId: id, summary: "Driver assigned to vehicle", after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

// ---- Bookings overview -----------------------------------------------------

carAdminRoutes.get("/admin/car/bookings", requirePermission("car.view"), async (c) => {
  const res = await db.execute(`SELECT b.*, o.stage, o.estimated_total, o.final_total, cat.name AS category_name,
                                       cu.name AS customer_name, du.name AS driver_name, ou.name AS owner_name
                                FROM car_bookings b
                                JOIN orders o ON o.id = b.order_id
                                JOIN vehicle_categories cat ON cat.id = b.category_id
                                JOIN users cu ON cu.id = b.customer_id
                                LEFT JOIN users du ON du.id = b.driver_id
                                LEFT JOIN users ou ON ou.id = b.owner_id
                                ORDER BY b.created_at DESC LIMIT 200`);
  return c.json({ bookings: res.rows });
});

// ---- Self-drive: rulings on damage claims -----------------------------------------------

carAdminRoutes.get("/admin/car/renters/kyc", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ applicants: [] });
  const rows = await db.execute({
    sql: `SELECT k.user_id, u.name, u.phone, k.nin, k.residential_address, k.residence_method, k.tenancy_start, k.tenancy_end, k.status, k.review_notes, k.updated_at,
                 (k.national_id_key IS NOT NULL) AS has_national_id, (k.rent_receipt_key IS NOT NULL) AS has_rent_receipt,
                 (k.landlord_letter_key IS NOT NULL) AS has_landlord_letter, (k.residence_bill_key IS NOT NULL) AS has_residence_bill
          FROM selfdrive_renter_kyc k JOIN users u ON u.id = k.user_id ORDER BY CASE k.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 1 ELSE 2 END, k.updated_at DESC LIMIT 200`,
    args: [],
  });
  return c.json({ applicants: (rows.rows as Row[]).map((r) => ({ user_id: r.user_id, name: r.name, phone: r.phone, nin: r.nin, residentialAddress: r.residential_address, residenceMethod: r.residence_method, tenancyStart: r.tenancy_start, tenancyEnd: r.tenancy_end, status: r.status, reviewNotes: r.review_notes, updated_at: r.updated_at, hasNationalId: Boolean(r.has_national_id), hasRentReceipt: Boolean(r.has_rent_receipt), hasLandlordLetter: Boolean(r.has_landlord_letter), hasResidenceBill: Boolean(r.has_residence_bill) })) });
});

carAdminRoutes.get("/admin/car/renters/:userId/kyc/:kind", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ error: "not_found" }, 404);
  const columns: Record<string, string> = {
    national_id: "national_id_key",
    rent_receipt: "rent_receipt_key",
    landlord_letter: "landlord_letter_key",
    residence_bill: "residence_bill_key",
    ...(await hasColumn("selfdrive_renter_kyc", "permit_photo_key") ? { permit_photo: "permit_photo_key" } : {}),
  };
  const kind = c.req.param("kind");
  const userId = c.req.param("userId");
  if (!kind || !userId) return c.json({ error: "not_found" }, 404);
  const column = columns[kind];
  if (!column) return c.json({ error: "not_found" }, 404);
  const row = (await db.execute({ sql: `SELECT ${column} AS object_key FROM selfdrive_renter_kyc WHERE user_id = ?`, args: [userId] })).rows[0] as Row | undefined;
  if (!row?.object_key) return c.json({ error: "not_found" }, 404);
  const object = await getR2Bucket().get(String(row.object_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  await logActivity({ actor: c.get("user"), action: "car.renter_kyc.view_doc", entityType: "user", entityId: userId, summary: `Viewed renter KYC document (${kind})`, ip: clientIp(c) }).catch(() => {});
  const headers = { ...uploadResponseHeaders(object.httpMetadata?.contentType, "application/octet-stream"), "Cache-Control": "private, no-store" };
  return new Response(object.body, { headers });
});

carAdminRoutes.post("/admin/car/renters/:userId/kyc/review", requirePermission("car.manage"), async (c) => {
  if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ error: "not_found" }, 404);
  const userId = c.req.param("userId");
  if (!userId) return c.json({ error: "not_found" }, 404);
  const parsed = z.object({ status: z.enum(["approved", "rejected"]), notes: z.string().trim().max(500).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (parsed.data.status === "rejected" && !parsed.data.notes) return c.json({ error: "review_notes_required", message: "Explain what the renter should correct." }, 400);
  const [hasPermitCols, hasPermitVer] = await Promise.all([
    hasColumn("selfdrive_renter_kyc", "permit_number"),
    hasColumn("selfdrive_renter_kyc", "permit_verified"),
  ]);
  if (parsed.data.status === "approved") {
    const complete = (await db.execute({
      sql: `SELECT 1 FROM selfdrive_renter_kyc
            WHERE user_id = ? AND status = 'pending'
              AND length(nin) = 14 AND length(residential_address) >= 5 AND national_id_key IS NOT NULL
              AND ((residence_method = 'bill' AND residence_bill_key IS NOT NULL) OR (residence_method = 'rent_and_landlord_letter' AND rent_receipt_key IS NOT NULL AND landlord_letter_key IS NOT NULL AND tenancy_start IS NOT NULL AND tenancy_end IS NOT NULL))
              ${hasPermitCols && hasPermitVer ? "AND permit_number IS NOT NULL AND permit_expiry IS NOT NULL AND permit_photo_key IS NOT NULL AND date_of_birth IS NOT NULL" : ""}`,
      args: [userId],
    })).rows.length > 0;
    if (!complete) return c.json({ error: "documents_incomplete", message: "All required identity, residence, date of birth, and driving permit documents must be present before approval." }, 409);
  }
  const admin = c.get("user");
  const isApproved = parsed.data.status === "approved";
  const result = await db.execute({
    sql: `UPDATE selfdrive_renter_kyc
          SET status = ?, review_notes = ?, reviewed_by = ?, reviewed_at = datetime('now'),
              ${hasPermitVer ? "permit_verified = ?, permit_verified_by = ?, permit_verified_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, " : ""}
              updated_at = datetime('now')
          WHERE user_id = ? AND status = 'pending'`,
    args: [
      parsed.data.status, parsed.data.notes ?? null, admin.sub,
      ...(hasPermitVer ? [isApproved ? 1 : 0, isApproved ? admin.sub : null, isApproved ? 1 : 0] : []),
      userId,
    ],
  });
  if (result.rowsAffected === 0) return c.json({ error: "not_found", message: "No pending renter verification was found." }, 404);
  await logActivity({ actor: admin, action: "car.renter_kyc.review", entityType: "user", entityId: userId, summary: `Self-drive renter verification ${parsed.data.status}`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

carAdminRoutes.get("/admin/car/rentals", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("rentals"))) return c.json({ rentals: [] });
  const status = c.req.query("status");
  const requestedEnv = c.req.query("environment");
  const activeEnv = await getPlatformEnvironment();
  const envFilter = requestedEnv === "all" ? null : requestedEnv === "live" || requestedEnv === "sandbox" ? requestedEnv : activeEnv;
  const [hasDepositStatus, hasHardening] = await Promise.all([
    hasColumn("rentals", "deposit_status"),
    hasColumn("rentals", "funding_status"),
  ]);
  const where: string[] = [];
  const args: string[] = [];
  if (envFilter) { where.push("r.environment = ?"); args.push(envFilter); }
  if (status) { where.push("r.status = ?"); args.push(status); }
  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
  const res = await db.execute({
    sql: `SELECT r.id, r.environment, r.status, r.rent_amount, r.deposit_amount, r.damage_claim, r.damage_final, r.starts_at, r.ends_at, v.plate, r.settled_at,
                 ${hasDepositStatus ? "r.deposit_status" : "NULL AS deposit_status"},
                 ${hasHardening ? "r.funded_amount, r.funding_status, r.renter_dispute_note, r.incident_status, r.settlement_error, r.dispute_resolution_note," : ""}
                 o.name AS owner_name, u.name AS renter_name
          FROM rentals r JOIN vehicles v ON v.id = r.vehicle_id JOIN users o ON o.id = r.owner_id JOIN users u ON u.id = r.renter_id
          ${whereSql} ORDER BY r.created_at DESC LIMIT 100`,
    args,
  });
  return c.json({
    environment: envFilter ?? "all",
    rentals: res.rows.map(({ settled_at, deposit_status, ...r }) => ({
      ...r,
      deposit_status,
      settlement_pending: rentalSettlementPending({ ...r, settled_at, deposit_status }),
    })),
  });
});

/** An admin with Finance authority rules on a damage claim: how much of the deposit the owner keeps (0 up to the claim). */
carAdminRoutes.post("/admin/car/rentals/:id/resolve", requirePermission("payments.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ damageAmount: z.number().int().min(0), resolutionNote: z.string().trim().max(500).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT damage_claim FROM rentals WHERE id = ? AND status = 'disputed' AND environment = ?", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "No disputed rental with that id." }, 404);
  if (parsed.data.damageAmount > Number(rental.damage_claim)) return c.json({ error: "above_claim", message: "The owner only claimed UGX " + Number(rental.damage_claim).toLocaleString("en-UG") + "." }, 400);
  const done = await completeRental(id, ["disputed"], parsed.data.damageAmount, user.sub, parsed.data.resolutionNote);
  if (!done) return c.json({ error: "invalid_status", message: "This claim was already settled." }, 409);
  await logActivity({ actor: user, action: "car.rental.resolve", entityType: "rental", entityId: id, summary: `Ruled on a damage claim: owner keeps UGX ${parsed.data.damageAmount.toLocaleString("en-UG")}`, after: parsed.data, ip: clientIp(c) });
  return c.json({ ok: true });
});

/** Finance-only recovery for historical or interrupted settlements/refunds. Idempotently posts ONLY missing legs. */
carAdminRoutes.post("/admin/car/rentals/:id/recover-settlement", requirePermission("payments.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT id, status, environment FROM rentals WHERE id = ? AND environment = ?", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "No rental found in the active environment." }, 404);
  try {
    const result = await recoverRentalSettlement(id, user.sub);
    await logActivity({
      actor: user,
      action: "car.rental.recover_settlement",
      entityType: "rental",
      entityId: id,
      summary: result.recovered ? `Recovered rental settlement legs: ${result.legsPosted.join(", ") || "state finalized"}` : "Rental was already settled",
      after: result,
      ip: clientIp(c),
    });
    return c.json({ ok: true, ...result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg === "unfunded_rental") {
      return c.json({ error: "unfunded_rental", message: "Cannot settle or refund an unfunded rental." }, 409);
    }
    if (msg === "ambiguous_funding_quarantined") {
      return c.json({ error: "ambiguous_funding_quarantined", message: "This legacy rental lacks positive ledger funding proof and is quarantined for manual Finance audit." }, 409);
    }
    throw err;
  }
});

/** SD3-02: Independent staff verification of Self-Drive vehicle insurance & roadworthiness certificates. */
carAdminRoutes.post("/admin/car/rentals/listings/:vehicleId/compliance-verify", requirePermission("car.manage"), async (c) => {
  const vehicleId = c.req.param("vehicleId") as string;
  const user = c.get("user");
  const parsed = z.object({
    insuranceExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    roadworthyExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    insurancePolicyRef: z.string().trim().max(80).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  if (!(await hasColumn("rental_listings", "insurance_verified"))) {
    return c.json({ error: "migration_pending", message: "Compliance verification columns are not available yet." }, 503);
  }
  const environment = await getPlatformEnvironment();
  const res = await db.execute({
    sql: `UPDATE rental_listings
          SET insurance_expires_on = ?, insurance_verified = 1, insurance_verified_by = ?, insurance_verified_at = datetime('now'),
              roadworthy_expires_on = ?, roadworthy_verified = 1, roadworthy_verified_by = ?, roadworthy_verified_at = datetime('now'),
              insurance_policy_ref = COALESCE(?, insurance_policy_ref),
              updated_at = datetime('now')
          WHERE vehicle_id = ? AND environment = ?`,
    args: [parsed.data.insuranceExpiresOn, user.sub, parsed.data.roadworthyExpiresOn, user.sub, parsed.data.insurancePolicyRef ?? null, vehicleId, environment],
  });
  if (res.rowsAffected === 0) return c.json({ error: "not_found", message: "No rental listing found for this vehicle in the active environment." }, 404);
  await logActivity({
    actor: user,
    action: "car.rental.compliance_verify",
    entityType: "vehicle",
    entityId: vehicleId,
    summary: `Verified Self-Drive insurance (${parsed.data.insuranceExpiresOn}) & roadworthiness (${parsed.data.roadworthyExpiresOn})`,
    after: parsed.data,
    ip: clientIp(c),
  });
  return c.json({ ok: true });
});

/** SD3-03: Authorized emergency assistance custody override for live rentals (breakdown, lost phone, abandoned vehicle).
 * Always audited with staff actor and mandatory reason; never a casual one-sided owner/renter bypass. */
carAdminRoutes.post("/admin/car/rentals/:id/emergency-custody", requirePermission("car.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    action: z.enum(["dispute_return", "confirm_physical_return"]),
    reason: z.string().trim().min(10).max(500),
    keysReturned: z.boolean().default(false),
    damageClaim: z.number().int().min(0).max(1_000_000_000).default(0),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ?", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);

  const [hasOverrideCols, hasKeysCol] = await Promise.all([
    hasColumn("rentals", "emergency_override_by"),
    hasColumn("rentals", "keys_returned_confirmed"),
  ]);

  if (parsed.data.action === "dispute_return") {
    if (rental.status !== "active") return c.json({ error: "invalid_status", message: "Only an active rental can enter emergency dispute return." }, 409);
    const claim = Math.min(parsed.data.damageClaim, Number(rental.deposit_amount));
    const keysConfirmed = parsed.data.keysReturned ? 1 : 0;
    await db.execute({
      sql: `UPDATE rentals
            SET status = 'disputed',
                damage_claim = ?,
                returned_at = COALESCE(returned_at, datetime('now')),
                ${hasKeysCol ? "keys_returned_confirmed = ?, physical_return_confirmed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, physical_return_confirmed_by = CASE WHEN ? = 1 THEN ? ELSE NULL END, " : ""}
                ${hasOverrideCols ? "emergency_override_reason = ?, emergency_override_by = ?, emergency_override_at = datetime('now'), " : ""}
                updated_at = datetime('now')
            WHERE id = ? AND status = 'active' AND environment = ?`,
      args: [
        claim,
        ...(hasKeysCol ? [keysConfirmed, keysConfirmed, keysConfirmed, user.sub] : []),
        ...(hasOverrideCols ? [parsed.data.reason, user.sub] : []),
        id, environment,
      ],
    });
  } else {
    if (rental.status !== "disputed") return c.json({ error: "invalid_status", message: "Only a disputed rental can record emergency physical return." }, 409);
    await db.execute({
      sql: `UPDATE rentals
            SET ${hasKeysCol ? "keys_returned_confirmed = 1, physical_return_confirmed_at = datetime('now'), physical_return_confirmed_by = ?, " : ""}
                ${hasOverrideCols ? "emergency_override_reason = ?, emergency_override_by = ?, emergency_override_at = datetime('now'), " : ""}
                updated_at = datetime('now')
            WHERE id = ? AND status = 'disputed' AND environment = ?`,
      args: [
        ...(hasKeysCol ? [user.sub] : []),
        ...(hasOverrideCols ? [parsed.data.reason, user.sub] : []),
        id, environment,
      ],
    });
  }

  await logActivity({
    actor: user,
    action: `car.rental.emergency_${parsed.data.action}`,
    entityType: "rental",
    entityId: id,
    summary: `Emergency custody assistance (${parsed.data.action}): ${parsed.data.reason.slice(0, 120)}`,
    after: parsed.data,
    ip: clientIp(c),
  });
  return c.json({ ok: true, action: parsed.data.action, keysReturned: parsed.data.action === "confirm_physical_return" ? true : parsed.data.keysReturned });
});

// ---- RideShare oversight & disruption recovery --------------------------------

carAdminRoutes.get("/admin/car/rideshare/trips", requirePermission("car.view"), async (c) => {
  if (!(await hasTable("carpool_trips"))) return c.json({ trips: [] });
  await releaseStaleSeats();
  const environment = await getPlatformEnvironment();
  const status = c.req.query("status");
  const hasBoarding = await hasColumn("carpool_seats", "boarding_status");
  const hasReason = await hasColumn("carpool_seats", "disruption_reason");
  const trips = (await db.execute({
    sql: `SELECT t.*, d.name AS driver_name, v.plate, cp.driver_status, cp.licence_expiry
          FROM carpool_trips t
          JOIN users d ON d.id = t.driver_id
          JOIN vehicles v ON v.id = t.vehicle_id
          LEFT JOIN car_partners cp ON cp.user_id = t.driver_id
          WHERE t.environment = ?${status ? " AND t.status = ?" : ""}
          ORDER BY t.depart_at DESC LIMIT 80`,
    args: status ? [environment, status] : [environment],
  })).rows as Row[];
  const out = [];
  for (const t of trips) {
    const seats = (await db.execute({
      sql: `SELECT cs.order_id, cs.passenger_id, cs.seats, cs.amount, cs.status AS seat_status,
                   ${hasBoarding ? "cs.boarding_status" : "'scheduled' AS boarding_status"},
                   ${hasReason ? "cs.disruption_reason" : "NULL AS disruption_reason"},
                   u.name AS passenger_name, o.stage, o.rider_id, o.pickup_address, o.destination_address,
                   CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.status IN ('pending','unknown')) THEN 'pending'
                        WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id=o.id AND p.type='collection' AND p.status='successful') THEN 'paid'
                        ELSE 'unpaid' END AS payment_status
            FROM carpool_seats cs JOIN users u ON u.id = cs.passenger_id JOIN orders o ON o.id = cs.order_id
            WHERE cs.trip_id = ? AND o.environment = ?
            ORDER BY cs.created_at ASC`,
      args: [String(t.id), environment],
    })).rows as Row[];
    out.push({ ...t, passengers: seats.map((s) => ({ ...s, assigned: s.rider_id === t.driver_id })) });
  }
  return c.json({ trips: out });
});

carAdminRoutes.post("/admin/car/rideshare/trips/:id/passengers/:orderId/cancel", requirePermission("payments.manage"), async (c) => {
  const tripId = c.req.param("id") as string;
  const orderId = c.req.param("orderId") as string;
  const user = c.get("user");
  const parsed = z.object({ reason: z.string().trim().min(3).max(240) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const res = await cancelCarpoolPassengerBooking({
    tripId,
    orderId,
    actorId: user.sub,
    actorRole: "admin",
    reason: parsed.data.reason,
    environment,
  });
  if (!res.ok) return c.json({ error: res.error, message: res.message }, res.status);
  await logActivity({
    actor: user,
    action: "car.rideshare.passenger.cancel",
    entityType: "order",
    entityId: orderId,
    summary: `Cancelled RideShare seat on trip ${tripId} (refunded: ${res.refunded ? "yes" : "no"})`,
    after: { tripId, orderId, reason: parsed.data.reason, refunded: res.refunded },
    ip: clientIp(c),
  });
  return c.json({ ok: true, refunded: res.refunded });
});

/**
 * Durable, resumable Admin trip disruption/cancellation (requires independent Finance permission `payments.manage`).
 * 1. Marks trip `disruption_status = 'disrupting'` immediately so no new bookings/funding can race in.
 * 2. Preserves any already-boarded (`PickedUp`) passengers in `onboardSeats` rather than stranding them.
 * 3. Refunds and releases all unboarded seats idempotently.
 * 4. Only marks trip `cancelled` & disruption `completed` when zero active/onboard/pending seats remain.
 */
carAdminRoutes.post("/admin/car/rideshare/trips/:id/cancel", requirePermission("payments.manage"), async (c) => {
  const tripId = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ reason: z.string().trim().min(3).max(240) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const trip = (await db.execute({
    sql: "SELECT * FROM carpool_trips WHERE id = ? AND environment = ?",
    args: [tripId, environment],
  })).rows[0] as Row | undefined;
  if (!trip) return c.json({ error: "not_found" }, 404);
  if (["completed", "cancelled"].includes(String(trip.status))) {
    return c.json({ error: "invalid_status", message: `Trip is already ${trip.status}.` }, 409);
  }

  const [hasDisruptionCol, hasDisruptionsTable, hasCancelReason] = await Promise.all([
    hasColumn("carpool_trips", "disruption_status"),
    hasTable("carpool_disruptions"),
    hasColumn("carpool_trips", "cancel_reason"),
  ]);

  if (hasDisruptionCol) {
    await db.execute({
      sql: "UPDATE carpool_trips SET disruption_status = 'disrupting', disruption_reason = ?, updated_at = datetime('now') WHERE id = ? AND environment = ?",
      args: [parsed.data.reason, tripId, environment],
    });
  }

  const activeSeats = (await db.execute({
    sql: `SELECT cs.order_id, o.stage FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          WHERE cs.trip_id = ? AND cs.status = 'booked' AND o.environment = ?`,
    args: [tripId, environment],
  })).rows as Row[];

  // RS2-03: Enforce one canonical active disruption per trip — reuse existing in_progress/needs_attention row on resume/retry!
  let disruptionId = newId("cpdis");
  if (hasDisruptionsTable) {
    const existingDisruption = (await db.execute({
      sql: "SELECT id FROM carpool_disruptions WHERE trip_id = ? AND status IN ('in_progress', 'needs_attention') ORDER BY created_at DESC LIMIT 1",
      args: [tripId],
    })).rows[0] as Row | undefined;
    if (existingDisruption?.id) {
      disruptionId = String(existingDisruption.id);
      await db.execute({
        sql: "UPDATE carpool_disruptions SET status = 'in_progress', reason = ?, updated_at = datetime('now') WHERE id = ?",
        args: [parsed.data.reason, disruptionId],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO carpool_disruptions (id, trip_id, environment, trigger_type, reason, status, total_seats, actor_id)
              VALUES (?, ?, ?, 'admin_cancel', ?, 'in_progress', ?, ?)`,
        args: [disruptionId, tripId, environment, parsed.data.reason, activeSeats.length, user.sub],
      });
    }
  }

  let refundedCount = 0;
  let cancelledCount = 0;
  const onboardOrders: string[] = [];
  const unresolvedOrders: Array<{ orderId: string; error: string }> = [];

  for (const s of activeSeats) {
    const orderId = String(s.order_id);
    if (["PickedUp", "Handover"].includes(String(s.stage))) {
      onboardOrders.push(orderId);
      continue;
    }
    const res = await cancelCarpoolPassengerBooking({
      tripId,
      orderId,
      actorId: user.sub,
      actorRole: "admin",
      reason: parsed.data.reason,
      environment,
    });
    if (!res.ok) {
      unresolvedOrders.push({ orderId, error: res.error });
      continue;
    }
    cancelledCount += 1;
    if (res.refunded) refundedCount += 1;
  }

  const needsAttention = onboardOrders.length > 0 || unresolvedOrders.length > 0;
  // RS2R-04: Compute true canonical cumulative balances across all seats on the trip (resumable across retries/interruptions).
  const balanceRow = (await db.execute({
    sql: `SELECT
            COUNT(*) AS total_seats,
            SUM(CASE WHEN cs.status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled_seats,
            SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'collection' AND p.status = 'successful') THEN 1 ELSE 0 END) AS paid_seats,
            SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.type = 'refund' AND p.status = 'successful') THEN 1 ELSE 0 END) AS refunded_seats,
            SUM(CASE WHEN cs.status = 'booked' AND o.stage IN ('PickedUp', 'Handover') THEN 1 ELSE 0 END) AS onboard_seats,
            SUM(CASE WHEN EXISTS(SELECT 1 FROM payments p WHERE p.order_id = cs.order_id AND p.status IN ('pending', 'unknown')) THEN 1 ELSE 0 END) AS pending_payment_seats
          FROM carpool_seats cs JOIN orders o ON o.id = cs.order_id
          WHERE cs.trip_id = ? AND o.environment = ?`,
    args: [tripId, environment],
  })).rows[0] as Row | undefined;
  const canonicalBalances = {
    totalSeats: Number(balanceRow?.total_seats ?? 0),
    cancelledSeats: Number(balanceRow?.cancelled_seats ?? 0),
    paidSeats: Number(balanceRow?.paid_seats ?? 0),
    refundedSeats: Number(balanceRow?.refunded_seats ?? 0),
    onboardSeats: Number(balanceRow?.onboard_seats ?? 0),
    pendingPaymentSeats: Number(balanceRow?.pending_payment_seats ?? 0),
  };

  if (hasDisruptionsTable) {
    await db.execute({
      sql: `UPDATE carpool_disruptions SET status = ?, resolved_seats = ?, onboard_seats = ?, updated_at = datetime('now') WHERE id = ?`,
      args: [needsAttention ? "needs_attention" : "completed", canonicalBalances.cancelledSeats, canonicalBalances.onboardSeats, disruptionId],
    });
  }

  if (needsAttention) {
    if (hasDisruptionCol) {
      await db.execute({
        sql: "UPDATE carpool_trips SET disruption_status = 'disrupted', updated_at = datetime('now') WHERE id = ? AND environment = ?",
        args: [tripId, environment],
      });
    }
    await logActivity({
      actor: user,
      action: "car.rideshare.trip.disrupt",
      entityType: "carpool_trip",
      entityId: tripId,
      summary: `Disrupted RideShare trip ${tripId}: ${canonicalBalances.cancelledSeats} cancelled (${canonicalBalances.refundedSeats} refunded), ${onboardOrders.length} onboard preserved, ${unresolvedOrders.length} pending`,
      after: { tripId, disruptionId, reason: parsed.data.reason, cancelledCount, refundedCount, onboardOrders, unresolvedOrders, balances: canonicalBalances },
      ip: clientIp(c),
    });
    return c.json({
      ok: true,
      status: "needs_attention",
      disruptionId,
      cancelledSeats: cancelledCount,
      refundedCount,
      onboardOrders,
      unresolvedOrders,
      balances: canonicalBalances,
    });
  }

  await db.execute({
    sql: `UPDATE carpool_trips SET status = 'cancelled'${hasCancelReason ? ", cancel_reason = 'admin_cancelled'" : ""}${hasDisruptionCol ? ", disruption_status = 'resolved'" : ""}, updated_at = datetime('now') WHERE id = ? AND environment = ?`,
    args: [tripId, environment],
  });
  await releaseTripScheduleSlots(tripId);
  await logActivity({
    actor: user,
    action: "car.rideshare.trip.cancel",
    entityType: "carpool_trip",
    entityId: tripId,
    summary: `Cancelled RideShare trip ${tripId} (${canonicalBalances.cancelledSeats} seats cancelled, ${canonicalBalances.refundedSeats} refunded)`,
    after: { tripId, disruptionId, reason: parsed.data.reason, cancelledSeats: cancelledCount, refundedCount, balances: canonicalBalances },
    ip: clientIp(c),
  });
  return c.json({ ok: true, status: "completed", disruptionId, cancelledSeats: cancelledCount, refundedCount, balances: canonicalBalances });
});

/** RS2-01 / RS2R-01: Independent Admin verification & revocation of vehicle insurance document, expiry & seat capacity (with separation of duties). */
carAdminRoutes.post("/admin/car/vehicles/:id/insurance-verify", requirePermission("car.manage"), async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    action: z.enum(["verify", "revoke"]).default("verify"),
    insuranceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    insuranceDocKey: z.string().trim().min(1).max(300).optional(),
    seatCapacity: z.number().int().min(2).max(60).optional(),
    reason: z.string().trim().max(240).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const [hasIns, hasInsVerified, hasInsDoc, hasSeatCap] = await Promise.all([
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("vehicles", "insurance_doc_key"),
    hasColumn("vehicles", "seat_capacity"),
  ]);
  if (!hasIns || !hasInsVerified) return c.json({ error: "migration_pending", message: "Vehicle insurance verification columns are not available yet." }, 503);

  const vehicle = (await db.execute({
    sql: `SELECT id, owner_id${hasInsDoc ? ", insurance_doc_key" : ""} FROM vehicles WHERE id = ?`,
    args: [id],
  })).rows[0] as Row | undefined;
  if (!vehicle) return c.json({ error: "not_found" }, 404);

  // Separation of duties: an admin cannot self-verify insurance on a vehicle they own.
  if (parsed.data.action === "verify" && String(vehicle.owner_id) === user.sub) {
    return c.json({ error: "self_verification_forbidden", message: "Another authorized admin must verify insurance on a vehicle you own." }, 403);
  }

  if (parsed.data.action === "revoke") {
    await db.execute({
      sql: "UPDATE vehicles SET insurance_verified_at = NULL, insurance_verified_by = NULL, updated_at = datetime('now') WHERE id = ?",
      args: [id],
    });
    await logActivity({
      actor: user,
      action: "car.vehicle.insurance_revoke",
      entityType: "vehicle",
      entityId: id,
      summary: `Revoked vehicle insurance verification${parsed.data.reason ? `: ${parsed.data.reason}` : ""}`,
      after: parsed.data,
      ip: clientIp(c),
    });
    return c.json({ ok: true, revoked: true });
  }

  if (!parsed.data.insuranceExpiry) {
    return c.json({ error: "insurance_expiry_required", message: "Provide a valid YYYY-MM-DD insurance expiry date." }, 400);
  }
  const expiryMs = Date.parse(`${parsed.data.insuranceExpiry}T23:59:59Z`);
  if (!Number.isFinite(expiryMs) || expiryMs < Date.now()) {
    return c.json({ error: "insurance_already_expired", message: "Cannot verify an insurance policy that is already expired." }, 400);
  }
  const effectiveDocKey = parsed.data.insuranceDocKey || (vehicle.insurance_doc_key ? String(vehicle.insurance_doc_key) : "");
  if (hasInsDoc && !effectiveDocKey) {
    return c.json({ error: "insurance_doc_required", message: "Attach or reference a valid insurance document key before verifying." }, 400);
  }

  const sets = [
    "insurance_expiry = ?",
    "insurance_verified_at = datetime('now')",
    "insurance_verified_by = ?",
    hasInsDoc ? "insurance_doc_key = ?" : null,
    hasSeatCap && parsed.data.seatCapacity != null ? "seat_capacity = ?" : null,
    "updated_at = datetime('now')",
  ].filter(Boolean);
  const args: unknown[] = [
    parsed.data.insuranceExpiry,
    user.sub,
    ...(hasInsDoc ? [effectiveDocKey] : []),
    ...(hasSeatCap && parsed.data.seatCapacity != null ? [parsed.data.seatCapacity] : []),
    id,
  ];
  await db.execute({ sql: `UPDATE vehicles SET ${sets.join(", ")} WHERE id = ?`, args: args as never[] });
  await logActivity({
    actor: user,
    action: "car.vehicle.insurance_verify",
    entityType: "vehicle",
    entityId: id,
    summary: `Verified vehicle insurance through ${parsed.data.insuranceExpiry}`,
    after: { ...parsed.data, insuranceDocKey: effectiveDocKey },
    ip: clientIp(c),
  });
  return c.json({ ok: true, verified: true });
});
