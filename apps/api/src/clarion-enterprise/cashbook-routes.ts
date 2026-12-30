import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { newId } from "../lib/ids.js";
import { getEnterpriseConfig } from "./config.js";

export const clarionCashbookRoutes = new Hono();

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

const todayIso = () => new Date().toISOString().slice(0, 10);

const entrySchema = z.object({
  flowKind: z.enum(["business_spend", "business_sale", "household_draw", "reversal"]),
  amountUgx: z.number().int().positive().max(1_000_000_000),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  projectId: z.string().min(1).optional().nullable(),
  groupId: z.string().min(1).optional().nullable(),
  categoryTag: z.string().trim().max(40).optional().nullable(),
  referenceEntryId: z.string().min(1).optional().nullable(),
  idempotencyKey: z.string().min(4).max(120),
  note: z.string().trim().max(240).default(""),
}).strict();

export async function summarizeCashbook(
  environment: "live" | "sandbox",
  userId: string,
  fromDate: string,
  toDate: string,
  projectId?: string | null,
) {
  const args: unknown[] = [environment, userId, fromDate, toDate];
  let filter = "";
  if (projectId) {
    filter = " AND project_id = ?";
    args.push(projectId);
  }
  const entries = await rows(
    `SELECT * FROM clarion_enterprise_cashbook_entries
     WHERE environment = ? AND user_id = ? AND entry_date >= ? AND entry_date <= ?${filter}
     ORDER BY entry_date DESC, created_at DESC LIMIT 200`,
    args,
  );

  const byId = new Map<string, string>();
  for (const e of entries) byId.set(String(e.id), String(e.flow_kind));

  let businessSpendUgx = 0;
  let businessSaleUgx = 0;
  let householdDrawUgx = 0;

  for (const e of entries) {
    const kind = String(e.flow_kind);
    const amt = Number(e.amount_ugx);
    if (kind === "business_spend") businessSpendUgx += amt;
    else if (kind === "business_sale") businessSaleUgx += amt;
    else if (kind === "household_draw") householdDrawUgx += amt;
    else if (kind === "reversal" && e.reference_entry_id) {
      const targetKind = byId.get(String(e.reference_entry_id));
      if (targetKind === "business_spend") businessSpendUgx = Math.max(0, businessSpendUgx - amt);
      else if (targetKind === "business_sale") businessSaleUgx = Math.max(0, businessSaleUgx - amt);
      else if (targetKind === "household_draw") householdDrawUgx = Math.max(0, householdDrawUgx - amt);
    }
  }

  const operatingMarginUgx = businessSaleUgx - businessSpendUgx;
  const netRetainedCashUgx = operatingMarginUgx - householdDrawUgx;

  return {
    fromDate,
    toDate,
    businessSaleUgx,
    businessSpendUgx,
    operatingMarginUgx,
    householdDrawUgx,
    netRetainedCashUgx,
    householdExceedsMargin: householdDrawUgx > Math.max(0, operatingMarginUgx),
    entries: entries.map((e) => ({
      id: String(e.id),
      flowKind: String(e.flow_kind),
      amountUgx: Number(e.amount_ugx),
      entryDate: String(e.entry_date),
      projectId: e.project_id ? String(e.project_id) : null,
      groupId: e.group_id ? String(e.group_id) : null,
      categoryTag: e.category_tag ? String(e.category_tag) : null,
      channel: String(e.channel),
      note: String(e.note ?? ""),
      createdAt: String(e.created_at),
    })),
  };
}

clarionCashbookRoutes.get("/clarion/cashbook/summary", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.dailyCashbook || !cfg.dailyCashbookEnabled) {
    return c.json({ enabled: false });
  }
  const userId = c.get("user").sub as string;
  const today = todayIso();
  const fromDate = c.req.query("from") || `${today.slice(0, 7)}-01`;
  const toDate = c.req.query("to") || today;
  const projectId = c.req.query("projectId") || null;

  const summary = await summarizeCashbook(cfg.environment, userId, fromDate, toDate, projectId);
  return c.json({ enabled: true, environment: cfg.environment, ...summary });
});

clarionCashbookRoutes.post("/clarion/cashbook/entries", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.dailyCashbook || !cfg.dailyCashbookEnabled) {
    return c.json({ error: "feature_disabled", message: "Daily Cashbook is disabled." }, 503);
  }
  const parsed = entrySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid entry." }, 400);

  const d = parsed.data;
  if (d.flowKind === "reversal" && !d.referenceEntryId) {
    return c.json({ error: "reference_required", message: "Reversals must reference an existing entry." }, 400);
  }

  const userId = c.get("user").sub as string;
  const existing = await first(
    "SELECT id, flow_kind, amount_ugx, entry_date FROM clarion_enterprise_cashbook_entries WHERE user_id = ? AND idempotency_key = ?",
    [userId, d.idempotencyKey],
  );
  if (existing) {
    return c.json({
      id: String(existing.id),
      flowKind: String(existing.flow_kind),
      amountUgx: Number(existing.amount_ugx),
      entryDate: String(existing.entry_date),
      replayed: true,
    });
  }

  const id = newId("ceb");
  const entryDate = d.entryDate ?? todayIso();
  await db.execute({
    sql: `INSERT INTO clarion_enterprise_cashbook_entries(
            id, environment, user_id, project_id, group_id, flow_kind, amount_ugx,
            entry_date, category_tag, reference_entry_id, channel, idempotency_key, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'in_app', ?, ?)`,
    args: [
      id,
      cfg.environment,
      userId,
      d.projectId ?? null,
      d.groupId ?? null,
      d.flowKind,
      d.amountUgx,
      entryDate,
      d.categoryTag ?? null,
      d.referenceEntryId ?? null,
      d.idempotencyKey,
      d.note,
    ],
  });

  return c.json({ id, flowKind: d.flowKind, amountUgx: d.amountUgx, entryDate, replayed: false }, 201);
});

// Bridges daily cashbook totals into a draft payload suitable for clarion_project_asset_reports
clarionCashbookRoutes.get("/clarion/cashbook/project-draft", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.dailyCashbook || !cfg.dailyCashbookEnabled) {
    return c.json({ error: "feature_disabled", message: "Daily Cashbook is disabled." }, 503);
  }
  const userId = c.get("user").sub as string;
  const projectId = c.req.query("projectId");
  const today = todayIso();
  const periodStart = c.req.query("from") || `${today.slice(0, 7)}-01`;
  const periodEnd = c.req.query("to") || today;
  if (!projectId) return c.json({ error: "invalid_input", message: "projectId is required." }, 400);

  const summary = await summarizeCashbook(cfg.environment, userId, periodStart, periodEnd, projectId);
  return c.json({
    projectId,
    periodStart,
    periodEnd,
    reportedIncome: summary.businessSaleUgx,
    reportedCost: summary.businessSpendUgx,
    householdDrawsExcludedUgx: summary.householdDrawUgx,
    evidenceNote: `Aggregated from ${summary.entries.length} Daily Cashbook entries (${periodStart} to ${periodEnd}). Household draws kept separate.`,
  });
});
