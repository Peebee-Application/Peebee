import type { ProviderType } from "@peebee/shared/provider-workspaces";
import type { ProviderProfile, ProviderProfileAccount, ProviderProfileSection } from "@peebee/shared/provider-profile";
import { foodBusinessLabel, workCategoryLabel } from "@peebee/shared";
import { db } from "../db/client.js";
import { tablesExist } from "../lib/schema.js";

type Builder = (userId: string, environment: "live" | "sandbox") => Promise<ProviderProfileAccount[]>;

const label = (value: unknown) => {
  const words = String(value ?? "").replaceAll("_", " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
};
const text = (value: unknown) => (value == null ? "" : String(value).trim());

/** Merchant details come from the merchant application (onboarding) and its first outlet. Never phone numbers. */
const merchant: Builder = async (userId, environment) => {
  if (!(await tablesExist(["merchants", "merchant_members"]))) return [];
  const detailed = await tablesExist(["merchant_outlets", "merchant_categories", "merchant_kyc_cases"]);
  const result = await db.execute({
    sql: detailed
      ? `SELECT m.id, m.display_name, m.legal_name, m.status, m.merchant_code, mm.role AS membership, k.status AS kyc_status,
          (SELECT COUNT(*) FROM merchant_outlets o WHERE o.merchant_id = m.id) AS outlet_count,
          (SELECT c.name FROM merchant_outlets o JOIN merchant_categories c ON c.id = o.category_id WHERE o.merchant_id = m.id ORDER BY o.rowid LIMIT 1) AS category,
          (SELECT o.address FROM merchant_outlets o WHERE o.merchant_id = m.id ORDER BY o.rowid LIMIT 1) AS address
        FROM merchant_members mm JOIN merchants m ON m.id = mm.merchant_id
        LEFT JOIN merchant_kyc_cases k ON k.merchant_id = m.id
        WHERE mm.user_id = ? AND mm.status = 'active' AND m.environment = ? ORDER BY m.rowid`
      : `SELECT m.id, m.display_name, m.legal_name, m.status, m.merchant_code, mm.role AS membership
        FROM merchant_members mm JOIN merchants m ON m.id = mm.merchant_id
        WHERE mm.user_id = ? AND mm.status = 'active' AND m.environment = ? ORDER BY m.rowid`,
    args: [userId, environment],
  });
  return result.rows.map(row => {
    const membership = text(row.membership);
    const fields = [
      { key: "displayName", label: "Trading name", value: text(row.display_name) },
      { key: "legalName", label: "Registered name", value: text(row.legal_name) },
      { key: "category", label: "Category", value: text(row.category) },
      { key: "location", label: "Location", value: text(row.address) },
      { key: "outlets", label: "Outlets", value: row.outlet_count == null ? "" : String(row.outlet_count) },
      { key: "merchantCode", label: "Merchant code", value: text(row.merchant_code) },
      { key: "verification", label: "Business verification", value: label(row.kyc_status) },
    ].filter(field => field.value);
    const canEdit = membership === "owner" || membership === "manager" || membership === "finance";
    return {
      id: String(row.id), name: text(row.display_name), status: text(row.status), membership, fields,
      ...(canEdit ? { editable: { displayName: text(row.display_name), legalName: text(row.legal_name) } } : {}),
    };
  });
};

const hhmm = (value: unknown) => text(value).slice(0, 5);

/** Food details come from the food business registration (Food onboarding). Never phone numbers. */
const food: Builder = async (userId, environment) => {
  if (!(await tablesExist(["restaurants"]))) return [];
  // SELECT * keeps older databases working where business_type or the hours columns are not there yet.
  const result = await db.execute({ sql: "SELECT * FROM restaurants WHERE owner_id = ? AND environment = ? ORDER BY rowid", args: [userId, environment] });
  return result.rows.map(row => {
    const hours = row.open_time && row.close_time ? `${hhmm(row.open_time)}–${hhmm(row.close_time)}` : "";
    const fields = [
      { key: "name", label: "Business name", value: text(row.name) },
      { key: "businessType", label: "Type", value: row.business_type == null ? "" : foodBusinessLabel(String(row.business_type)) },
      { key: "cuisine", label: "Cuisine", value: text(row.cuisine) },
      { key: "description", label: "Description", value: text(row.description) },
      { key: "location", label: "Location", value: text(row.address) },
      { key: "hours", label: "Hours", value: hours },
      { key: "open", label: "Taking orders", value: text(row.status) === "active" ? (Number(row.is_open) ? "Open" : "Closed") : "" },
    ].filter(field => field.value);
    return {
      id: String(row.id), name: text(row.name), status: text(row.status), membership: "owner", fields,
      // Saved through PATCH /v1/restaurants/me with this business selected (X-Provider-Service: food).
      editable: { name: text(row.name), cuisine: text(row.cuisine), description: text(row.description), address: text(row.address) },
    };
  });
};

/** Work details come from the Work provider registration (Work onboarding). Never phone numbers. */
const work: Builder = async (userId, environment) => {
  if (!(await tablesExist(["work_providers", "work_provider_members"]))) return [];
  const withServices = await tablesExist(["work_provider_services", "work_services"]);
  // SELECT p.* keeps older databases working where the onboarding columns (primary field, zones…) are not there yet.
  const result = await db.execute({
    sql: `SELECT p.*, CASE WHEN p.user_id = ? THEN 'owner' ELSE 'staff' END AS membership${withServices
      ? ", (SELECT GROUP_CONCAT(s.name, ', ') FROM work_provider_services ps JOIN work_services s ON s.id = ps.service_id WHERE ps.provider_id = p.id) AS service_names"
      : ""}
      FROM work_providers p WHERE p.environment = ? AND (p.user_id = ? OR EXISTS
        (SELECT 1 FROM work_provider_members pm WHERE pm.provider_id = p.id AND pm.user_id = ? AND pm.status = 'active'))
      ORDER BY p.rowid`,
    args: [userId, environment, userId, userId],
  });
  return result.rows.map(row => {
    const membership = text(row.membership);
    const company = text(row.kind) === "company";
    const name = (company && text(row.company_name)) || text(row.display_name);
    let zones: string[] = [];
    try { zones = JSON.parse(text(row.working_zones) || "[]"); } catch { zones = []; }
    const ratingCount = Number(row.rating_count ?? 0);
    const fields = [
      { key: "name", label: "Business name", value: name },
      { key: "kind", label: "Account type", value: company ? "Company" : "Individual" },
      { key: "primaryField", label: "Main field", value: row.primary_field == null ? "" : workCategoryLabel(String(row.primary_field)) },
      { key: "services", label: "Services", value: text(row.service_names) },
      { key: "bio", label: "About", value: text(row.bio) },
      { key: "baseArea", label: "Based in", value: text(row.base_area) },
      { key: "zones", label: "Working zones", value: Array.isArray(zones) ? zones.map(text).filter(Boolean).join(", ") : "" },
      { key: "rating", label: "Rating", value: ratingCount ? `${(Number(row.rating_sum ?? 0) / ratingCount).toFixed(1)} (${ratingCount} reviews)` : "" },
      { key: "jobs", label: "Jobs completed", value: Number(row.jobs_completed ?? 0) ? String(row.jobs_completed) : "" },
      { key: "verification", label: "Identity check", value: row.verification_status == null ? "" : label(row.verification_status) },
    ].filter(field => field.value);
    return {
      id: String(row.id), name, status: text(row.status), membership, fields,
      // Saved through PUT /v1/work/provider/me with this account selected (X-Provider-Service: work). Owners only.
      ...(membership === "owner" ? { editable: {
        displayName: text(row.display_name), ...(company ? { companyName: text(row.company_name) } : {}), bio: text(row.bio), baseArea: text(row.base_area),
      } } : {}),
    };
  });
};

const STREAM_LABELS: Record<string, string> = {
  kindergarten: "Kindergarten", primary: "Primary", secondary: "Secondary", university: "University", skills: "Skills",
};

/** Learn details come from the educator's schools (Learn Studio onboarding: create a school). Never phone numbers. */
const learn: Builder = async (userId) => {
  if (!(await tablesExist(["edu_schools"]))) return [];
  // SELECT * keeps older databases working where later columns (available_online, accepting_enrolment, is_demo) are not there yet.
  const result = await db.execute({ sql: "SELECT * FROM edu_schools WHERE owner_id = ? ORDER BY created_at DESC", args: [userId] });
  return result.rows.map(row => {
    const kind = text(row.kind);
    const kindLabel = ({ school: "School", academy: "Academy or institute", college: "College or university", training_centre: "Training centre", independent_tutor: "Independent tutor" } as Record<string, string>)[kind] ?? label(kind);
    const streams = text(row.streams).split(",").map(s => s.trim()).filter(Boolean).map(s => STREAM_LABELS[s] ?? label(s)).join(", ");
    const accepting = row.accepting_enrolment == null || Number(row.accepting_enrolment) === 1;
    const online = row.available_online == null || Number(row.available_online) === 1;
    const fields = [
      { key: "name", label: "School name", value: text(row.name) },
      { key: "kind", label: "Type", value: kind },
      { key: "kindLabel", label: "Type of school", value: kindLabel },
      { key: "streams", label: "What you teach", value: streams },
      { key: "tagline", label: "Tagline", value: text(row.tagline) },
      { key: "bio", label: "About", value: text(row.bio) },
      { key: "location", label: "Location", value: text(row.location) },
      { key: "motto", label: "Motto", value: text(row.motto) },
      { key: "contactEmail", label: "Contact email", value: text(row.contact_email) },
      { key: "availability", label: "Available for chat and live", value: text(row.status) === "suspended" ? "" : online ? "Online" : "Offline" },
      { key: "accepting", label: "Accepting enrolment", value: text(row.status) === "suspended" ? "" : accepting ? "Yes" : "No" },
    ].filter(field => field.value);
    return {
      id: String(row.id), name: text(row.name), status: text(row.status), membership: "owner", fields,
      // Saved through PATCH /v1/education/studio/schools/:id (the owner only).
      editable: { name: text(row.name), tagline: text(row.tagline), bio: text(row.bio), location: text(row.location) },
    };
  });
};

/** Car details come from the Car partner record (owner / driver applications), vehicles and the driver's online state. Never phone numbers. */
const car: Builder = async (userId) => {
  if (!(await tablesExist(["car_partners"]))) return [];
  const partner = (await db.execute({ sql: "SELECT * FROM car_partners WHERE user_id = ?", args: [userId] })).rows[0];
  if (!partner) return [];
  const owner = text(partner.owner_status) || "none";
  const driver = text(partner.driver_status) || "none";
  if (owner === "none" && driver === "none") return [];
  const hasVehicles = await tablesExist(["vehicles"]);
  const vehicles = hasVehicles ? (await db.execute({ sql: "SELECT plate, make, model, status FROM vehicles WHERE owner_id = ? ORDER BY created_at DESC", args: [userId] })).rows : [];
  const state = (await tablesExist(["car_driver_state"])) ? (await db.execute({ sql: "SELECT online FROM car_driver_state WHERE driver_id = ?", args: [userId] })).rows[0] : undefined;
  const listings = (await tablesExist(["rental_listings", "vehicles"]))
    ? (await db.execute({ sql: "SELECT COUNT(*) AS n FROM rental_listings l JOIN vehicles v ON v.id = l.vehicle_id WHERE v.owner_id = ? AND l.active = 1", args: [userId] })).rows[0]
    : undefined;
  const role = owner !== "none" && driver !== "none" ? "Owner and driver" : owner !== "none" ? "Car owner" : "Car driver";
  const status = owner === "approved" || driver === "approved" ? "approved" : owner === "pending" || driver === "pending" ? "pending" : owner === "rejected" || driver === "rejected" ? "rejected" : "pending";
  const cars = vehicles.map(v => [text(v.make), text(v.model)].filter(Boolean).join(" ") || text(v.plate)).join(", ");
  const fields = [
    { key: "kind", label: "Type", value: role },
    { key: "role", label: "Role", value: role },
    { key: "owner", label: "Owner", value: label(owner === "none" ? "not applied" : owner) },
    { key: "driver", label: "Driver", value: label(driver === "none" ? "not applied" : driver) },
    { key: "cars", label: "Cars", value: vehicles.length ? String(vehicles.length) + (cars ? " · " + cars : "") : "" },
    { key: "availability", label: "Available for ride requests", value: driver === "approved" ? (state && Number(state.online) === 1 ? "Online" : "Offline") : "" },
    { key: "listings", label: "Self-drive listings", value: owner === "approved" ? String(Number(listings?.n ?? 0)) + " listed" : "" },
  ].filter(field => field.value);
  const name = role;
  return [{ id: String(userId), name, status, membership: "owner", fields }];
};

/**
 * Each zone adds one builder here
 to layer its onboarding details on the Provider profile.
 * Learn, Car, Rider, Pharmacy and Fuel plug in the same way in their own rounds.
 */
/** Rider details come from the rider record (rider onboarding). Never phone numbers (momo, alt, emergency, chairman contact). */
const rider: Builder = async (userId) => {
  if (!(await tablesExist(["riders"]))) return [];
  // SELECT * keeps older databases working where later columns are not there yet.
  const row = (await db.execute({ sql: "SELECT * FROM riders WHERE user_id = ?", args: [userId] })).rows[0];
  if (!row) return [];
  const name = [text(row.first_name), text(row.last_name)].filter(Boolean).join(" ") || "Independent worker";
  const stage = [text(row.stage_name), text(row.stage_address)].filter(Boolean).join(", ");
  const rating = row.rating == null ? "" : Number(row.rating).toFixed(1);
  const subscription = text(row.pro_status) || text(row.subscription_status);
  const fields = [
    { key: "name", label: "Rider name", value: name },
    { key: "kind", label: "Account type", value: "Independent worker" },
    { key: "riderCode", label: "Rider code", value: text(row.rider_code) },
    { key: "vehicle", label: "Vehicle", value: text(row.vehicle_info) },
    { key: "area", label: "Area", value: text(row.area) },
    { key: "stage", label: "Stage", value: stage },
    { key: "home", label: "Home", value: text(row.home_address) },
    { key: "bio", label: "About", value: text(row.bio) },
    { key: "rating", label: "Rating", value: rating },
    { key: "verification", label: "Verification", value: Number(row.verified) === 1 ? "Verified" : "Not verified yet" },
    { key: "availability", label: "Available for jobs", value: Number(row.is_online) === 1 ? "Online" : "Offline" },
    { key: "subscription", label: "Subscription", value: subscription ? label(subscription) : "" },
  ].filter(field => field.value);
  return [{ id: String(userId), name, status: Number(row.verified) === 1 ? "approved" : "pending", membership: "owner", fields }];
};

export const PROFILE_SECTIONS: Partial<Record<ProviderType, Builder>> = { merchant, food, work, learn, car, rider };

export async function providerProfile(userId: string, environment: "live" | "sandbox"): Promise<ProviderProfile | null> {
  const row = (await db.execute({
    sql: "SELECT id, name, email, email_verified_at, phone_verified_at, profile_photo_key FROM users WHERE id = ?",
    args: [userId],
  })).rows[0];
  if (!row) return null;
  const sections: ProviderProfileSection[] = [];
  for (const [type, build] of Object.entries(PROFILE_SECTIONS) as [ProviderType, Builder][]) {
    const accounts = await build(userId, environment);
    if (accounts.length) sections.push({ type, accounts });
  }
  return {
    identity: {
      id: String(row.id), name: text(row.name), email: row.email ? String(row.email) : null,
      emailVerified: row.email_verified_at != null, phoneVerified: row.phone_verified_at != null, hasPhoto: row.profile_photo_key != null,
    },
    sections,
  };
}
