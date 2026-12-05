import { db } from "../db/client.js";
import { hasColumn, tablesExist } from "../lib/schema.js";
import { publicMediaPath } from "./hire-files.js";
import type { Row } from "./service.js";

/**
 * What customers may see about a Hire worker, and nothing else.
 *
 * Verification documents (LC1 letter, National ID and NIN, referee, proof of residence) are for staff only. They
 * are used to decide whether a worker is approved and shown as Verified; customers get `verified: boolean` and the
 * CV. Every customer-facing worker payload is built by `toCustomerWorker`, which copies an explicit allowlist of keys,
 * so a field added to a query or a row later can't leak by accident.
 */

export const CV_TABLES = ["talent_education", "talent_experience", "talent_portfolio", "talent_certifications", "talent_documents"] as const;
export const REQUIRED_DOCUMENTS = ["lc1_letter", "national_id", "referee", "residence"] as const;
export type DocumentKind = (typeof REQUIRED_DOCUMENTS)[number];

/** Field names that belong to verification documents. Used by the serializer test; never sent to customers. */
export const DOCUMENT_FIELD_NAMES = [
  "documents", "document", "nin", "file_key", "fileKey", "back_key", "backKey", "front_key", "frontKey", "referee", "referee_name", "refereeName",
  "referee_phone", "refereePhone", "referee_relationship", "refereeRelationship", "residence_type", "residenceType", "lc1", "lc1_letter",
  "national_id", "nationalId", "issued_on", "issuedOn", "reused_from", "reusedFrom", "reject_reason", "rejectReason", "override_reason",
  "overrideReason", "override_by", "overrideBy", "approved_override", "approvedOverride", "signedUrl", "url_signed", "status_note", "statusNote",
] as const;

let cvCache: { at: number; ok: boolean } | null = null;
export function resetCvSchemaCache() {
  cvCache = null;
}
/** Whether migration 0186 is applied. Until then Hire keeps its previous behaviour. */
export async function cvReady(): Promise<boolean> {
  if (cvCache && (cvCache.ok || Date.now() - cvCache.at < 30_000)) return cvCache.ok;
  let ok = false;
  try {
    ok = (await tablesExist(CV_TABLES)) && (await hasColumn("talent_profiles", "rate_period"));
  } catch {
    ok = false;
  }
  cvCache = { at: Date.now(), ok };
  return ok;
}

export type PublicCv = {
  photoUrl: string | null;
  coverUrl: string | null;
  education: { id: string; school: string; qualification: string; field: string; startYear: number | null; endYear: number | null; ongoing: boolean }[];
  experience: { id: string; title: string; organization: string; location: string; startDate: string | null; endDate: string | null; current: boolean; description: string }[];
  portfolio: { id: string; kind: "photo" | "video" | "link"; mediaUrl: string | null; posterUrl: string | null; beforeUrl: string | null; url: string | null; title: string; caption: string; durationSeconds: number | null }[];
  certifications: { id: string; name: string; issuer: string; year: number | null }[];
};

export const EMPTY_CV: PublicCv = { photoUrl: null, coverUrl: null, education: [], experience: [], portfolio: [], certifications: [] };

const s = (v: unknown) => (v == null ? "" : String(v));
const n = (v: unknown) => (v == null || v === "" ? null : Number(v));

export function educationView(r: Row) {
  return { id: s(r.id), school: s(r.school), qualification: s(r.qualification), field: s(r.field), startYear: n(r.start_year), endYear: n(r.end_year), ongoing: Number(r.ongoing) === 1 };
}
export function experienceView(r: Row) {
  return { id: s(r.id), title: s(r.title), organization: s(r.organization), location: s(r.location), startDate: r.start_date ? s(r.start_date) : null, endDate: r.end_date ? s(r.end_date) : null, current: Number(r.current) === 1, description: s(r.description) };
}
export function portfolioView(r: Row) {
  const kind = (["photo", "video", "link"].includes(s(r.kind)) ? s(r.kind) : "photo") as "photo" | "video" | "link";
  return {
    id: s(r.id), kind, mediaUrl: publicMediaPath(r.media_key ? s(r.media_key) : null), posterUrl: publicMediaPath(r.poster_key ? s(r.poster_key) : null),
    beforeUrl: publicMediaPath(r.before_key ? s(r.before_key) : null), url: kind === "link" && r.url ? s(r.url) : null, title: s(r.title), caption: s(r.caption), durationSeconds: n(r.duration_seconds),
  };
}
export function certificationView(r: Row) {
  return { id: s(r.id), name: s(r.name), issuer: s(r.issuer), year: n(r.year) };
}

/** The public CV for several workers at once (one query per table). */
export async function publicCvs(userIds: string[], opts: { full?: boolean } = {}): Promise<Map<string, PublicCv>> {
  const out = new Map<string, PublicCv>();
  if (!userIds.length || !(await cvReady())) return out;
  const ph = userIds.map(() => "?").join(", ");
  const photos = (await db.execute({ sql: `SELECT user_id, photo_key, cover_key FROM talent_profiles WHERE user_id IN (${ph})`, args: userIds })).rows as Row[];
  for (const p of photos) out.set(s(p.user_id), { ...EMPTY_CV, education: [], experience: [], portfolio: [], certifications: [], photoUrl: publicMediaPath(p.photo_key ? s(p.photo_key) : null), coverUrl: publicMediaPath(p.cover_key ? s(p.cover_key) : null) });
  if (!opts.full) return out;
  const each = async (table: string) => (await db.execute({ sql: `SELECT * FROM ${table} WHERE user_id IN (${ph}) ORDER BY sort_order, created_at`, args: userIds })).rows as Row[];
  const [edu, exp, port, cert] = await Promise.all([each("talent_education"), each("talent_experience"), each("talent_portfolio"), each("talent_certifications")]);
  const get = (id: unknown) => {
    const key = s(id);
    if (!out.has(key)) out.set(key, { ...EMPTY_CV, education: [], experience: [], portfolio: [], certifications: [] });
    return out.get(key)!;
  };
  for (const r of edu) get(r.user_id).education.push(educationView(r));
  for (const r of exp) get(r.user_id).experience.push(experienceView(r));
  for (const r of port) get(r.user_id).portfolio.push(portfolioView(r));
  for (const r of cert) get(r.user_id).certifications.push(certificationView(r));
  return out;
}

/** Kinds of required document each worker still lacks an approved copy of. Empty list means fully verified. */
export async function missingApprovedDocuments(userIds: string[]): Promise<Map<string, DocumentKind[]>> {
  const out = new Map<string, DocumentKind[]>();
  for (const id of userIds) out.set(id, [...REQUIRED_DOCUMENTS]);
  if (!userIds.length || !(await cvReady())) return out;
  const rows = (await db.execute({ sql: `SELECT user_id, kind FROM talent_documents WHERE status = 'approved' AND user_id IN (${userIds.map(() => "?").join(", ")})`, args: userIds })).rows as Row[];
  for (const r of rows) out.set(s(r.user_id), (out.get(s(r.user_id)) ?? []).filter((k) => k !== r.kind));
  return out;
}

/**
 * The customer Verified badge: every required document approved by staff, or the older manual ID check.
 * A Super Admin override lists a worker but does not make them Verified: the badge means the documents were checked.
 */
export async function verifiedFlags(rows: Row[]): Promise<Map<string, boolean>> {
  const out = new Map<string, boolean>();
  const ready = await cvReady();
  const missing = ready ? await missingApprovedDocuments(rows.map((r) => s(r.user_id))) : new Map<string, DocumentKind[]>();
  for (const p of rows) {
    const id = s(p.user_id);
    const docsOk = ready && (missing.get(id)?.length ?? REQUIRED_DOCUMENTS.length) === 0;
    out.set(id, Number(p.id_verified) === 1 || docsOk);
  }
  return out;
}

const CUSTOMER_WORKER_KEYS = [
  "id", "name", "headline", "bio", "skills", "languages", "categories", "area", "remote", "radiusKm", "rateType", "rateUgx", "experienceYears",
  "availability", "verified", "featured", "rating", "ratingCount", "jobsCompleted", "distanceKm", "isRider", "photoUrl", "coverUrl",
] as const;
const CV_KEYS = ["education", "experience", "portfolio", "certifications"] as const;

type AnyRecord = Record<string, unknown>;
const pick = <T extends AnyRecord>(o: AnyRecord, keys: readonly string[]) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]])) as T;

/**
 * The only way a worker reaches a customer. Copies allowed keys from the base worker view and the public CV;
 * each CV item is rebuilt from its own allowlist. `portfolio` (the old list of strings) becomes the media list.
 */
export function toCustomerWorker(base: AnyRecord, cv: PublicCv | undefined, verified: boolean, opts: { withCv?: boolean } = {}) {
  const out: AnyRecord = pick(base, CUSTOMER_WORKER_KEYS);
  // Public profiles never disclose contact numbers, including previously unlocked contacts.
  out.phone = null;
  out.verified = verified;
  out.photoUrl = cv?.photoUrl ?? null;
  out.coverUrl = cv?.coverUrl ?? null;
  if (opts.withCv) {
    const c = cv ?? EMPTY_CV;
    out.education = c.education.map((e) => pick(e, ["id", "school", "qualification", "field", "startYear", "endYear", "ongoing"]));
    out.experience = c.experience.map((e) => pick(e, ["id", "title", "organization", "location", "startDate", "endDate", "current", "description"]));
    out.portfolio = c.portfolio.map((e) => pick(e, ["id", "kind", "mediaUrl", "posterUrl", "beforeUrl", "url", "title", "caption", "durationSeconds"]));
    out.certifications = c.certifications.map((e) => pick(e, ["id", "name", "issuer", "year"]));
  } else {
    out.portfolio = (cv?.portfolio ?? []).filter((p) => p.kind === "photo").slice(0, 3).map((e) => pick(e, ["id", "kind", "mediaUrl", "title"]));
  }
  for (const k of CV_KEYS) if (!opts.withCv && k !== "portfolio") delete out[k];
  return out;
}

/** Exact period for a rate: rate_period when migration 0186 has added it, else the older rate_type. */
export function ratePeriodOf(p: Row): string {
  return p.rate_period ? s(p.rate_period) : s(p.rate_type || "negotiable");
}
