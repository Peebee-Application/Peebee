import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { logActivity } from "../admin/activity.js";
import { requirePermission } from "../admin/permissions.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { consume } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { getR2Bucket } from "../storage/r2.js";
import {
  certificationView, cvReady, educationView, experienceView, portfolioView, publicCvs, REQUIRED_DOCUMENTS, type DocumentKind,
} from "./customer-view.js";
import { detectUpload, publicMediaPath, signDocumentPath, TALENT_DOCS_PREFIX, TALENT_MEDIA_PREFIX } from "./hire-files.js";
import { screenText, blockedMessage } from "./moderation.js";
import { logEvent, tell, type Row } from "./service.js";

/**
 * Peebee Hire CV and verification documents.
 *
 * Worker side (their own profile only): roles, education, experience, portfolio, certificates, profile photo and
 * cover, and the four required documents. Staff side: the review screen data, approve or reject each document.
 * Customers never reach anything here; they get the public CV through customer-view.ts.
 */
export const cvRoutes = new Hono();

const ip = (c: Context) => c.req.header("cf-connecting-ip") ?? null;
const notReady = (c: Context) => c.json({ error: "hire_cv_upgrade_pending", message: "Hire profiles are being set up. Try again shortly." }, 503);
const bad = (c: Context, issues: z.core.$ZodIssue[]) => c.json({ error: "invalid_body", issues, message: issues[0]?.message }, 400);

export const BILL_MAX_AGE_DAYS = 92; // "from the last 3 months"
const MAX_DOC_MB = 10;
const MAX_IMAGE_MB = 10;
const MAX_VIDEO_MB = 60;

async function ownProfile(userId: string): Promise<Row | undefined> {
  return (await db.execute({ sql: "SELECT * FROM talent_profiles WHERE user_id = ?", args: [userId] })).rows[0] as Row | undefined;
}

/** Edits that a staff check depends on send a live profile back to review only when they change documents, not the CV. */
async function touch(userId: string) {
  await db.execute({ sql: "UPDATE talent_profiles SET updated_at = datetime('now') WHERE user_id = ?", args: [userId] });
}

// ---------------------------------------------------------------------------
// The Hire catalogue as a tree (21 categories, 172 roles)
// ---------------------------------------------------------------------------

export async function hireCatalogue() {
  const rows = (await db.execute({ sql: "SELECT id, parent_id, name, icon FROM talent_categories WHERE active = 1 AND (id LIKE 'thc\\_%' ESCAPE '\\' OR id LIKE 'thr\\_%' ESCAPE '\\') ORDER BY sort_order", args: [] })).rows as Row[];
  const cats = rows.filter((r) => !r.parent_id).map((r) => ({ id: String(r.id), name: String(r.name), icon: r.icon ? String(r.icon) : null, roles: [] as { id: string; name: string }[] }));
  const byId = new Map(cats.map((c) => [c.id, c]));
  for (const r of rows) if (r.parent_id) byId.get(String(r.parent_id))?.roles.push({ id: String(r.id), name: String(r.name) });
  return cats;
}

cvRoutes.get("/hire/catalogue", async (c) => {
  c.header("Cache-Control", "private, max-age=300");
  return c.json({ categories: await hireCatalogue() });
});

// ---------------------------------------------------------------------------
// My CV
// ---------------------------------------------------------------------------

async function myCv(userId: string) {
  const p = await ownProfile(userId);
  const cv = (await publicCvs([userId], { full: true })).get(userId);
  const roles = ((await db.execute({ sql: "SELECT pc.category_id AS id, tc.name, tc.parent_id FROM talent_profile_categories pc JOIN talent_categories tc ON tc.id = pc.category_id WHERE pc.user_id = ?", args: [userId] })).rows as Row[])
    .map((r) => ({ id: String(r.id), name: String(r.name), categoryId: r.parent_id ? String(r.parent_id) : null }));
  return {
    profile: p ? { status: String(p.status), submittedAt: p.submitted_at ? String(p.submitted_at) : null, ratePeriod: String(p.rate_period ?? p.rate_type ?? "negotiable"), rateUgx: Number(p.rate_ugx ?? 0), headline: String(p.headline ?? ""), bio: String(p.bio ?? ""), area: p.area ? String(p.area) : null } : null,
    roles,
    photoUrl: cv?.photoUrl ?? null,
    coverUrl: cv?.coverUrl ?? null,
    education: cv?.education ?? [],
    experience: cv?.experience ?? [],
    portfolio: cv?.portfolio ?? [],
    certifications: cv?.certifications ?? [],
    documents: await documentsFor(userId, userId, { forOwner: true }),
  };
}

cvRoutes.get("/profile/cv", async (c) => {
  c.header("Cache-Control", "private, no-store");
  if (!(await cvReady())) return notReady(c);
  return c.json(await myCv(c.get("user").sub));
});

/** Roles: Hire role ids (thr_*), 1 to 10. Creates a draft profile so the steps can be saved one at a time. */
cvRoutes.put("/profile/roles", async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  if (user.role === "admin") return c.json({ error: "forbidden", message: "Staff accounts can't offer work." }, 403);
  const parsed = z.object({ roleIds: z.array(z.string().regex(/^thr_[a-z0-9_-]+$/)).min(1, "Choose at least one kind of work.").max(10) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return bad(c, parsed.error.issues);
  const ids = [...new Set(parsed.data.roleIds)];
  const known = (await db.execute({ sql: `SELECT id FROM talent_categories WHERE active = 1 AND id IN (${ids.map(() => "?").join(", ")})`, args: ids })).rows.length;
  if (known !== ids.length) return c.json({ error: "unknown_role", message: "One of those kinds of work isn't available." }, 400);
  await db.execute({ sql: "INSERT OR IGNORE INTO talent_profiles (user_id, status) VALUES (?, 'pending')", args: [user.sub] });
  await db.execute({ sql: "DELETE FROM talent_profile_categories WHERE user_id = ?", args: [user.sub] });
  for (const id of ids) await db.execute({ sql: "INSERT INTO talent_profile_categories (user_id, category_id) VALUES (?, ?)", args: [user.sub, id] });
  await touch(user.sub);
  return c.json({ ok: true, roles: ids });
});

// Generic CV list editors -----------------------------------------------------

const year = z.number().int().min(1950).max(2100);
const monthDate = z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/, "Use a date like 2024-03.");
const sections = {
  education: {
    table: "talent_education",
    schema: z.object({ school: z.string().trim().min(2).max(120), qualification: z.string().trim().max(120).default(""), field: z.string().trim().max(120).default(""), startYear: year.nullable().optional(), endYear: year.nullable().optional(), ongoing: z.boolean().default(false), sortOrder: z.number().int().min(0).max(999).default(0) }),
    cols: { school: "school", qualification: "qualification", field: "field", startYear: "start_year", endYear: "end_year", ongoing: "ongoing", sortOrder: "sort_order" },
    view: educationView,
    text: (d: Record<string, unknown>) => [d.school, d.qualification, d.field],
  },
  experience: {
    table: "talent_experience",
    schema: z.object({ title: z.string().trim().min(2).max(120), organization: z.string().trim().max(120).default(""), location: z.string().trim().max(120).default(""), startDate: monthDate.nullable().optional(), endDate: monthDate.nullable().optional(), current: z.boolean().default(false), description: z.string().trim().max(1000).default(""), sortOrder: z.number().int().min(0).max(999).default(0) }),
    cols: { title: "title", organization: "organization", location: "location", startDate: "start_date", endDate: "end_date", current: "current", description: "description", sortOrder: "sort_order" },
    view: experienceView,
    text: (d: Record<string, unknown>) => [d.title, d.organization, d.description],
  },
  certifications: {
    table: "talent_certifications",
    schema: z.object({ name: z.string().trim().min(2).max(120), issuer: z.string().trim().max(120).default(""), year: year.nullable().optional(), sortOrder: z.number().int().min(0).max(999).default(0) }),
    cols: { name: "name", issuer: "issuer", year: "year", sortOrder: "sort_order" },
    view: certificationView,
    text: (d: Record<string, unknown>) => [d.name, d.issuer],
  },
  portfolio: {
    table: "talent_portfolio",
    schema: z.object({
      kind: z.enum(["photo", "video", "link"]),
      mediaKey: z.string().startsWith(TALENT_MEDIA_PREFIX).max(200).nullable().optional(),
      posterKey: z.string().startsWith(TALENT_MEDIA_PREFIX).max(200).nullable().optional(),
      beforeKey: z.string().startsWith(TALENT_MEDIA_PREFIX).max(200).nullable().optional(),
      url: z.string().trim().url().max(500).refine((v) => v.startsWith("https://"), "Use an https address.").nullable().optional(),
      title: z.string().trim().max(80).default(""),
      caption: z.string().trim().max(300).default(""),
      durationSeconds: z.number().int().min(0).max(3600).nullable().optional(),
      sortOrder: z.number().int().min(0).max(999).default(0),
    }),
    cols: { kind: "kind", mediaKey: "media_key", posterKey: "poster_key", beforeKey: "before_key", url: "url", title: "title", caption: "caption", durationSeconds: "duration_seconds", sortOrder: "sort_order" },
    view: portfolioView,
    text: (d: Record<string, unknown>) => [d.title, d.caption, d.url],
  },
} as const;

const MAX_ITEMS = { education: 10, experience: 20, certifications: 20, portfolio: 40 } as const;

/** A media key must be one this worker uploaded. */
const ownsKey = (userId: string, key: unknown) => key == null || (typeof key === "string" && key.startsWith(`${TALENT_MEDIA_PREFIX}${userId}/`) && !key.includes(".."));

for (const [name, sec] of Object.entries(sections) as [keyof typeof sections, (typeof sections)[keyof typeof sections]][]) {
  const toArgs = (d: Record<string, unknown>) =>
    Object.entries(sec.cols).filter(([k]) => k in d).map(([k, col]) => [col, typeof d[k] === "boolean" ? (d[k] ? 1 : 0) : d[k] ?? null] as const);

  const validate = async (c: Context, userId: string, d: Record<string, unknown>) => {
    if (name === "portfolio") {
      if (!ownsKey(userId, d.mediaKey) || !ownsKey(userId, d.posterKey) || !ownsKey(userId, d.beforeKey)) return c.json({ error: "invalid_media", message: "Upload the file first." }, 400);
      if ((d.kind === "photo" || d.kind === "video") && !d.mediaKey) return c.json({ error: "invalid_media", message: "Add the photo or video." }, 400);
      if (d.kind === "link" && !d.url) return c.json({ error: "invalid_media", message: "Add the link." }, 400);
    }
    const screen = await screenText(...(sec.text(d).map((v) => (v == null ? "" : String(v)))));
    if (screen.state === "blocked") return c.json({ error: "prohibited_work", message: blockedMessage(screen) }, 422);
    return null;
  };

  cvRoutes.post(`/profile/${name}`, async (c) => {
    if (!(await cvReady())) return notReady(c);
    const user = c.get("user");
    if (!(await ownProfile(user.sub))) return c.json({ error: "no_profile", message: "Choose your kind of work first." }, 404);
    const parsed = sec.schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, parsed.error.issues);
    const d = parsed.data as Record<string, unknown>;
    const err = await validate(c, user.sub, d);
    if (err) return err;
    const count = Number(((await db.execute({ sql: `SELECT COUNT(*) AS n FROM ${sec.table} WHERE user_id = ?`, args: [user.sub] })).rows[0] as Row).n);
    if (count >= MAX_ITEMS[name]) return c.json({ error: "too_many", message: `Up to ${MAX_ITEMS[name]}.` }, 400);
    const id = newId(`t${name.slice(0, 3)}`);
    const pairs = toArgs(d);
    await db.execute({ sql: `INSERT INTO ${sec.table} (id, user_id, ${pairs.map(([col]) => col).join(", ")}) VALUES (?, ?, ${pairs.map(() => "?").join(", ")})`, args: [id, user.sub, ...pairs.map(([, v]) => v)] as never });
    await touch(user.sub);
    const row = (await db.execute({ sql: `SELECT * FROM ${sec.table} WHERE id = ?`, args: [id] })).rows[0] as Row;
    return c.json({ item: sec.view(row) }, 201);
  });

  cvRoutes.patch(`/profile/${name}/:id`, async (c) => {
    if (!(await cvReady())) return notReady(c);
    const user = c.get("user");
    const parsed = (sec.schema as z.ZodObject).partial().safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return bad(c, parsed.error.issues);
    const current = (await db.execute({ sql: `SELECT * FROM ${sec.table} WHERE id = ? AND user_id = ?`, args: [c.req.param("id"), user.sub] })).rows[0] as Row | undefined;
    if (!current) return c.json({ error: "not_found" }, 404);
    const d = parsed.data as Record<string, unknown>;
    const err = await validate(c, user.sub, { kind: current.kind, mediaKey: current.media_key, url: current.url, ...d });
    if (err) return err;
    const pairs = toArgs(d);
    if (pairs.length) await db.execute({ sql: `UPDATE ${sec.table} SET ${pairs.map(([col]) => `${col} = ?`).join(", ")}, updated_at = datetime('now') WHERE id = ? AND user_id = ?`, args: [...pairs.map(([, v]) => v), c.req.param("id"), user.sub] as never });
    await touch(user.sub);
    const row = (await db.execute({ sql: `SELECT * FROM ${sec.table} WHERE id = ?`, args: [c.req.param("id")] })).rows[0] as Row;
    return c.json({ item: sec.view(row) });
  });

  cvRoutes.delete(`/profile/${name}/:id`, async (c) => {
    if (!(await cvReady())) return notReady(c);
    const user = c.get("user");
    const res = await db.execute({ sql: `DELETE FROM ${sec.table} WHERE id = ? AND user_id = ?`, args: [c.req.param("id"), user.sub] });
    if (!res.rowsAffected) return c.json({ error: "not_found" }, 404);
    await touch(user.sub);
    return c.json({ ok: true });
  });
}

// Public showcase uploads (photo, cover, portfolio) ------------------------------

cvRoutes.post("/profile/media", bodyLimit({ maxSize: (MAX_VIDEO_MB + 1) * 1024 * 1024, onError: (c) => c.json({ error: "file_too_large", message: "That file is too large." }, 413) }), async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  if (!(await consume(`hire-media:${user.sub}`, 120, 3600)).allowed) return c.json({ error: "rate_limited", message: "Too many uploads. Try again shortly." }, 429);
  const form = await c.req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || !file.size) return c.json({ error: "missing_file", message: "Choose a photo or video." }, 400);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectUpload(bytes);
  if (!detected || detected.kind === "pdf") return c.json({ error: "unsupported_file_type", message: "Use a JPG, PNG or WebP photo, or an MP4 or WebM video." }, 400);
  const maxMb = detected.kind === "video" ? MAX_VIDEO_MB : MAX_IMAGE_MB;
  if (bytes.byteLength > maxMb * 1024 * 1024) return c.json({ error: "file_too_large", message: `Up to ${maxMb} MB.` }, 413);
  const key = `${TALENT_MEDIA_PREFIX}${user.sub}/${newId(detected.kind === "video" ? "vid" : "img")}.${detected.ext}`;
  await getR2Bucket().put(key, bytes, { httpMetadata: { contentType: detected.type } });
  return c.json({ key, kind: detected.kind, url: publicMediaPath(key) }, 201);
});

cvRoutes.put("/profile/photo", async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  const parsed = z.object({ photoKey: z.string().max(200).nullable().optional(), coverKey: z.string().max(200).nullable().optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return bad(c, parsed.error.issues);
  if (!ownsKey(user.sub, parsed.data.photoKey) || !ownsKey(user.sub, parsed.data.coverKey)) return c.json({ error: "invalid_media", message: "Upload the photo first." }, 400);
  const sets: string[] = [];
  const args: unknown[] = [];
  if (parsed.data.photoKey !== undefined) { sets.push("photo_key = ?"); args.push(parsed.data.photoKey); }
  if (parsed.data.coverKey !== undefined) { sets.push("cover_key = ?"); args.push(parsed.data.coverKey); }
  if (!sets.length) return c.json({ ok: true });
  const res = await db.execute({ sql: `UPDATE talent_profiles SET ${sets.join(", ")}, updated_at = datetime('now') WHERE user_id = ?`, args: [...args, user.sub] as never });
  if (!res.rowsAffected) return c.json({ error: "no_profile", message: "Choose your kind of work first." }, 404);
  return c.json({ ok: true, photoUrl: publicMediaPath(parsed.data.photoKey ?? null), coverUrl: publicMediaPath(parsed.data.coverKey ?? null) });
});

// ---------------------------------------------------------------------------
// Verification documents (private)
// ---------------------------------------------------------------------------

/** Documents as the worker (forOwner) or staff see them. Files are short-lived signed addresses for that viewer. */
export async function documentsFor(userId: string, viewerId: string, opts: { forOwner: boolean }) {
  const rows = (await db.execute({ sql: "SELECT * FROM talent_documents WHERE user_id = ?", args: [userId] })).rows as Row[];
  const byKind = new Map(rows.map((r) => [String(r.kind), r]));
  const sign = async (key: unknown) => (typeof key === "string" && key ? await signDocumentPath(key, viewerId) : null);
  return Promise.all(
    REQUIRED_DOCUMENTS.map(async (kind) => {
      const r = byKind.get(kind);
      if (!r) return { kind, status: "missing" as const };
      return {
        kind,
        id: String(r.id),
        status: String(r.status) as "pending" | "approved" | "rejected",
        residenceType: r.residence_type ? String(r.residence_type) : null,
        nin: r.nin ? String(r.nin) : null,
        refereeName: r.referee_name ? String(r.referee_name) : null,
        refereePhone: r.referee_phone ? String(r.referee_phone) : null,
        refereeRelationship: r.referee_relationship ? String(r.referee_relationship) : null,
        issuedOn: r.issued_on ? String(r.issued_on) : null,
        reusedFrom: r.reused_from ? String(r.reused_from) : null,
        fileUrl: await sign(r.file_key),
        backUrl: await sign(r.back_key),
        rejectReason: r.reject_reason ? String(r.reject_reason) : null,
        submittedAt: String(r.submitted_at),
        reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
        ...(opts.forOwner ? {} : { reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null }),
      };
    }),
  );
}

cvRoutes.get("/profile/documents", async (c) => {
  c.header("Cache-Control", "private, no-store");
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  return c.json({ documents: await documentsFor(user.sub, user.sub, { forOwner: true }), reusable: await reusableDocuments(user.sub), billMaxAgeDays: BILL_MAX_AGE_DAYS });
});

const ugPhone = z.string().trim().transform((v) => v.replace(/[\s-]/g, "")).refine((v) => /^(\+?256|0)7\d{8}$/.test(v), "Use a Ugandan phone number, like 0772 123456.");
const nin = z.string().trim().toUpperCase().refine((v) => /^C[MF][A-Z0-9]{12}$/.test(v), "The NIN has 14 letters and numbers and starts with CM or CF.");

/** True when an ISO date (YYYY-MM-DD) is not in the future and not older than the bill limit. */
export function billIsRecent(isoDate: string, now = new Date()): boolean {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const ageDays = (now.getTime() - d.getTime()) / 86_400_000;
  return ageDays >= -1 && ageDays <= BILL_MAX_AGE_DAYS;
}

async function takeDocFile(form: FormData | null, field: string): Promise<{ bytes: Uint8Array; type: string; ext: string } | { error: string } | null> {
  const file = form?.get(field);
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > MAX_DOC_MB * 1024 * 1024) return { error: `Files can be up to ${MAX_DOC_MB} MB.` };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectUpload(bytes);
  if (!detected || detected.kind === "video") return { error: "Use a photo (JPG, PNG, WebP) or a PDF." };
  return { bytes, type: detected.type, ext: detected.ext };
}

/**
 * Upload or replace one document. multipart/form-data with:
 *  lc1_letter: file
 *  national_id: nin, file (front), back
 *  referee: refereeName, refereePhone, refereeRelationship (no file)
 *  residence: residenceType (utility_bill | rental | host_letter), file, issuedOn (YYYY-MM-DD, bills and rent within 3 months)
 * A new upload always goes back to "pending" for staff to check.
 */
cvRoutes.post("/profile/documents/:kind", bodyLimit({ maxSize: (MAX_DOC_MB * 2 + 1) * 1024 * 1024, onError: (c) => c.json({ error: "file_too_large", message: "That file is too large." }, 413) }), async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  const kind = c.req.param("kind") as DocumentKind;
  if (!REQUIRED_DOCUMENTS.includes(kind)) return c.json({ error: "unknown_document" }, 404);
  if (!(await ownProfile(user.sub))) return c.json({ error: "no_profile", message: "Choose your kind of work first." }, 404);
  if (!(await consume(`hire-doc:${user.sub}`, 40, 3600)).allowed) return c.json({ error: "rate_limited", message: "Too many uploads. Try again shortly." }, 429);
  const form = await c.req.formData().catch(() => null);
  const field = (k: string) => {
    const v = form?.get(k);
    return typeof v === "string" ? v : undefined;
  };
  const existing = (await db.execute({ sql: "SELECT * FROM talent_documents WHERE user_id = ? AND kind = ?", args: [user.sub, kind] })).rows[0] as Row | undefined;
  const values: Record<string, unknown> = { residence_type: null, nin: null, referee_name: null, referee_phone: null, referee_relationship: null, issued_on: null, reused_from: null };
  const uploads: { col: "file_key" | "back_key"; bytes: Uint8Array; type: string; ext: string }[] = [];

  const need = async (name: "file" | "back", col: "file_key" | "back_key", label: string) => {
    const f = await takeDocFile(form, name);
    if (f && "error" in f) return f.error;
    if (f) uploads.push({ col, ...f });
    else if (!existing?.[col]) return `Add ${label}.`;
    else values[col] = existing[col];
    return null;
  };

  if (kind === "referee") {
    const parsed = z.object({ refereeName: z.string().trim().min(3, "Add the referee's name.").max(80), refereePhone: ugPhone, refereeRelationship: z.string().trim().min(2, "How do you know them?").max(60) })
      .safeParse({ refereeName: field("refereeName"), refereePhone: field("refereePhone"), refereeRelationship: field("refereeRelationship") });
    if (!parsed.success) return bad(c, parsed.error.issues);
    Object.assign(values, { referee_name: parsed.data.refereeName, referee_phone: parsed.data.refereePhone, referee_relationship: parsed.data.refereeRelationship, file_key: null, back_key: null });
  } else if (kind === "national_id") {
    const parsed = nin.safeParse(field("nin") ?? "");
    if (!parsed.success) return bad(c, parsed.error.issues);
    values.nin = parsed.data;
    const e1 = await need("file", "file_key", "the front of your ID");
    if (e1) return c.json({ error: "missing_file", message: e1 }, 400);
    const e2 = await need("back", "back_key", "the back of your ID");
    if (e2) return c.json({ error: "missing_file", message: e2 }, 400);
  } else {
    if (kind === "residence") {
      const parsed = z.object({ residenceType: z.enum(["utility_bill", "rental", "host_letter"], "Choose the kind of proof."), issuedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() })
        .safeParse({ residenceType: field("residenceType"), issuedOn: field("issuedOn") || undefined });
      if (!parsed.success) return bad(c, parsed.error.issues);
      values.residence_type = parsed.data.residenceType;
      if (parsed.data.residenceType !== "host_letter") {
        if (!parsed.data.issuedOn) return c.json({ error: "missing_date", message: "Add the date on the bill or receipt." }, 400);
        if (!billIsRecent(parsed.data.issuedOn)) return c.json({ error: "too_old", message: "Bills and rent receipts must be from the last 3 months." }, 400);
        values.issued_on = parsed.data.issuedOn;
      }
    }
    const e = await need("file", "file_key", kind === "lc1_letter" ? "your LC1 letter" : "the document");
    if (e) return c.json({ error: "missing_file", message: e }, 400);
    values.back_key = null;
  }

  const bucket = uploads.length ? getR2Bucket() : null;
  for (const u of uploads) {
    const key = `${TALENT_DOCS_PREFIX}${user.sub}/${kind}-${u.col === "back_key" ? "back" : "front"}-${newId("doc")}.${u.ext}`;
    await bucket!.put(key, u.bytes, { httpMetadata: { contentType: u.type } });
    values[u.col] = key;
  }
  const replaced = existing ? [existing.file_key, existing.back_key].filter((k) => typeof k === "string" && k && !Object.values(values).includes(k) && String(k).startsWith(TALENT_DOCS_PREFIX)) : [];

  const id = existing ? String(existing.id) : newId("tdoc");
  await db.execute({
    sql: `INSERT INTO talent_documents (id, user_id, kind, status, residence_type, file_key, back_key, nin, referee_name, referee_phone, referee_relationship, issued_on, reused_from, submitted_at)
          VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
          ON CONFLICT(user_id, kind) DO UPDATE SET status = 'pending', residence_type = excluded.residence_type, file_key = excluded.file_key, back_key = excluded.back_key,
            nin = excluded.nin, referee_name = excluded.referee_name, referee_phone = excluded.referee_phone, referee_relationship = excluded.referee_relationship,
            issued_on = excluded.issued_on, reused_from = excluded.reused_from, reviewed_by = NULL, reviewed_at = NULL, reject_reason = NULL,
            submitted_at = datetime('now'), updated_at = datetime('now')`,
    args: [id, user.sub, kind, values.residence_type, values.file_key ?? null, values.back_key ?? null, values.nin, values.referee_name, values.referee_phone, values.referee_relationship, values.issued_on, values.reused_from] as never,
  });
  for (const k of replaced) if (bucket) await bucket.delete(String(k)).catch(() => undefined);
  // A changed document means the Verified badge must be earned again.
  await db.execute({ sql: "UPDATE talent_profiles SET id_verified = 0, updated_at = datetime('now') WHERE user_id = ?", args: [user.sub] });
  await logEvent({ actorId: user.sub, kind: "worker", action: "document_submitted", detail: { kind } });
  const docs = await documentsFor(user.sub, user.sub, { forOwner: true });
  return c.json({ ok: true, document: docs.find((d) => d.kind === kind) });
});

// Reusing documents already given to Peebee for riding, Peebee Car or self-drive -----------------------

type Reusable = { source: "rider" | "car_partner" | "selfdrive"; kind: "national_id" | "residence"; key: string; backKey?: string | null; nin?: string | null; residenceType?: string | null };

async function reusableSources(userId: string): Promise<Reusable[]> {
  const out: Reusable[] = [];
  const rider = (await db.execute({ sql: "SELECT national_id_key FROM riders WHERE user_id = ? AND national_id_key IS NOT NULL", args: [userId] }).catch(() => ({ rows: [] }))).rows[0] as Row | undefined;
  if (rider?.national_id_key) out.push({ source: "rider", kind: "national_id", key: String(rider.national_id_key) });
  if (await hasTable("car_partner_documents")) {
    const car = (await db.execute({ sql: "SELECT object_key FROM car_partner_documents WHERE user_id = ? AND kind = 'national_id' ORDER BY created_at DESC LIMIT 1", args: [userId] })).rows[0] as Row | undefined;
    if (car?.object_key) out.push({ source: "car_partner", kind: "national_id", key: String(car.object_key) });
  }
  if (await hasTable("selfdrive_renter_kyc")) {
    const k = (await db.execute({ sql: "SELECT nin, national_id_key, residence_method, residence_bill_key, rent_receipt_key, landlord_letter_key FROM selfdrive_renter_kyc WHERE user_id = ?", args: [userId] })).rows[0] as Row | undefined;
    if (k?.national_id_key) out.push({ source: "selfdrive", kind: "national_id", key: String(k.national_id_key), nin: k.nin ? String(k.nin) : null });
    const res = k ? (k.residence_bill_key ? { key: k.residence_bill_key, type: "utility_bill" } : k.rent_receipt_key ? { key: k.rent_receipt_key, type: "rental" } : k.landlord_letter_key ? { key: k.landlord_letter_key, type: "host_letter" } : null) : null;
    if (res) out.push({ source: "selfdrive", kind: "residence", key: String(res.key), residenceType: res.type });
  }
  return out;
}

/** What the worker could reuse, without file keys. */
async function reusableDocuments(userId: string) {
  return (await reusableSources(userId)).map((r) => ({ source: r.source, kind: r.kind, residenceType: r.residenceType ?? null, hasNin: Boolean(r.nin) }));
}

/**
 * Reuse a document given before for riding, Peebee Car or self-drive. The file is copied into the private Hire
 * prefix and still goes to staff as "pending": reusing never skips the check.
 */
cvRoutes.post("/profile/documents/:kind/reuse", async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  const kind = c.req.param("kind");
  const parsed = z.object({ source: z.enum(["rider", "car_partner", "selfdrive"]), nin: nin.optional(), issuedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return bad(c, parsed.error.issues);
  if (!(await ownProfile(user.sub))) return c.json({ error: "no_profile", message: "Choose your kind of work first." }, 404);
  const found = (await reusableSources(user.sub)).find((r) => r.kind === kind && r.source === parsed.data.source);
  if (!found) return c.json({ error: "not_found", message: "We couldn't find that document." }, 404);
  const ninValue = parsed.data.nin ?? found.nin ?? null;
  if (kind === "national_id" && !ninValue) return c.json({ error: "invalid_body", message: "Add your NIN." }, 400);
  if (kind === "residence" && found.residenceType !== "host_letter") {
    if (!parsed.data.issuedOn || !billIsRecent(parsed.data.issuedOn)) return c.json({ error: "too_old", message: "Bills and rent receipts must be from the last 3 months." }, 400);
  }
  const bucket = getR2Bucket();
  const obj = await bucket.get(found.key);
  if (!obj) return c.json({ error: "not_found", message: "We couldn't find that document." }, 404);
  const bytes = new Uint8Array(await new Response(obj.body).arrayBuffer());
  const detected = detectUpload(bytes);
  if (!detected || detected.kind === "video") return c.json({ error: "unsupported_file_type", message: "That file can't be reused. Upload it again." }, 400);
  const key = `${TALENT_DOCS_PREFIX}${user.sub}/${kind}-front-${newId("doc")}.${detected.ext}`;
  await bucket.put(key, bytes, { httpMetadata: { contentType: detected.type } });
  await db.execute({
    sql: `INSERT INTO talent_documents (id, user_id, kind, status, residence_type, file_key, back_key, nin, issued_on, reused_from, submitted_at)
          VALUES (?, ?, ?, 'pending', ?, ?, NULL, ?, ?, ?, datetime('now'))
          ON CONFLICT(user_id, kind) DO UPDATE SET status = 'pending', residence_type = excluded.residence_type, file_key = excluded.file_key, back_key = NULL, nin = excluded.nin,
            issued_on = excluded.issued_on, reused_from = excluded.reused_from, reviewed_by = NULL, reviewed_at = NULL, reject_reason = NULL, submitted_at = datetime('now'), updated_at = datetime('now')`,
    args: [newId("tdoc"), user.sub, kind, found.residenceType ?? null, key, kind === "national_id" ? ninValue : null, parsed.data.issuedOn ?? null, found.source],
  });
  await db.execute({ sql: "UPDATE talent_profiles SET id_verified = 0, updated_at = datetime('now') WHERE user_id = ?", args: [user.sub] });
  const docs = await documentsFor(user.sub, user.sub, { forOwner: true });
  return c.json({ ok: true, document: docs.find((d) => d.kind === kind) });
});

// Submit for review ---------------------------------------------------------------------------

export async function submissionGaps(userId: string): Promise<string[]> {
  const gaps: string[] = [];
  const roles = Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM talent_profile_categories pc WHERE pc.user_id = ? AND pc.category_id LIKE 'thr\\_%' ESCAPE '\\'", args: [userId] })).rows[0] as Row).n);
  if (!roles) gaps.push("roles");
  const cvItems = Number(((await db.execute({ sql: "SELECT (SELECT COUNT(*) FROM talent_education WHERE user_id = ?) + (SELECT COUNT(*) FROM talent_experience WHERE user_id = ?) AS n", args: [userId, userId] })).rows[0] as Row).n);
  if (!cvItems) gaps.push("education_or_experience");
  const docs = (await db.execute({ sql: "SELECT kind, status FROM talent_documents WHERE user_id = ?", args: [userId] })).rows as Row[];
  for (const kind of REQUIRED_DOCUMENTS) {
    const d = docs.find((x) => x.kind === kind);
    if (!d || d.status === "rejected") gaps.push(kind);
  }
  return gaps;
}

cvRoutes.post("/profile/submit", async (c) => {
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  const p = await ownProfile(user.sub);
  if (!p) return c.json({ error: "no_profile", message: "Choose your kind of work first." }, 404);
  const gaps = await submissionGaps(user.sub);
  if (gaps.length) return c.json({ error: "incomplete", gaps, message: "Finish the steps marked first." }, 409);
  await db.execute({ sql: "UPDATE talent_profiles SET submitted_at = datetime('now'), status = CASE WHEN status IN ('rejected') THEN 'pending' ELSE status END, updated_at = datetime('now') WHERE user_id = ?", args: [user.sub] });
  await logEvent({ actorId: user.sub, kind: "worker", action: "profile_submitted" });
  return c.json({ ok: true, status: String(p.status === "rejected" ? "pending" : p.status) });
});

// ---------------------------------------------------------------------------
// Staff: review one worker
// ---------------------------------------------------------------------------

cvRoutes.get("/admin/workers/:id/review", requirePermission("talent.view"), async (c) => {
  c.header("Cache-Control", "private, no-store");
  if (!(await cvReady())) return notReady(c);
  const user = c.get("user");
  const id = c.req.param("id") as string;
  const p = (await db.execute({ sql: "SELECT p.*, u.name, u.phone FROM talent_profiles p JOIN users u ON u.id = p.user_id WHERE p.user_id = ?", args: [id] })).rows[0] as Row | undefined;
  if (!p) return c.json({ error: "not_found" }, 404);
  const cv = await myCv(id);
  const documents = await documentsFor(id, user.sub, { forOwner: false });
  const missing = documents.filter((d) => d.status !== "approved").map((d) => d.kind);
  return c.json({
    worker: {
      userId: id, name: String(p.name), phone: String(p.phone), status: String(p.status), submittedAt: p.submitted_at ? String(p.submitted_at) : null, headline: String(p.headline ?? ""),
      area: p.area ? String(p.area) : null, override: Number(p.approved_override) === 1 ? { by: String(p.override_by ?? ""), reason: String(p.override_reason ?? ""), at: String(p.override_at ?? "") } : null,
    },
    roles: cv.roles, photoUrl: cv.photoUrl, education: cv.education, experience: cv.experience, portfolio: cv.portfolio, certifications: cv.certifications,
    documents,
    readyToApprove: missing.length === 0,
    missing,
    // The UI shows the override only for Super Admin; the approve endpoint is the real lock.
    canOverride: user.adminRole === "super_admin",
  });
});

for (const action of ["approve", "reject"] as const) {
  cvRoutes.post(`/admin/workers/:id/documents/:docId/${action}`, requirePermission("talent.manage"), async (c) => {
    if (!(await cvReady())) return notReady(c);
    const user = c.get("user");
    const id = c.req.param("id") as string;
    const docId = c.req.param("docId") as string;
    const body = z.object({ reason: z.string().trim().max(300).optional() }).safeParse(await c.req.json().catch(() => ({})));
    const reason = body.success ? body.data.reason ?? "" : "";
    if (action === "reject" && reason.length < 3) return c.json({ error: "reason_required", message: "Say what is wrong so the worker can fix it." }, 400);
    const doc = (await db.execute({ sql: "SELECT kind, status FROM talent_documents WHERE id = ? AND user_id = ?", args: [docId, id] })).rows[0] as Row | undefined;
    if (!doc) return c.json({ error: "not_found" }, 404);
    await db.execute({
      sql: "UPDATE talent_documents SET status = ?, reject_reason = ?, reviewed_by = ?, reviewed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?",
      args: [action === "approve" ? "approved" : "rejected", action === "reject" ? reason : null, user.sub, docId],
    });
    const left = (await db.execute({ sql: `SELECT COUNT(*) AS n FROM talent_documents WHERE user_id = ? AND status = 'approved' AND kind IN (${REQUIRED_DOCUMENTS.map(() => "?").join(", ")})`, args: [id, ...REQUIRED_DOCUMENTS] })).rows[0] as Row;
    const allApproved = Number(left.n) === REQUIRED_DOCUMENTS.length;
    await db.execute({ sql: "UPDATE talent_profiles SET id_verified = ?, updated_at = datetime('now') WHERE user_id = ?", args: [allApproved ? 1 : 0, id] });
    await logActivity({
      actor: user, action: `talent.document.${action}`, summary: `${action === "approve" ? "Approved" : "Rejected"} ${String(doc.kind).replace("_", " ")} for a Hire worker`,
      entityType: "talent_document", entityId: docId, before: { status: doc.status }, after: { status: action === "approve" ? "approved" : "rejected", ...(action === "reject" ? { reason } : {}) }, ip: ip(c),
    });
    if (action === "reject") tell(id, "A Hire document needs another look", reason, "/hire");
    return c.json({ ok: true, allApproved });
  });
}
