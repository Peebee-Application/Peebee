import { listRefunds,requestRefund,consentRefund,executeGroupRefund,refundsSchemaReady } from "./refunds.js";
import { billingSchemaReady,paidGroupsReady,groupTierSql,readGroupBilling,saveGroupPlan,cancelGroupMembership,listOwnGroupReceipts } from "./billing.js";
import { Hono, type Context, type Handler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { takeFile, IMAGE_TYPES } from "../channels/media.js";
import { extensionForMime } from "../lib/mime.js";
import { z } from "zod";
import { inPractice } from "../db/practice-context.js";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError, fail } from "../channels/common.js";
import { newId } from "../lib/ids.js";
import { findActiveUserWithRoleById } from "../auth/roles.js";
import { requirePermission } from "../admin/permissions.js";
import { consume, tooManyRequests } from "../lib/ratelimit.js";
import { getPlatformEnvironment } from "../lib/settings.js";
import { hasColumn, hasTable } from "../lib/schema.js";

export const clarionGroupsRoutes = new Hono();
type Group = { id: string; owner_id: string; name: string; description: string; admission: "open" | "approval" | "private"; publish_role: Role; member_list_visible: number; status: string };
type Role = "owner" | "moderator" | "publisher" | "member";
type Tier = "free" | "standard" | "vip";
type Member = { group_id: string; user_id: string; role: Role; tier: Tier; status: "pending" | "active" | "removed" };
type Post = { author_id:string; id: string; group_id: string; kind: string; title: string; body: string; thumbnail: string | null; visibility_tier: Tier; comment_tier: Tier | "off"; options_json: string | null; offer_quantity: number | null; offer_reserved: number; status: string };
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const role = z.enum(["owner", "moderator", "publisher", "member"]);
const tier = z.enum(["free", "standard", "vip"]);
const rank: Record<Role, number> = { member: 1, publisher: 2, moderator: 3, owner: 4 };
const tierRank: Record<Tier, number> = { free: 1, standard: 2, vip: 3 };
const denied = () => new ChannelsError("group_unavailable", "This group is unavailable.", 404);
async function ready() {
  const cfg = await getChannelsConfig();
  if (inPractice() || !cfg.groups.enabled || !(await hasTable("clarion_groups")) || !(await hasTable("clarion_group_members"))) throw denied();
  return cfg.groups;
}
async function group(groupId: string): Promise<Group> {
  if (!id.safeParse(groupId).success) throw denied();
  const env=await getPlatformEnvironment(),profiles=await hasTable("clarion_group_profiles");
  if(env==="sandbox"&&!profiles)throw denied();
  const row = (await db.execute({ sql:profiles?"SELECT g.* FROM clarion_groups g LEFT JOIN clarion_group_profiles p ON p.group_id=g.id WHERE g.id=? AND g.status='active' AND COALESCE(p.environment,'live')=?":"SELECT * FROM clarion_groups WHERE id=? AND status='active'",args:profiles?[groupId,env]:[groupId] })).rows[0] as unknown as Group | undefined;
  if (!row) throw denied();
  return row;
}
async function membership(groupId: string, userId: string): Promise<Member | null> {
  const row=(await db.execute({sql:`SELECT m.*,${await groupTierSql()} AS effective_tier FROM clarion_group_members m WHERE m.group_id=? AND m.user_id=?`,args:[groupId,userId]})).rows[0];
  return row?{...row,tier:row.effective_tier} as unknown as Member:null;
}
async function active(groupId: string, userId: string) {
  const g = await group(groupId);
  const m = await membership(groupId, userId);
  if (!m || m.status !== "active") throw denied();
  return { g, m };
}
async function moderator(groupId: string, userId: string) {
  const context = await active(groupId, userId);
  if (rank[context.m.role] < rank.moderator) throw denied();
  return context;
}
async function postFor(groupId: string, postId: string, includeHidden = false): Promise<Post> {
  if (!id.safeParse(postId).success) throw denied();
  const row = (await db.execute({ sql: `SELECT * FROM clarion_group_posts WHERE id=? AND group_id=? ${includeHidden ? "" : "AND status='visible'"}`, args: [postId, groupId] })).rows[0] as unknown as Post | undefined;
  if (!row) throw denied();
  return row;
}
async function audit(groupId: string, actorId: string, action: string, targetId: string | null = null) {
  await db.execute({ sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,?)", args: [newId("gaudit"), groupId, actorId, targetId, action] });
}
function guarded(handler: (c: Context<any>) => Promise<Response>): Handler<any> {
  return async c => {
    c.header("Cache-Control", "private, no-store");
    try { await ready(); return await handler(c); } catch (err) { return fail(c, err); }
  };
}
async function reportsReady() { return await hasTable("clarion_group_reports"); }
async function policyReady() { return await hasTable("clarion_group_profiles"); }
async function likesReady() { return await hasTable("clarion_group_post_likes"); }
async function notificationsReady() { return await hasTable("clarion_group_notifications"); }
async function handoverReady() { return await hasTable("clarion_group_reservation_handovers"); }
// Group covers and post photos are private R2 objects, not public Channels media.
const GROUP_MEDIA_PREFIX="/v1/clarion/groups/media/";
const GROUP_MEDIA_PATH=/^\/v1\/clarion\/groups\/media\/(live|sandbox)\/([a-zA-Z0-9_-]{1,100})\/([a-zA-Z0-9_-]{1,100}\.(?:jpeg|jpg|png|webp))$/;
function groupMediaRef(path:string){const m=GROUP_MEDIA_PATH.exec(path);return m?{environment:m[1],owner:m[2],key:"clarion-group-media/"+m[1]+"/"+m[2]+"/"+m[3]}:null;}
async function validateGroupMedia(path:string|null|undefined,actor:string){
  if(!path||!path.startsWith("/v1/"))return;
  const ref=groupMediaRef(path);
  if(!ref||ref.owner!==actor||ref.environment!==await getPlatformEnvironment())throw denied();
  const bucket=getR2Bucket(),found=bucket.head?await bucket.head(ref.key):await bucket.get(ref.key);
  if(!found)throw new ChannelsError("missing_group_photo","Choose an image to upload.",400);
}
clarionGroupsRoutes.post("/clarion/groups/media",requireAuth,bodyLimit({maxSize:26*1024*1024,onError:c=>c.json({error:"file_too_large",message:"That image is too large."},413)}),guarded(async c=>{
  if(!await policyReady())return c.json({error:"profiles_unavailable"},503);
  const actor=c.get("user").sub,config=await getChannelsConfig(),env=await getPlatformEnvironment();
  const limit=await consume(`clarion-group-media:${actor}`,60,3600);
  if(!limit.allowed)return tooManyRequests(c,limit,"Too many photo uploads. Try again shortly.");
  const {file,type}=await takeFile(c,IMAGE_TYPES,Math.min(25,config.publishing.maxImageMb));
  const path=GROUP_MEDIA_PREFIX+env+"/"+actor+"/"+newId("gimg")+"."+extensionForMime(type,"jpg");
  const ref=groupMediaRef(path);if(!ref)throw denied();
  await getR2Bucket().put(ref.key,await file.arrayBuffer(),{httpMetadata:{contentType:type}});
  return c.json({path},201);
}));
clarionGroupsRoutes.get("/clarion/groups/media/:environment/:owner/:file",requireAuth,guarded(async c=>{
  const path=new URL(c.req.url).pathname,ref=groupMediaRef(path),actor=c.get("user").sub,env=await getPlatformEnvironment();
  if(!ref||ref.environment!==env)throw denied();
  let allowed=ref.owner===actor;
  if(!allowed&&await policyReady()){
    const covers=(await db.execute({sql:"SELECT g.id,g.admission FROM clarion_group_profiles p JOIN clarion_groups g ON g.id=p.group_id WHERE p.cover=? AND p.environment=? AND g.status='active'",args:[path,env]})).rows;
    for(const cover of covers){
      if(cover.admission!=="private"){allowed=true;break;}
      const member=await membership(String(cover.id),actor);
      if(member?.status==="active"){allowed=true;break;}
      if(member?.status==="pending"&&await hasTable("clarion_group_invites")){
        const invite=await db.execute({sql:"SELECT 1 FROM clarion_group_invites WHERE group_id=? AND user_id=? AND status='pending' LIMIT 1",args:[String(cover.id),actor]});
        if(invite.rows.length){allowed=true;break;}
      }
    }
    if(!allowed){
      const posts=(await db.execute({sql:"SELECT p.group_id,p.author_id,p.visibility_tier FROM clarion_group_posts p JOIN clarion_group_profiles gp ON gp.group_id=p.group_id JOIN clarion_groups g ON g.id=p.group_id WHERE p.thumbnail=? AND p.status='visible' AND gp.environment=? AND g.status='active'",args:[path,env]})).rows;
      for(const post of posts){
        const member=await membership(String(post.group_id),actor);
        if(member?.status==="active"&&(member.role==="owner"||post.author_id===actor||tierRank[member.tier]>=tierRank[post.visibility_tier as Tier])){allowed=true;break;}
      }
    }
  }
  if(!allowed)throw denied();
  const object=await getR2Bucket().get(ref.key);
  if(!object)throw denied();
  const mime=object.httpMetadata?.contentType;
  if(!mime||!IMAGE_TYPES.includes(mime))throw denied();
  return new Response(object.body,{headers:{...uploadResponseHeaders(mime,"image/jpeg"),"Cache-Control":"private, no-store"}});
}));
const safeThumbnail = z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/).max(500).nullable().default(null);
const create = z.object({ cover: safeThumbnail.optional(), name: z.string().trim().min(2).max(120), description: z.string().trim().max(400).default(""), admission: z.enum(["open", "approval", "private"]).optional(), publishRole: role.optional(), memberListVisible: z.boolean().optional() }).strict();
clarionGroupsRoutes.get("/clarion/groups", requireAuth, guarded(async c => {
  const userId = c.get("user").sub;
  const q = (c.req.query("q") ?? "").trim().toLowerCase();
  const admissionFilter = c.req.query("admission");
  const mineOnly = c.req.query("mine") === "1";
  const limitRaw = Number(c.req.query("limit") ?? 50);
  const limit = Number.isFinite(limitRaw) ? Math.min(100, Math.max(1, Math.floor(limitRaw))) : 50;
  const cursorRaw = Number(c.req.query("cursor") ?? 0);
  const offset = Number.isFinite(cursorRaw) && cursorRaw > 0 ? Math.floor(cursorRaw) : 0;
  const invites=await hasTable("clarion_group_invites"),env=await getPlatformEnvironment(),profileTable=await policyReady();
  if(env==="sandbox"&&!profileTable)throw denied();
  const discover="(g.admission!='private' OR m.status='active'"+(invites?" OR (m.status='pending' AND EXISTS(SELECT 1 FROM clarion_group_invites i WHERE i.group_id=g.id AND i.user_id=m.user_id AND i.status='pending'))":"")+")";
  const where: string[] = ["g.status='active'", discover];
  const args: (string | number)[] = [userId];
  if (profileTable) { where.push("COALESCE((SELECT environment FROM clarion_group_profiles p WHERE p.group_id=g.id),'live')=?"); args.push(env); }
  if (q) { where.push("(LOWER(g.name) LIKE ? OR LOWER(g.description) LIKE ?)"); args.push(`%${q}%`, `%${q}%`); }
  if (admissionFilter === "open" || admissionFilter === "approval") { where.push("g.admission=?"); args.push(admissionFilter); }
  if (mineOnly) { where.push("m.status='active'"); }
  args.push(limit + 1, offset);
  const rows=await db.execute({sql:`SELECT g.id,g.name,g.description,g.admission,m.status AS my_status,m.role AS my_role FROM clarion_groups g LEFT JOIN clarion_group_members m ON m.group_id=g.id AND m.user_id=? WHERE ${where.join(" AND ")} ORDER BY g.created_at DESC, g.id DESC LIMIT ? OFFSET ?`,args});
  const hasMore = rows.rows.length > limit;
  const pageRows = hasMore ? rows.rows.slice(0, limit) : rows.rows;
  const nextCursor = hasMore ? String(offset + limit) : null;
  const cfg=await ready();
  const profiles=profileTable ? (await db.execute({sql:"SELECT p.group_id,p.cover FROM clarion_group_profiles p JOIN clarion_groups g ON g.id=p.group_id LEFT JOIN clarion_group_members m ON m.group_id=g.id AND m.user_id=? WHERE g.status='active' AND COALESCE(p.environment,'live')=? AND (g.admission!='private' OR m.status IN ('active','pending'))",args:[userId,env]})).rows : [];
  const covers=new Map(profiles.map(row=>[row.group_id,row.cover]));
  return c.json({ groups: pageRows.map(row=>({...row,cover:covers.get(row.id)??null})), nextCursor, policy:{allowedAdmissions:cfg.allowedAdmissions,allowedPublishRoles:cfg.allowedPublishRoles,allowMemberListVisible:cfg.allowMemberListVisible,allowComments:cfg.allowComments,profilesReady:profileTable,reportsReady:await reportsReady(),likesReady:await likesReady(),notificationsReady:await notificationsReady(),handoverReady:await handoverReady()} });
}));
clarionGroupsRoutes.post("/clarion/groups", requireAuth, guarded(async c => {
  const parsed = create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_group" }, 400);
  const userId = c.get("user").sub, b = parsed.data, groupId = newId("cgroup");
  const policy = await ready();
  const admission = b.admission ?? (policy.allowedAdmissions.includes("approval") ? "approval" : (policy.allowedAdmissions[0] as "open" | "approval" | "private") ?? "approval");
  const publishRole = b.publishRole ?? (policy.allowedPublishRoles.includes("publisher") ? "publisher" : (policy.allowedPublishRoles[0] as Role) ?? "owner");
  const memberListVisible = b.memberListVisible ?? policy.allowMemberListVisible;
  if (!policy.allowedAdmissions.includes(admission) || !policy.allowedPublishRoles.includes(publishRole) || (memberListVisible && !policy.allowMemberListVisible)) return c.json({ error: "group_policy" }, 403);
  const profileReady=await policyReady(),env=await getPlatformEnvironment();
  if ((b.cover||env==="sandbox") && !profileReady) return c.json({error:"profiles_unavailable"},503);
  await validateGroupMedia(b.cover,userId);
  await executeBatch([
    { sql: "INSERT INTO clarion_groups(id,owner_id,name,description,admission,publish_role,member_list_visible) VALUES(?,?,?,?,?,?,?)", args: [groupId, userId, b.name, b.description, admission, publishRole, memberListVisible ? 1 : 0] },
    ...(profileReady ? [{sql:"INSERT INTO clarion_group_profiles(group_id,cover,environment) VALUES(?,?,?)",args:[groupId,b.cover??null,env]}] : []),
    { sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'owner','free','active')", args: [groupId, userId] },
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'created')", args: [newId("gaudit"), groupId, userId] },
  ]);
  return c.json({ id: groupId }, 201);
}));
// History is private to its payer and remains available even if group access is revoked or paused.
clarionGroupsRoutes.get("/clarion/groups/receipts",requireAuth,requireRole("customer"),async c=>{
 c.header("Cache-Control","private, no-store");
 if(inPractice())return c.json({receipts:[]});
 try{return c.json(await listOwnGroupReceipts(c.get("user").sub));}catch(error){return fail(c,error);}
});
const refundReason=z.object({reason:z.string().trim().min(8).max(600)}).strict();
clarionGroupsRoutes.get("/clarion/groups/refunds",requireAuth,requireRole("customer"),async c=>{c.header("Cache-Control","private, no-store");try{return c.json(await listRefunds(c.get("user").sub));}catch(e){return fail(c,e);}});
clarionGroupsRoutes.post("/clarion/groups/refunds/:id/request",requireAuth,requireRole("customer"),async c=>{try{const p=refundReason.safeParse(await c.req.json());if(!p.success)return c.json({error:"invalid_reason"},400);return c.json(await requestRefund(c.get("user").sub,c.req.param("id")!,p.data.reason));}catch(e){return fail(c,e);}});
clarionGroupsRoutes.post("/clarion/groups/refunds/:id/consent",requireAuth,requireRole("customer"),async c=>{try{const p=z.object({amountUgx:z.number().int().positive(),confirm:z.literal(true)}).strict().safeParse(await c.req.json());if(!p.success)return c.json({error:"explicit_consent_required"},400);return c.json(await consentRefund(c.get("user").sub,c.req.param("id")!,p.data.amountUgx));}catch(e){return fail(c,e);}});
clarionGroupsRoutes.get("/admin/channels/group-refunds",requireAuth,requireRole("admin"),requirePermission("payments.manage"),async c=>{c.header("Cache-Control","private, no-store");try{return c.json(await listRefunds(null));}catch(e){return fail(c,e);}});
clarionGroupsRoutes.post("/admin/channels/group-refunds/:id",requireAuth,requireRole("admin"),requirePermission("payments.manage"),async c=>{try{const p=refundReason.safeParse(await c.req.json());if(!p.success)return c.json({error:"invalid_reason"},400);return c.json(await executeGroupRefund(c.get("user").sub,c.req.param("id")!,p.data.reason));}catch(e){return fail(c,e);}});
async function notifyGroupUsers(userIds: string[], groupId: string, type: string, actorId: string | null, targetKind: string | null = null, targetId: string | null = null) {
  if (!userIds.length || !(await hasTable("clarion_group_notifications"))) return;
  const unique = [...new Set(userIds.filter(Boolean))];
  if (!unique.length) return;
  await executeBatch(unique.map(uid => ({
    sql: "INSERT INTO clarion_group_notifications(id,user_id,group_id,type,actor_id,target_kind,target_id) VALUES(?,?,?,?,?,?,?)",
    args: [newId("gnotif"), uid, groupId, type, actorId, targetKind, targetId],
  })));
}

clarionGroupsRoutes.get("/clarion/groups/invites", requireAuth, guarded(async c => {
  const userId = c.get("user").sub;
  if (!(await hasTable("clarion_group_invites"))) return c.json({ invites: [] });
  const env = await getPlatformEnvironment(), profileTable = await policyReady();
  if (env === "sandbox" && !profileTable) throw denied();
  const rows = await db.execute({
    sql: `SELECT i.group_id, i.invited_by, i.created_at, g.name AS group_name, g.admission, u.name AS inviter_name${profileTable ? ", p.cover" : ""}
          FROM clarion_group_invites i
          JOIN clarion_groups g ON g.id=i.group_id
          LEFT JOIN users u ON u.id=i.invited_by
          ${profileTable ? "LEFT JOIN clarion_group_profiles p ON p.group_id=g.id" : ""}
          WHERE i.user_id=? AND i.status='pending' AND g.status='active'
          ${profileTable ? "AND COALESCE(p.environment,'live')=?" : ""}
          ORDER BY i.created_at DESC LIMIT 50`,
    args: profileTable ? [userId, env] : [userId],
  });
  return c.json({ invites: rows.rows });
}));

clarionGroupsRoutes.post("/clarion/groups/invites/accept", requireAuth, guarded(async c => {
  const parsed = z.object({ groupId: id }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_invite" }, 400);
  if (!(await hasTable("clarion_group_invites"))) throw denied();
  const userId = c.get("user").sub, { groupId } = parsed.data;
  const g = await group(groupId);
  const inv = (await db.execute({ sql: "SELECT 1 FROM clarion_group_invites WHERE group_id=? AND user_id=? AND status='pending' LIMIT 1", args: [g.id, userId] })).rows[0];
  if (!inv) throw denied();
  const existing = await membership(g.id, userId);
  if (existing?.status === "removed") throw denied();
  await executeBatch([
    { sql: "UPDATE clarion_group_invites SET status='accepted' WHERE group_id=? AND user_id=? AND status='pending'", args: [g.id, userId] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'member','free','active') ON CONFLICT(group_id,user_id) DO UPDATE SET status='active',joined_at=datetime('now') WHERE status!='removed'", args: [g.id, userId] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'invite_accepted')", args: [newId("gaudit"), g.id, userId, userId] },
  ]);
  return c.json({ ok: true, status: "active" });
}));

clarionGroupsRoutes.post("/clarion/groups/invites/decline", requireAuth, guarded(async c => {
  const parsed = z.object({ groupId: id }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_invite" }, 400);
  if (!(await hasTable("clarion_group_invites"))) throw denied();
  const userId = c.get("user").sub, { groupId } = parsed.data;
  await db.execute({ sql: "UPDATE clarion_group_invites SET status='revoked' WHERE group_id=? AND user_id=? AND status='pending'", args: [groupId, userId] });
  return c.json({ ok: true });
}));

clarionGroupsRoutes.get("/clarion/groups/notifications", requireAuth, guarded(async c => {
  const userId = c.get("user").sub;
  if (!(await notificationsReady())) return c.json({ notifications: [], unreadCount: 0, available: false });
  const env = await getPlatformEnvironment(), profileTable = await policyReady();
  if (env === "sandbox" && !profileTable) throw denied();
  const rows = await db.execute({
    sql: `SELECT n.id, n.group_id, n.type, n.actor_id, n.target_kind, n.target_id, n.read_at, n.created_at,
                 g.name AS group_name, u.name AS actor_name
          FROM clarion_group_notifications n
          JOIN clarion_groups g ON g.id=n.group_id
          LEFT JOIN users u ON u.id=n.actor_id
          ${profileTable ? "LEFT JOIN clarion_group_profiles p ON p.group_id=g.id" : ""}
          WHERE n.user_id=? AND g.status='active'
          ${profileTable ? "AND COALESCE(p.environment,'live')=?" : ""}
          ORDER BY n.created_at DESC LIMIT 60`,
    args: profileTable ? [userId, env] : [userId],
  });
  const unreadCount = rows.rows.filter(r => !r.read_at).length;
  return c.json({ notifications: rows.rows, unreadCount, available: true });
}));

clarionGroupsRoutes.post("/clarion/groups/notifications/read", requireAuth, guarded(async c => {
  const parsed = z.object({ ids: z.array(id).max(100).optional() }).strict().safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_request" }, 400);
  if (!(await notificationsReady())) return c.json({ error: "notifications_unavailable", message: "Notifications are currently unavailable." }, 503);
  const userId = c.get("user").sub;
  const ids = parsed.data.ids;
  const env = await getPlatformEnvironment(), profileTable = await policyReady();
  if (env === "sandbox" && !profileTable) throw denied();
  const envFilter = profileTable ? " AND group_id IN(SELECT g.id FROM clarion_groups g LEFT JOIN clarion_group_profiles p ON p.group_id=g.id WHERE g.status='active' AND COALESCE(p.environment,'live')=?)" : "";
  const envArgs = profileTable ? [env] : [];
  if (ids && ids.length > 0) {
    const placeholders = ids.map(() => "?").join(",");
    await db.execute({ sql: `UPDATE clarion_group_notifications SET read_at=datetime('now') WHERE user_id=? AND read_at IS NULL AND id IN (${placeholders})${envFilter}`, args: [userId, ...ids, ...envArgs] });
  } else {
    await db.execute({ sql: "UPDATE clarion_group_notifications SET read_at=datetime('now') WHERE user_id=? AND read_at IS NULL" + envFilter, args: [userId, ...envArgs] });
  }
  return c.json({ ok: true });
}));

clarionGroupsRoutes.get("/clarion/groups/:groupId/preview", guarded(async c => {
  const g = await group(c.req.param("groupId")!);
  if (g.admission === "private") throw denied();
  const profile = await policyReady() ? (await db.execute({ sql: "SELECT cover FROM clarion_group_profiles WHERE group_id=?", args: [g.id] })).rows[0] : null;
  const countRow = (await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_members WHERE group_id=? AND status='active'", args: [g.id] })).rows[0];
  let paidTiers: { tier: string; price_ugx: number; period_days: number; benefits: string }[] = [];
  if (await paidGroupsReady()) {
    const plans = await db.execute({ sql: "SELECT tier, price_ugx, period_days, benefits FROM clarion_group_tier_plans WHERE group_id=? AND enabled=1 ORDER BY tier", args: [g.id] });
    paidTiers = plans.rows.map(r => ({ tier: String(r.tier), price_ugx: Number(r.price_ugx), period_days: Number(r.period_days), benefits: String(r.benefits ?? "") }));
  }
  return c.json({
    preview: {
      id: g.id,
      name: g.name,
      description: g.description,
      cover: profile?.cover ?? null,
      admission: g.admission,
      memberCount: Number(countRow?.n ?? 0),
      paidTiers,
    },
  });
}));

clarionGroupsRoutes.get("/clarion/groups/:groupId", requireAuth, guarded(async c => {
  const userId = c.get("user").sub, groupId = c.req.param("groupId")!;
  const { g, m } = await active(groupId, userId);
  const cfg=await ready();
  const hasPickup = await hasColumn("clarion_group_posts", "pickup_date");
  const hasPickupLocation = await hasColumn("clarion_group_posts", "offer_pickup_location");
  const hasCollected = await hasColumn("clarion_group_posts", "offer_collected");
  const hasLikes = await likesReady();
  const hasHandover = await handoverReady();
  const hasNotif = await notificationsReady();
  const [messages, posts, members, votes, reservations, likes, handovers] = await Promise.all([
    db.execute({ sql: "SELECT x.id,x.user_id,u.name AS author_name,x.body,x.created_at FROM clarion_group_messages x JOIN users u ON u.id=x.user_id WHERE x.group_id=? AND x.status='visible' ORDER BY x.created_at DESC,x.id DESC LIMIT 100", args: [g.id] }),
    db.execute({ sql: `SELECT p.id,p.kind,p.title,p.body,p.thumbnail,p.visibility_tier,p.comment_tier,p.options_json,p.offer_quantity,p.offer_reserved${hasPickup ? ",p.pickup_date,p.pickup_time" : ""}${hasPickupLocation ? ",p.offer_pickup_location" : ""}${hasCollected ? ",p.offer_collected" : ""},p.created_at,p.author_id,u.name AS author_name FROM clarion_group_posts p JOIN users u ON u.id=p.author_id WHERE p.group_id=? AND p.status='visible' AND (p.visibility_tier IN (?, 'free') OR (?='vip' AND p.visibility_tier='standard') OR p.author_id=? OR ?='owner') ORDER BY (p.kind='offer') DESC,p.created_at DESC,p.id DESC LIMIT 100`, args: [g.id,m.tier,m.tier,userId,m.role] }),
    (cfg.allowMemberListVisible && g.member_list_visible) || rank[m.role] >= rank.moderator ? db.execute({ sql: `SELECT m.user_id,u.name AS member_name,m.role,${await groupTierSql()} AS tier,m.status FROM clarion_group_members m JOIN users u ON u.id=m.user_id WHERE m.group_id=? ${rank[m.role] >= rank.moderator ? "" : "AND m.status='active'"} ORDER BY m.joined_at LIMIT 100`, args: [g.id] }) : Promise.resolve({ rows: [] }),
    db.execute({ sql: "SELECT v.post_id,v.option_index FROM clarion_group_votes v JOIN clarion_group_posts p ON p.id=v.post_id WHERE p.group_id=? AND v.user_id=?", args: [g.id, userId] }),
    db.execute({ sql: "SELECT r.post_id,r.status FROM clarion_group_reservations r JOIN clarion_group_posts p ON p.id=r.post_id WHERE p.group_id=? AND r.user_id=?", args: [g.id, userId] }),
    hasLikes ? db.execute({ sql: "SELECT l.post_id, COUNT(*) AS n, MAX(CASE WHEN l.user_id=? THEN 1 ELSE 0 END) AS liked FROM clarion_group_post_likes l JOIN clarion_group_posts p ON p.id=l.post_id WHERE p.group_id=? GROUP BY l.post_id", args: [userId, g.id] }) : Promise.resolve({ rows: [] }),
    hasHandover ? db.execute({ sql: "SELECT h.post_id, h.handover_status FROM clarion_group_reservation_handovers h JOIN clarion_group_posts p ON p.id=h.post_id WHERE p.group_id=? AND h.user_id=?", args: [g.id, userId] }) : Promise.resolve({ rows: [] }),
  ]);
  const myVotes = new Map(votes.rows.map(v => [v.post_id, v.option_index]));
  const myReservations = new Map(reservations.rows.map(r => [r.post_id, r.status]));
  const myHandovers = new Map(handovers.rows.map(h => [h.post_id, String(h.handover_status)]));
  const likeMap = new Map(likes.rows.map(l => [l.post_id, { count: Number(l.n ?? 0), liked: Number(l.liked ?? 0) > 0 }]));
  const profile = await policyReady() ? (await db.execute({sql:"SELECT cover FROM clarion_group_profiles WHERE group_id=?",args:[g.id]})).rows[0] : null;
  const tally=(await db.execute({sql:"SELECT v.post_id,v.option_index,COUNT(*) AS n FROM clarion_group_votes v JOIN clarion_group_posts p ON p.id=v.post_id WHERE p.group_id=? AND p.status='visible' GROUP BY v.post_id,v.option_index",args:[g.id]})).rows;
  // Membership may have been revoked while reads were in flight; recheck before returning any private data.
  const current=await active(groupId,userId);
  if (current.m.tier!==m.tier || current.m.role!==m.role) throw denied();
  return c.json({billingAvailable:await billingSchemaReady(),paidTiersReady:await paidGroupsReady(),complimentaryTiersAllowed:cfg.allowComplimentaryTiers,heldReservations:reservations.rows.filter(r=>r.status==="reserved"&&myHandovers.get(r.post_id)!=="collected"&&!posts.rows.some(p=>p.id===r.post_id)).map(r=>String(r.post_id)),group: { id:g.id,name:g.name,description:g.description,admission:g.admission,publishRole:g.publish_role,memberListVisible:!!g.member_list_visible,cover:profile?.cover??null }, me:m, messages:messages.rows, posts:posts.rows.map(p=>{const pr=p as Record<string,unknown>;const myRes=myReservations.get(p.id)??null;const canSeeLocation=rank[m.role]>=rank.moderator||p.author_id===userId||myRes==="reserved";const {offer_pickup_location: _privatePickup, ...publicPost}=p;return {...publicPost,pickup_date:pr.pickup_date??null,pickup_time:pr.pickup_time??null,pickup_location:canSeeLocation?(pr.offer_pickup_location??null):null,offer_collected:Number(pr.offer_collected??0),my_handover_status:myHandovers.get(p.id)??(myRes==="reserved"?"reserved":null),like_count:likeMap.get(p.id)?.count??0,liked_by_me:likeMap.get(p.id)?.liked??false,my_vote:myVotes.get(p.id)??null,my_reservation:myRes,canComment:cfg.allowComments&&p.comment_tier!=="off"&&tierRank[m.tier]>=tierRank[p.comment_tier as Tier],poll_results:p.kind==="poll"?tally.filter(t=>t.post_id===p.id).map(t=>({option:Number(t.option_index),votes:Number(t.n)})):[]};}),members:members.rows,policy:{allowedAdmissions:cfg.allowedAdmissions,allowedPublishRoles:cfg.allowedPublishRoles,allowMemberListVisible:cfg.allowMemberListVisible,allowComments:cfg.allowComments,profilesReady:await policyReady(),reportsReady:await reportsReady(),likesReady:hasLikes,notificationsReady:hasNotif,handoverReady:hasHandover} });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/join", requireAuth, guarded(async c => {
  const g = await group(c.req.param("groupId")!), userId = c.get("user").sub;
  const m = await membership(g.id,userId);
  if(g.admission==="private" && m?.status!=="active"){
    if(m?.status!=="pending"||!await hasTable("clarion_group_invites"))throw denied();
    try{await executeBatch([
      {sql:"UPDATE clarion_group_invites SET status='accepted' WHERE group_id=? AND user_id=? AND status='pending'",args:[g.id,userId]},requireChangedRow,
      {sql:"UPDATE clarion_group_members SET status='active' WHERE group_id=? AND user_id=? AND status='pending' AND EXISTS(SELECT 1 FROM clarion_groups WHERE id=? AND status='active' AND admission='private')",args:[g.id,userId,g.id]},requireChangedRow,
      {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'invite_accepted')",args:[newId("gaudit"),g.id,userId]},
    ]);}catch{throw denied();}
    return c.json({status:"active"});
  }
  if (m?.status === "removed") throw denied();
  if (m?.status === "active") return c.json({ status: "active" });
  const status = g.admission === "approval" ? "pending" : "active";
  await db.execute({ sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'member','free',?) ON CONFLICT(group_id,user_id) DO UPDATE SET status=excluded.status WHERE clarion_group_members.status='pending'", args: [g.id, userId, status] });
  await audit(g.id, userId, status === "active" ? "joined" : "requested");
  return c.json({ status });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/members/:userId", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { g, m } = await moderator(groupId, actor);
  const target = c.req.param("userId")!;
  if (!id.safeParse(target).success || target === g.owner_id) throw denied();
  const parsed = z.object({ action: z.enum(["approve", "remove", "add_private", "set_role","set_tier"]), role: role.exclude(["owner"]).default("member"),tier:tier.default("free") }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_action" }, 400);
  const currentTarget=await membership(g.id,target);
  if (m.role!=="owner" && currentTarget && rank[currentTarget.role]>=rank[m.role]) throw denied();
  if (parsed.data.action === "add_private" && (g.admission !== "private" || m.role !== "owner")) throw denied();
  if(parsed.data.action==="set_tier"){
    if(m.role!=="owner"||(!(await ready()).allowComplimentaryTiers&&parsed.data.tier!=="free"))throw denied();
    const r=await db.execute({sql:"UPDATE clarion_group_members SET tier=? WHERE group_id=? AND user_id=? AND status='active'",args:[parsed.data.tier,g.id,target]});if(!r.rowsAffected)throw denied();
  } else if (parsed.data.action === "set_role") {
    if (m.role !== "owner") throw denied();
    const r = await db.execute({ sql: "UPDATE clarion_group_members SET role=? WHERE group_id=? AND user_id=? AND status='active'", args: [parsed.data.role, g.id, target] });
    if (!r.rowsAffected) throw denied();
  } else if (parsed.data.action === "add_private") {
    if (!(await findActiveUserWithRoleById(target,"customer")) || currentTarget?.status==="active") throw denied();
    if(!await hasTable("clarion_group_invites"))return c.json({error:"invites_unavailable"},503);
    await executeBatch([
      {sql:"INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'member','free','pending') ON CONFLICT(group_id,user_id) DO UPDATE SET role='member',tier='free',status='pending' WHERE status!='active'",args:[g.id,target]},requireChangedRow,
      {sql:"INSERT INTO clarion_group_invites(group_id,user_id,invited_by,status) VALUES(?,?,?,'pending') ON CONFLICT(group_id,user_id) DO UPDATE SET invited_by=excluded.invited_by,status='pending',created_at=CURRENT_TIMESTAMP",args:[g.id,target,actor]},
    ]);
  } else if (parsed.data.action === "approve") {
    if (g.admission==="private") throw denied();
    const r = await db.execute({ sql: "UPDATE clarion_group_members SET status='active' WHERE group_id=? AND user_id=? AND status='pending'", args: [g.id, target] });
    if (!r.rowsAffected) throw denied();
  } else {
    await executeBatch([
      { sql: "UPDATE clarion_group_members SET status='removed' WHERE group_id=? AND user_id=? AND status!='removed'", args: [g.id, target] },
      requireChangedRow,
      { sql: "UPDATE clarion_group_posts SET offer_reserved=offer_reserved-(SELECT COUNT(*) FROM clarion_group_reservations r WHERE r.post_id=clarion_group_posts.id AND r.user_id=? AND r.status='reserved') WHERE group_id=? AND kind='offer'", args: [target, g.id] },
      { sql: "UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='reserved' AND post_id IN (SELECT id FROM clarion_group_posts WHERE group_id=?)", args: [target, g.id] },
      ...(await hasTable("clarion_group_invites")?[{sql:"UPDATE clarion_group_invites SET status='revoked' WHERE group_id=? AND user_id=?",args:[g.id,target]}]:[]),
    ]).catch(async error => {
      const current = await membership(g.id, target);
      if (!current || current.status === "removed") throw denied();
      throw error;
    });
  }
  await audit(g.id, actor, parsed.data.action, target);
  return c.json({ ok: true });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/messages", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  await active(groupId, actor);
  const parsed = z.object({ body: z.string().trim().min(1).max(1000),requestId:z.string().regex(/^[a-zA-Z0-9_-]{12,64}$/).optional() }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_message" }, 400);
  const allowed=await consume(`clarion-group-chat:${actor}`,(await ready()).chatPerMinute,60);
  if(!allowed.allowed)return tooManyRequests(c,allowed,"Too many chat messages. Try again shortly.");
  const digest=parsed.data.requestId?Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(`group:${groupId}:actor:${actor}:request:${parsed.data.requestId}`)))).map(x=>x.toString(16).padStart(2,"0")).join(""):null;
  const messageId=digest?`gmsg_${digest}`:newId("gmsg");
  const r=await db.execute({sql:"INSERT INTO clarion_group_messages(id,group_id,user_id,body) SELECT ?,g.id,m.user_id,? FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id WHERE g.id=? AND g.status='active' AND m.user_id=? AND m.status='active' ON CONFLICT(id) DO NOTHING",args:[messageId,parsed.data.body,groupId,actor]});
  if(!r.rowsAffected){const old=(await db.execute({sql:"SELECT body FROM clarion_group_messages WHERE id=? AND group_id=? AND user_id=?",args:[messageId,groupId,actor]})).rows[0];if(old?.body===parsed.data.body){await active(groupId,actor);return c.json({id:messageId,replay:true});}throw denied();}
  return c.json({ id: messageId }, 201);
}));
const pickupDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional();
const pickupTimeSchema = z.enum(["morning", "afternoon", "evening"]).nullable().optional();
const pickupLocationSchema = z.string().trim().max(300).nullable().optional();
const createPost = z.object({ kind: z.enum(["article", "announcement", "poll", "offer"]), title: z.string().trim().min(2).max(120), body: z.string().trim().min(1).max(4000), thumbnail: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/).max(500).nullable().default(null), visibilityTier: tier.default("free"), commentTier: z.union([tier, z.literal("off")]).default("free"), options: z.array(z.string().trim().min(1).max(80)).min(2).max(6).optional(), quantity: z.number().int().positive().optional(), pickupDate: pickupDateSchema, pickupTime: pickupTimeSchema, pickupLocation: pickupLocationSchema }).strict();
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { g, m } = await active(groupId, actor);
  if (rank[m.role] < rank[g.publish_role]) throw denied();
  const parsed = createPost.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_post" }, 400);
  const b = parsed.data;
  await validateGroupMedia(b.thumbnail,actor);
  if (b.commentTier !== "off" && !(await ready()).allowComments) return c.json({ error: "comments_off" }, 403);
  if ((b.visibilityTier!=="free"||(b.commentTier!=="free"&&b.commentTier!=="off")) && !((await ready()).allowComplimentaryTiers||await paidGroupsReady())) return c.json({error:"paid_tiers_off"},409);
  if (b.kind === "poll" && (!b.options || new Set(b.options.map(s => s.toLowerCase())).size !== b.options.length)) return c.json({ error: "invalid_poll" }, 400);
  if (b.kind === "offer" && (m.role !== "owner" || !b.quantity || b.quantity > (await ready()).maxOfferQuantity)) return c.json({ error: "invalid_offer" }, 400);
  const postId = newId("gpost");
  const hasPickup = await hasColumn("clarion_group_posts", "pickup_date");
  const hasPickupLocation = await hasColumn("clarion_group_posts", "offer_pickup_location");
  const pickupDate = b.kind === "offer" ? (b.pickupDate ?? null) : null;
  const pickupTime = b.kind === "offer" ? (b.pickupTime ?? null) : null;
  const pickupLocation = b.kind === "offer" ? (b.pickupLocation?.trim() || null) : null;
  if (pickupLocation && !(hasPickup && hasPickupLocation)) return c.json({error:"handover_unavailable",message:"Private pickup location storage is currently unavailable."},503);
  await executeBatch([
    hasPickup && hasPickupLocation
      ? { sql: "INSERT INTO clarion_group_posts(id,group_id,author_id,kind,title,body,thumbnail,visibility_tier,comment_tier,options_json,offer_quantity,pickup_date,pickup_time,offer_pickup_location) SELECT ?,g.id,m.user_id,?,?,?,?,?,?,?,?,?,?,? FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND g.status='active' AND m.status='active' AND m.role=? AND g.publish_role=?", args:[postId,b.kind,b.title,b.body,b.thumbnail,b.visibilityTier,b.commentTier,b.kind==="poll"?JSON.stringify(b.options):null,b.kind==="offer"?b.quantity??null:null,pickupDate,pickupTime,pickupLocation,g.id,actor,m.role,g.publish_role] }
      : hasPickup
      ? { sql: "INSERT INTO clarion_group_posts(id,group_id,author_id,kind,title,body,thumbnail,visibility_tier,comment_tier,options_json,offer_quantity,pickup_date,pickup_time) SELECT ?,g.id,m.user_id,?,?,?,?,?,?,?,?,?,? FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND g.status='active' AND m.status='active' AND m.role=? AND g.publish_role=?", args:[postId,b.kind,b.title,b.body,b.thumbnail,b.visibilityTier,b.commentTier,b.kind==="poll"?JSON.stringify(b.options):null,b.kind==="offer"?b.quantity??null:null,pickupDate,pickupTime,g.id,actor,m.role,g.publish_role] }
      : { sql: "INSERT INTO clarion_group_posts(id,group_id,author_id,kind,title,body,thumbnail,visibility_tier,comment_tier,options_json,offer_quantity) SELECT ?,g.id,m.user_id,?,?,?,?,?,?,?,? FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND g.status='active' AND m.status='active' AND m.role=? AND g.publish_role=?", args:[postId,b.kind,b.title,b.body,b.thumbnail,b.visibilityTier,b.commentTier,b.kind==="poll"?JSON.stringify(b.options):null,b.kind==="offer"?b.quantity??null:null,g.id,actor,m.role,g.publish_role] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'post_created')", args: [newId("gaudit"), g.id, actor, postId] },
  ]);
  const activeMembers = (await db.execute({ sql: "SELECT user_id FROM clarion_group_members WHERE group_id=? AND status='active' AND user_id!=? LIMIT 100", args: [g.id, actor] })).rows;
  await notifyGroupUsers(activeMembers.map(r => String(r.user_id)), g.id, "new_post", actor, "post", postId);
  return c.json({ id: postId }, 201);
}));

clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/like", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, postId);
  if (m.role !== "owner" && post.author_id !== actor && tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  if (!(await likesReady())) return c.json({ error: "likes_unavailable", message: "Post likes are currently unavailable." }, 503);
  await db.execute({ sql: "INSERT OR IGNORE INTO clarion_group_post_likes(post_id,user_id) VALUES(?,?)", args: [post.id, actor] });
  const row = (await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_post_likes WHERE post_id=?", args: [post.id] })).rows[0];
  return c.json({ ok: true, liked: true, like_count: Number(row?.n ?? 0) });
}));

clarionGroupsRoutes.delete("/clarion/groups/:groupId/posts/:postId/like", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, postId);
  if (m.role !== "owner" && post.author_id !== actor && tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  if (!(await likesReady())) return c.json({ error: "likes_unavailable", message: "Post likes are currently unavailable." }, 503);
  await db.execute({ sql: "DELETE FROM clarion_group_post_likes WHERE post_id=? AND user_id=?", args: [post.id, actor] });
  const row = (await db.execute({ sql: "SELECT COUNT(*) AS n FROM clarion_group_post_likes WHERE post_id=?", args: [post.id] })).rows[0];
  return c.json({ ok: true, liked: false, like_count: Number(row?.n ?? 0) });
}));

const editPost = z.object({
  title: z.string().trim().min(2).max(120).optional(),
  body: z.string().trim().min(1).max(4000).optional(),
  thumbnail: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/).max(500).nullable().optional(),
  quantity: z.number().int().positive().optional(),
  pickupDate: pickupDateSchema,
  pickupTime: pickupTimeSchema,
  pickupLocation: pickupLocationSchema,
}).strict();

clarionGroupsRoutes.patch("/clarion/groups/:groupId/posts/:postId", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, actor = c.get("user").sub;
  const { g } = await active(groupId, actor), post = await postFor(groupId, postId);
  if (post.author_id !== actor) throw denied();
  const parsed = editPost.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_post" }, 400);
  const b = parsed.data;
  if (b.thumbnail !== undefined) await validateGroupMedia(b.thumbnail, actor);
  if (b.quantity !== undefined) {
    if (post.kind !== "offer") return c.json({ error: "invalid_post" }, 400);
    if (b.quantity < post.offer_reserved) return c.json({ error: "below_reserved" }, 409);
    if (b.quantity > (await ready()).maxOfferQuantity) return c.json({ error: "invalid_offer" }, 400);
  }
  const hasPickup = await hasColumn("clarion_group_posts", "pickup_date");
  const hasPickupLocation = await hasColumn("clarion_group_posts", "offer_pickup_location");
  const sets: string[] = [];
  const args: (string | number | null)[] = [];
  if (b.title !== undefined) { sets.push("title=?"); args.push(b.title); }
  if (b.body !== undefined) { sets.push("body=?"); args.push(b.body); }
  if (b.thumbnail !== undefined) { sets.push("thumbnail=?"); args.push(b.thumbnail); }
  if (b.quantity !== undefined) { sets.push("offer_quantity=?"); args.push(b.quantity); }
  if (hasPickup && post.kind === "offer") {
    if (b.pickupDate !== undefined) { sets.push("pickup_date=?"); args.push(b.pickupDate ?? null); }
    if (b.pickupTime !== undefined) { sets.push("pickup_time=?"); args.push(b.pickupTime ?? null); }
  }
  if (!hasPickupLocation && post.kind === "offer" && b.pickupLocation !== undefined && b.pickupLocation !== null) return c.json({error:"handover_unavailable",message:"Private pickup location storage is currently unavailable."},503);
  if (hasPickupLocation && post.kind === "offer" && b.pickupLocation !== undefined) {
    sets.push("offer_pickup_location=?"); args.push(b.pickupLocation?.trim() || null);
  }
  if (!sets.length) return c.json({ ok: true });
  args.push(post.id, g.id);
  if (b.quantity !== undefined) args.push(b.quantity);
  await executeBatch([
    { sql: `UPDATE clarion_group_posts SET ${sets.join(",")} WHERE id=? AND group_id=? AND status='visible'${b.quantity !== undefined ? " AND offer_reserved<=?" : ""}`, args },
    requireChangedRow,
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'post_edited')", args: [newId("gaudit"), g.id, actor, post.id] },
  ]);
  return c.json({ ok: true });
}));

clarionGroupsRoutes.delete("/clarion/groups/:groupId/posts/:postId", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, actor = c.get("user").sub;
  const { g, m } = await active(groupId, actor), post = await postFor(groupId, postId);
  if (post.author_id !== actor && rank[m.role] < rank.moderator) throw denied();
  await executeBatch([
    { sql: "UPDATE clarion_group_posts SET status='hidden' WHERE id=? AND group_id=?", args: [post.id, g.id] },
    ...(post.kind === "offer" ? await releaseHiddenOffer(g.id, post.id) : []),
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'post_deleted')", args: [newId("gaudit"), g.id, actor, post.id] },
  ]);
  return c.json({ ok: true });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/vote", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (post.kind !== "poll" || tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  const parsed = z.object({ option: z.number().int().min(0) }).strict().safeParse(await c.req.json().catch(() => null));
  const options = JSON.parse(post.options_json ?? "[]") as string[];
  if (!parsed.success || parsed.data.option >= options.length) return c.json({ error: "invalid_vote" }, 400);
  const r = await db.execute({ sql: `INSERT OR IGNORE INTO clarion_group_votes(post_id,user_id,option_index) SELECT p.id,m.user_id,? FROM clarion_group_posts p JOIN clarion_group_members m ON m.group_id=p.group_id JOIN clarion_groups g ON g.id=p.group_id WHERE p.id=? AND m.user_id=? AND m.status='active' AND g.status='active' AND p.status='visible' AND (${await groupTierSql()})=?`,args:[parsed.data.option,post.id,actor,m.tier] });
  return c.json({ recorded: r.rowsAffected === 1 });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/comments", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (!(await ready()).allowComments || post.comment_tier === "off" || tierRank[m.tier] < tierRank[post.visibility_tier] || tierRank[m.tier] < tierRank[post.comment_tier as Tier]) throw denied();
  const parsed = z.object({ body: z.string().trim().min(1).max(500) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_comment" }, 400);
  const commentId = newId("gcomment");
  const inserted=await db.execute({sql:`INSERT INTO clarion_group_comments(id,post_id,user_id,body) SELECT ?,p.id,m.user_id,? FROM clarion_group_posts p JOIN clarion_group_members m ON m.group_id=p.group_id JOIN clarion_groups g ON g.id=p.group_id WHERE p.id=? AND m.user_id=? AND m.status='active' AND g.status='active' AND p.status='visible' AND (${await groupTierSql()})=?`,args:[commentId,parsed.data.body,post.id,actor,m.tier]});
  if(!inserted.rowsAffected)throw denied();
  return c.json({ id: commentId }, 201);
}));
clarionGroupsRoutes.get("/clarion/groups/:groupId/posts/:postId/comments", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (tierRank[m.tier] < tierRank[post.visibility_tier] && m.role!=="owner" && post.author_id!==actor) throw denied();
  const rows = await db.execute({ sql: "SELECT x.id,x.user_id,u.name AS author_name,x.body,x.created_at FROM clarion_group_comments x JOIN users u ON u.id=x.user_id WHERE x.post_id=? AND x.status='visible' ORDER BY x.created_at,x.id LIMIT 100", args: [post.id] });
  return c.json({ comments: rows.rows, canComment: (await ready()).allowComments && post.comment_tier !== "off" && tierRank[m.tier] >= tierRank[post.comment_tier as Tier] });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/reserve", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (post.kind !== "offer" || tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  const prior = (await db.execute({ sql: "SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?", args: [post.id, actor] })).rows[0];
  const hasHandover = await handoverReady();
  if (prior?.status === "reserved") {
    const handover = hasHandover ? (await db.execute({sql:"SELECT handover_status FROM clarion_group_reservation_handovers WHERE post_id=? AND user_id=?",args:[post.id,actor]})).rows[0] : null;
    return c.json({ result: handover?.handover_status === "collected" ? "already_collected" : "already_reserved" });
  }
  try {
    await executeBatch([
      { sql: "INSERT INTO clarion_group_reservations(post_id,user_id,status) VALUES(?,?,'reserved') ON CONFLICT(post_id,user_id) DO UPDATE SET status='reserved',updated_at=CURRENT_TIMESTAMP WHERE status='cancelled'", args: [post.id, actor] },
      requireChangedRow,
      { sql: `UPDATE clarion_group_posts SET offer_reserved=offer_reserved+1 WHERE id=? AND offer_reserved<offer_quantity AND status='visible' AND EXISTS (SELECT 1 FROM clarion_group_members m WHERE m.group_id=? AND m.user_id=? AND m.status='active' AND (${await groupTierSql()})=?) AND EXISTS(SELECT 1 FROM clarion_groups WHERE id=? AND status='active')`,args:[post.id,groupId,actor,m.tier,groupId] },
      requireChangedRow,
      ...(hasHandover ? [
        {sql:"INSERT INTO clarion_group_reservation_handovers(post_id,user_id,handover_status) VALUES(?,?,'reserved') ON CONFLICT(post_id,user_id) DO UPDATE SET handover_status='reserved',ready_at=NULL,collected_at=NULL,confirmed_by=NULL,discrepancy_note=NULL,updated_at=CURRENT_TIMESTAMP WHERE handover_status!='collected'",args:[post.id,actor]},
        requireChangedRow,
      ] : []),
      {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'reserved')",args:[newId("gaudit"),groupId,actor,post.id]},
    ]);
    return c.json({ result: "reserved" });
  } catch (error) {
    const current = await membership(groupId, actor);
    if (!current || current.status !== "active") throw denied();
    const now = (await db.execute({ sql: "SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?", args: [post.id, actor] })).rows[0];
    if (now?.status === "reserved") return c.json({ result: "already_reserved" });
    const stock = (await db.execute({ sql: "SELECT offer_quantity,offer_reserved FROM clarion_group_posts WHERE id=?", args: [post.id] })).rows[0];
    if (Number(stock?.offer_reserved) >= Number(stock?.offer_quantity)) return c.json({ result: "sold_out" });
    throw error;
  }
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/cancel-reservation", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  await active(groupId, actor);
  const post = await postFor(groupId, c.req.param("postId")!, true);
  if (post.kind !== "offer") throw denied();
  const prior = (await db.execute({ sql: "SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?", args: [post.id, actor] })).rows[0];
  if (prior?.status !== "reserved") return c.json({ result: "not_reserved" });
  const hasHandover = await handoverReady();
  const notCollected = hasHandover ? " AND NOT EXISTS(SELECT 1 FROM clarion_group_reservation_handovers h WHERE h.post_id=clarion_group_reservations.post_id AND h.user_id=clarion_group_reservations.user_id AND h.handover_status='collected')" : "";
  try {
    await executeBatch([
      { sql: "UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE post_id=? AND user_id=? AND status='reserved'" + notCollected, args: [post.id, actor] },
      requireChangedRow,
      { sql: "UPDATE clarion_group_posts SET offer_reserved=offer_reserved-1 WHERE id=? AND offer_reserved>0", args: [post.id] },
      requireChangedRow,
      ...(hasHandover ? [{sql:"INSERT INTO clarion_group_reservation_handovers(post_id,user_id,handover_status) VALUES(?,?,'cancelled') ON CONFLICT(post_id,user_id) DO UPDATE SET handover_status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE handover_status!='collected'",args:[post.id,actor]},requireChangedRow] : []),
      {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'reservation_cancelled')",args:[newId("gaudit"),groupId,actor,post.id]},
    ]);
  } catch (error) {
    const h = hasHandover ? (await db.execute({sql:"SELECT handover_status FROM clarion_group_reservation_handovers WHERE post_id=? AND user_id=?",args:[post.id,actor]})).rows[0] : null;
    if (h?.handover_status === "collected") return c.json({error:"already_collected",message:"Collected items cannot be cancelled."},409);
    const now = (await db.execute({sql:"SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?",args:[post.id,actor]})).rows[0];
    if (now?.status !== "reserved") return c.json({result:"not_reserved"});
    throw error;
  }
  return c.json({ result: "cancelled" });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/moderate", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  await moderator(groupId, actor);
  const parsed = z.object({ kind: z.enum(["message", "post", "comment"]), targetId: id }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_target" }, 400);
  const table = parsed.data.kind === "message" ? "clarion_group_messages" : parsed.data.kind === "post" ? "clarion_group_posts" : "clarion_group_comments";
  const sql = table === "clarion_group_comments" ? "UPDATE clarion_group_comments SET status='hidden' WHERE id=? AND post_id IN (SELECT id FROM clarion_group_posts WHERE group_id=?) AND status='visible'" : `UPDATE ${table} SET status='hidden' WHERE id=? AND group_id=? AND status='visible'`;
  await executeBatch([
    { sql, args: [parsed.data.targetId, groupId] },
    requireChangedRow,
    ...(parsed.data.kind==="post"?await releaseHiddenOffer(groupId,parsed.data.targetId):[]),
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,?)", args: [newId("gaudit"), groupId, actor, parsed.data.targetId, `hidden_${parsed.data.kind}`] },
  ]).catch(async error => {
    const target = await db.execute({ sql: table === "clarion_group_comments" ? "SELECT 1 FROM clarion_group_comments WHERE id=? AND status='hidden'" : `SELECT 1 FROM ${table} WHERE id=? AND group_id=? AND status='hidden'`, args: table === "clarion_group_comments" ? [parsed.data.targetId] : [parsed.data.targetId, groupId] });
    if (target.rows.length) throw denied();
    throw error;
  });
  return c.json({ ok: true });
}));

clarionGroupsRoutes.post("/clarion/groups/:groupId/settings",requireAuth,guarded(async c=>{
  const actor=c.get("user").sub,{g,m}=await active(c.req.param("groupId")!,actor);
  if(m.role!=="owner")throw denied();
  const parsed=create.safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_group"},400);
  const b=parsed.data,cfg=await ready(),profiles=await policyReady();
  const admission=b.admission??g.admission,publishRole=b.publishRole??g.publish_role,memberListVisible=b.memberListVisible??!!g.member_list_visible;
  if(!cfg.allowedAdmissions.includes(admission)||!cfg.allowedPublishRoles.includes(publishRole)||(memberListVisible&&!cfg.allowMemberListVisible))return c.json({error:"group_policy"},403);
  if(b.cover&&!profiles)return c.json({error:"profiles_unavailable"},503);
  await validateGroupMedia(b.cover,actor);
  await executeBatch([
    {sql:"UPDATE clarion_groups SET name=?,description=?,admission=?,publish_role=?,member_list_visible=? WHERE id=? AND owner_id=? AND status='active'",args:[b.name,b.description,admission,publishRole,memberListVisible?1:0,g.id,actor]},requireChangedRow,
    ...(profiles?[{sql:"INSERT INTO clarion_group_profiles(group_id,cover,environment) VALUES(?,?,?) ON CONFLICT(group_id) DO UPDATE SET cover=excluded.cover",args:[g.id,b.cover??null,await getPlatformEnvironment()]}]:[]),
    {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'settings_updated')",args:[newId("gaudit"),g.id,actor]},
  ]);
  return c.json({ok:true});
}));
const reportSchema=z.object({kind:z.enum(["message","post","comment"]),targetId:id,scope:z.enum(["group","platform"]),reason:z.string().trim().min(3).max(300)}).strict();
async function reportTarget(groupId:string,kind:"message"|"post"|"comment",targetId:string,m:Member){
  const row=(await db.execute({sql:kind==="message"?"SELECT body, 'free' AS visibility_tier FROM clarion_group_messages WHERE id=? AND group_id=? AND status='visible'":kind==="post"?"SELECT title||char(10)||body AS body,visibility_tier FROM clarion_group_posts WHERE id=? AND group_id=? AND status='visible'":"SELECT x.body,p.visibility_tier FROM clarion_group_comments x JOIN clarion_group_posts p ON p.id=x.post_id WHERE x.id=? AND p.group_id=? AND x.status='visible' AND p.status='visible'",args:[targetId,groupId]})).rows[0];
  if(!row||tierRank[m.tier]<tierRank[row.visibility_tier as Tier])throw denied();
  return String(row.body);
}
clarionGroupsRoutes.post("/clarion/groups/:groupId/report",requireAuth,guarded(async c=>{
  if(!await reportsReady())return c.json({error:"reports_unavailable"},503);
  const actor=c.get("user").sub,{g,m}=await active(c.req.param("groupId")!,actor);
  const parsed=reportSchema.safeParse(await c.req.json().catch(()=>null));
  if(!parsed.success)return c.json({error:"invalid_report"},400);
  const b=parsed.data;
  const body=await reportTarget(g.id,b.kind,b.targetId,m);
  const quota=await consume(`clarion-group-report:${actor}`,(await ready()).reportsPerHour,3600);
  if(!quota.allowed)return tooManyRequests(c,quota,"Too many reports. Try again later.");
  await db.execute({sql:"INSERT INTO clarion_group_reports(id,group_id,reporter_id,kind,target_id,scope,reason,snapshot,environment) SELECT ?,g.id,m.user_id,?,?,?,?,?,? FROM clarion_groups g JOIN clarion_group_members m ON m.group_id=g.id WHERE g.id=? AND m.user_id=? AND m.status='active' AND g.status='active' ON CONFLICT(group_id,reporter_id,kind,target_id,scope) DO NOTHING",args:[newId("greport"),b.kind,b.targetId,b.scope,b.reason,body.slice(0,4200),await getPlatformEnvironment(),g.id,actor]});
  return c.json({ok:true});
}));
async function groupReports(groupId:string,scope:"group"|"platform"){
  const result=await db.execute({sql:"SELECT id,kind,target_id,scope,reason,snapshot,status,created_at FROM clarion_group_reports WHERE group_id=? AND scope=? AND environment=? AND status='open' ORDER BY created_at DESC LIMIT 100",args:[groupId,scope,await getPlatformEnvironment()]});
  return result.rows;
}
async function releaseHiddenOffer(groupId:string,postId:string){
  const hasHandover = await handoverReady();
  const hiddenOffer = "EXISTS(SELECT 1 FROM clarion_group_posts p WHERE p.id=? AND p.group_id=? AND p.kind='offer' AND p.status='hidden')";
  const notCollected = hasHandover ? " AND NOT EXISTS(SELECT 1 FROM clarion_group_reservation_handovers h WHERE h.post_id=clarion_group_reservations.post_id AND h.user_id=clarion_group_reservations.user_id AND h.handover_status='collected')" : "";
  return [
    ...(hasHandover ? [{sql:"UPDATE clarion_group_reservation_handovers SET handover_status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE post_id=? AND handover_status IN('reserved','ready') AND " + hiddenOffer,args:[postId,postId,groupId]}] : []),
    {sql:"UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE post_id=? AND status='reserved' AND "+hiddenOffer+notCollected,args:[postId,postId,groupId]},
    {sql:"UPDATE clarion_group_posts SET offer_reserved="+(hasHandover?"(SELECT COUNT(*) FROM clarion_group_reservation_handovers h WHERE h.post_id=clarion_group_posts.id AND h.handover_status='collected')":"0")+" WHERE id=? AND group_id=? AND kind='offer' AND status='hidden'",args:[postId,groupId]},
  ];
}
async function resolveReport(reportId:string,scope:"group"|"platform",actor:string,action:"hide"|"dismiss",groupId?:string){
  const row=(await db.execute({sql:"SELECT * FROM clarion_group_reports WHERE id=? AND scope=? AND environment=? AND status='open'"+(groupId?" AND group_id=?":""),args:[reportId,scope,await getPlatformEnvironment(),...(groupId?[groupId]:[])]})).rows[0];
  if(!row)throw denied();
  const target=String(row.target_id),gId=String(row.group_id),kind=String(row.kind);
  const hideSql=kind==="message"?"UPDATE clarion_group_messages SET status='hidden' WHERE id=? AND group_id=?":kind==="post"?"UPDATE clarion_group_posts SET status='hidden' WHERE id=? AND group_id=?":"UPDATE clarion_group_comments SET status='hidden' WHERE id=? AND post_id IN(SELECT id FROM clarion_group_posts WHERE group_id=?)";
  await executeBatch([
    {sql:"UPDATE clarion_group_reports SET status=?,reviewed_by=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='open'",args:[action==="hide"?"actioned":"dismissed",actor,reportId]},requireChangedRow,
    ...(action==="hide"?[{sql:hideSql,args:[target,gId]},...(kind==="post"?await releaseHiddenOffer(gId,target):[])]:[]),
    {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,?)",args:[newId("gaudit"),gId,actor,target,`report_${scope}_${action}`]},
  ]);
}
clarionGroupsRoutes.get("/clarion/groups/:groupId/reports",requireAuth,guarded(async c=>{
  if(!await reportsReady())return c.json({error:"reports_unavailable"},503);
  const {g}=await moderator(c.req.param("groupId")!,c.get("user").sub);
  return c.json({reports:await groupReports(g.id,"group")});
}));
const resolution=z.object({action:z.enum(["hide","dismiss"])}).strict();
clarionGroupsRoutes.post("/clarion/groups/:groupId/reports/:reportId",requireAuth,guarded(async c=>{
  if(!await reportsReady())return c.json({error:"reports_unavailable"},503);
  const actor=c.get("user").sub,{g}=await moderator(c.req.param("groupId")!,actor);
  const b=resolution.safeParse(await c.req.json().catch(()=>null));if(!b.success)return c.json({error:"invalid_resolution"},400);
  await resolveReport(c.req.param("reportId")!,"group",actor,b.data.action,g.id);return c.json({ok:true});
}));
// Platform queue reveals only the reported snapshot when the reporter chose platform review.
clarionGroupsRoutes.get("/admin/channels/group-reports",requireAuth,requireRole("admin"),requirePermission("channels.view"),async c=>{
  if(inPractice()||!await reportsReady())return c.json({error:"reports_unavailable"},503);
  const result=await db.execute({sql:"SELECT r.id,r.kind,r.reason,r.snapshot,r.status,r.created_at,g.name AS group_name FROM clarion_group_reports r JOIN clarion_groups g ON g.id=r.group_id WHERE r.scope='platform' AND r.environment=? AND r.status='open' ORDER BY r.created_at DESC LIMIT 100",args:[await getPlatformEnvironment()]});
  return c.json({reports:result.rows});
});
clarionGroupsRoutes.post("/admin/channels/group-reports/:reportId",requireAuth,requireRole("admin"),requirePermission("channels.moderate"),async c=>{
  if(inPractice()||!await reportsReady())return c.json({error:"reports_unavailable"},503);
  const b=resolution.safeParse(await c.req.json().catch(()=>null));if(!b.success)return c.json({error:"invalid_resolution"},400);
  try{await resolveReport(c.req.param("reportId")!,"platform",c.get("user").sub,b.data.action);return c.json({ok:true});}catch(error){return fail(c,error);}
});

clarionGroupsRoutes.post("/clarion/groups/:groupId/leave",requireAuth,guarded(async c=>{
  const actor=c.get("user").sub,g=await group(c.req.param("groupId")!),m=await membership(g.id,actor);
  if(!m||m.role==="owner"||m.status==="removed")throw denied();
  await executeBatch([
    {sql:"DELETE FROM clarion_group_members WHERE group_id=? AND user_id=? AND role!='owner' AND status!='removed'",args:[g.id,actor]},requireChangedRow,
    {sql:"UPDATE clarion_group_posts SET offer_reserved=offer_reserved-(SELECT COUNT(*) FROM clarion_group_reservations r WHERE r.post_id=clarion_group_posts.id AND r.user_id=? AND r.status='reserved') WHERE group_id=? AND kind='offer'",args:[actor,g.id]},
    {sql:"UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='reserved' AND post_id IN(SELECT id FROM clarion_group_posts WHERE group_id=?)",args:[actor,g.id]},
    ...(await hasTable("clarion_group_invites")?[{sql:"UPDATE clarion_group_invites SET status='revoked' WHERE group_id=? AND user_id=?",args:[g.id,actor]}]:[]),
    {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'left')",args:[newId("gaudit"),g.id,actor]},
  ]);
  return c.json({ok:true});
}));

clarionGroupsRoutes.get("/clarion/groups/:groupId/billing",requireAuth,guarded(async c=>{
  await active(c.req.param("groupId")!,c.get("user").sub);
  return c.json(await readGroupBilling(c.req.param("groupId")!,c.get("user").sub));
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/billing/plan",requireAuth,guarded(async c=>{
  await active(c.req.param("groupId")!,c.get("user").sub);
  return c.json(await saveGroupPlan(c.req.param("groupId")!,c.get("user").sub,await c.req.json().catch(()=>null)));
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/billing/:membershipId/cancel",requireAuth,guarded(async c=>{
  await active(c.req.param("groupId")!,c.get("user").sub);
  return c.json(await cancelGroupMembership(c.req.param("groupId")!,c.get("user").sub,c.req.param("membershipId")!));
}));

clarionGroupsRoutes.get("/clarion/groups/:groupId/invites", requireAuth, guarded(async c => {
  const { g } = await moderator(c.req.param("groupId")!, c.get("user").sub);
  if (!(await hasTable("clarion_group_invites"))) return c.json({ invites: [] });
  const rows = await db.execute({
    sql: "SELECT i.user_id, u.name AS user_name, i.invited_by, i.created_at FROM clarion_group_invites i LEFT JOIN users u ON u.id=i.user_id WHERE i.group_id=? AND i.status='pending' ORDER BY i.created_at DESC LIMIT 100",
    args: [g.id],
  });
  return c.json({ invites: rows.rows });
}));

clarionGroupsRoutes.post("/clarion/groups/:groupId/invites", requireAuth, guarded(async c => {
  const actor = c.get("user").sub;
  const { g } = await moderator(c.req.param("groupId")!, actor);
  if (!(await hasTable("clarion_group_invites"))) return c.json({ error: "invites_unavailable" }, 503);
  const limit = await consume(`clarion-group-invite:${actor}`, 30, 3600);
  if (!limit.allowed) return tooManyRequests(c, limit, "Too many invites. Try again shortly.");
  const parsed = z.object({ userIds: z.array(id).min(1).max(25) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_invites" }, 400);
  const invited: string[] = [];
  for (const uid of parsed.data.userIds) {
    if (uid === actor) continue;
    const u = await findActiveUserWithRoleById(uid, "customer");
    if (!u) continue;
    const existing = await membership(g.id, uid);
    if (existing?.status === "active" || existing?.status === "removed") continue;
    await db.execute({
      sql: "INSERT INTO clarion_group_invites(group_id,user_id,invited_by,status) VALUES(?,?,?,'pending') ON CONFLICT(group_id,user_id) DO UPDATE SET invited_by=excluded.invited_by,status='pending',created_at=datetime('now')",
      args: [g.id, uid, actor],
    });
    invited.push(uid);
  }
  if (invited.length) {
    await db.execute({ sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'invited')", args: [newId("gaudit"), g.id, actor] });
    await notifyGroupUsers(invited, g.id, "invite", actor, "group", g.id);
  }
  return c.json({ ok: true, invited });
}));

clarionGroupsRoutes.post("/clarion/groups/:groupId/archive", requireAuth, guarded(async c => {
  const actor = c.get("user").sub;
  const { g, m } = await active(c.req.param("groupId")!, actor);
  if (m.role !== "owner") throw denied();
  const env = await getPlatformEnvironment();
  const hasPaid = await hasTable("clarion_group_paid_memberships"), hasRefunds = await refundsSchemaReady();
  if (hasRefunds && !hasPaid) return c.json({error:"billing_unavailable",message:"Membership obligations cannot be verified."},503);
  const refundFilter = hasRefunds ? " AND NOT EXISTS(SELECT 1 FROM clarion_group_refunds r WHERE r.membership_id=x.id AND r.status='refunded')" : "";
  const paidQuery = "SELECT 1 FROM clarion_group_paid_memberships x WHERE x.group_id=? AND x.environment=? AND datetime(x.current_period_end)>datetime('now')" + refundFilter;
  const refundQuery = "SELECT 1 FROM clarion_group_refunds r JOIN clarion_group_paid_memberships x ON x.id=r.membership_id WHERE x.group_id=? AND x.environment=? AND r.status IN('requested','consented')";
  const obligations = async () => {
    if (hasPaid && (await db.execute({sql:paidQuery,args:[g.id,env]})).rows.length) return "active_paid_memberships";
    if (hasRefunds && (await db.execute({sql:refundQuery,args:[g.id,env]})).rows.length) return "pending_group_refunds";
    return null;
  };
  const blocked = (error:string) => c.json({error,message:error==="active_paid_memberships"?"Cannot archive while paid memberships are active.":"Cannot archive while membership refunds are unresolved."},409);
  const reason=await obligations();
  if(reason) return blocked(reason);
  const archiveArgs=[g.id,actor,...(hasPaid?[g.id,env]:[]),...(hasRefunds?[g.id,env]:[])];
  try {
    await executeBatch([
      {sql:"UPDATE clarion_groups SET status='closed' WHERE id=? AND owner_id=? AND status='active'"+(hasPaid?" AND NOT EXISTS("+paidQuery+")":"")+(hasRefunds?" AND NOT EXISTS("+refundQuery+")":""),args:archiveArgs},
      requireChangedRow,
      {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'archived')",args:[newId("gaudit"),g.id,actor]},
    ]);
  } catch(error) {
    const raced=await obligations();
    if(raced)return blocked(raced);
    throw error;
  }
  return c.json({ ok: true });
}));

clarionGroupsRoutes.get("/clarion/groups/:groupId/posts/:postId/handover", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, actor = c.get("user").sub;
  const { g } = await moderator(groupId, actor);
  const post = await postFor(g.id, postId, true);
  if (post.kind !== "offer") throw denied();
  const hasHandover = await handoverReady();
  const rows = await db.execute({
    sql: hasHandover
      ? `SELECT r.user_id, u.name AS member_name, r.status AS reservation_status, r.updated_at,
                COALESCE(h.handover_status, r.status) AS handover_status,
                COALESCE(h.quantity, 1) AS quantity,
                h.ready_at, h.collected_at, h.confirmed_by, h.discrepancy_note
         FROM clarion_group_reservations r
         JOIN users u ON u.id=r.user_id
         LEFT JOIN clarion_group_reservation_handovers h ON h.post_id=r.post_id AND h.user_id=r.user_id
         WHERE r.post_id=?
         ORDER BY r.updated_at DESC LIMIT 200`
      : `SELECT r.user_id, u.name AS member_name, r.status AS reservation_status, r.updated_at,
                r.status AS handover_status, 1 AS quantity,
                NULL AS ready_at, NULL AS collected_at, NULL AS confirmed_by, NULL AS discrepancy_note
         FROM clarion_group_reservations r
         JOIN users u ON u.id=r.user_id
         WHERE r.post_id=?
         ORDER BY r.updated_at DESC LIMIT 200`,
    args: [post.id],
  });
  const offered = Number(post.offer_quantity ?? 0);
  const counts = (await db.execute({
    sql: "SELECT " + (hasHandover ? "COALESCE(h.handover_status,r.status)" : "r.status") + " AS status,COUNT(*) AS n FROM clarion_group_reservations r " + (hasHandover ? "LEFT JOIN clarion_group_reservation_handovers h ON r.post_id=h.post_id AND r.user_id=h.user_id " : "") + "WHERE r.post_id=? GROUP BY 1",
    args:[post.id],
  })).rows;
  const count = (status:string) => Number(counts.find(r=>r.status===status)?.n??0);
  const readyCount = count("ready"), reserved = count("reserved") + readyCount, collected = count("collected"), cancelled = count("cancelled")+count("expired")+count("no_show");
  return c.json({
    handoverReady: hasHandover,
    summary: { offered, unreserved: post.status === "visible" ? Math.max(0, offered - reserved - collected) : 0, reserved, ready: readyCount, collected, cancelled },
    items: rows.rows,
  });
}));

const handoverActionSchema = z.object({
  status: z.enum(["ready", "collected", "no_show", "expired"]),
  discrepancyNote: z.string().trim().max(300).optional(),
}).strict();

clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/handover/:userId", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, postId = c.req.param("postId")!, targetUser = c.req.param("userId")!, actor = c.get("user").sub;
  const { g } = await moderator(groupId, actor);
  if (!id.safeParse(targetUser).success) throw denied();
  if (!(await handoverReady())) return c.json({ error: "handover_unavailable", message: "Resource handover tracking is currently unavailable." }, 503);
  const post = await postFor(g.id, postId, true);
  if (post.kind !== "offer") throw denied();
  const parsed = handoverActionSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_handover" }, 400);
  const { status, discrepancyNote } = parsed.data;
  const resRow = (await db.execute({ sql: "SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?", args: [post.id, targetUser] })).rows[0];
  if (!resRow || resRow.status !== "reserved") return c.json({ error: "reservation_not_active", message: "No active reservation found for this member." }, 409);
  const prior = (await db.execute({ sql: "SELECT handover_status FROM clarion_group_reservation_handovers WHERE post_id=? AND user_id=?", args: [post.id, targetUser] })).rows[0];
  if (prior?.handover_status === "collected") return c.json({ error: "already_collected", message: "This item has already been collected." }, 409);
  if (post.status !== "visible") return c.json({error:"offer_closed",message:"This offer is no longer available."},409);
  if (status === "ready" && prior?.handover_status === "ready") return c.json({ok:true,handover_status:"ready"});
  const checkReservation = "UPDATE clarion_group_reservations SET updated_at=CURRENT_TIMESTAMP" + (status === "no_show" || status === "expired" ? ",status='cancelled'" : "") + " WHERE post_id=? AND user_id=? AND status='reserved' AND NOT EXISTS(SELECT 1 FROM clarion_group_reservation_handovers h WHERE h.post_id=clarion_group_reservations.post_id AND h.user_id=clarion_group_reservations.user_id AND h.handover_status='collected') AND EXISTS(SELECT 1 FROM clarion_group_posts p JOIN clarion_groups g ON g.id=p.group_id JOIN clarion_group_members m ON m.group_id=g.id WHERE p.id=clarion_group_reservations.post_id AND p.status='visible' AND g.status='active' AND m.user_id=? AND m.status='active' AND m.role IN('owner','moderator'))";
  try {
    await executeBatch([
      {sql:checkReservation,args:[post.id,targetUser,actor]},
      requireChangedRow,
      {sql:"INSERT INTO clarion_group_reservation_handovers(post_id,user_id,quantity,handover_status,ready_at,collected_at,confirmed_by,discrepancy_note,updated_at) VALUES(?,?,1,?,CASE WHEN ?='ready' THEN CURRENT_TIMESTAMP END,CASE WHEN ?='collected' THEN CURRENT_TIMESTAMP END,?,?,CURRENT_TIMESTAMP) ON CONFLICT(post_id,user_id) DO UPDATE SET handover_status=excluded.handover_status,ready_at=COALESCE(ready_at,excluded.ready_at),collected_at=excluded.collected_at,confirmed_by=excluded.confirmed_by,discrepancy_note=COALESCE(excluded.discrepancy_note,discrepancy_note),updated_at=CURRENT_TIMESTAMP WHERE handover_status!='collected' AND handover_status!=excluded.handover_status",args:[post.id,targetUser,status,status,status,actor,discrepancyNote??null]},
      requireChangedRow,
      ...(status==="no_show"||status==="expired" ? [{sql:"UPDATE clarion_group_posts SET offer_reserved=offer_reserved-1 WHERE id=? AND offer_reserved>0",args:[post.id]},requireChangedRow] : []),
      ...(status==="collected" && await hasColumn("clarion_group_posts","offer_collected") ? [{sql:"UPDATE clarion_group_posts SET offer_collected=offer_collected+1 WHERE id=? AND offer_collected<offer_reserved",args:[post.id]},requireChangedRow] : []),
      {sql:"INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,?)",args:[newId("gaudit"),g.id,actor,targetUser,"offer_"+status]},
    ]);
  } catch (error) {
    const current=(await db.execute({sql:"SELECT handover_status FROM clarion_group_reservation_handovers WHERE post_id=? AND user_id=?",args:[post.id,targetUser]})).rows[0];
    if(current?.handover_status==="collected") return c.json({error:"already_collected",message:"This item has already been collected."},409);
    if(current?.handover_status===status) return c.json({ok:true,handover_status:status});
    if(current?.handover_status==="cancelled"||current?.handover_status==="expired"||current?.handover_status==="no_show") return c.json({error:"reservation_not_active",message:"No active reservation found for this member."},409);
    throw error;
  }
  if(status==="ready"||status==="collected") await notifyGroupUsers([targetUser],g.id,status==="ready"?"offer_ready":"offer_collected",actor,"post",post.id);
  return c.json({ ok: true, handover_status: status });
}));

clarionGroupsRoutes.post("/clarion/groups/:groupId/reports/:reportId/escalate", requireAuth, guarded(async c => {
  const actor = c.get("user").sub;
  const { g } = await moderator(c.req.param("groupId")!, actor);
  if (!(await reportsReady())) return c.json({ error: "reports_unavailable", message: "Reports are currently unavailable." }, 503);
  const reportId = c.req.param("reportId")!;
  if (!id.safeParse(reportId).success) throw denied();
  const env = await getPlatformEnvironment();
  const hasEscalated = await hasColumn("clarion_group_reports", "escalated_at");
  await executeBatch([
    hasEscalated
      ? { sql: "UPDATE clarion_group_reports SET scope='platform', escalated_at=datetime('now'), escalated_by=? WHERE id=? AND group_id=? AND environment=? AND status='open'", args: [actor, reportId, g.id, env] }
      : { sql: "UPDATE clarion_group_reports SET scope='platform' WHERE id=? AND group_id=? AND environment=? AND status='open'", args: [reportId, g.id, env] },
    requireChangedRow,
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'report_escalated')", args: [newId("gaudit"), g.id, actor, reportId] },
  ]);
  return c.json({ ok: true });
}));
