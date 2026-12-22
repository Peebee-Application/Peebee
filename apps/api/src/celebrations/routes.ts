import { Hono, type Context, type Handler } from "hono";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError, fail } from "../channels/common.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { normalizePhone } from "../lib/validation.js";
import { makeChallenge, newCode, proofIsValid } from "../lib/phone-proof.js";
import { sendSms, smsIsReal } from "../lib/sms-gateway.js";
import { publicRateLimit } from "../lib/guards.js";

export const celebrationRoutes = new Hono();
type EventRow = { id: string; owner_id: string; template: "birthday" | "wedding"; title: string; starts_at: string; venue: string; status: string };
type GuestRow = { id: string; event_id: string; name: string; phone: string; invite_hash: string; invite_version: number; status: string; checked_in_at: string | null };
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const create = z.object({ template: z.enum(["birthday", "wedding"]), title: z.string().trim().min(2).max(120), startsAt: z.string().datetime(), venue: z.string().trim().min(2).max(240) }).strict();
const invite = z.object({ name: z.string().trim().min(1).max(80), phone: z.string().min(6).max(30) }).strict();
const guestAuth = z.object({ invite: z.string().min(20).max(200), phone: z.string().min(6).max(30), proof: z.string().min(10).max(1500) }).strict();
const passSecret = () => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required for guest passes");
  return new TextEncoder().encode(process.env.JWT_SECRET);
};
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
const unavailable = () => new ChannelsError("celebration_unavailable", "This celebration is unavailable.", 404);
async function ready() {
  const config = await getChannelsConfig();
  if (!config.celebrations.enabled || !(await hasTable("clarion_celebrations")) || !(await hasTable("clarion_celebration_guests"))) throw unavailable();
  return config;
}
async function event(eventId: string): Promise<EventRow> {
  if (!id.safeParse(eventId).success) throw unavailable();
  const row = (await db.execute({ sql: "SELECT * FROM clarion_celebrations WHERE id=?", args: [eventId] })).rows[0] as unknown as EventRow | undefined;
  if (!row) throw unavailable();
  return row;
}
async function staff(eventId: string, userId: string): Promise<boolean> {
  return !!(await db.execute({ sql: "SELECT 1 FROM clarion_celebration_staff WHERE event_id=? AND user_id=?", args: [eventId, userId] })).rows.length;
}
async function guestForToken(eventId: string, token: string): Promise<GuestRow> {
  const row = (await db.execute({ sql: "SELECT * FROM clarion_celebration_guests WHERE event_id=? AND invite_hash=?", args: [eventId, await hash(token)] })).rows[0] as unknown as GuestRow | undefined;
  if (!row || row.status === "revoked") throw unavailable();
  return row;
}
async function verifiedGuest(eventId: string, input: z.infer<typeof guestAuth>) {
  const guest = await guestForToken(eventId, input.invite);
  const phone = normalizePhone(input.phone);
  if (!phone || phone !== guest.phone || !(await proofIsValid(input.proof, phone, "celebration_guest"))) throw unavailable();
  const e = await event(eventId);
  if (e.status !== "published") throw unavailable();
  return { guest, e };
}
async function audit(eventId: string, guestId: string | null, actorId: string | null, action: string) {
  await db.execute({ sql: "INSERT INTO clarion_celebration_audit(id,event_id,guest_id,actor_id,action) VALUES(?,?,?,?,?)", args: [newId("caudit"), eventId, guestId, actorId, action] });
}
function guarded(handler: (c: Context<any>) => Promise<Response>): Handler<any> {
  return async c => {
    c.header("Cache-Control", "private, no-store");
    try { await ready(); return await handler(c); } catch (err) { return fail(c, err); }
  };
}

celebrationRoutes.get("/clarion/celebrations", requireAuth, guarded(async c => {
  const rows = await db.execute({ sql: "SELECT id,template,title,starts_at,status FROM clarion_celebrations WHERE owner_id=? ORDER BY created_at DESC LIMIT 100", args: [c.get("user").sub] });
  return c.json({ events: rows.rows });
}));
celebrationRoutes.post("/clarion/celebrations", requireAuth, guarded(async c => {
  const parsed = create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_event" }, 400);
  const eventId = newId("celebration");
  const b = parsed.data;
  await db.execute({ sql: "INSERT INTO clarion_celebrations(id,owner_id,template,title,starts_at,venue) VALUES(?,?,?,?,?,?)", args: [eventId, c.get("user").sub, b.template, b.title, b.startsAt, b.venue] });
  await audit(eventId, null, c.get("user").sub, "created");
  return c.json({ id: eventId, status: "draft" }, 201);
}));
celebrationRoutes.get("/clarion/celebrations/:eventId", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  const userId = c.get("user").sub;
  if (e.owner_id !== userId && !(await staff(e.id, userId))) throw unavailable();
  const guests = (await db.execute({ sql: "SELECT id,name,status,invite_version,checked_in_at FROM clarion_celebration_guests WHERE event_id=? ORDER BY created_at", args: [e.id] })).rows;
  const wishes = e.owner_id === userId ? (await db.execute({ sql: "SELECT g.name,w.text,w.updated_at FROM clarion_celebration_wishes w JOIN clarion_celebration_guests g ON g.id=w.guest_id WHERE w.event_id=? ORDER BY w.updated_at DESC LIMIT 100", args: [e.id] })).rows : [];
  return c.json({ event: e, guests, wishes, preview: { template: e.template, title: e.title, guestState: "unverified", venue: null, attendees: null } });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/publish", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub || e.status === "cancelled") throw unavailable();
  await db.execute({ sql: "UPDATE clarion_celebrations SET status='published' WHERE id=? AND status='draft'", args: [e.id] });
  await audit(e.id, null, c.get("user").sub, "published");
  return c.json({ status: "published" });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/invites", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub || e.status === "cancelled") throw unavailable();
  const parsed = invite.safeParse(await c.req.json().catch(() => null));
  const phone = parsed.success ? normalizePhone(parsed.data.phone) : null;
  if (!parsed.success || !phone) return c.json({ error: "invalid_guest" }, 400);
  const token = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");
  const guestId = newId("cguest");
  try {
    await db.execute({ sql: "INSERT INTO clarion_celebration_guests(id,event_id,name,phone,invite_hash) VALUES(?,?,?,?,?)", args: [guestId, e.id, parsed.data.name, phone, await hash(token)] });
  } catch (error) {
    const existing = await db.execute({ sql: "SELECT 1 FROM clarion_celebration_guests WHERE event_id=? AND phone=?", args: [e.id, phone] });
    if (existing.rows.length) return c.json({ error: "already_invited" }, 409);
    throw error;
  }
  await audit(e.id, guestId, c.get("user").sub, "invite_created");
  // The caller can copy this link. Creating it does not claim a message was sent.
  return c.json({ guestId, link: `/guest/celebration?event=${encodeURIComponent(e.id)}&invite=${token}`, delivery: "link_ready" }, 201);
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/staff", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub) throw unavailable();
  const parsed = z.object({ userId: id, allow: z.boolean() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_staff" }, 400);
  if (parsed.data.allow) await db.execute({ sql: "INSERT OR IGNORE INTO clarion_celebration_staff(event_id,user_id) VALUES(?,?)", args: [e.id, parsed.data.userId] });
  else await db.execute({ sql: "DELETE FROM clarion_celebration_staff WHERE event_id=? AND user_id=?", args: [e.id, parsed.data.userId] });
  await audit(e.id, null, c.get("user").sub, parsed.data.allow ? "staff_added" : "staff_removed");
  return c.json({ ok: true });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/guests/:guestId/revoke", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub) throw unavailable();
  const guestId = c.req.param("guestId")!;
  if (!id.safeParse(guestId).success) throw unavailable();
  const updated = await db.execute({ sql: "UPDATE clarion_celebration_guests SET status='revoked',invite_version=invite_version+1 WHERE id=? AND event_id=? AND status!='revoked' AND checked_in_at IS NULL", args: [guestId, e.id] });
  if (!updated.rowsAffected) throw unavailable();
  await audit(e.id, guestId, c.get("user").sub, "invite_revoked");
  return c.json({ ok: true });
}));
celebrationRoutes.post("/guest/celebration/:eventId/code", guarded(async c => {
  const parsed = z.object({ invite: z.string().min(20).max(200), phone: z.string().min(6).max(30) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const e = await event(c.req.param("eventId")!);
  const guest = await guestForToken(e.id, parsed.data.invite);
  const phone = normalizePhone(parsed.data.phone);
  if (e.status !== "published" || !phone || phone !== guest.phone) throw unavailable();
  const limited = await publicRateLimit(c, "celebration-code", phone, "rate_limit_public_inquiry_per_hour", 3600);
  if (limited) return limited;
  if (!(await smsIsReal())) return c.json({ error: "phone_codes_unavailable" }, 503);
  const code = newCode();
  const sent = await sendSms(phone, `Your Peebee guest code is ${code}. It expires in 10 minutes.`);
  if (sent.status !== "sent") return c.json({ error: "phone_codes_unavailable" }, 503);
  return c.json(await makeChallenge(phone, "celebration_guest", code));
}));
celebrationRoutes.post("/guest/celebration/:eventId/view", guarded(async c => {
  const parsed = guestAuth.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  const policy = (await ready()).celebrations;
  const ttl = policy.passSeconds;
  const wish = e.template === "birthday" ? (await db.execute({ sql: "SELECT text FROM clarion_celebration_wishes WHERE guest_id=?", args: [guest.id] })).rows[0]?.text ?? null : null;
  const pass = guest.status === "yes" ? await new SignJWT({ version: guest.invite_version }).setProtectedHeader({ alg: "HS256" }).setIssuer("peebee-celebration-pass").setAudience(e.id).setSubject(guest.id).setExpirationTime(Math.floor(Date.now() / 1000) + ttl).sign(passSecret()) : null;
  return c.json({ template: e.template, title: e.title, startsAt: e.starts_at, venue: !policy.venueAfterRsvp || guest.status === "yes" ? e.venue : null, guestName: guest.name, rsvp: guest.status, admitted: !!guest.checked_in_at, pass, passSeconds: ttl, wish });
}));
celebrationRoutes.post("/guest/celebration/:eventId/wish", guarded(async c => {
  const parsed = guestAuth.extend({ text: z.string().trim().min(1).max(1000) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_wish" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  if (e.template !== "birthday") return c.json({ error: "wishes_unavailable" }, 400);
  await db.execute({ sql: "INSERT INTO clarion_celebration_wishes(guest_id,event_id,text) VALUES(?,?,?) ON CONFLICT(guest_id) DO UPDATE SET text=excluded.text,updated_at=CURRENT_TIMESTAMP", args: [guest.id, e.id, parsed.data.text] });
  await audit(e.id, guest.id, null, "wish_saved");
  return c.json({ ok: true });
}));
celebrationRoutes.post("/guest/celebration/:eventId/rsvp", guarded(async c => {
  const parsed = guestAuth.extend({ answer: z.enum(["yes", "no"]) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  if (guest.checked_in_at) return c.json({ error: "already_admitted" }, 409);
  if (e.template === "birthday" && parsed.data.answer === "yes" && !(await db.execute({ sql: "SELECT 1 FROM clarion_celebration_wishes WHERE guest_id=?", args: [guest.id] })).rows.length) return c.json({ error: "wish_first" }, 409);
  const result = await db.execute({ sql: "UPDATE clarion_celebration_guests SET status=?,invite_version=invite_version+1 WHERE id=? AND invite_version=? AND checked_in_at IS NULL AND status!='revoked'", args: [parsed.data.answer, guest.id, guest.invite_version] });
  if (!result.rowsAffected) return c.json({ error: "state_changed" }, 409);
  await audit(e.id, guest.id, null, `rsvp_${parsed.data.answer}`);
  return c.json({ rsvp: parsed.data.answer });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/check-in", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  const actor = c.get("user").sub;
  if (e.status !== "published" || (e.owner_id !== actor && !(await staff(e.id, actor)))) throw unavailable();
  const parsed = z.object({ pass: z.string().min(20).max(2000) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ result: "invalid" }, 400);
  let guestId: string; let version: number;
  try {
    const { payload } = await jwtVerify(parsed.data.pass, passSecret(), { issuer: "peebee-celebration-pass", audience: e.id, algorithms: ["HS256"] });
    guestId = String(payload.sub); version = Number(payload.version);
  } catch { return c.json({ result: "invalid" }); }
  const row = (await db.execute({ sql: "SELECT id,name,status,invite_version,checked_in_at FROM clarion_celebration_guests WHERE id=? AND event_id=?", args: [guestId, e.id] })).rows[0] as unknown as GuestRow | undefined;
  if (!row || row.status !== "yes" || row.invite_version !== version) return c.json({ result: "invalid" });
  if (row.checked_in_at) return c.json({ result: "already_admitted", name: row.name });
  const changes = await executeBatch([
    { sql: "UPDATE clarion_celebration_guests SET checked_in_at=CURRENT_TIMESTAMP WHERE id=? AND event_id=? AND status='yes' AND invite_version=? AND checked_in_at IS NULL", args: [guestId, e.id, version] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_celebration_audit(id,event_id,guest_id,actor_id,action) VALUES(?,?,?,?,?)", args: [newId("caudit"), e.id, guestId, actor, "admitted"] },
  ]).catch(async error => {
    const latest = (await db.execute({ sql: "SELECT checked_in_at FROM clarion_celebration_guests WHERE id=? AND event_id=?", args: [guestId, e.id] })).rows[0];
    if (latest?.checked_in_at) return [0];
    throw error;
  });
  return c.json(changes[0] === 1 ? { result: "admitted", name: row.name } : { result: "already_admitted", name: row.name });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/check-in/manual", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  const actor = c.get("user").sub;
  if (e.status !== "published" || (e.owner_id !== actor && !(await staff(e.id, actor)))) throw unavailable();
  const parsed = z.object({ guestId: id, version: z.number().int().positive() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ result: "invalid" }, 400);
  const row = (await db.execute({ sql: "SELECT name,status,invite_version,checked_in_at FROM clarion_celebration_guests WHERE id=? AND event_id=?", args: [parsed.data.guestId, e.id] })).rows[0] as unknown as GuestRow | undefined;
  if (!row || row.status !== "yes" || row.invite_version !== parsed.data.version) return c.json({ result: "invalid" });
  if (row.checked_in_at) return c.json({ result: "already_admitted", name: row.name });
  const changes = await executeBatch([
    { sql: "UPDATE clarion_celebration_guests SET checked_in_at=CURRENT_TIMESTAMP WHERE id=? AND event_id=? AND status='yes' AND invite_version=? AND checked_in_at IS NULL", args: [parsed.data.guestId, e.id, parsed.data.version] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_celebration_audit(id,event_id,guest_id,actor_id,action) VALUES(?,?,?,?,?)", args: [newId("caudit"), e.id, parsed.data.guestId, actor, "admitted_manual"] },
  ]).catch(async error => {
    const latest = (await db.execute({ sql: "SELECT checked_in_at FROM clarion_celebration_guests WHERE id=? AND event_id=?", args: [parsed.data.guestId, e.id] })).rows[0];
    if (latest?.checked_in_at) return [0];
    throw error;
  });
  return c.json(changes[0] === 1 ? { result: "admitted", name: row.name } : { result: "already_admitted", name: row.name });
}));
