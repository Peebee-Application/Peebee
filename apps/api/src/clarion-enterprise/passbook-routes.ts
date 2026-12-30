import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { newId } from "../lib/ids.js";
import { getEnterpriseConfig, type InterestMode } from "./config.js";
import { buildPassbookSummary } from "./passbook-math.js";

export const clarionPassbookRoutes = new Hono();

type Row = Record<string, unknown>;
const rows = async (sql: string, args: unknown[] = []) =>
  (await db.execute({ sql, args: args as never[] })).rows as Row[];
const first = async (sql: string, args: unknown[] = []) => (await rows(sql, args))[0];

const todayIso = () => new Date().toISOString().slice(0, 10);

const createSchema = z.object({
  presetId: z.string().optional(),
  lenderLabel: z.string().trim().min(2).max(120),
  externalReference: z.string().trim().max(80).optional().nullable(),
  groupId: z.string().min(1).optional().nullable(),
  projectId: z.string().min(1).optional().nullable(),
  principalUgx: z.number().int().positive().max(1_000_000_000).optional(),
  annualInterestBps: z.number().int().min(0).max(10_000).optional(),
  interestMode: z.enum(["simple_prorated_days", "simple_annual_fixed", "flat_one_time"]).optional(),
  tenorDays: z.number().int().min(1).max(3650).optional(),
  graceDays: z.number().int().min(0).max(3649).optional(),
  installmentCount: z.number().int().min(1).max(60).optional(),
  disbursedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shareWithGroupOfficers: z.boolean().default(true),
}).strict();

export async function computePassbookDetail(passbookId: string, asOfDate = todayIso()) {
  const pb = await first("SELECT * FROM clarion_external_loan_passbooks WHERE id = ?", [passbookId]);
  if (!pb) return null;

  const entries = await rows(
    `SELECT e.*,
            (SELECT decision FROM clarion_external_loan_attestations a WHERE a.entry_id = e.id AND a.actor_role = 'borrower') AS borrower_decision,
            (SELECT decision FROM clarion_external_loan_attestations a WHERE a.entry_id = e.id AND a.actor_role = 'group_officer') AS officer_decision
     FROM clarion_external_loan_entries e
     WHERE e.passbook_id = ?
     ORDER BY e.entry_date DESC, e.created_at DESC`,
    [passbookId],
  );

  let confirmedRepaidUgx = 0;
  let pendingRepaidUgx = 0;
  let unplannedDeductionsUgx = 0;

  for (const e of entries) {
    const kind = String(e.entry_kind);
    const amt = Number(e.amount_ugx);
    if (kind === "unplanned_deduction_note") {
      unplannedDeductionsUgx += amt;
    } else if (kind === "repayment_claim") {
      const disputed = e.borrower_decision === "disputed" || e.officer_decision === "disputed";
      const confirmed = e.officer_decision === "confirmed" && e.borrower_decision !== "disputed";
      if (confirmed) confirmedRepaidUgx += amt;
      else if (!disputed) pendingRepaidUgx += amt;
    } else if (kind === "correction") {
      confirmedRepaidUgx = Math.max(0, confirmedRepaidUgx + amt);
    }
  }

  const summary = buildPassbookSummary({
    principalUgx: Number(pb.principal_ugx),
    annualInterestBps: Number(pb.annual_interest_bps),
    interestMode: String(pb.interest_mode) as InterestMode,
    tenorDays: Number(pb.tenor_days),
    graceDays: Number(pb.grace_days),
    installmentCount: Number(pb.installment_count),
    disbursedDate: String(pb.disbursed_date),
    asOfDate,
    confirmedRepaidUgx,
    pendingRepaidUgx,
    unplannedDeductionsUgx,
  });

  return {
    id: String(pb.id),
    custody: "external_recorded_only" as const,
    environment: String(pb.environment),
    userId: String(pb.user_id),
    groupId: pb.group_id ? String(pb.group_id) : null,
    projectId: pb.project_id ? String(pb.project_id) : null,
    lenderLabel: String(pb.lender_label),
    externalReference: pb.external_reference ? String(pb.external_reference) : null,
    status: String(pb.status),
    shareWithGroupOfficers: Number(pb.share_with_group_officers) === 1,
    summary,
    entries: entries.map((e) => ({
      id: String(e.id),
      entryKind: String(e.entry_kind),
      amountUgx: Number(e.amount_ugx),
      entryDate: String(e.entry_date),
      receiptReference: e.receipt_reference ? String(e.receipt_reference) : null,
      channel: String(e.channel),
      note: String(e.note ?? ""),
      borrowerDecision: e.borrower_decision ? String(e.borrower_decision) : null,
      officerDecision: e.officer_decision ? String(e.officer_decision) : null,
      createdAt: String(e.created_at),
    })),
  };
}

clarionPassbookRoutes.get("/clarion/passbooks", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.externalPassbooks || !cfg.externalPassbookEnabled) {
    return c.json({ enabled: false, presets: cfg.passbookPresets, items: [] });
  }
  const userId = c.get("user").sub as string;
  const list = await rows(
    "SELECT id FROM clarion_external_loan_passbooks WHERE environment = ? AND user_id = ? ORDER BY created_at DESC LIMIT 50",
    [cfg.environment, userId],
  );
  const items = [];
  for (const row of list) {
    const detail = await computePassbookDetail(String(row.id));
    if (detail) items.push(detail);
  }
  return c.json({ enabled: true, presets: cfg.passbookPresets, items });
});

clarionPassbookRoutes.post("/clarion/passbooks", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.externalPassbooks || !cfg.externalPassbookEnabled) {
    return c.json({ error: "feature_disabled", message: "External Loan Passbook is disabled." }, 503);
  }
  const parsed = createSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid passbook." }, 400);

  const d = parsed.data;
  const preset = d.presetId ? cfg.passbookPresets.find((p) => p.id === d.presetId) : undefined;
  if (d.presetId && !preset) return c.json({ error: "preset_not_found", message: "Selected preset not found." }, 404);

  const principalUgx = d.principalUgx ?? preset?.principalUgx;
  const annualInterestBps = d.annualInterestBps ?? preset?.annualInterestBps ?? 0;
  const interestMode = d.interestMode ?? preset?.interestMode ?? "simple_prorated_days";
  const tenorDays = d.tenorDays ?? preset?.tenorDays ?? 365;
  const graceDays = d.graceDays ?? preset?.graceDays ?? 0;
  const installmentCount = d.installmentCount ?? preset?.installmentCount ?? 1;

  if (!principalUgx || graceDays >= tenorDays) {
    return c.json({ error: "invalid_terms", message: "Valid principalUgx and graceDays < tenorDays are required." }, 400);
  }

  const userId = c.get("user").sub as string;
  const id = newId("epb");
  await db.execute({
    sql: `INSERT INTO clarion_external_loan_passbooks(
            id, environment, user_id, group_id, project_id, lender_label, external_reference,
            principal_ugx, annual_interest_bps, interest_mode, tenor_days, grace_days,
            installment_count, disbursed_date, share_with_group_officers
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      cfg.environment,
      userId,
      d.groupId ?? null,
      d.projectId ?? null,
      d.lenderLabel,
      d.externalReference ?? null,
      principalUgx,
      annualInterestBps,
      interestMode,
      tenorDays,
      graceDays,
      installmentCount,
      d.disbursedDate,
      d.shareWithGroupOfficers ? 1 : 0,
    ],
  });

  return c.json(await computePassbookDetail(id), 201);
});

clarionPassbookRoutes.get("/clarion/passbooks/:id", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.externalPassbooks || !cfg.externalPassbookEnabled) {
    return c.json({ error: "feature_disabled", message: "External Loan Passbook is disabled." }, 503);
  }
  const detail = await computePassbookDetail(c.req.param("id")!);
  if (!detail || detail.environment !== cfg.environment) {
    return c.json({ error: "not_found", message: "Passbook not found." }, 404);
  }
  const userId = c.get("user").sub as string;
  if (detail.userId !== userId) {
    const allowedOfficer = detail.groupId && detail.shareWithGroupOfficers
      ? await first(
          "SELECT 1 FROM clarion_group_members WHERE group_id = ? AND user_id = ? AND role IN ('owner','moderator') AND status = 'active'",
          [detail.groupId, userId],
        )
      : null;
    if (!allowedOfficer) return c.json({ error: "forbidden", message: "Access denied." }, 403);
  }
  return c.json(detail);
});

const entrySchema = z.object({
  entryKind: z.enum(["principal_received", "unplanned_deduction_note", "repayment_claim", "correction"]),
  amountUgx: z.number().int().refine((n) => n !== 0 && Math.abs(n) <= 1_000_000_000),
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  receiptReference: z.string().trim().max(80).optional().nullable(),
  referenceEntryId: z.string().min(1).optional().nullable(),
  idempotencyKey: z.string().min(4).max(120),
  note: z.string().trim().max(280).default(""),
}).strict();

clarionPassbookRoutes.post("/clarion/passbooks/:id/entries", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.externalPassbooks || !cfg.externalPassbookEnabled) {
    return c.json({ error: "feature_disabled", message: "External Loan Passbook is disabled." }, 503);
  }
  const passbookId = c.req.param("id")!;
  const pb = await first("SELECT * FROM clarion_external_loan_passbooks WHERE id = ? AND environment = ?", [passbookId, cfg.environment]);
  if (!pb) return c.json({ error: "not_found", message: "Passbook not found." }, 404);

  const userId = c.get("user").sub as string;
  if (String(pb.user_id) !== userId) {
    const allowedOfficer = pb.group_id && Number(pb.share_with_group_officers) === 1
      ? await first(
          "SELECT 1 FROM clarion_group_members WHERE group_id = ? AND user_id = ? AND role IN ('owner','moderator') AND status = 'active'",
          [String(pb.group_id), userId],
        )
      : null;
    if (!allowedOfficer) return c.json({ error: "forbidden", message: "Not authorized to record entries on this passbook." }, 403);
  }

  const parsed = entrySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: parsed.error.issues[0]?.message ?? "Invalid entry." }, 400);
  const d = parsed.data;

  const existing = await first(
    "SELECT id FROM clarion_external_loan_entries WHERE passbook_id = ? AND submitted_by = ? AND idempotency_key = ?",
    [passbookId, userId, d.idempotencyKey],
  );
  if (existing) return c.json(await computePassbookDetail(passbookId));

  const id = newId("epe");
  await db.execute({
    sql: `INSERT INTO clarion_external_loan_entries(
            id, passbook_id, submitted_by, entry_kind, amount_ugx, entry_date,
            receipt_reference, channel, reference_entry_id, idempotency_key, note
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'in_app', ?, ?, ?)`,
    args: [
      id,
      passbookId,
      userId,
      d.entryKind,
      d.amountUgx,
      d.entryDate ?? todayIso(),
      d.receiptReference ?? null,
      d.referenceEntryId ?? null,
      d.idempotencyKey,
      d.note,
    ],
  });

  return c.json(await computePassbookDetail(passbookId), 201);
});

clarionPassbookRoutes.post("/clarion/passbooks/:id/entries/:entryId/attest", requireAuth, async (c) => {
  const cfg = await getEnterpriseConfig();
  if (!cfg.schema.externalPassbooks || !cfg.externalPassbookEnabled) {
    return c.json({ error: "feature_disabled", message: "External Loan Passbook is disabled." }, 503);
  }
  const passbookId = c.req.param("id")!;
  const entryId = c.req.param("entryId")!;
  const userId = c.get("user").sub as string;
  const pb = await first("SELECT * FROM clarion_external_loan_passbooks WHERE id = ? AND environment = ?", [passbookId, cfg.environment]);
  if (!pb) return c.json({ error: "not_found", message: "Passbook not found." }, 404);
  const entry = await first("SELECT id FROM clarion_external_loan_entries WHERE id = ? AND passbook_id = ?", [entryId, passbookId]);
  if (!entry) return c.json({ error: "not_found", message: "Entry not found." }, 404);

  const isBorrower = String(pb.user_id) === userId;
  let actorRole: "borrower" | "group_officer" | null = isBorrower ? "borrower" : null;
  if (!actorRole && pb.group_id && Number(pb.share_with_group_officers) === 1) {
    const isOfficer = await first(
      "SELECT 1 FROM clarion_group_members WHERE group_id = ? AND user_id = ? AND role IN ('owner','moderator') AND status = 'active'",
      [String(pb.group_id), userId],
    );
    if (isOfficer) actorRole = "group_officer";
  }
  if (!actorRole) return c.json({ error: "forbidden", message: "Not authorized to attest this entry." }, 403);

  const parsed = z.object({
    decision: z.enum(["confirmed", "disputed"]),
    reason: z.string().trim().max(200).default(""),
  }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid_input", message: "Invalid attestation payload." }, 400);

  await db.execute({
    sql: `INSERT INTO clarion_external_loan_attestations(id, entry_id, actor_id, actor_role, decision, channel, reason)
          VALUES (?, ?, ?, ?, ?, 'in_app', ?)`,
    args: [newId("epa"), entryId, userId, actorRole, parsed.data.decision, parsed.data.reason],
  });

  return c.json(await computePassbookDetail(passbookId));
});
