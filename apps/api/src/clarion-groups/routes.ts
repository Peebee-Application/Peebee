import { Hono, type Context, type Handler } from "hono";
import { z } from "zod";
import { requireAuth } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow } from "../db/client.js";
import { getChannelsConfig } from "../channels/settings.js";
import { ChannelsError, fail } from "../channels/common.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";

export const clarionGroupsRoutes = new Hono();
type Group = { id: string; owner_id: string; name: string; description: string; admission: "open" | "approval" | "private"; publish_role: Role; member_list_visible: number; status: string };
type Role = "owner" | "moderator" | "publisher" | "member";
type Tier = "free" | "standard" | "vip";
type Member = { group_id: string; user_id: string; role: Role; tier: Tier; status: "pending" | "active" | "removed" };
type Post = { id: string; group_id: string; kind: string; title: string; body: string; thumbnail: string | null; visibility_tier: Tier; comment_tier: Tier | "off"; options_json: string | null; offer_quantity: number | null; offer_reserved: number; status: string };
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const role = z.enum(["owner", "moderator", "publisher", "member"]);
const tier = z.enum(["free", "standard", "vip"]);
const rank: Record<Role, number> = { member: 1, publisher: 2, moderator: 3, owner: 4 };
const tierRank: Record<Tier, number> = { free: 1, standard: 2, vip: 3 };
const denied = () => new ChannelsError("group_unavailable", "This group is unavailable.", 404);
async function ready() {
  const cfg = await getChannelsConfig();
  if (!cfg.groups.enabled || !(await hasTable("clarion_groups")) || !(await hasTable("clarion_group_members"))) throw denied();
  return cfg.groups;
}
async function group(groupId: string): Promise<Group> {
  if (!id.safeParse(groupId).success) throw denied();
  const row = (await db.execute({ sql: "SELECT * FROM clarion_groups WHERE id=? AND status='active'", args: [groupId] })).rows[0] as unknown as Group | undefined;
  if (!row) throw denied();
  return row;
}
async function membership(groupId: string, userId: string): Promise<Member | null> {
  return (await db.execute({ sql: "SELECT * FROM clarion_group_members WHERE group_id=? AND user_id=?", args: [groupId, userId] })).rows[0] as unknown as Member | undefined ?? null;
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
const create = z.object({ name: z.string().trim().min(2).max(120), description: z.string().trim().max(400).default(""), admission: z.enum(["open", "approval", "private"]), publishRole: role.default("owner"), memberListVisible: z.boolean().default(false) }).strict();
clarionGroupsRoutes.get("/clarion/groups", requireAuth, guarded(async c => {
  const userId = c.get("user").sub;
  const rows = await db.execute({ sql: "SELECT g.id,g.name,g.description,g.admission,m.status AS my_status,m.role AS my_role FROM clarion_groups g LEFT JOIN clarion_group_members m ON m.group_id=g.id AND m.user_id=? WHERE g.status='active' AND (g.admission!='private' OR m.status='active') ORDER BY g.created_at DESC LIMIT 100", args: [userId] });
  return c.json({ groups: rows.rows });
}));
clarionGroupsRoutes.post("/clarion/groups", requireAuth, guarded(async c => {
  const parsed = create.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_group" }, 400);
  const userId = c.get("user").sub, b = parsed.data, groupId = newId("cgroup");
  const policy = await ready();
  if (!policy.allowedAdmissions.includes(b.admission) || !policy.allowedPublishRoles.includes(b.publishRole) || (b.memberListVisible && !policy.allowMemberListVisible)) return c.json({ error: "group_policy" }, 403);
  await executeBatch([
    { sql: "INSERT INTO clarion_groups(id,owner_id,name,description,admission,publish_role,member_list_visible) VALUES(?,?,?,?,?,?,?)", args: [groupId, userId, b.name, b.description, b.admission, b.publishRole, b.memberListVisible ? 1 : 0] },
    { sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'owner','free','active')", args: [groupId, userId] },
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,action) VALUES(?,?,?,'created')", args: [newId("gaudit"), groupId, userId] },
  ]);
  return c.json({ id: groupId }, 201);
}));
clarionGroupsRoutes.get("/clarion/groups/:groupId", requireAuth, guarded(async c => {
  const userId = c.get("user").sub, groupId = c.req.param("groupId")!;
  const { g, m } = await active(groupId, userId);
  const [messages, posts, members, votes, reservations] = await Promise.all([
    db.execute({ sql: "SELECT id,user_id,body,created_at FROM clarion_group_messages WHERE group_id=? AND status='visible' ORDER BY created_at DESC LIMIT 100", args: [g.id] }),
    db.execute({ sql: "SELECT id,kind,title,body,thumbnail,visibility_tier,comment_tier,options_json,offer_quantity,offer_reserved,created_at FROM clarion_group_posts WHERE group_id=? AND status='visible' ORDER BY created_at DESC LIMIT 100", args: [g.id] }),
    g.member_list_visible || rank[m.role] >= rank.moderator ? db.execute({ sql: `SELECT user_id,role,tier,status FROM clarion_group_members WHERE group_id=? ${rank[m.role] >= rank.moderator ? "" : "AND status='active'"} LIMIT 100`, args: [g.id] }) : Promise.resolve({ rows: [] }),
    db.execute({ sql: "SELECT v.post_id,v.option_index FROM clarion_group_votes v JOIN clarion_group_posts p ON p.id=v.post_id WHERE p.group_id=? AND v.user_id=?", args: [g.id, userId] }),
    db.execute({ sql: "SELECT r.post_id,r.status FROM clarion_group_reservations r JOIN clarion_group_posts p ON p.id=r.post_id WHERE p.group_id=? AND r.user_id=?", args: [g.id, userId] }),
  ]);
  const myVotes = new Map(votes.rows.map(v => [v.post_id, v.option_index]));
  const myReservations = new Map(reservations.rows.map(r => [r.post_id, r.status]));
  return c.json({ group: { id: g.id, name: g.name, description: g.description, admission: g.admission, publishRole: g.publish_role }, me: m, messages: messages.rows, posts: posts.rows.filter(p => tierRank[m.tier] >= tierRank[p.visibility_tier as Tier]).map(p => ({ ...p, my_vote: myVotes.get(p.id) ?? null, my_reservation: myReservations.get(p.id) ?? null })), members: members.rows });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/join", requireAuth, guarded(async c => {
  const g = await group(c.req.param("groupId")!), userId = c.get("user").sub;
  if (g.admission === "private") throw denied();
  const m = await membership(g.id, userId);
  if (m?.status === "removed") throw denied();
  if (m?.status === "active") return c.json({ status: "active" });
  const status = g.admission === "open" ? "active" : "pending";
  await db.execute({ sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,'member','free',?) ON CONFLICT(group_id,user_id) DO UPDATE SET status=excluded.status WHERE clarion_group_members.status='pending'", args: [g.id, userId, status] });
  await audit(g.id, userId, status === "active" ? "joined" : "requested");
  return c.json({ status });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/members/:userId", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { g, m } = await moderator(groupId, actor);
  const target = c.req.param("userId")!;
  if (!id.safeParse(target).success || target === g.owner_id) throw denied();
  const parsed = z.object({ action: z.enum(["approve", "remove", "add_private", "set_role"]), role: role.exclude(["owner"]).default("member") }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_action" }, 400);
  if (parsed.data.action === "add_private" && (g.admission !== "private" || m.role !== "owner")) throw denied();
  if (parsed.data.action === "set_role") {
    if (m.role !== "owner") throw denied();
    const r = await db.execute({ sql: "UPDATE clarion_group_members SET role=? WHERE group_id=? AND user_id=? AND status='active'", args: [parsed.data.role, g.id, target] });
    if (!r.rowsAffected) throw denied();
  } else if (parsed.data.action === "add_private") {
    await db.execute({ sql: "INSERT INTO clarion_group_members(group_id,user_id,role,tier,status) VALUES(?,?,?,'free','active') ON CONFLICT(group_id,user_id) DO UPDATE SET role=excluded.role,status='active'", args: [g.id, target, parsed.data.role] });
  } else if (parsed.data.action === "approve") {
    const r = await db.execute({ sql: "UPDATE clarion_group_members SET status='active' WHERE group_id=? AND user_id=? AND status='pending'", args: [g.id, target] });
    if (!r.rowsAffected) throw denied();
  } else {
    await executeBatch([
      { sql: "UPDATE clarion_group_members SET status='removed' WHERE group_id=? AND user_id=? AND status!='removed'", args: [g.id, target] },
      requireChangedRow,
      { sql: "UPDATE clarion_group_posts SET offer_reserved=offer_reserved-(SELECT COUNT(*) FROM clarion_group_reservations r WHERE r.post_id=clarion_group_posts.id AND r.user_id=? AND r.status='reserved') WHERE group_id=? AND kind='offer'", args: [target, g.id] },
      { sql: "UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE user_id=? AND status='reserved' AND post_id IN (SELECT id FROM clarion_group_posts WHERE group_id=?)", args: [target, g.id] },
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
  const parsed = z.object({ body: z.string().trim().min(1).max(400) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_message" }, 400);
  const messageId = newId("gmsg");
  await db.execute({ sql: "INSERT INTO clarion_group_messages(id,group_id,user_id,body) VALUES(?,?,?,?)", args: [messageId, groupId, actor, parsed.data.body] });
  return c.json({ id: messageId }, 201);
}));
const createPost = z.object({ kind: z.enum(["article", "announcement", "poll", "offer"]), title: z.string().trim().min(2).max(120), body: z.string().trim().min(1).max(4000), thumbnail: z.string().regex(/^\/(?!\/)[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/).max(500).nullable().default(null), visibilityTier: tier.default("free"), commentTier: z.union([tier, z.literal("off")]).default("free"), options: z.array(z.string().trim().min(1).max(80)).min(2).max(6).optional(), quantity: z.number().int().positive().optional() }).strict();
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { g, m } = await active(groupId, actor);
  if (rank[m.role] < rank[g.publish_role]) throw denied();
  const parsed = createPost.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_post" }, 400);
  const b = parsed.data;
  if (b.commentTier !== "off" && !(await ready()).allowComments) return c.json({ error: "comments_off" }, 403);
  if (b.visibilityTier !== "free" || (b.commentTier !== "free" && b.commentTier !== "off")) return c.json({ error: "paid_tiers_off" }, 409);
  if (b.kind === "poll" && (!b.options || new Set(b.options.map(s => s.toLowerCase())).size !== b.options.length)) return c.json({ error: "invalid_poll" }, 400);
  if (b.kind === "offer" && (m.role !== "owner" || !b.quantity || b.quantity > (await ready()).maxOfferQuantity)) return c.json({ error: "invalid_offer" }, 400);
  const postId = newId("gpost");
  await executeBatch([
    { sql: "INSERT INTO clarion_group_posts(id,group_id,author_id,kind,title,body,thumbnail,visibility_tier,comment_tier,options_json,offer_quantity) VALUES(?,?,?,?,?,?,?,?,?,?,?)", args: [postId, g.id, actor, b.kind, b.title, b.body, b.thumbnail, b.visibilityTier, b.commentTier, b.kind === "poll" ? JSON.stringify(b.options) : null, b.kind === "offer" ? b.quantity ?? null : null] },
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,'post_created')", args: [newId("gaudit"), g.id, actor, postId] },
  ]);
  return c.json({ id: postId }, 201);
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/vote", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (post.kind !== "poll" || tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  const parsed = z.object({ option: z.number().int().min(0) }).strict().safeParse(await c.req.json().catch(() => null));
  const options = JSON.parse(post.options_json ?? "[]") as string[];
  if (!parsed.success || parsed.data.option >= options.length) return c.json({ error: "invalid_vote" }, 400);
  const r = await db.execute({ sql: "INSERT OR IGNORE INTO clarion_group_votes(post_id,user_id,option_index) VALUES(?,?,?)", args: [post.id, actor, parsed.data.option] });
  return c.json({ recorded: r.rowsAffected === 1 });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/comments", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (post.comment_tier === "off" || tierRank[m.tier] < tierRank[post.visibility_tier] || tierRank[m.tier] < tierRank[post.comment_tier as Tier]) throw denied();
  const parsed = z.object({ body: z.string().trim().min(1).max(500) }).strict().safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_comment" }, 400);
  const commentId = newId("gcomment");
  await db.execute({ sql: "INSERT INTO clarion_group_comments(id,post_id,user_id,body) VALUES(?,?,?,?)", args: [commentId, post.id, actor, parsed.data.body] });
  return c.json({ id: commentId }, 201);
}));
clarionGroupsRoutes.get("/clarion/groups/:groupId/posts/:postId/comments", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  const rows = await db.execute({ sql: "SELECT id,user_id,body,created_at FROM clarion_group_comments WHERE post_id=? AND status='visible' ORDER BY created_at LIMIT 100", args: [post.id] });
  return c.json({ comments: rows.rows, canComment: post.comment_tier !== "off" && tierRank[m.tier] >= tierRank[post.comment_tier as Tier] });
}));
clarionGroupsRoutes.post("/clarion/groups/:groupId/posts/:postId/reserve", requireAuth, guarded(async c => {
  const groupId = c.req.param("groupId")!, actor = c.get("user").sub;
  const { m } = await active(groupId, actor), post = await postFor(groupId, c.req.param("postId")!);
  if (post.kind !== "offer" || tierRank[m.tier] < tierRank[post.visibility_tier]) throw denied();
  const prior = (await db.execute({ sql: "SELECT status FROM clarion_group_reservations WHERE post_id=? AND user_id=?", args: [post.id, actor] })).rows[0];
  if (prior?.status === "reserved") return c.json({ result: "already_reserved" });
  try {
    await executeBatch([
      { sql: "INSERT INTO clarion_group_reservations(post_id,user_id,status) VALUES(?,?,'reserved') ON CONFLICT(post_id,user_id) DO UPDATE SET status='reserved',updated_at=CURRENT_TIMESTAMP WHERE status='cancelled'", args: [post.id, actor] },
      requireChangedRow,
      { sql: "UPDATE clarion_group_posts SET offer_reserved=offer_reserved+1 WHERE id=? AND offer_reserved<offer_quantity AND status='visible' AND EXISTS (SELECT 1 FROM clarion_group_members WHERE group_id=? AND user_id=? AND status='active')", args: [post.id, groupId, actor] },
      requireChangedRow,
    ]);
    await audit(groupId, actor, "reserved", post.id);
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
  await executeBatch([
    { sql: "UPDATE clarion_group_reservations SET status='cancelled',updated_at=CURRENT_TIMESTAMP WHERE post_id=? AND user_id=? AND status='reserved'", args: [post.id, actor] },
    requireChangedRow,
    { sql: "UPDATE clarion_group_posts SET offer_reserved=offer_reserved-1 WHERE id=? AND offer_reserved>0", args: [post.id] },
    requireChangedRow,
  ]);
  await audit(groupId, actor, "reservation_cancelled", post.id);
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
    { sql: "INSERT INTO clarion_group_audit(id,group_id,actor_id,target_id,action) VALUES(?,?,?,?,?)", args: [newId("gaudit"), groupId, actor, parsed.data.targetId, `hidden_${parsed.data.kind}`] },
  ]).catch(async error => {
    const target = await db.execute({ sql: table === "clarion_group_comments" ? "SELECT 1 FROM clarion_group_comments WHERE id=? AND status='hidden'" : `SELECT 1 FROM ${table} WHERE id=? AND group_id=? AND status='hidden'`, args: table === "clarion_group_comments" ? [parsed.data.targetId] : [parsed.data.targetId, groupId] });
    if (target.rows.length) throw denied();
    throw error;
  });
  return c.json({ ok: true });
}));
