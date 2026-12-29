import { inPractice } from "../db/practice-context.js";
import { Hono, type Context, type Handler } from "hono";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { birthdayReminderReady,birthdayReminderEventEnabled,birthdayReminders,permittedBirthdayGuest } from "./reminders.js";
import { celebrationGiftsReady,giftRecipient } from "./gifts.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { findActiveUserWithRoleById } from "../auth/roles.js";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError, fail } from "../channels/common.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { normalizePhone } from "../lib/validation.js";
import { makeChallenge, newCode, proofIsValid, normalizeGuestEmail } from "../lib/phone-proof.js";
import { sendSms, smsIsReal } from "../lib/sms-gateway.js";
import { emailIsReady, sendPlainEmail } from "../lib/email-gateway.js";
import { publicRateLimit } from "../lib/guards.js";

export const celebrationRoutes = new Hono();
type EventRow = { id: string; owner_id: string; template: "birthday" | "wedding"; title: string; starts_at: string; venue: string; status: string };
type GuestRow = { id: string; event_id: string; name: string; phone: string; invite_hash: string; invite_version: number; status: string; checked_in_at: string | null };
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const occasion = z.enum(["birthday","wedding","anniversary","graduation","baby_shower","retirement","memorial","other"]);
const create = z.object({ occasion:occasion.optional(),story:z.string().trim().max(2000).optional(), template: z.enum(["birthday", "wedding"]), title: z.string().trim().min(2).max(120), startsAt: z.string().datetime(), venue: z.string().trim().min(2).max(240) }).strict();
const invite = z.object({ name: z.string().trim().min(1).max(80), phone: z.string().min(6).max(30).optional(), email:z.string().email().max(254).optional(), savedContactId:id.optional() }).strict().refine(value=>[value.phone,value.email,value.savedContactId].filter(Boolean).length===1);
const guestIdentity = z.object({invite:z.string().min(20).max(200),phone:z.string().min(6).max(30).optional(),email:z.string().email().max(254).optional()}).strict();
const guestAuth=guestIdentity.extend({proof:z.string().min(10).max(1500)}).strict();
const passSecret = () => {
  if (!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required for guest passes");
  return new TextEncoder().encode(process.env.JWT_SECRET);
};
const hash = async (token: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))).map(b => b.toString(16).padStart(2, "0")).join("");
// The legacy guest phone column is a unique contact key. Email guests store an
// opaque address digest, never a fabricated phone or plaintext private email.
// Existing phone, gift and reminder paths cannot match the prefixed key.
async function emailKey(email:string){return "email:"+await hash(email);}
async function identity(input:{phone?:string;email?:string}){
  if(Boolean(input.phone)===Boolean(input.email))return null;
  const address=input.email?normalizeGuestEmail(input.email):normalizePhone(input.phone??"");
  if(!address)return null;
  return {address,key:input.email?await emailKey(address):address,purpose:input.email?"celebration_guest_email" as const:"celebration_guest" as const};
}
const unavailable = () => new ChannelsError("celebration_unavailable", "This celebration is unavailable.", 404);
async function ready() {
  const config = await getChannelsConfig();
  if (inPractice() || !config.celebrations.enabled || !(await hasTable("clarion_celebrations")) || !(await hasTable("clarion_celebration_guests"))) throw unavailable();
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
  const contact=await identity(input);
  if(!contact||contact.key!==guest.phone||!(await proofIsValid(input.proof,contact.address,contact.purpose)))throw unavailable();
  const e = await event(eventId);
  if (e.status !== "published") throw unavailable();
  return { guest, e };
}
async function contentReady() {
  return (await hasTable("clarion_celebration_content")) && (await hasTable("clarion_celebration_hidden_wishes"));
}
async function requireContent() {
  if (!(await contentReady())) throw new ChannelsError("content_not_ready", "Celebration content is not available yet.", 503);
}
async function profile(e:EventRow) {
  if (!await hasTable("clarion_celebration_profiles")) return {occasion:e.template,story:""};
  const row=(await db.execute({sql:"SELECT occasion,story FROM clarion_celebration_profiles WHERE event_id=?",args:[e.id]})).rows[0];
  return {occasion:row?.occasion??e.template,story:row?.story??""};
}
async function ownerEvent(eventId: string, userId: string) {
  const e = await event(eventId);
  if (e.owner_id !== userId) throw unavailable();
  return e;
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
  const profilesReady = await hasTable("clarion_celebration_profiles");
  const rows = await db.execute({ sql: `SELECT e.id,e.template,e.title,e.starts_at,e.status,${profilesReady ? "COALESCE(p.occasion,e.template)" : "e.template"} AS occasion FROM clarion_celebrations e ${profilesReady ? "LEFT JOIN clarion_celebration_profiles p ON p.event_id=e.id" : ""} WHERE e.owner_id=? OR EXISTS (SELECT 1 FROM clarion_celebration_staff s WHERE s.event_id=e.id AND s.user_id=?) ORDER BY e.created_at DESC LIMIT 100`, args: [c.get("user").sub,c.get("user").sub] });
  return c.json({ events: rows.rows, profilesReady });
}));
celebrationRoutes.post("/clarion/celebrations", requireAuth, guarded(async c => {
  const parsed = create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_event" }, 400);
  const eventId = newId("celebration");
  const b = parsed.data;
  const selected=b.occasion??b.template;
  if ((selected==="birthday"?"birthday":"wedding")!==b.template) return c.json({error:"invalid_occasion"},400);
  const profiles=await hasTable("clarion_celebration_profiles");
  if (!profiles && (selected!==b.template || b.story)) return c.json({error:"occasion_not_ready"},503);
  await executeBatch([
    {sql:"INSERT INTO clarion_celebrations(id,owner_id,template,title,starts_at,venue) VALUES(?,?,?,?,?,?)",args:[eventId,c.get("user").sub,b.template,b.title,b.startsAt,b.venue]},
    ...(profiles?[{sql:"INSERT INTO clarion_celebration_profiles(event_id,occasion,story) VALUES(?,?,?)",args:[eventId,selected,b.story??""]}]:[]),
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,actor_id,action) VALUES(?,?,?,'created')",args:[newId("caudit"),eventId,c.get("user").sub]},
  ]);
  return c.json({ id: eventId, status: "draft" }, 201);
}));
celebrationRoutes.get("/clarion/celebrations/birthday-reminders",requireAuth,guarded(async c=>c.json({reminders:await birthdayReminders(c.get("user").sub)})));
celebrationRoutes.post("/clarion/celebrations/birthday-reminders/:eventId/disable",requireAuth,guarded(async c=>{
  if(!await hasTable("clarion_birthday_reminders"))throw unavailable();
  await db.execute({sql:"UPDATE clarion_birthday_reminders SET enabled=0,allow_push=0 WHERE event_id=? AND user_id=?",args:[c.req.param("eventId")!,c.get("user").sub]});
  return c.json({ok:true});
}));
celebrationRoutes.post("/clarion/celebrations/birthday-reminders/:eventId/wish",requireAuth,guarded(async c=>{
  const parsed=z.object({text:z.string().trim().min(1).max(1000)}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_wish"},400);
  const eventId=c.req.param("eventId")!,actor=c.get("user").sub;
  const guest=await permittedBirthdayGuest(eventId,actor);
  if(!guest)throw unavailable();
  const changed=await db.execute({sql:"INSERT INTO clarion_celebration_wishes(guest_id,event_id,text) SELECT g.id,g.event_id,? FROM clarion_celebration_guests g JOIN clarion_birthday_reminders r ON r.guest_id=g.id AND r.event_id=g.event_id JOIN clarion_birthday_reminder_settings s ON s.event_id=g.event_id JOIN clarion_celebrations e ON e.id=g.event_id JOIN users u ON u.id=r.user_id WHERE g.id=? AND r.user_id=? AND r.enabled=1 AND s.enabled=1 AND g.status!='revoked' AND r.invite_hash=g.invite_hash AND e.status='published' AND u.status='active' AND u.phone=g.phone ON CONFLICT(guest_id) DO UPDATE SET text=excluded.text,updated_at=CURRENT_TIMESTAMP",args:[parsed.data.text,String(guest.id),actor]});
  if(!changed.rowsAffected)throw unavailable();
  await audit(eventId,String(guest.id),actor,"wish_saved_from_reminder");
  return c.json({ok:true});
}));
celebrationRoutes.get("/clarion/celebrations/:eventId", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  const userId = c.get("user").sub;
  if (e.owner_id !== userId && !(await staff(e.id, userId))) throw unavailable();
  const guests = (await db.execute({ sql: "SELECT id,name,status,invite_version,checked_in_at FROM clarion_celebration_guests WHERE event_id=? ORDER BY created_at", args: [e.id] })).rows;
  const wishes = e.owner_id === userId ? (await db.execute({ sql: "SELECT g.name,w.text,w.updated_at FROM clarion_celebration_wishes w JOIN clarion_celebration_guests g ON g.id=w.guest_id WHERE w.event_id=? ORDER BY w.updated_at DESC LIMIT 100", args: [e.id] })).rows : [];
  const owner = e.owner_id === userId;
  const checkInStaff=owner?(await db.execute({sql:"SELECT u.id,u.name FROM clarion_celebration_staff s JOIN users u ON u.id=s.user_id WHERE s.event_id=? AND u.status='active' ORDER BY u.name",args:[e.id]})).rows:[];
  const giftsReady=owner && await celebrationGiftsReady();
  const giftSettings=owner && await hasTable("clarion_celebration_gift_settings") ? (await db.execute({sql:"SELECT enabled FROM clarion_celebration_gift_settings WHERE event_id=?",args:[e.id]})).rows[0]:null;
  // The window aggregates and the recent rows are from the same event/environment snapshot.
  // These are recorded gifts, not a statement of the current wallet balance.
  const giftHistoryReady=owner && await hasTable("clarion_celebration_gifts");
  const giftRows=giftHistoryReady ? (await db.execute({sql:"SELECT x.id,g.name,x.amount_ugx,x.created_at,COUNT(*) OVER () AS recorded_count,SUM(x.amount_ugx) OVER () AS recorded_total FROM clarion_celebration_gifts x JOIN clarion_celebration_guests g ON g.id=x.guest_id WHERE x.event_id=? AND x.environment=? ORDER BY x.created_at DESC,x.id DESC LIMIT 100",args:[e.id,await getPlatformEnvironment()]})).rows:[];
  const giftSummary=giftHistoryReady ? {count:Number(giftRows[0]?.recorded_count??0),totalUgx:Number(giftRows[0]?.recorded_total??0)}:null;
  const recentGifts=giftRows.map(({id,name,amount_ugx,created_at})=>({id,name,amount_ugx,created_at}));
  const occasionProfile=await profile(e);
  return c.json({ checkInStaff,birthdayReminderReady:owner&&e.template==="birthday"&&await birthdayReminderReady(),birthdayReminderEnabled:owner&&await birthdayReminderEventEnabled(e.id),giftsReady,giftsEnabled:!!giftSettings?.enabled,gifts:recentGifts,giftSummary,event: owner ? e : { id:e.id,template:e.template,title:e.title,starts_at:e.starts_at,status:e.status,venue:null,occasion:occasionProfile.occasion }, owner, guests, wishes, profile:owner?occasionProfile:null, contentReady: await contentReady(), preview: { template: e.template, title: e.title, guestState: "unverified", venue: null, attendees: null } });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/publish", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub || e.status === "cancelled") throw unavailable();
  if (e.status === "draft") {
    const result = await db.execute({ sql: "UPDATE clarion_celebrations SET status='published' WHERE id=? AND status='draft'", args: [e.id] });
    if (!result.rowsAffected) return c.json({ error: "state_changed" }, 409);
    await audit(e.id, null, c.get("user").sub, "published");
  }
  return c.json({ status: "published" });
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/invites", requireAuth, guarded(async c => {
  const e = await event(c.req.param("eventId")!);
  if (e.owner_id !== c.get("user").sub || e.status === "cancelled") throw unavailable();
  const parsed = invite.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_guest" }, 400);
  let phone = parsed.data.phone ? normalizePhone(parsed.data.phone) : null;
  if(parsed.data.email){const email=normalizeGuestEmail(parsed.data.email);if(email){if(!(await emailIsReady()))return c.json({error:"email_codes_unavailable"},503);phone=await emailKey(email);}}
  if (parsed.data.savedContactId) {
    // Resolve the selected Wallet contact on the server, only for this organizer.
    // Do not return or expose the contact's unmasked number to the caller.
    if (!(await hasTable("wallet_contacts"))) return c.json({error:"invalid_guest"},400);
    const saved=(await db.execute({sql:"SELECT u.phone,u.email,u.email_verified_at FROM wallet_contacts wc JOIN users u ON u.id=wc.contact_user_id WHERE wc.owner_id=? AND wc.contact_user_id=? AND u.status='active'",args:[c.get("user").sub,parsed.data.savedContactId]})).rows[0];
    phone=typeof saved?.phone==="string"?normalizePhone(saved.phone):null;
    if(!phone&&saved?.email_verified_at&&typeof saved.email==="string"){const email=normalizeGuestEmail(saved.email);if(email&&await emailIsReady())phone=await emailKey(email);}
  }
  if (!phone) return c.json({ error: "invalid_guest" }, 400);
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
  if (parsed.data.allow && (e.status==="cancelled"||parsed.data.userId===e.owner_id||!(await findActiveUserWithRoleById(parsed.data.userId,"customer")))) return c.json({error:"invalid_staff"},400);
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
// Cancellation and reissue never send an external invitation. Old links and passes become invalid.
celebrationRoutes.post("/clarion/celebrations/:eventId/cancel", requireAuth, guarded(async c => {
  const actor = c.get("user").sub;
  const e = await ownerEvent(c.req.param("eventId")!, actor);
  if (e.status === "cancelled") return c.json({status:"cancelled"});
  await executeBatch([
    {sql:"UPDATE clarion_celebrations SET status='cancelled' WHERE id=? AND status!='cancelled'",args:[e.id]},
    requireChangedRow,
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,actor_id,action) VALUES(?,?,?,'cancelled')",args:[newId("caudit"),e.id,actor]},
  ]);
  return c.json({status:"cancelled"});
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/guests/:guestId/reissue", requireAuth, guarded(async c => {
  const actor = c.get("user").sub;
  const e = await ownerEvent(c.req.param("eventId")!, actor);
  const guestId = c.req.param("guestId")!;
  if (!id.safeParse(guestId).success || e.status === "cancelled") throw unavailable();
  const token = crypto.randomUUID().replace(/-/g,"") + crypto.randomUUID().replace(/-/g,"");
  await executeBatch([
    {sql:"UPDATE clarion_celebration_guests SET invite_hash=?,invite_version=invite_version+1,status=CASE WHEN status='revoked' THEN 'invited' ELSE status END WHERE id=? AND event_id=? AND checked_in_at IS NULL AND EXISTS (SELECT 1 FROM clarion_celebrations WHERE id=? AND status!='cancelled')",args:[await hash(token),guestId,e.id,e.id]},
    requireChangedRow,
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,guest_id,actor_id,action) VALUES(?,?,?,?,'invite_reissued')",args:[newId("caudit"),e.id,guestId,actor]},
  ]);
  return c.json({guestId,link:`/guest/celebration?event=${encodeURIComponent(e.id)}&invite=${token}`,delivery:"link_ready"});
}));
celebrationRoutes.get("/clarion/celebrations/:eventId/content", requireAuth, guarded(async c => {
  await requireContent();
  const e = await ownerEvent(c.req.param("eventId")!, c.get("user").sub);
  const entries = (await db.execute({sql:"SELECT p.id,p.kind,p.text,p.hidden,p.created_at,g.name FROM clarion_celebration_content p LEFT JOIN clarion_celebration_guests g ON g.id=p.guest_id WHERE p.event_id=? ORDER BY p.created_at DESC,p.id LIMIT 100",args:[e.id]})).rows;
  const wishes = (await db.execute({sql:"SELECT w.guest_id,g.name,w.text,w.updated_at,CASE WHEN h.guest_id IS NULL THEN 0 ELSE 1 END AS hidden FROM clarion_celebration_wishes w JOIN clarion_celebration_guests g ON g.id=w.guest_id LEFT JOIN clarion_celebration_hidden_wishes h ON h.guest_id=w.guest_id WHERE w.event_id=? ORDER BY w.updated_at DESC LIMIT 100",args:[e.id]})).rows;
  return c.json({entries,wishes});
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/updates", requireAuth, guarded(async c => {
  await requireContent();
  const actor = c.get("user").sub;
  const e = await ownerEvent(c.req.param("eventId")!,actor);
  if (e.status !== "published") throw unavailable();
  const parsed = z.object({text:z.string().trim().min(1).max(2000)}).strict().safeParse(await c.req.json().catch(()=>null));
  if (!parsed.success) return c.json({error:"invalid_update"},400);
  const entryId = newId("cpost");
  await executeBatch([
    {sql:"INSERT INTO clarion_celebration_content(id,event_id,kind,text) SELECT ?,id,'update',? FROM clarion_celebrations WHERE id=? AND status='published'",args:[entryId,parsed.data.text,e.id]},requireChangedRow,
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,actor_id,action) VALUES(?,?,?,'update_posted')",args:[newId("caudit"),e.id,actor]},
  ]);
  return c.json({id:entryId},201);
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/content/moderate", requireAuth, guarded(async c => {
  await requireContent();
  const actor=c.get("user").sub;
  const e=await ownerEvent(c.req.param("eventId")!,actor);
  const parsed=z.object({kind:z.enum(["entry","wish"]),id,hidden:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));
  if (!parsed.success) return c.json({error:"invalid_moderation"},400);
  const b=parsed.data;
  if (b.kind==="entry") {
    const changed=await db.execute({sql:"UPDATE clarion_celebration_content SET hidden=? WHERE id=? AND event_id=?",args:[b.hidden?1:0,b.id,e.id]});
    if (!changed.rowsAffected) throw unavailable();
  } else {
    const exists=(await db.execute({sql:"SELECT 1 FROM clarion_celebration_wishes WHERE guest_id=? AND event_id=?",args:[b.id,e.id]})).rows.length;
    if (!exists) throw unavailable();
    if (b.hidden) await db.execute({sql:"INSERT OR IGNORE INTO clarion_celebration_hidden_wishes(guest_id,event_id) VALUES(?,?)",args:[b.id,e.id]});
    else await db.execute({sql:"DELETE FROM clarion_celebration_hidden_wishes WHERE guest_id=? AND event_id=?",args:[b.id,e.id]});
  }
  await audit(e.id,b.kind==="wish"?b.id:null,actor,b.hidden?"content_hidden":"content_restored");
  return c.json({ok:true});
}));
celebrationRoutes.post("/guest/celebration/:eventId/content", guarded(async c => {
  await requireContent();
  const parsed=guestAuth.safeParse(await c.req.json().catch(()=>null));
  if (!parsed.success) return c.json({error:"invalid_request"},400);
  const {e}=await verifiedGuest(c.req.param("eventId")!,parsed.data);
  const entries=(await db.execute({sql:"SELECT p.id,p.kind,p.text,p.created_at,g.name FROM clarion_celebration_content p LEFT JOIN clarion_celebration_guests g ON g.id=p.guest_id WHERE p.event_id=? AND p.hidden=0 AND (p.guest_id IS NULL OR g.status!='revoked') ORDER BY p.created_at DESC,p.id LIMIT 100",args:[e.id]})).rows;
  const wishes=(await db.execute({sql:"SELECT g.name,w.text,w.updated_at FROM clarion_celebration_wishes w JOIN clarion_celebration_guests g ON g.id=w.guest_id LEFT JOIN clarion_celebration_hidden_wishes h ON h.guest_id=w.guest_id WHERE w.event_id=? AND h.guest_id IS NULL AND g.status!='revoked' ORDER BY w.updated_at DESC LIMIT 100",args:[e.id]})).rows;
  return c.json({entries,wishes});
}));
celebrationRoutes.post("/guest/celebration/:eventId/comments", guarded(async c => {
  await requireContent();
  const parsed=guestAuth.extend({text:z.string().trim().min(1).max(1000)}).safeParse(await c.req.json().catch(()=>null));
  if (!parsed.success) return c.json({error:"invalid_comment"},400);
  const {guest,e}=await verifiedGuest(c.req.param("eventId")!,parsed.data);
  const limited=await publicRateLimit(c,"celebration-comment",guest.id,"rate_limit_public_inquiry_per_hour",3600);
  if (limited) return limited;
  const entryId=newId("cpost");
  const changed=await db.execute({sql:"INSERT INTO clarion_celebration_content(id,event_id,guest_id,kind,text) SELECT ?,g.event_id,g.id,'comment',? FROM clarion_celebration_guests g JOIN clarion_celebrations e ON e.id=g.event_id WHERE g.id=? AND g.invite_version=? AND g.status!='revoked' AND e.status='published'",args:[entryId,parsed.data.text,guest.id,guest.invite_version]});
  if (!changed.rowsAffected) return c.json({error:"state_changed"},409);
  return c.json({id:entryId},201);
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/gifts/settings",requireAuth,guarded(async c=>{
  const actor=c.get("user").sub;
  const e=await ownerEvent(c.req.param("eventId")!,actor);
  const parsed=z.object({enabled:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_setting"},400);
  if(!(await hasTable("clarion_celebration_gift_settings")))return c.json({error:"gifts_unavailable"},503);
  if(parsed.data.enabled && (!(await celebrationGiftsReady())||e.status==="cancelled"||!(await findActiveUserWithRoleById(actor,"customer"))||!(await personalWalletIsActive(actor))))return c.json({error:"gifts_unavailable"},409);
  await executeBatch([
    {sql:"INSERT INTO clarion_celebration_gift_settings(event_id,enabled) VALUES(?,?) ON CONFLICT(event_id) DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP",args:[e.id,parsed.data.enabled?1:0]},
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,actor_id,action) VALUES(?,?,?,?)",args:[newId("caudit"),e.id,actor,parsed.data.enabled?"gifts_enabled":"gifts_disabled"]},
  ]);
  return c.json({enabled:parsed.data.enabled});
}));
celebrationRoutes.post("/clarion/celebrations/:eventId/birthday-reminder/settings",requireAuth,guarded(async c=>{
  const actor=c.get("user").sub,e=await ownerEvent(c.req.param("eventId")!,actor);
  const parsed=z.object({enabled:z.boolean()}).strict().safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_setting"},400);
  if(!await birthdayReminderReady()||e.template!=="birthday"||e.status!=="published")throw unavailable();
  await executeBatch([
    {sql:"INSERT INTO clarion_birthday_reminder_settings(event_id,enabled) VALUES(?,?) ON CONFLICT(event_id) DO UPDATE SET enabled=excluded.enabled",args:[e.id,parsed.data.enabled?1:0]},
    {sql:"INSERT INTO clarion_celebration_audit(id,event_id,actor_id,action) VALUES(?,?,?,?)",args:[newId("caudit"),e.id,actor,parsed.data.enabled?"birthday_reminders_enabled":"birthday_reminders_disabled"]},
  ]);
  return c.json({enabled:parsed.data.enabled});
}));
celebrationRoutes.post("/guest/celebration/:eventId/reminder",requireAuth,guarded(async c=>{
  const parsed=guestAuth.extend({enabled:z.boolean(),push:z.boolean()}).safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_request"},400);
  const {guest,e}=await verifiedGuest(c.req.param("eventId")!,parsed.data);
  const actor=c.get("user").sub,person=await findActiveUserWithRoleById(actor,"customer");
  if(!person||normalizePhone(person.phone??"")!==guest.phone||e.template!=="birthday"||!(await birthdayReminderReady()))throw unavailable();
  if(parsed.data.enabled&&!(await birthdayReminderEventEnabled(e.id)))throw unavailable();
  await db.execute({sql:"INSERT INTO clarion_birthday_reminders(event_id,user_id,guest_id,invite_hash,enabled,allow_push) VALUES(?,?,?,?,?,?) ON CONFLICT(event_id,user_id) DO UPDATE SET invite_hash=excluded.invite_hash,enabled=excluded.enabled,allow_push=excluded.allow_push",args:[e.id,actor,guest.id,guest.invite_hash,parsed.data.enabled?1:0,parsed.data.enabled&&parsed.data.push?1:0]});
  return c.json({enabled:parsed.data.enabled});
}));
celebrationRoutes.post("/guest/celebration/:eventId/code", guarded(async c => {
  const parsed=guestIdentity.safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_request"},400);
  const e=await event(c.req.param("eventId")!);
  const guest=await guestForToken(e.id,parsed.data.invite);
  const contact=await identity(parsed.data);
  if(e.status!=="published"||!contact||contact.key!==guest.phone)throw unavailable();
  const limited=await publicRateLimit(c,"celebration-code",contact.address,"rate_limit_public_inquiry_per_hour",3600);
  if(limited)return limited;
  const code=newCode();
  const message=`Your Peebee guest code is ${code}. It expires in 10 minutes.`;
  if(contact.purpose==="celebration_guest_email"){
    if(!(await emailIsReady()))return c.json({error:"email_codes_unavailable"},503);
    try{await sendPlainEmail(contact.address,"Your Peebee private invitation code",message);}catch{return c.json({error:"email_codes_unavailable"},503);}
  }else{
    if(!(await smsIsReal()))return c.json({error:"phone_codes_unavailable"},503);
    const sent=await sendSms(contact.address,message);
    if(sent.status!=="sent")return c.json({error:"phone_codes_unavailable"},503);
  }
  return c.json(await makeChallenge(contact.address,contact.purpose,code));
}));
celebrationRoutes.post("/guest/celebration/:eventId/view", guarded(async c => {
  const parsed = guestAuth.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  const policy = (await ready()).celebrations;
  const ttl = policy.passSeconds;
  const wish = (await db.execute({ sql: "SELECT text FROM clarion_celebration_wishes WHERE guest_id=?", args: [guest.id] })).rows[0]?.text ?? null;
  const pass = guest.status === "yes" ? await new SignJWT({ version: guest.invite_version }).setProtectedHeader({ alg: "HS256" }).setIssuer("peebee-celebration-pass").setAudience(e.id).setSubject(guest.id).setExpirationTime(Math.floor(Date.now() / 1000) + ttl).sign(passSecret()) : null;
  const beneficiary=await giftRecipient(e.id);
  return c.json({ birthdayReminderAvailable:!guest.phone.startsWith("email:")&&await birthdayReminderEventEnabled(e.id),gift:beneficiary&&!guest.phone.startsWith("email:")?{recipientName:beneficiary.name,recipientBasis:beneficiary.recipientBasis,recipientDisclosure:beneficiary.recipientDisclosure}:null,template: e.template, ...(await profile(e)), title: e.title, startsAt: e.starts_at, venue: !policy.venueAfterRsvp || guest.status === "yes" ? e.venue : null, guestName: guest.name, rsvp: guest.status, admitted: !!guest.checked_in_at, pass, passSeconds: ttl, wish });
}));
celebrationRoutes.post("/guest/celebration/:eventId/wish", guarded(async c => {
  const parsed = guestAuth.extend({ text: z.string().trim().min(1).max(1000) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_wish" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  const change = await db.execute({sql:"INSERT INTO clarion_celebration_wishes(guest_id,event_id,text) SELECT g.id,g.event_id,? FROM clarion_celebration_guests g JOIN clarion_celebrations e ON e.id=g.event_id WHERE g.id=? AND g.invite_version=? AND g.status!='revoked' AND e.status='published' ON CONFLICT(guest_id) DO UPDATE SET text=excluded.text,updated_at=CURRENT_TIMESTAMP",args:[parsed.data.text,guest.id,guest.invite_version]});
  if (!change.rowsAffected) return c.json({error:"state_changed"},409);
  await audit(e.id, guest.id, null, "wish_saved");
  return c.json({ ok: true });
}));
celebrationRoutes.post("/guest/celebration/:eventId/rsvp", guarded(async c => {
  const parsed = guestAuth.extend({ answer: z.enum(["yes", "no"]) }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  const { guest, e } = await verifiedGuest(c.req.param("eventId")!, parsed.data);
  if (guest.checked_in_at) return c.json({ error: "already_admitted" }, 409);
  if (e.template === "birthday" && parsed.data.answer === "yes" && !(await db.execute({ sql: "SELECT 1 FROM clarion_celebration_wishes WHERE guest_id=?", args: [guest.id] })).rows.length) return c.json({ error: "wish_first" }, 409);
  // Retrying an already accepted answer must not invalidate a valid pass.
  if (guest.status === parsed.data.answer) return c.json({ rsvp: parsed.data.answer });
  const result = await db.execute({ sql: "UPDATE clarion_celebration_guests SET status=?,invite_version=invite_version+1 WHERE id=? AND invite_version=? AND checked_in_at IS NULL AND status!='revoked' AND EXISTS (SELECT 1 FROM clarion_celebrations WHERE id=? AND status='published')", args: [parsed.data.answer, guest.id, guest.invite_version,e.id] });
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
    { sql: "UPDATE clarion_celebration_guests SET checked_in_at=CURRENT_TIMESTAMP WHERE id=? AND event_id=? AND status='yes' AND invite_version=? AND checked_in_at IS NULL AND EXISTS (SELECT 1 FROM clarion_celebrations WHERE id=? AND status='published')", args: [guestId, e.id, version,e.id] },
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
    { sql: "UPDATE clarion_celebration_guests SET checked_in_at=CURRENT_TIMESTAMP WHERE id=? AND event_id=? AND status='yes' AND invite_version=? AND checked_in_at IS NULL AND EXISTS (SELECT 1 FROM clarion_celebrations WHERE id=? AND status='published')", args: [parsed.data.guestId, e.id, parsed.data.version,e.id] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_celebration_audit(id,event_id,guest_id,actor_id,action) VALUES(?,?,?,?,?)", args: [newId("caudit"), e.id, parsed.data.guestId, actor, "admitted_manual"] },
  ]).catch(async error => {
    const latest = (await db.execute({ sql: "SELECT checked_in_at FROM clarion_celebration_guests WHERE id=? AND event_id=?", args: [parsed.data.guestId, e.id] })).rows[0];
    if (latest?.checked_in_at) return [0];
    throw error;
  });
  return c.json(changes[0] === 1 ? { result: "admitted", name: row.name } : { result: "already_admitted", name: row.name });
}));
