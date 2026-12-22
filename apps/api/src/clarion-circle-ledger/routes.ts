import { Hono, type Context, type Handler } from "hono";
import { z } from "zod";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { requirePermission } from "../admin/permissions.js";
import { logActivity } from "../admin/activity.js";
import { db } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { clientIp } from "../lib/ratelimit.js";
import { hasTable } from "../lib/schema.js";
import { getSetting, setSetting } from "../lib/settings.js";
import { requireActiveMembership, requireCircleAdmin, CircleMeetingError } from "../clarion-circles/service.js";

export const circleLedgerRoutes = new Hono();
const SETTING = "clarion_circle_cash_config";
type CashConfig = { enabled: boolean; maxCashUgx: number; allowCorrections: boolean };
const DEFAULT: CashConfig = { enabled: false, maxCashUgx: 1_000_000, allowCorrections: true };
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
const key = z.string().trim().min(8).max(100).regex(/^[a-zA-Z0-9_-]+$/);
const input = z.object({ amountUgx: z.number().int().positive(), idempotencyKey: key, note: z.string().trim().max(500).default("") }).strict();
const correctionInput = z.object({ deltaUgx: z.number().int().refine(n => n !== 0), referenceEntryId: id, idempotencyKey: key, note: z.string().trim().min(1).max(500) }).strict();
const reviewInput = z.object({ decision: z.enum(["confirmed", "rejected"]), note: z.string().trim().max(500).default("") }).strict();
const configInput = z.object({ enabled: z.boolean(), maxCashUgx: z.number().int().min(1).max(100_000_000), allowCorrections: z.boolean() }).strict();
type Entry = { id: string; circle_id: string; member_id: string; submitted_by: string; kind: "record" | "correction"; delta_ugx: number; reference_entry_id: string | null; idempotency_key: string; note: string };
const refuse = (status: 403 | 404 | 409 | 503, code: string, message: string) => new CircleMeetingError(status, code, message);
async function config(): Promise<CashConfig> {
  try { return configInput.parse({ ...DEFAULT, ...JSON.parse(await getSetting(SETTING)) }); }
  catch { return DEFAULT; }
}
async function ready(): Promise<CashConfig> {
  const cfg = await config();
  if (!cfg.enabled || !(await hasTable("clarion_circle_cash_entries")) || !(await hasTable("clarion_circle_cash_reviews"))) throw refuse(503, "cash_records_off", "Circle cash recording is unavailable.");
  return cfg;
}
async function entry(circleId: string, entryId: string): Promise<Entry> {
  if (!id.safeParse(entryId).success) throw refuse(404, "entry_not_found", "Record not found.");
  const row = (await db.execute({ sql: "SELECT * FROM clarion_circle_cash_entries WHERE id=? AND circle_id=?", args: [entryId, circleId] })).rows[0] as unknown as Entry | undefined;
  if (!row) throw refuse(404, "entry_not_found", "Record not found.");
  return row;
}
function guarded(handler: (c: Context<any>) => Promise<Response>): Handler<any> {
  return async c => {
    c.header("Cache-Control", "private, no-store");
    try { await ready(); return await handler(c); }
    catch (error) {
      if (error instanceof CircleMeetingError) return c.json({ error: error.code, message: error.message }, error.status);
      throw error;
    }
  };
}
circleLedgerRoutes.get("/clarion/circles/:circleId/cash/statement", requireAuth, guarded(async c => {
  const circleId = c.req.param("circleId")!, userId = c.get("user").sub;
  await requireActiveMembership(circleId, userId);
  const rows = await db.execute({ sql: "SELECT e.id,e.kind,e.delta_ugx,e.reference_entry_id,e.note,e.created_at,r.decision,r.reviewed_at FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.member_id=? ORDER BY e.created_at DESC,e.id DESC LIMIT 200", args: [circleId, userId] });
  const entries = rows.rows;
  const totals = (await db.execute({ sql: "SELECT COALESCE(SUM(CASE WHEN r.decision='confirmed' THEN e.delta_ugx ELSE 0 END),0) AS confirmed, COALESCE(SUM(CASE WHEN r.entry_id IS NULL THEN e.delta_ugx ELSE 0 END),0) AS pending FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND e.member_id=?", args: [circleId, userId] })).rows[0];
  const confirmedTotalUgx = Number(totals?.confirmed ?? 0);
  const recordedPendingUgx = Number(totals?.pending ?? 0);
  return c.json({ entries, confirmedTotalUgx, recordedPendingUgx, label: "Cash records only · no wallet movement" });
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/records", requireAuth, guarded(async c => {
  const circleId = c.req.param("circleId")!, userId = c.get("user").sub;
  await requireActiveMembership(circleId, userId);
  const parsed = input.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_record" }, 400);
  const b = parsed.data;
  if (b.amountUgx > (await ready()).maxCashUgx) return c.json({ error: "amount_limit" }, 400);
  const existing = (await db.execute({ sql: "SELECT * FROM clarion_circle_cash_entries WHERE circle_id=? AND submitted_by=? AND idempotency_key=?", args: [circleId, userId, b.idempotencyKey] })).rows[0] as unknown as Entry | undefined;
  if (existing) return existing.kind === "record" && existing.delta_ugx === b.amountUgx && existing.note === b.note ? c.json({ id: existing.id, state: "recorded", replay: true }) : c.json({ error: "idempotency_conflict" }, 409);
  const entryId = newId("cash");
  try {
    const inserted = await db.execute({ sql: "INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,idempotency_key,note) SELECT ?,?,?,?,'record',?,?,? WHERE EXISTS (SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND status='active')", args: [entryId, circleId, userId, userId, b.amountUgx, b.idempotencyKey, b.note, circleId, userId] });
    if (!inserted.rowsAffected) throw refuse(403, "not_circle_member", "You do not have access to this private Circle.");
  } catch (error) {
    const winner = (await db.execute({ sql: "SELECT * FROM clarion_circle_cash_entries WHERE circle_id=? AND submitted_by=? AND idempotency_key=?", args: [circleId, userId, b.idempotencyKey] })).rows[0] as unknown as Entry | undefined;
    if (winner) return winner.kind === "record" && winner.delta_ugx === b.amountUgx && winner.note === b.note ? c.json({ id: winner.id, state: "recorded", replay: true }) : c.json({ error: "idempotency_conflict" }, 409);
    throw error;
  }
  return c.json({ id: entryId, state: "recorded", replay: false }, 201);
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/corrections", requireAuth, guarded(async c => {
  const circleId = c.req.param("circleId")!, userId = c.get("user").sub;
  await requireActiveMembership(circleId, userId);
  const parsed = correctionInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_correction" }, 400);
  const b = parsed.data, cfg = await ready();
  if (!cfg.allowCorrections) return c.json({ error: "corrections_off" }, 403);
  if (Math.abs(b.deltaUgx) > cfg.maxCashUgx) return c.json({ error: "amount_limit" }, 400);
  const original = await entry(circleId, b.referenceEntryId);
  if (original.member_id !== userId) throw refuse(403, "not_your_record", "Record not found in your statement.");
  const reviewed = (await db.execute({ sql: "SELECT decision FROM clarion_circle_cash_reviews WHERE entry_id=?", args: [original.id] })).rows[0];
  if (reviewed?.decision !== "confirmed") return c.json({ error: "not_confirmed" }, 409);
  const existing = (await db.execute({ sql: "SELECT * FROM clarion_circle_cash_entries WHERE circle_id=? AND submitted_by=? AND idempotency_key=?", args: [circleId, userId, b.idempotencyKey] })).rows[0] as unknown as Entry | undefined;
  if (existing) return existing.kind === "correction" && existing.delta_ugx === b.deltaUgx && existing.reference_entry_id === original.id && existing.note === b.note ? c.json({ id: existing.id, state: "recorded", replay: true }) : c.json({ error: "idempotency_conflict" }, 409);
  const entryId = newId("cash");
  try {
    const inserted = await db.execute({ sql: "INSERT INTO clarion_circle_cash_entries(id,circle_id,member_id,submitted_by,kind,delta_ugx,reference_entry_id,idempotency_key,note) SELECT ?,?,?,?,'correction',?,?,?,? WHERE EXISTS (SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND status='active')", args: [entryId, circleId, userId, userId, b.deltaUgx, original.id, b.idempotencyKey, b.note, circleId, userId] });
    if (!inserted.rowsAffected) throw refuse(403, "not_circle_member", "You do not have access to this private Circle.");
  } catch (error) {
    const winner = (await db.execute({ sql: "SELECT * FROM clarion_circle_cash_entries WHERE circle_id=? AND submitted_by=? AND idempotency_key=?", args: [circleId, userId, b.idempotencyKey] })).rows[0] as unknown as Entry | undefined;
    if (winner) return winner.kind === "correction" && winner.delta_ugx === b.deltaUgx && winner.reference_entry_id === original.id && winner.note === b.note ? c.json({ id: winner.id, state: "recorded", replay: true }) : c.json({ error: "idempotency_conflict" }, 409);
    throw error;
  }
  return c.json({ id: entryId, state: "recorded", replay: false }, 201);
}));
circleLedgerRoutes.get("/clarion/circles/:circleId/cash/review-queue", requireAuth, guarded(async c => {
  const circleId = c.req.param("circleId")!, actor = c.get("user").sub;
  await requireCircleAdmin(circleId, actor);
  const rows = await db.execute({ sql: "SELECT e.id,e.member_id,e.submitted_by,e.kind,e.delta_ugx,e.reference_entry_id,e.note,e.created_at FROM clarion_circle_cash_entries e LEFT JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id WHERE e.circle_id=? AND r.entry_id IS NULL ORDER BY e.created_at LIMIT 100", args: [circleId] });
  return c.json({ entries: rows.rows });
}));
circleLedgerRoutes.post("/clarion/circles/:circleId/cash/entries/:entryId/review", requireAuth, guarded(async c => {
  const circleId = c.req.param("circleId")!, actor = c.get("user").sub;
  await requireCircleAdmin(circleId, actor);
  const parsed = reviewInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_review" }, 400);
  const target = await entry(circleId, c.req.param("entryId")!);
  if (target.submitted_by === actor || target.member_id === actor) throw refuse(403, "independent_review_required", "Another Circle administrator must review this record.");
  const b = parsed.data;
  const inserted = await db.execute({
    sql: `INSERT OR IGNORE INTO clarion_circle_cash_reviews(entry_id,reviewer_id,decision,note)
          SELECT ?,?,?,? WHERE
          (?='rejected' OR ? + COALESCE((SELECT SUM(e.delta_ugx) FROM clarion_circle_cash_entries e
          JOIN clarion_circle_cash_reviews r ON r.entry_id=e.id AND r.decision='confirmed'
          WHERE e.circle_id=? AND e.member_id=?),0) >= 0)
          AND EXISTS (SELECT 1 FROM clarion_circle_members WHERE circle_id=? AND user_id=? AND role='admin' AND status='active')`,
    args: [target.id, actor, b.decision, b.note, b.decision, target.delta_ugx, circleId, target.member_id, circleId, actor],
  });
  if (!inserted.rowsAffected) {
    await requireCircleAdmin(circleId, actor);
    const prior = (await db.execute({ sql: "SELECT decision FROM clarion_circle_cash_reviews WHERE entry_id=?", args: [target.id] })).rows[0];
    return c.json({ error: prior ? "already_reviewed" : "negative_confirmed_total" }, 409);
  }
  return c.json({ id: target.id, state: b.decision });
}));
const adminViewGate = [requireAuth, requireRole("admin"), requirePermission("channels.view")] as const;
const adminManageGate = [requireAuth, requireRole("admin"), requirePermission("settings.manage")] as const;
circleLedgerRoutes.get("/admin/clarion/circle-cash/config", ...adminViewGate, async c => {
  return c.json({ config: await config(), schemaReady: (await hasTable("clarion_circle_cash_entries")) && (await hasTable("clarion_circle_cash_reviews")) });
});
circleLedgerRoutes.put("/admin/clarion/circle-cash/config", ...adminManageGate, async c => {
  const parsed = configInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_cash_config" }, 400);
  const before = await config(), after = parsed.data;
  await setSetting(SETTING, JSON.stringify(after));
  await logActivity({ actor: c.get("user"), action: "clarion.circle_cash.config.update", entityType: "settings", entityId: SETTING, summary: `Updated Circle cash records policy (enabled=${after.enabled})`, before, after, ip: clientIp(c) });
  return c.json({ config: after });
});
