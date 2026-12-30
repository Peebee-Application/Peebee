import { createHash, randomInt } from "node:crypto";
import { Hono } from "hono";
import { z } from "zod";
import { CAR_MODEL_CATALOG } from "@peebee/shared";
import { requireAuth, requireRole } from "../auth/middleware.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasColumn, hasTable } from "../lib/schema.js";
import { getCarSettings, getPlatformEnvironment } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";
import { isAtomicAbort, primaryWalletMovementStatements } from "../wallet/service.js";
import { providerWalletCreditStatements } from "../wallet/provider-work-wallet.js";
import { baseMimeType, extensionForMime } from "../lib/mime.js";
import { getR2Bucket, uploadResponseHeaders } from "../storage/r2.js";
import { ensureLedgerAccount, type LedgerPosting } from "../ledger/service.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import {
  ageYearsOnDate,
  buildVehicleCalendarConflictSql,
  cheaperPeriodAlternative,
  normalizeRentalInterval,
  parseCalendarDate,
  validateDecodableInspectionImage,
} from "./selfdrive-rules.js";

type Row = Record<string, unknown>;
type Env = "live" | "sandbox";

const INSPECTION_PHOTO_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const INSPECTION_MAX_BYTES = 8 * 1024 * 1024;
export const REQUIRED_INSPECTION_SLOTS = ["front", "rear", "left", "right", "interior", "odometer", "fuel"] as const;
const VALID_INSPECTION_SLOTS = new Set<string>([...REQUIRED_INSPECTION_SLOTS, "damage_extra"]);

function sha256Hex(data: string | Uint8Array): string {
  return createHash("sha256").update(data).digest("hex");
}

function decodeDataUrl(dataUrl: string): { mime: string; bytes: Uint8Array } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mime = baseMimeType(match[1]);
  try {
    const buf = Buffer.from(match[2], "base64");
    return { mime, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
  } catch {
    return null;
  }
}

/** Validates actual decodable image headers and minimum 64x64 dimensions across PNG, JPEG, and WebP. */
function validateImageBytes(bytes: Uint8Array, mime: string): string | null {
  return validateDecodableInspectionImage(bytes, mime);
}

function generateSixDigitPin(): string {
  return String(randomInt(100000, 1000000));
}

function computeQuoteVersion(input: {
  vehicleId: string;
  environment: Env;
  dailyPrice: number;
  deposit: number;
  hourlyEnabled: boolean;
  halfDayEnabled: boolean;
  fullDayEnabled: boolean;
  updatedAt?: string | null;
}): string {
  return sha256Hex(
    `${input.vehicleId}|${input.environment}|${input.dailyPrice}|${input.deposit}|${input.hourlyEnabled ? 1 : 0}|${input.halfDayEnabled ? 1 : 0}|${input.fullDayEnabled ? 1 : 0}|${input.updatedAt ?? ""}`,
  ).slice(0, 16);
}

/** Build balanced ledger_transactions + ledger_entries statements to embed in an atomic batch. */
async function buildLedgerPostStatements(input: {
  kind: string;
  idempotencyKey: string;
  environment: Env;
  referenceType: string;
  referenceId: string;
  description: string;
  actorId: string;
  postings: LedgerPosting[];
}): Promise<{ txId: string; statements: DbStatement[] } | null> {
  if (!(await hasTable("ledger_transactions")) || !(await hasTable("ledger_entries"))) return null;
  const existing = (await db.execute({
    sql: "SELECT id FROM ledger_transactions WHERE environment = ? AND idempotency_key = ?",
    args: [input.environment, input.idempotencyKey],
  })).rows[0] as Row | undefined;
  if (existing) return { txId: String(existing.id), statements: [] };

  const sum = input.postings.reduce((t, p) => t + p.amount, 0);
  if (sum !== 0) throw new Error(`Unbalanced rental ledger transaction: ${sum}`);
  const accounts = await Promise.all(input.postings.map(ensureLedgerAccount));
  const txId = newId("ltx");
  const statements: DbStatement[] = [
    {
      sql: `INSERT INTO ledger_transactions
            (id, kind, idempotency_key, reference_type, reference_id, description, environment, reversal_of, actor_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
      args: [txId, input.kind, input.idempotencyKey, input.referenceType, input.referenceId, input.description, input.environment, input.actorId],
    },
    ...input.postings.map((posting, idx) => ({
      sql: "INSERT INTO ledger_entries (id, transaction_id, account_id, amount) VALUES (?, ?, ?, ?)",
      args: [newId("le"), txId, accounts[idx], posting.amount],
    })),
  ];
  return { txId, statements };
}

export async function recordRentalEvent(input: {
  rentalId: string;
  environment: Env;
  eventType: string;
  actorId: string;
  actorRole: string;
  payload?: Record<string, unknown>;
}): Promise<void> {
  if (!(await hasTable("rental_events"))) return;
  await db.execute({
    sql: `INSERT INTO rental_events (id, rental_id, environment, event_type, actor_id, actor_role, payload_json)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [newId("revt"), input.rentalId, input.environment, input.eventType, input.actorId, input.actorRole, input.payload ? JSON.stringify(input.payload) : null],
  }).catch(() => {});
}

/** Self-drive hire. Intake is closed until an admin enables it AND sets Peebee's percentage;
 * safe closure (cancel, return, inspections, incidents, read) stays open for existing rentals. */
export const selfDriveRoutes = new Hono();
selfDriveRoutes.use("/car/rentals/*", requireAuth);
selfDriveRoutes.use("/car/rentals/*", async (c, next) => {
  if (!(await hasTable("car_bookings")) || !(await hasTable("rentals"))) {
    return c.json({ error: "selfdrive_unavailable", message: "Self-drive isn't ready yet." }, 503);
  }
  const s = await getCarSettings();
  const path = c.req.path;
  const method = c.req.method;
  const isIntake =
    (method === "POST" && (path === "/v1/car/rentals" || path === "/v1/car/rentals/quote"))
    || (method === "GET" && (path === "/v1/car/rentals/listings" || path === "/v1/car/rentals/my-vehicles"))
    || (method === "PUT" && path.startsWith("/v1/car/rentals/listings/"))
    || (method === "POST" && /^\/v1\/car\/rentals\/[^/]+\/extensions$/.test(path))
    || (method === "GET" && /^\/v1\/car\/rentals\/[^/]+\/extensions\/quote$/.test(path));
  if (!s.enabled || !s.selfDrive.enabled || s.selfDrive.platformPercent == null) {
    if (isIntake) {
      return c.json({ error: "selfdrive_disabled", message: "Self-drive isn't available right now." }, 403);
    }
  }
  await next();
});

const fromDb = (ts: string) => new Date(`${ts.replace(" ", "T")}Z`);
const toDb = (d: Date) => d.toISOString().slice(0, 19).replace("T", " ");
const ACTIVE = "('requested', 'approved', 'active', 'disputed')";

/** Rent days: whole 24-hour blocks, at least one. */
export function rentalDays(start: Date, end: Date): number {
  return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 86400000));
}

export function rentalHourlyPrice(dailyPrice: number): number { return Math.round(dailyPrice * 1.2 / 24); }
export function rentalPrice(dailyPrice: number, start: Date, end: Date, period: "hourly" | "half_day" | "full_day"): number {
  const norm = normalizeRentalInterval(start, end, period);
  if (norm.ok) {
    if (period === "hourly") return rentalHourlyPrice(dailyPrice) * norm.value.hours;
    if (period === "half_day") return Math.round(dailyPrice * 0.6);
    return dailyPrice * norm.value.days;
  }
  const hours = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / 3_600_000));
  if (period === "hourly") return rentalHourlyPrice(dailyPrice) * hours;
  if (period === "half_day") return Math.round(dailyPrice * 0.6);
  return dailyPrice * Math.max(1, Math.ceil(hours / 24));
}

/** How a finished rental's held money is shared (deposit back minus any damage, Peebee's cut of the rent). Always adds up exactly. */
export function settleRental(input: { rent: number; deposit: number; platformPercent: number; damage: number; overtime?: number }) {
  const overtime = Math.min(Math.max(0, input.overtime ?? 0), input.deposit);
  const damage = Math.min(Math.max(0, input.damage), input.deposit - overtime);
  const platform = Math.floor(((input.rent + overtime) * input.platformPercent) / 100);
  return { damage, ...(input.overtime == null ? {} : { overtime }), platform, owner: input.rent + overtime - platform + damage, refund: input.deposit - damage - overtime };
}

async function envOf(rental: Row): Promise<Env> {
  return rental.environment === "sandbox" ? "sandbox" : "live";
}

/** Determine the exact verified funded UGX amount held for a rental using positive ledger evidence (SD3-04).
 * Reconciles actual wallet_ledger debits (initial hold + approved extensions) minus any prior refunds.
 * Quarantined/ambiguous legacy records (regardless of deposit class or stored ref) never fabricate credit. */
async function verifiedFundedAmount(rental: Row): Promise<number> {
  const environment = await envOf(rental);
  const provenance = String(rental.funding_provenance ?? "");
  if (provenance === "ambiguous_quarantined") {
    throw new Error("ambiguous_funding_quarantined");
  }
  const fundingStatus = String(rental.funding_status ?? "");
  if (fundingStatus === "pending_payment" || fundingStatus === "failed") return 0;

  // 1. Positive proof in wallet_ledger: sum actual hold debit + approved extension debits for this rental/renter/environment.
  if (await hasColumn("wallet_ledger", "idempotency_key")) {
    const holdRow = (await db.execute({
      sql: "SELECT amount FROM wallet_ledger WHERE user_id = ? AND environment = ? AND idempotency_key = ? AND amount < 0",
      args: [String(rental.renter_id), environment, `car-rental-hold:${rental.id}`],
    })).rows[0] as Row | undefined;

    if (holdRow && Number(holdRow.amount) < 0) {
      let totalDebited = Math.abs(Number(holdRow.amount));
      if (await hasTable("rental_extensions")) {
        const extDebits = (await db.execute({
          sql: `SELECT COALESCE(SUM(ABS(wl.amount)), 0) AS ext_total
                FROM rental_extensions re
                JOIN wallet_ledger wl
                  ON wl.user_id = ?
                 AND wl.environment = ?
                 AND wl.idempotency_key = 'car-rental-ext:' || re.id
                 AND wl.amount < 0
                WHERE re.rental_id = ? AND re.status = 'approved'`,
          args: [String(rental.renter_id), environment, String(rental.id)],
        })).rows[0] as Row | undefined;
        totalDebited += Number(extDebits?.ext_total ?? 0);
      }
      const priorRefundsRow = (await db.execute({
        sql: `SELECT COALESCE(SUM(amount), 0) AS refunded
              FROM wallet_ledger
              WHERE user_id = ? AND environment = ? AND amount > 0
                AND idempotency_key IN (?, ?)`,
        args: [
          String(rental.renter_id),
          environment,
          `car-rental-cancel-credit:${rental.id}`,
          `car-rental-renter-refund:${rental.id}`,
        ],
      })).rows[0] as Row | undefined;
      const priorRefunds = Number(priorRefundsRow?.refunded ?? 0);
      return Math.max(0, totalDebited - priorRefunds);
    }

    // No matching wallet_ledger hold debit exists. If the row claims funded/legacy or has a stored ref, quarantine it!
    if (
      fundingStatus === "funded"
      || fundingStatus === "legacy"
      || Number(rental.funded_amount ?? 0) > 0
      || rental.deposit_ledger_tx != null
    ) {
      throw new Error("ambiguous_funding_quarantined");
    }
    return 0;
  }

  // Fallback only for pre-idempotency_key schemas (never reaches here on migrated DB).
  return 0;
}

/** Atomically transitions a rental to cancelled/declined and refunds ONLY verified funded money. */
async function cancelOrDeclineRentalAtomically(input: {
  rental: Row;
  nextStatus: "cancelled" | "declined";
  allowedFrom: string[];
  actorId: string;
  actorRole: string;
  note: string;
}): Promise<{ ok: boolean; refunded: number }> {
  const { rental, nextStatus, allowedFrom, actorId, actorRole, note } = input;
  const rentalId = String(rental.id);
  const environment = await envOf(rental);
  const funded = await verifiedFundedAmount(rental);
  const expectedTotal = Number(rental.rent_amount ?? 0) + Number(rental.deposit_amount ?? 0);
  const refundAmount = Math.min(funded, expectedTotal);
  const depositRelease = Math.min(Number(rental.deposit_amount ?? 0), refundAmount);
  const hasDepositStatus = await hasColumn("rentals", "deposit_status");
  const hasFundingStatus = await hasColumn("rentals", "funding_status");
  const hasCancelTx = await hasColumn("rentals", "cancel_refund_tx");
  const placeholders = allowedFrom.map(() => "?").join(", ");
  const refundKey = `car-rental-cancel-credit:${rentalId}`;

  const statements: DbStatement[] = [
    {
      sql: `UPDATE rentals
            SET status = ?,
                ${hasDepositStatus ? "deposit_status = 'released', " : ""}
                ${hasFundingStatus ? "funding_status = ?, " : ""}
                ${hasCancelTx ? "cancel_refund_tx = ?, " : ""}
                updated_at = datetime('now')
            WHERE id = ? AND status IN (${placeholders}) AND environment = ?`,
      args: [
        nextStatus,
        ...(hasFundingStatus ? [refundAmount > 0 ? "refunded" : "failed"] : []),
        ...(hasCancelTx ? [refundAmount > 0 ? refundKey : null] : []),
        rentalId,
        ...allowedFrom,
        environment,
      ],
    },
    requireChangedRow,
  ];

  if (refundAmount > 0) {
    if (depositRelease > 0) {
      const ledger = await buildLedgerPostStatements({
        kind: "rental_deposit_release",
        idempotencyKey: `rental_deposit_release_${rentalId}`,
        environment,
        referenceType: "rental",
        referenceId: rentalId,
        description: `Self-drive rental deposit release (${rentalId})`,
        actorId,
        postings: [
          { ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_escrow", environment, amount: -depositRelease },
          { ownerType: "customer", ownerId: String(rental.renter_id), purpose: "deposit_escrow", environment, amount: depositRelease },
        ],
      });
      if (ledger) statements.push(...ledger.statements);
    }
    const creditStmts = await primaryWalletMovementStatements({
      userId: String(rental.renter_id),
      amount: refundAmount,
      environment,
      type: "refund",
      note,
      actorId,
      idempotencyKey: refundKey,
    });
    if (!creditStmts) throw new Error("Failed to construct renter refund statements");
    statements.push(...creditStmts);
  }

  try {
    await executeBatch(statements);
  } catch (err) {
    if (isAtomicAbort(err)) return { ok: false, refunded: 0 };
    throw err;
  }

  await recordRentalEvent({
    rentalId,
    environment,
    eventType: `rental.${nextStatus}`,
    actorId,
    actorRole,
    payload: { refunded: refundAmount, verifiedFunded: funded },
  });
  return { ok: true, refunded: refundAmount };
}

/** Pays out a rental atomically in one DB batch: status flip, escrow ledger, owner payout, and renter refund
 * all commit together or roll back together. Never leaves a split-brain settlement. */
export async function completeRental(
  rentalId: string,
  from: string[],
  damage: number,
  actorId: string,
  resolutionNote?: string,
): Promise<boolean> {
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ?", args: [rentalId] })).rows[0] as Row | undefined;
  if (!rental || !from.includes(String(rental.status))) return false;
  if (rental.settled_at) return false;

  const funded = await verifiedFundedAmount(rental);
  const expectedTotal = Number(rental.rent_amount) + Number(rental.deposit_amount);
  if (expectedTotal > 0 && funded < expectedTotal) {
    throw new Error(`Rental ${rentalId} does not have verified full funding (funded=${funded}, expected=${expectedTotal})`);
  }

  const endedAt = rental.returned_at ? fromDb(String(rental.returned_at)) : new Date();
  const bookedEnd = fromDb(String(rental.ends_at));
  const { selfDrive } = await getCarSettings();
  const graceHours = rental.overtime_grace_hours != null ? Number(rental.overtime_grace_hours) : selfDrive.overtimeGraceHours;
  const overtimeHours = Math.max(0, Math.ceil((endedAt.getTime() - bookedEnd.getTime() - graceHours * 3_600_000) / 3_600_000));
  const overtime = Math.min(Number(rental.deposit_amount), overtimeHours * (Number(rental.hourly_price) || rentalHourlyPrice(Number(rental.daily_price))));
  const parts = settleRental({ rent: Number(rental.rent_amount), deposit: Number(rental.deposit_amount), platformPercent: Number(rental.platform_percent), damage, overtime });

  const environment = await envOf(rental);
  const depositAmount = Number(rental.deposit_amount);
  let depositStatus = "released";
  if (depositAmount > 0) {
    const forfeited = depositAmount - parts.refund;
    if (forfeited >= depositAmount) depositStatus = "forfeited";
    else if (forfeited > 0) depositStatus = "partly_forfeited";
  }

  const [hasOvertimeCol, hasDepositStatusCol, hasFundingStatusCol, hasSettlementErrCol, hasOwnerTxCol, hasRenterTxCol, hasResolutionCol] = await Promise.all([
    hasColumn("rentals", "overtime_amount"),
    hasColumn("rentals", "deposit_status"),
    hasColumn("rentals", "funding_status"),
    hasColumn("rentals", "settlement_error"),
    hasColumn("rentals", "owner_payout_tx"),
    hasColumn("rentals", "renter_refund_tx"),
    hasColumn("rentals", "dispute_resolution_note"),
  ]);

  const ownerPayoutKey = `car-rental-owner-payout:${rentalId}`;
  const renterRefundKey = `car-rental-renter-refund:${rentalId}`;
  const placeholders = from.map(() => "?").join(", ");

  const statements: DbStatement[] = [
    {
      sql: `UPDATE rentals
            SET status = 'completed',
                damage_final = ?,
                owner_amount = ?,
                platform_amount = ?,
                refund_amount = ?,
                ${hasOvertimeCol ? "overtime_amount = ?, " : ""}
                ${hasDepositStatusCol ? "deposit_status = ?, " : ""}
                ${hasFundingStatusCol ? "funding_status = 'settled', " : ""}
                ${hasSettlementErrCol ? "settlement_error = NULL, " : ""}
                ${hasOwnerTxCol ? "owner_payout_tx = ?, " : ""}
                ${hasRenterTxCol ? "renter_refund_tx = ?, " : ""}
                ${hasResolutionCol && resolutionNote != null ? "dispute_resolution_note = ?, dispute_resolved_by = ?, dispute_resolved_at = datetime('now'), " : ""}
                returned_at = COALESCE(returned_at, datetime('now')),
                settled_at = datetime('now'),
                updated_at = datetime('now')
            WHERE id = ? AND status IN (${placeholders}) AND settled_at IS NULL`,
      args: [
        parts.damage,
        parts.owner,
        parts.platform,
        parts.refund,
        ...(hasOvertimeCol ? [parts.overtime ?? 0] : []),
        ...(hasDepositStatusCol ? [depositStatus] : []),
        ...(hasOwnerTxCol ? [parts.owner > 0 ? ownerPayoutKey : null] : []),
        ...(hasRenterTxCol ? [parts.refund > 0 ? renterRefundKey : null] : []),
        ...(hasResolutionCol && resolutionNote != null ? [resolutionNote, actorId] : []),
        rentalId,
        ...from,
      ],
    },
    requireChangedRow,
  ];

  if (depositAmount > 0) {
    const postings: LedgerPosting[] = [
      { ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_escrow", environment, amount: -depositAmount },
    ];
    if (parts.refund > 0) {
      postings.push({ ownerType: "customer", ownerId: String(rental.renter_id), purpose: "deposit_escrow", environment, amount: parts.refund });
    }
    const damageOrOvertime = depositAmount - parts.refund;
    if (damageOrOvertime > 0) {
      postings.push({ ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_forfeiture", environment, amount: damageOrOvertime });
    }
    const ledger = await buildLedgerPostStatements({
      kind: "rental_deposit_settlement",
      idempotencyKey: `rental_deposit_settlement_${rentalId}`,
      environment,
      referenceType: "rental",
      referenceId: rentalId,
      description: `Rental deposit escrow settlement (${rentalId})`,
      actorId,
      postings,
    });
    if (ledger) statements.push(...ledger.statements);
  }

  if (parts.owner > 0) {
    const ownerStmts = await providerWalletCreditStatements({
      providerType: "car",
      providerId: String(rental.owner_id),
      amount: parts.owner,
      environment,
      referenceType: "rental",
      referenceId: rentalId,
      idempotencyKey: ownerPayoutKey,
      actorId,
      note: "Self-drive rental — owner payout",
    });
    if (ownerStmts) {
      statements.push(...ownerStmts);
    } else {
      const legacyOwnerStmts = await primaryWalletMovementStatements({
        userId: String(rental.owner_id),
        amount: parts.owner,
        environment,
        type: "adjustment",
        note: "Self-drive rental — owner payout",
        actorId,
        idempotencyKey: ownerPayoutKey,
      });
      if (!legacyOwnerStmts) throw new Error("Failed to build owner payout statements");
      statements.push(...legacyOwnerStmts);
    }
  }

  if (parts.refund > 0) {
    const renterStmts = await primaryWalletMovementStatements({
      userId: String(rental.renter_id),
      amount: parts.refund,
      environment,
      type: "refund",
      note: "Self-drive deposit returned",
      actorId,
      idempotencyKey: renterRefundKey,
    });
    if (!renterStmts) throw new Error("Failed to build renter refund statements");
    statements.push(...renterStmts);
  }

  try {
    await executeBatch(statements);
  } catch (err) {
    if (isAtomicAbort(err)) return false;
    if (hasSettlementErrCol) {
      const msg = err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300);
      await db.execute({
        sql: "UPDATE rentals SET settlement_error = ?, updated_at = datetime('now') WHERE id = ?",
        args: [msg, rentalId],
      }).catch(() => {});
    }
    throw err;
  }

  await recordRentalEvent({
    rentalId,
    environment,
    eventType: "rental.settled",
    actorId,
    actorRole: "system",
    payload: { owner: parts.owner, refund: parts.refund, platform: parts.platform, damage: parts.damage, overtime: parts.overtime ?? 0 },
  });
  return true;
}

/** Finance recovery for any historical or partially-settled rental (e.g. completed with settled_at IS NULL,
 * or cancelled/declined with deposit_status='held' and confirmed funding). Inspects existing ledger/wallet
 * idempotency keys and posts ONLY missing legs atomically so nothing is ever credited twice. */
export async function recoverRentalSettlement(rentalId: string, actorId: string): Promise<{
  recovered: boolean;
  legsPosted: string[];
  alreadySettled?: boolean;
}> {
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ?", args: [rentalId] })).rows[0] as Row | undefined;
  if (!rental) throw new Error("not_found");
  const environment = await envOf(rental);
  const status = String(rental.status);
  const legsPosted: string[] = [];

  if (status === "completed") {
    if (rental.settled_at) return { recovered: false, legsPosted: [], alreadySettled: true };
    const funded = await verifiedFundedAmount(rental);
    const expectedTotal = Number(rental.rent_amount) + Number(rental.deposit_amount);
    if (expectedTotal > 0 && funded < expectedTotal) {
      throw new Error("unfunded_rental");
    }
    const ownerAmount = Number(rental.owner_amount ?? 0);
    const refundAmount = Number(rental.refund_amount ?? 0);
    const depositAmount = Number(rental.deposit_amount ?? 0);
    const ownerPayoutKey = `car-rental-owner-payout:${rentalId}`;
    const renterRefundKey = `car-rental-renter-refund:${rentalId}`;
    const settlementLedgerKey = `rental_deposit_settlement_${rentalId}`;

    let depositStatus = "released";
    if (depositAmount > 0) {
      const forfeited = depositAmount - refundAmount;
      if (forfeited >= depositAmount) depositStatus = "forfeited";
      else if (forfeited > 0) depositStatus = "partly_forfeited";
    }

    const [hasDepositStatusCol, hasFundingStatusCol, hasSettlementErrCol, hasOwnerTxCol, hasRenterTxCol] = await Promise.all([
      hasColumn("rentals", "deposit_status"),
      hasColumn("rentals", "funding_status"),
      hasColumn("rentals", "settlement_error"),
      hasColumn("rentals", "owner_payout_tx"),
      hasColumn("rentals", "renter_refund_tx"),
    ]);

    const statements: DbStatement[] = [
      {
        sql: `UPDATE rentals
              SET ${hasDepositStatusCol ? "deposit_status = ?, " : ""}
                  ${hasFundingStatusCol ? "funding_status = 'settled', " : ""}
                  ${hasSettlementErrCol ? "settlement_error = NULL, " : ""}
                  ${hasOwnerTxCol ? "owner_payout_tx = ?, " : ""}
                  ${hasRenterTxCol ? "renter_refund_tx = ?, " : ""}
                  settled_at = datetime('now'),
                  updated_at = datetime('now')
              WHERE id = ? AND status = 'completed' AND settled_at IS NULL`,
        args: [
          ...(hasDepositStatusCol ? [depositStatus] : []),
          ...(hasOwnerTxCol ? [ownerAmount > 0 ? ownerPayoutKey : null] : []),
          ...(hasRenterTxCol ? [refundAmount > 0 ? renterRefundKey : null] : []),
          rentalId,
        ],
      },
      requireChangedRow,
    ];

    if (depositAmount > 0) {
      const postings: LedgerPosting[] = [
        { ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_escrow", environment, amount: -depositAmount },
      ];
      if (refundAmount > 0) postings.push({ ownerType: "customer", ownerId: String(rental.renter_id), purpose: "deposit_escrow", environment, amount: refundAmount });
      const forfeited = depositAmount - refundAmount;
      if (forfeited > 0) postings.push({ ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_forfeiture", environment, amount: forfeited });
      const ledger = await buildLedgerPostStatements({
        kind: "rental_deposit_settlement",
        idempotencyKey: settlementLedgerKey,
        environment,
        referenceType: "rental",
        referenceId: rentalId,
        description: `Rental deposit escrow settlement recovery (${rentalId})`,
        actorId,
        postings,
      });
      if (ledger && ledger.statements.length > 0) {
        statements.push(...ledger.statements);
        legsPosted.push("deposit_settlement_ledger");
      }
    }

    if (ownerAmount > 0) {
      const ownerAlreadyPaid = (await hasTable("provider_wallet_ledger"))
        ? (await db.execute({
            sql: "SELECT id FROM provider_wallet_ledger WHERE provider_type = 'car' AND provider_id = ? AND environment = ? AND idempotency_key = ?",
            args: [String(rental.owner_id), environment, ownerPayoutKey],
          })).rows.length > 0
        : false;
      if (!ownerAlreadyPaid) {
        const ownerStmts = await providerWalletCreditStatements({
          providerType: "car",
          providerId: String(rental.owner_id),
          amount: ownerAmount,
          environment,
          referenceType: "rental",
          referenceId: rentalId,
          idempotencyKey: ownerPayoutKey,
          actorId,
          note: "Self-drive rental — owner payout (recovery)",
        });
        if (ownerStmts) {
          statements.push(...ownerStmts);
          legsPosted.push("owner_payout");
        }
      }
    }

    if (refundAmount > 0) {
      const renterAlreadyRefunded = (await hasColumn("wallet_ledger", "idempotency_key"))
        ? (await db.execute({
            sql: "SELECT id FROM wallet_ledger WHERE user_id = ? AND environment = ? AND idempotency_key = ?",
            args: [String(rental.renter_id), environment, renterRefundKey],
          })).rows.length > 0
        : false;
      if (!renterAlreadyRefunded) {
        const renterStmts = await primaryWalletMovementStatements({
          userId: String(rental.renter_id),
          amount: refundAmount,
          environment,
          type: "refund",
          note: "Self-drive deposit returned",
          actorId,
          idempotencyKey: renterRefundKey,
        });
        if (renterStmts) {
          statements.push(...renterStmts);
          legsPosted.push("renter_deposit_refund");
        }
      }
    }

    await executeBatch(statements);
    await recordRentalEvent({ rentalId, environment, eventType: "rental.settlement_recovered", actorId, actorRole: "admin", payload: { legsPosted } });
    return { recovered: true, legsPosted };
  }

  if ((status === "cancelled" || status === "declined") && rental.deposit_status === "held") {
    const funded = await verifiedFundedAmount(rental);
    const refundKey = `car-rental-cancel-credit:${rentalId}`;
    const alreadyRefunded = (await hasColumn("wallet_ledger", "idempotency_key"))
      ? (await db.execute({
          sql: "SELECT id FROM wallet_ledger WHERE user_id = ? AND environment = ? AND idempotency_key = ?",
          args: [String(rental.renter_id), environment, refundKey],
        })).rows.length > 0
      : false;
    const refundAmount = alreadyRefunded ? 0 : Math.min(funded, Number(rental.rent_amount) + Number(rental.deposit_amount));
    const depositRelease = Math.min(Number(rental.deposit_amount ?? 0), refundAmount);
    const hasFundingStatusCol = await hasColumn("rentals", "funding_status");
    const statements: DbStatement[] = [
      {
        sql: `UPDATE rentals SET deposit_status = 'released', ${hasFundingStatusCol ? "funding_status = ?, " : ""}updated_at = datetime('now') WHERE id = ? AND deposit_status = 'held'`,
        args: [...(hasFundingStatusCol ? [funded > 0 ? "refunded" : "failed"] : []), rentalId],
      },
      requireChangedRow,
    ];
    if (refundAmount > 0) {
      if (depositRelease > 0) {
        const ledger = await buildLedgerPostStatements({
          kind: "rental_deposit_release",
          idempotencyKey: `rental_deposit_release_${rentalId}`,
          environment,
          referenceType: "rental",
          referenceId: rentalId,
          description: `Self-drive rental deposit release recovery (${rentalId})`,
          actorId,
          postings: [
            { ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_escrow", environment, amount: -depositRelease },
            { ownerType: "customer", ownerId: String(rental.renter_id), purpose: "deposit_escrow", environment, amount: depositRelease },
          ],
        });
        if (ledger && ledger.statements.length > 0) {
          statements.push(...ledger.statements);
          legsPosted.push("deposit_release_ledger");
        }
      }
      const creditStmts = await primaryWalletMovementStatements({
        userId: String(rental.renter_id),
        amount: refundAmount,
        environment,
        type: "refund",
        note: "Self-drive rental refund recovery",
        actorId,
        idempotencyKey: refundKey,
      });
      if (creditStmts) {
        statements.push(...creditStmts);
        legsPosted.push("renter_cancel_refund");
      }
    }
    await executeBatch(statements);
    await recordRentalEvent({ rentalId, environment, eventType: "rental.refund_recovered", actorId, actorRole: "admin", payload: { legsPosted, refundAmount } });
    return { recovered: true, legsPosted };
  }

  return { recovered: false, legsPosted: [], alreadySettled: true };
}

/** Verify current live eligibility of owner, vehicle, verified insurance/roadworthiness, renter KYC, age, and independently verified driving permit (SD3-02). */
async function checkLiveEligibility(
  rental: Row,
  targetEndsAt?: Date,
): Promise<{ ok: true } | { ok: false; error: string; message: string }> {
  const isDemo = String(rental.vehicle_id ?? "").startsWith("demo-rent-") && rental.environment === "sandbox";
  if (isDemo) return { ok: true };

  const environment = await envOf(rental);
  const isLive = environment === "live";
  const { selfDrive } = await getCarSettings();
  const endsAt = targetEndsAt ?? fromDb(String(rental.ends_at));
  const endsAtDay = endsAt.toISOString().slice(0, 10);

  const [hasVehIns, hasVehInsVer, hasListingIns, hasListingVer] = await Promise.all([
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
    hasColumn("rental_listings", "insurance_expires_on"),
    hasColumn("rental_listings", "insurance_verified"),
  ]);

  const vehicle = (await db.execute({
    sql: `SELECT status${hasVehIns ? ", insurance_expiry" : ""}${hasVehInsVer ? ", insurance_verified_at" : ""} FROM vehicles WHERE id = ?`,
    args: [String(rental.vehicle_id)],
  })).rows[0] as Row | undefined;
  if (!vehicle || vehicle.status !== "approved") {
    return { ok: false, error: "vehicle_not_approved", message: "This vehicle is no longer approved for self-drive rentals." };
  }
  if (hasVehIns && vehicle.insurance_expiry && String(vehicle.insurance_expiry) < endsAtDay) {
    return { ok: false, error: "insurance_expired", message: "This vehicle's insurance expires before the rental ends." };
  }

  if (hasListingIns) {
    const listing = (await db.execute({
      sql: `SELECT insurance_expires_on, roadworthy_expires_on${hasListingVer ? ", insurance_verified, roadworthy_verified" : ""} FROM rental_listings WHERE vehicle_id = ? AND environment = ?`,
      args: [String(rental.vehicle_id), environment],
    })).rows[0] as Row | undefined;
    if (listing?.insurance_expires_on && String(listing.insurance_expires_on) < endsAtDay) {
      return { ok: false, error: "insurance_expired", message: "The vehicle's rental insurance expires before the rental ends." };
    }
    if (listing?.roadworthy_expires_on && String(listing.roadworthy_expires_on) < endsAtDay) {
      return { ok: false, error: "roadworthy_expired", message: "The vehicle's roadworthiness certificate expires before the rental ends." };
    }
    if (isLive && hasListingVer) {
      const hasVerifiedIns =
        (listing?.insurance_expires_on && String(listing.insurance_expires_on) >= endsAtDay && Number(listing.insurance_verified ?? 0) === 1)
        || (hasVehIns && hasVehInsVer && vehicle.insurance_expiry && String(vehicle.insurance_expiry) >= endsAtDay && Boolean(vehicle.insurance_verified_at));
      if (!hasVerifiedIns) {
        return { ok: false, error: "insurance_unverified", message: "This vehicle lacks independently verified insurance covering the rental period." };
      }
      const hasVerifiedRoadworthy = Boolean(listing?.roadworthy_expires_on && String(listing.roadworthy_expires_on) >= endsAtDay && Number(listing.roadworthy_verified ?? 0) === 1);
      if (!hasVerifiedRoadworthy) {
        return { ok: false, error: "roadworthy_unverified", message: "This vehicle lacks an independently verified roadworthiness certificate covering the rental period." };
      }
    }
  } else if (isLive) {
    return { ok: false, error: "compliance_schema_missing", message: "Vehicle compliance verification is not ready." };
  }

  const owner = (await db.execute({ sql: "SELECT owner_status FROM car_partners WHERE user_id = ?", args: [String(rental.owner_id)] })).rows[0] as Row | undefined;
  if (!owner || owner.owner_status !== "approved") {
    return { ok: false, error: "owner_not_approved", message: "The vehicle owner account is no longer approved for self-drive rentals." };
  }

  if (await hasTable("selfdrive_renter_kyc")) {
    const [hasPermitCols, hasPermitVer] = await Promise.all([
      hasColumn("selfdrive_renter_kyc", "permit_number"),
      hasColumn("selfdrive_renter_kyc", "permit_verified"),
    ]);
    const kyc = (await db.execute({
      sql: `SELECT status${hasPermitCols ? ", permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at" : ""}${hasPermitVer ? ", permit_verified" : ""} FROM selfdrive_renter_kyc WHERE user_id = ?`,
      args: [String(rental.renter_id)],
    })).rows[0] as Row | undefined;
    if (!kyc || kyc.status !== "approved") {
      return { ok: false, error: "renter_not_approved", message: "The renter's verification is no longer approved. Cancel and refund instead of handing over." };
    }
    if (isLive && (!hasPermitCols || !hasPermitVer)) {
      return { ok: false, error: "verification_unavailable", message: "Renter permit verification schema is not ready." };
    }
    if (hasPermitCols) {
      if (isLive && hasPermitVer) {
        if (Number(kyc.permit_verified ?? 0) !== 1 || !kyc.permit_photo_key || !kyc.permit_number || !kyc.permit_expiry) {
          return { ok: false, error: "permit_not_verified", message: "The renter's driving permit has not been independently verified by Peebee staff." };
        }
        if (!kyc.date_of_birth) {
          return { ok: false, error: "dob_missing", message: "A verified date of birth is required for live self-drive rentals." };
        }
        if (!kyc.review_expires_at) {
          return { ok: false, error: "verification_expired", message: "The renter's verification record requires renewal." };
        }
      }
      if (kyc.review_expires_at && String(kyc.review_expires_at) < endsAtDay) {
        return { ok: false, error: "verification_expired", message: "The renter's identity/permit verification has expired and must be renewed." };
      }
      if (kyc.date_of_birth) {
        const age = ageYearsOnDate(String(kyc.date_of_birth));
        if (age == null || age < (selfDrive.minRenterAge ?? 23)) {
          return { ok: false, error: "age_requirement_not_met", message: `Renter must be at least ${selfDrive.minRenterAge ?? 23} years old.` };
        }
      }
      if (kyc.permit_number && String(kyc.permit_number).trim().toUpperCase() !== String(rental.licence_number ?? "").trim().toUpperCase()) {
        return { ok: false, error: "permit_mismatch", message: "Driving permit differs from the verified permit on file. Re-verification is required." };
      }
      if (kyc.permit_expiry) {
        const verifiedExp = parseCalendarDate(String(kyc.permit_expiry));
        if (!verifiedExp || verifiedExp.endOfDayKampala.getTime() < endsAt.getTime()) {
          return { ok: false, error: "licence_expires", message: "The renter's verified driving permit expires before the rental ends." };
        }
      }
    }
  } else if (isLive) {
    return { ok: false, error: "verification_unavailable", message: "Renter verification is not ready." };
  }

  const parsedExp = parseCalendarDate(String(rental.licence_expiry ?? ""));
  if (!parsedExp || parsedExp.endOfDayKampala.getTime() < endsAt.getTime()) {
    return { ok: false, error: "licence_expires", message: "The renter's driving licence does not remain valid through the end of the rental." };
  }
  return { ok: true };
}

/** Check whether an inspection has all 7 required distinct slots. */
async function getCompleteInspectionForPhase(rentalId: string, phase: "pickup" | "return", requireAllSlots: boolean): Promise<Row | null> {
  if (!(await hasTable("rental_inspections")) || !(await hasTable("rental_inspection_photos"))) return null;
  const inspections = (await db.execute({
    sql: "SELECT * FROM rental_inspections WHERE rental_id = ? AND phase = ? ORDER BY completed_at DESC",
    args: [rentalId, phase],
  })).rows as Row[];
  for (const insp of inspections) {
    const slotsRows = (await db.execute({
      sql: "SELECT DISTINCT slot FROM rental_inspection_photos WHERE inspection_id = ?",
      args: [String(insp.id)],
    })).rows as Row[];
    const slots = new Set(slotsRows.map((r) => String(r.slot)));
    if (!requireAllSlots) {
      if (slots.size > 0) return insp;
    } else if (REQUIRED_INSPECTION_SLOTS.every((s) => slots.has(s))) {
      return insp;
    }
  }
  return null;
}

// ---- Owner: list a vehicle, answer requests, hand over, take back ------------------

const listingSchema = z.object({
  dailyPrice: z.number().int().min(1).max(100_000_000),
  depositAmount: z.number().int().min(0).max(1_000_000_000),
  notes: z.string().trim().max(300).optional(),
  active: z.boolean().default(true),
  hourlyEnabled: z.boolean().default(true),
  halfDayEnabled: z.boolean().default(true),
  fullDayEnabled: z.boolean().default(true),
  pickupArea: z.string().trim().max(120).optional(),
  pickupAddress: z.string().trim().max(240).optional(),
  pickupLat: z.number().min(-90).max(90).optional(),
  pickupLng: z.number().min(-180).max(180).optional(),
  insurancePolicyRef: z.string().trim().max(80).optional(),
  insuranceExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  roadworthyExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

selfDriveRoutes.put("/car/rentals/listings/:vehicleId", async (c) => {
  const vehicleId = c.req.param("vehicleId") as string;
  const user = c.get("user");
  const parsed = listingSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const { selfDrive } = await getCarSettings();
  const environment = await getPlatformEnvironment();
  const vehicle = (await db.execute({ sql: "SELECT status FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0] as Row | undefined;
  if (!vehicle) return c.json({ error: "not_found" }, 404);
  if (vehicle.status !== "approved") return c.json({ error: "vehicle_not_approved", message: "Only approved vehicles can be listed." }, 409);
  if (environment === "live") {
    const owner = (await db.execute({ sql: "SELECT owner_status FROM car_partners WHERE user_id = ?", args: [user.sub] })).rows[0] as Row | undefined;
    if (!owner || owner.owner_status !== "approved") {
      return c.json({ error: "owner_not_approved", message: "Only approved vehicle owners can publish live listings." }, 409);
    }
  }
  if (parsed.data.depositAmount < selfDrive.minDeposit) {
    return c.json({ error: "deposit_too_low", message: `The deposit must be at least UGX ${selfDrive.minDeposit.toLocaleString("en-UG")}.` }, 400);
  }
  const hasScopedPk = await hasColumn("rental_listings", "pickup_area");
  const hasPeriods = await hasColumn("rental_listings", "hourly_enabled");
  const hasEnvironment = await hasColumn("rental_listings", "environment");

  if (hasScopedPk) {
    const hasVerCols = await hasColumn("rental_listings", "insurance_verified");
    await db.execute({
      sql: `INSERT INTO rental_listings (
              vehicle_id, environment, daily_price, deposit_amount, notes, active,
              hourly_enabled, half_day_enabled, full_day_enabled,
              pickup_area, pickup_address, pickup_lat, pickup_lng,
              insurance_policy_ref, insurance_expires_on, roadworthy_expires_on
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(vehicle_id, environment) DO UPDATE SET
              daily_price = excluded.daily_price,
              deposit_amount = excluded.deposit_amount,
              notes = excluded.notes,
              active = excluded.active,
              hourly_enabled = excluded.hourly_enabled,
              half_day_enabled = excluded.half_day_enabled,
              full_day_enabled = excluded.full_day_enabled,
              pickup_area = COALESCE(excluded.pickup_area, rental_listings.pickup_area),
              pickup_address = COALESCE(excluded.pickup_address, rental_listings.pickup_address),
              pickup_lat = COALESCE(excluded.pickup_lat, rental_listings.pickup_lat),
              pickup_lng = COALESCE(excluded.pickup_lng, rental_listings.pickup_lng),
              insurance_policy_ref = COALESCE(excluded.insurance_policy_ref, rental_listings.insurance_policy_ref),
              insurance_expires_on = COALESCE(excluded.insurance_expires_on, rental_listings.insurance_expires_on),
              roadworthy_expires_on = COALESCE(excluded.roadworthy_expires_on, rental_listings.roadworthy_expires_on),
              ${hasVerCols ? "insurance_verified = CASE WHEN excluded.insurance_expires_on IS NOT NULL AND excluded.insurance_expires_on IS NOT rental_listings.insurance_expires_on THEN 0 ELSE rental_listings.insurance_verified END, roadworthy_verified = CASE WHEN excluded.roadworthy_expires_on IS NOT NULL AND excluded.roadworthy_expires_on IS NOT rental_listings.roadworthy_expires_on THEN 0 ELSE rental_listings.roadworthy_verified END, " : ""}
              updated_at = datetime('now')`,
      args: [
        vehicleId, environment, parsed.data.dailyPrice, parsed.data.depositAmount, parsed.data.notes ?? null, parsed.data.active ? 1 : 0,
        parsed.data.hourlyEnabled ? 1 : 0, parsed.data.halfDayEnabled ? 1 : 0, parsed.data.fullDayEnabled ? 1 : 0,
        parsed.data.pickupArea ?? null, parsed.data.pickupAddress ?? null, parsed.data.pickupLat ?? null, parsed.data.pickupLng ?? null,
        parsed.data.insurancePolicyRef ?? null, parsed.data.insuranceExpiresOn ?? null, parsed.data.roadworthyExpiresOn ?? null,
      ],
    });
  } else {
    // Pre-migration safety: never overwrite a listing belonging to a different environment.
    if (hasEnvironment) {
      const existing = (await db.execute({ sql: "SELECT environment FROM rental_listings WHERE vehicle_id = ?", args: [vehicleId] })).rows[0] as Row | undefined;
      if (existing && existing.environment && existing.environment !== environment) {
        return c.json({ error: "environment_conflict", message: "Apply migration 0351 before editing the same vehicle in both live and sandbox." }, 409);
      }
    }
    if (hasPeriods) {
      await db.execute({
        sql: `INSERT INTO rental_listings (vehicle_id, daily_price, deposit_amount, notes, active, hourly_enabled, half_day_enabled, full_day_enabled${hasEnvironment ? ", environment" : ""}) VALUES (?, ?, ?, ?, ?, ?, ?, ?${hasEnvironment ? ", ?" : ""})
              ON CONFLICT(vehicle_id) DO UPDATE SET daily_price = excluded.daily_price, deposit_amount = excluded.deposit_amount, notes = excluded.notes, active = excluded.active, hourly_enabled = excluded.hourly_enabled, half_day_enabled = excluded.half_day_enabled, full_day_enabled = excluded.full_day_enabled, updated_at = datetime('now')`,
        args: [vehicleId, parsed.data.dailyPrice, parsed.data.depositAmount, parsed.data.notes ?? null, parsed.data.active ? 1 : 0, parsed.data.hourlyEnabled ? 1 : 0, parsed.data.halfDayEnabled ? 1 : 0, parsed.data.fullDayEnabled ? 1 : 0, ...(hasEnvironment ? [environment] : [])],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO rental_listings (vehicle_id, daily_price, deposit_amount, notes, active) VALUES (?, ?, ?, ?, ?) ON CONFLICT(vehicle_id) DO UPDATE SET daily_price = excluded.daily_price, deposit_amount = excluded.deposit_amount, notes = excluded.notes, active = excluded.active, updated_at = datetime('now')`,
        args: [vehicleId, parsed.data.dailyPrice, parsed.data.depositAmount, parsed.data.notes ?? null, parsed.data.active ? 1 : 0],
      });
    }
  }
  return c.json({ ok: true });
});

selfDriveRoutes.get("/car/rentals/my-vehicles", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const hasProfiles = await hasColumn("vehicles", "model_catalog_id") && await hasColumn("vehicles", "service_class") && await hasColumn("vehicles", "condition_grade") && await hasColumn("vehicles", "seat_capacity") && await hasColumn("vehicles", "features_json");
  const hasServiceDate = await hasColumn("vehicles", "last_service_date");
  const hasScopedPk = await hasColumn("rental_listings", "pickup_area");
  const hasPeriods = await hasColumn("rental_listings", "hourly_enabled");
  const hasEnvironment = await hasColumn("rental_listings", "environment");

  const vehicles = await db.execute({
    sql: `SELECT v.id, v.plate, v.make, v.model, v.status, l.daily_price, l.deposit_amount, l.active, l.notes${hasProfiles ? ", v.model_catalog_id, v.service_class, v.condition_grade, v.seat_capacity" : ""}${hasServiceDate ? ", v.last_service_date" : ""}${hasPeriods ? ", l.hourly_enabled, l.half_day_enabled, l.full_day_enabled" : ""}${hasScopedPk ? ", l.pickup_area, l.pickup_address, l.insurance_policy_ref, l.insurance_expires_on, l.roadworthy_expires_on" : ""}
          FROM vehicles v LEFT JOIN rental_listings l ON l.vehicle_id = v.id${hasEnvironment ? " AND l.environment = ?" : ""} WHERE v.owner_id = ? AND v.status = 'approved' ORDER BY v.created_at DESC`,
    args: [...(hasEnvironment ? [environment] : []), user.sub],
  });
  const rentals = await db.execute({
    sql: `SELECT r.*, v.plate, u.name AS renter_name FROM rentals r JOIN vehicles v ON v.id = r.vehicle_id JOIN users u ON u.id = r.renter_id
          WHERE r.owner_id = ? AND r.environment = ? ORDER BY r.created_at DESC LIMIT 100`,
    args: [user.sub, environment],
  });
  return c.json({
    vehicles: (vehicles.rows as Row[]).map((v) => ({
      ...v,
      ...(hasProfiles ? { standard_daily_price: CAR_MODEL_CATALOG.find((m) => m.id === v.model_catalog_id)?.standardDailyUgx ?? null } : {}),
    })),
    rentals: rentals.rows.map((row) => publicRental(row as Row, true)),
  });
});

const RENTER_KYC_MIME = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);
const RENTER_KYC_MAX_BYTES = 8 * 1024 * 1024;

selfDriveRoutes.get("/car/rentals/renter-profile", requireRole("customer"), async (c) => {
  if (await getPlatformEnvironment() === "sandbox") {
    return c.json({
      status: "approved", isSimulated: true, ninMasked: "••••••••••0000", residentialAddress: "Practice address · Entebbe",
      residenceMethod: "bill", hasNationalId: true, hasRentReceipt: false, hasLandlordLetter: false, hasResidenceBill: true,
      tenancyStart: null, tenancyEnd: null, reviewNotes: null, hasPermitPhoto: true, permitNumberMasked: "••••00", permitExpiry: "2030-12-31",
    });
  }
  if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ error: "verification_unavailable", message: "Renter verification is being set up. Please try again later." }, 503);
  const user = c.get("user");
  const [hasPermitCols, hasPermitVer] = await Promise.all([
    hasColumn("selfdrive_renter_kyc", "permit_number"),
    hasColumn("selfdrive_renter_kyc", "permit_verified"),
  ]);
  const row = (await db.execute({
    sql: `SELECT nin, residential_address, residence_method, rent_receipt_key, landlord_letter_key, residence_bill_key, tenancy_start, tenancy_end, status, review_notes${hasPermitCols ? ", permit_number, permit_expiry, permit_class, permit_photo_key, date_of_birth" : ""}${hasPermitVer ? ", permit_verified" : ""}
          FROM selfdrive_renter_kyc WHERE user_id = ?`,
    args: [user.sub],
  })).rows[0] as Row | undefined;
  const nin = String(row?.nin ?? "");
  const permit = String(row?.permit_number ?? "");
  const permitVerified = Boolean(
    row?.status === "approved"
    && row?.permit_photo_key
    && row?.permit_number
    && row?.permit_expiry
    && (!hasPermitVer || Number(row?.permit_verified ?? 0) === 1),
  );
  return c.json({
    status: row?.status ?? "incomplete",
    isSimulated: false,
    ninMasked: nin ? `••••••••••${nin.slice(-4)}` : null,
    residentialAddress: row?.residential_address ?? null,
    residenceMethod: row?.residence_method ?? null,
    hasNationalId: Boolean(row?.nin),
    hasRentReceipt: Boolean(row?.rent_receipt_key),
    hasLandlordLetter: Boolean(row?.landlord_letter_key),
    hasResidenceBill: Boolean(row?.residence_bill_key),
    tenancyStart: row?.tenancy_start ?? null,
    tenancyEnd: row?.tenancy_end ?? null,
    reviewNotes: row?.status === "rejected" ? row?.review_notes ?? null : null,
    hasPermitPhoto: Boolean(row?.permit_photo_key),
    permitVerified,
    permitNumberMasked: permit ? `••••${permit.slice(-2)}` : null,
    permitExpiry: row?.permit_expiry ?? null,
    permitClass: row?.permit_class ?? null,
    dateOfBirth: row?.date_of_birth ?? null,
  });
});

/** National ID, driving permit and residence proofs are private: only the customer and authorised Car admins can retrieve them. */
selfDriveRoutes.post("/car/rentals/renter-profile", requireRole("customer"), async (c) => {
  if (await getPlatformEnvironment() === "sandbox") return c.json({ ok: true, status: "approved" }, 201);
  if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ error: "verification_unavailable", message: "Renter verification is being set up. Please try again later." }, 503);
  const user = c.get("user");
  const form = await c.req.formData().catch(() => null);
  if (!form) return c.json({ error: "invalid_body", message: "Complete the identity and residence form." }, 400);
  const nin = String(form.get("nin") ?? "").trim().toUpperCase();
  const residentialAddress = String(form.get("residentialAddress") ?? "").trim();
  const method = form.get("residenceMethod");
  const permitNumber = String(form.get("permitNumber") ?? "").trim() || null;
  const permitExpiry = String(form.get("permitExpiry") ?? "").trim() || null;
  const permitClass = String(form.get("permitClass") ?? "").trim() || null;
  const dateOfBirth = String(form.get("dateOfBirth") ?? "").trim() || null;

  if (!/^[A-Z0-9]{14}$/.test(nin)) return c.json({ error: "invalid_nin", message: "Enter the 14-character NIN shown on your National ID." }, 400);
  if (residentialAddress.length < 5 || residentialAddress.length > 250) return c.json({ error: "invalid_residential_address", message: "Enter your current area, street or village, and house or landmark details." }, 400);
  if (method !== "rent_and_landlord_letter" && method !== "bill") return c.json({ error: "invalid_residence_method" }, 400);
  const { selfDrive } = await getCarSettings();
  if (dateOfBirth) {
    const age = ageYearsOnDate(dateOfBirth);
    if (age == null) return c.json({ error: "invalid_dob", message: "Enter a valid date of birth (YYYY-MM-DD)." }, 400);
    if (age < (selfDrive.minRenterAge ?? 23)) {
      return c.json({ error: "age_requirement_not_met", message: `You must be at least ${selfDrive.minRenterAge ?? 23} years old for self-drive rentals.` }, 400);
    }
  }
  if (permitExpiry) {
    const parsedPermitExp = parseCalendarDate(permitExpiry);
    if (!parsedPermitExp || parsedPermitExp.endOfDayKampala.getTime() < Date.now()) {
      return c.json({ error: "invalid_licence_expiry", message: "Your driving permit expiry date must be valid and in the future." }, 400);
    }
  }
  const hasPermitCols = await hasColumn("selfdrive_renter_kyc", "permit_number");
  const requirePermitPhoto = Boolean(hasPermitCols && permitNumber);
  const files: Array<{ field: string; file: FormDataEntryValue | null; optional?: boolean }> = [
    { field: "national_id", file: form.get("nationalId") },
    { field: "permit_photo", file: form.get("permitPhoto"), optional: !requirePermitPhoto },
  ];
  let tenancyStart: string | null = null;
  let tenancyEnd: string | null = null;
  if (method === "rent_and_landlord_letter") {
    tenancyStart = String(form.get("tenancyStart") ?? "");
    tenancyEnd = String(form.get("tenancyEnd") ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tenancyStart) || !/^\d{4}-\d{2}-\d{2}$/.test(tenancyEnd) || tenancyStart > tenancyEnd || tenancyEnd < new Date().toISOString().slice(0, 10)) {
      return c.json({ error: "invalid_tenancy_dates", message: "Enter the start and current end date of your tenancy agreement." }, 400);
    }
    files.push({ field: "rent_receipt", file: form.get("rentReceipt") }, { field: "landlord_letter", file: form.get("landlordLetter") });
  } else {
    files.push({ field: "residence_bill", file: form.get("residenceBill") });
  }
  for (const item of files) {
    if (item.optional && !item.file) continue;
    if (!(item.file instanceof File)) return c.json({ error: "missing_document", message: `Upload the ${item.field.replaceAll("_", " ")} document.` }, 400);
    if (!RENTER_KYC_MIME.has(baseMimeType(item.file.type))) return c.json({ error: "unsupported_file_type", message: "Documents must be JPG, PNG, WebP or PDF." }, 400);
    if (item.file.size > RENTER_KYC_MAX_BYTES) return c.json({ error: "file_too_large", message: "Each document must be 8 MB or smaller." }, 400);
  }
  const bucket = getR2Bucket();
  const keys: Record<string, string> = {};
  const uploaded: string[] = [];
  const oneYearOut = new Date(Date.now() + 365 * 86_400_000).toISOString().slice(0, 10);
  const reviewExpiresAt = permitExpiry && permitExpiry < oneYearOut ? permitExpiry : oneYearOut;
  try {
    for (const item of files) {
      if (!(item.file instanceof File)) continue;
      const key = `selfdrive-renter-kyc/${user.sub}/${newId("doc")}.${extensionForMime(item.file.type, "bin")}`;
      await bucket.put(key, await item.file.arrayBuffer(), { httpMetadata: { contentType: item.file.type } });
      keys[item.field] = key;
      uploaded.push(key);
    }
    const previous = (await db.execute({
      sql: `SELECT national_id_key, rent_receipt_key, landlord_letter_key, residence_bill_key${hasPermitCols ? ", permit_photo_key" : ""} FROM selfdrive_renter_kyc WHERE user_id = ?`,
      args: [user.sub],
    })).rows[0] as Row | undefined;
    if (hasPermitCols) {
      const hasPermitVer = await hasColumn("selfdrive_renter_kyc", "permit_verified");
      await db.execute({
        sql: `INSERT INTO selfdrive_renter_kyc (user_id, nin, residential_address, national_id_key, residence_method, rent_receipt_key, landlord_letter_key, residence_bill_key, tenancy_start, tenancy_end, permit_number, permit_expiry, permit_class, permit_photo_key, date_of_birth, review_expires_at${hasPermitVer ? ", permit_verified, permit_verified_by, permit_verified_at" : ""}, status, review_notes, reviewed_by, reviewed_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${hasPermitVer ? ", 0, NULL, NULL" : ""}, 'pending', NULL, NULL, NULL, datetime('now'))
              ON CONFLICT(user_id) DO UPDATE SET nin = excluded.nin, residential_address = excluded.residential_address, national_id_key = excluded.national_id_key, residence_method = excluded.residence_method, rent_receipt_key = excluded.rent_receipt_key, landlord_letter_key = excluded.landlord_letter_key, residence_bill_key = excluded.residence_bill_key, tenancy_start = excluded.tenancy_start, tenancy_end = excluded.tenancy_end, permit_number = COALESCE(excluded.permit_number, selfdrive_renter_kyc.permit_number), permit_expiry = COALESCE(excluded.permit_expiry, selfdrive_renter_kyc.permit_expiry), permit_class = COALESCE(excluded.permit_class, selfdrive_renter_kyc.permit_class), permit_photo_key = COALESCE(excluded.permit_photo_key, selfdrive_renter_kyc.permit_photo_key), date_of_birth = COALESCE(excluded.date_of_birth, selfdrive_renter_kyc.date_of_birth), review_expires_at = excluded.review_expires_at${hasPermitVer ? ", permit_verified = 0, permit_verified_by = NULL, permit_verified_at = NULL" : ""}, status = 'pending', review_notes = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = datetime('now')`,
        args: [user.sub, nin, residentialAddress, keys.national_id, method, keys.rent_receipt ?? null, keys.landlord_letter ?? null, keys.residence_bill ?? null, tenancyStart, tenancyEnd, permitNumber, permitExpiry, permitClass, keys.permit_photo ?? null, dateOfBirth, reviewExpiresAt],
      });
    } else {
      await db.execute({
        sql: `INSERT INTO selfdrive_renter_kyc (user_id, nin, residential_address, national_id_key, residence_method, rent_receipt_key, landlord_letter_key, residence_bill_key, tenancy_start, tenancy_end, status, review_notes, reviewed_by, reviewed_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, datetime('now'))
              ON CONFLICT(user_id) DO UPDATE SET nin = excluded.nin, residential_address = excluded.residential_address, national_id_key = excluded.national_id_key, residence_method = excluded.residence_method, rent_receipt_key = excluded.rent_receipt_key, landlord_letter_key = excluded.landlord_letter_key, residence_bill_key = excluded.residence_bill_key, tenancy_start = excluded.tenancy_start, tenancy_end = excluded.tenancy_end, status = 'pending', review_notes = NULL, reviewed_by = NULL, reviewed_at = NULL, updated_at = datetime('now')`,
        args: [user.sub, nin, residentialAddress, keys.national_id, method, keys.rent_receipt ?? null, keys.landlord_letter ?? null, keys.residence_bill ?? null, tenancyStart, tenancyEnd],
      });
    }
    for (const key of [previous?.national_id_key, previous?.rent_receipt_key, previous?.landlord_letter_key, previous?.residence_bill_key, ...(keys.permit_photo ? [previous?.permit_photo_key] : [])]) {
      if (key) await bucket.delete(String(key)).catch(() => undefined);
    }
  } catch (err) {
    await Promise.all(uploaded.map((key) => bucket.delete(key).catch(() => undefined)));
    console.error("Self-drive renter verification upload failed:", err);
    return c.json({ error: "upload_failed", message: "We couldn't save your verification documents. Please retry." }, 502);
  }
  return c.json({ ok: true, status: "pending" }, 201);
});

export function rentalSettlementPending(r: Row) {
  return (r.status === "completed" && !r.settled_at)
    || ((r.status === "declined" || r.status === "cancelled") && r.deposit_status === "held" && Number(r.funded_amount ?? 1) > 0);
}

function publicRental(r: Row, ownerView = false) {
  const settlementPending = rentalSettlementPending(r);
  const isOverdue = r.status === "active" && r.ends_at != null && fromDb(String(r.ends_at)).getTime() < Date.now();
  return {
    id: r.id,
    vehicle_id: r.vehicle_id,
    plate: r.plate ?? null,
    renter_name: r.renter_name ?? null,
    owner_name: r.owner_name ?? null,
    environment: r.environment ?? "live",
    starts_at: fromDb(String(r.starts_at)).toISOString(),
    ends_at: fromDb(String(r.ends_at)).toISOString(),
    scheduled_starts_at: r.scheduled_starts_at ? fromDb(String(r.scheduled_starts_at)).toISOString() : fromDb(String(r.starts_at)).toISOString(),
    scheduled_ends_at: r.scheduled_ends_at ? fromDb(String(r.scheduled_ends_at)).toISOString() : fromDb(String(r.ends_at)).toISOString(),
    days: r.days,
    rent_amount: r.rent_amount,
    deposit_amount: r.deposit_amount,
    funded_amount: r.funded_amount ?? null,
    funding_status: r.funding_status ?? null,
    status: r.status,
    damage_claim: r.damage_claim,
    period_type: r.period_type,
    handed_over_at: r.handed_over_at ? fromDb(String(r.handed_over_at)).toISOString() : null,
    overtime_amount: settlementPending ? null : r.overtime_amount,
    overtime_grace_hours: r.overtime_grace_hours ?? null,
    licence_number: ownerView && r.licence_number ? `••••${String(r.licence_number).slice(-2)}` : r.licence_number,
    licence_expiry: r.licence_expiry,
    owner_amount: settlementPending ? null : r.owner_amount,
    refund_amount: settlementPending ? null : r.refund_amount,
    settlement_pending: settlementPending,
    hourly_price: r.hourly_price,
    deposit_status: r.deposit_status ?? "held",
    pickup_inspection_id: r.pickup_inspection_id ?? null,
    return_inspection_id: r.return_inspection_id ?? null,
    renter_handover_ack_at: r.renter_handover_ack_at ? fromDb(String(r.renter_handover_ack_at)).toISOString() : null,
    renter_return_ack_at: r.renter_return_ack_at ? fromDb(String(r.renter_return_ack_at)).toISOString() : null,
    renter_dispute_note: r.renter_dispute_note ?? null,
    incident_status: r.incident_status ?? "none",
    incident_notes: r.incident_notes ?? null,
    keys_returned_confirmed: Boolean(r.keys_returned_confirmed),
    physical_return_confirmed_at: r.physical_return_confirmed_at ? fromDb(String(r.physical_return_confirmed_at)).toISOString() : null,
    is_overdue: isOverdue,
  };
}

selfDriveRoutes.post("/car/rentals/:id/decision", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ approve: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND owner_id = ? AND environment = ?", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);

  if (parsed.data.approve) {
    // SD-05: re-verify vehicle, owner, renter KYC, licence, and confirmed funding before approval.
    let funded: number;
    try {
      funded = await verifiedFundedAmount(rental);
    } catch (err) {
      if (err instanceof Error && err.message === "ambiguous_funding_quarantined") {
        return c.json({ error: "ambiguous_funding_quarantined", message: "This legacy rental requires Finance verification before approval." }, 409);
      }
      throw err;
    }
    if (funded < Number(rental.rent_amount) + Number(rental.deposit_amount)) {
      return c.json({ error: "unfunded_booking", message: "This request does not have confirmed funding and cannot be approved." }, 409);
    }
    const elig = await checkLiveEligibility(rental);
    if (!elig.ok) return c.json({ error: elig.error, message: elig.message }, 409);

    const flipped = await db.execute({
      sql: "UPDATE rentals SET status = 'approved', updated_at = datetime('now') WHERE id = ? AND status = 'requested' AND environment = ?",
      args: [id, environment],
    });
    if (flipped.rowsAffected === 0) return c.json({ error: "invalid_status", message: "This request has already been answered." }, 409);
    await recordRentalEvent({ rentalId: id, environment, eventType: "rental.approved", actorId: user.sub, actorRole: "owner" });
  } else {
    let res: { ok: boolean; refunded: number };
    try {
      res = await cancelOrDeclineRentalAtomically({
        rental,
        nextStatus: "declined",
        allowedFrom: ["requested"],
        actorId: user.sub,
        actorRole: "owner",
        note: "Self-drive request declined — returned",
      });
    } catch (err) {
      if (err instanceof Error && err.message === "ambiguous_funding_quarantined") {
        return c.json({ error: "ambiguous_funding_quarantined", message: "This legacy rental requires Finance verification before refunding." }, 409);
      }
      throw err;
    }
    if (!res.ok) return c.json({ error: "invalid_status", message: "This request has already been answered." }, 409);
  }

  notifyUser(String(rental.renter_id), {
    title: parsed.data.approve ? "Your car rental was approved" : "Your car rental was declined",
    body: parsed.data.approve ? "Arrange the handover with the owner." : "Your payment has been returned to your wallet.",
    url: "/rent/manage",
    tag: `rental-${id}`,
  }).catch(() => {});
  return c.json({ ok: true });
});

selfDriveRoutes.post("/car/rentals/:id/handover", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const body = z.object({ handoverPin: z.string().trim().min(4).max(12).optional() }).safeParse(await c.req.json().catch(() => ({})));
  const handoverPin = body.success ? body.data.handoverPin : undefined;

  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND owner_id = ? AND environment = ? AND status = 'approved'", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "invalid_status", message: "Only an approved rental can be handed over." }, 409);

  // SD-05: re-verify current vehicle, owner, renter KYC, and licence eligibility at physical handover.
  const elig = await checkLiveEligibility(rental);
  if (!elig.ok) return c.json({ error: elig.error, message: elig.message }, 409);

  const s = await getCarSettings();
  const isDemo = String(rental.vehicle_id ?? "").startsWith("demo-rent-") && environment === "sandbox";

  // SD-03: Enforce Admin-configured handover window around scheduled pickup time.
  if (!isDemo && s.selfDrive.handoverEarlyMinutes != null) {
    const scheduledStart = fromDb(String(rental.scheduled_starts_at ?? rental.starts_at));
    const earlyMs = (s.selfDrive.handoverEarlyMinutes ?? 120) * 60_000;
    if (Date.now() < scheduledStart.getTime() - earlyMs) {
      return c.json({
        error: "outside_handover_window",
        message: `Handover opens ${s.selfDrive.handoverEarlyMinutes} minutes before the scheduled pickup time.`,
      }, 409);
    }
  }

  // SD3-03: In live mode, 7-angle walkaround inspection and two-party version-bound PIN handover are
  // mandatory and cannot be disabled via car_settings. Fail closed if custody schema is missing.
  const isLive = environment === "live";
  const mustInspect = isLive || (s.selfDrive.inspectionsRequired && !isDemo);
  const mustTwoParty = isLive || (s.selfDrive.twoPartyHandoverRequired && !isDemo);
  if (mustInspect) {
    const [hasInspTbl, hasPhotoTbl, hasPinHash, hasPinBind, hasKeysCol] = await Promise.all([
      hasTable("rental_inspections"),
      hasTable("rental_inspection_photos"),
      hasColumn("rentals", "handover_pin_hash"),
      hasColumn("rentals", "handover_pin_inspection_id"),
      hasColumn("rentals", "keys_returned_confirmed"),
    ]);
    if (!hasInspTbl || !hasPhotoTbl || (mustTwoParty && (!hasPinHash || (isLive && !hasPinBind))) || (isLive && !hasKeysCol)) {
      return c.json({ error: "custody_prerequisites_missing", message: "Required pickup inspection and two-party custody tables are not ready." }, 503);
    }
    const completePickup = await getCompleteInspectionForPhase(id, "pickup", true);
    if (!completePickup) {
      return c.json({
        error: "inspection_required",
        message: "A complete 360° pickup walkaround inspection covering all 7 required angles (front, rear, left, right, interior, odometer, fuel) is required before handover.",
      }, 409);
    }
    if (isLive && (completePickup.odometer_km == null || completePickup.fuel_level_percent == null)) {
      return c.json({
        error: "inspection_readings_required",
        message: "Record both odometer reading and fuel level on the pickup inspection before handover.",
      }, 409);
    }
    if (mustTwoParty) {
      if (!completePickup.acknowledged_by || !rental.renter_handover_ack_at) {
        return c.json({
          error: "renter_acknowledgment_required",
          message: "The renter must review and acknowledge the pickup inspection before handover.",
        }, 409);
      }
      // P0-3 / SD3-03: Verify PIN is bound to the exact latest inspection id & version.
      if (hasPinBind) {
        if (
          String(rental.handover_pin_inspection_id ?? "") !== String(completePickup.id)
          || Number(rental.handover_pin_inspection_version ?? 0) !== Number(completePickup.version ?? 1)
        ) {
          return c.json({
            error: "inspection_version_changed",
            message: "The pickup inspection was modified after the renter acknowledged it. Ask the renter to re-confirm and issue a fresh PIN.",
          }, 409);
        }
      }
      if (!handoverPin || !rental.handover_pin_hash || sha256Hex(handoverPin) !== String(rental.handover_pin_hash)) {
        return c.json({
          error: "invalid_handover_pin",
          message: "Enter the single-use handover PIN provided by the renter.",
        }, 409);
      }
      if (rental.handover_pin_expires_at && fromDb(String(rental.handover_pin_expires_at)).getTime() < Date.now()) {
        return c.json({
          error: "handover_pin_expired",
          message: "The handover PIN has expired. Ask the renter to re-confirm the pickup inspection for a fresh PIN.",
        }, 409);
      }
    }
  }

  // Preserve original scheduled_starts_at/scheduled_ends_at while recording actual handover and active end.
  const duration = fromDb(String(rental.ends_at)).getTime() - fromDb(String(rental.starts_at)).getTime();
  const handedOver = new Date();
  const shiftedEndDate = new Date(handedOver.getTime() + duration);
  const shiftedStart = toDb(handedOver);
  const shiftedEnd = toDb(shiftedEndDate);
  const hasScheduledCols = await hasColumn("rentals", "scheduled_starts_at");
  const hasPinCol = await hasColumn("rentals", "handover_pin_hash");
  const hasPinBindCols = await hasColumn("rentals", "handover_pin_inspection_id");
  const conflict = await buildVehicleCalendarConflictSql({
    vehicleExpr: "rentals.vehicle_id",
    environment,
    start: handedOver,
    end: shiftedEndDate,
    excludeRentalId: id,
  });

  const flipped = await db.execute({
    sql: `UPDATE rentals
          SET status = 'active',
              ${hasScheduledCols ? "scheduled_starts_at = COALESCE(scheduled_starts_at, starts_at), scheduled_ends_at = COALESCE(scheduled_ends_at, ends_at), " : ""}
              ${hasPinCol ? "handover_pin_hash = NULL, handover_pin_expires_at = NULL, " : ""}
              ${hasPinBindCols ? "handover_pin_inspection_id = NULL, handover_pin_inspection_version = NULL, " : ""}
              starts_at = ?,
              ends_at = ?,
              handed_over_at = ?,
              updated_at = datetime('now')
          WHERE id = ? AND owner_id = ? AND status = 'approved' AND starts_at = ? AND ends_at = ? AND environment = ?
            AND ${conflict.sql}`,
    args: [shiftedStart, shiftedEnd, shiftedStart, id, user.sub, String(rental.starts_at), String(rental.ends_at), environment, ...conflict.args],
  });
  if (flipped.rowsAffected === 0) {
    const unchanged = (await db.execute({
      sql: "SELECT id FROM rentals WHERE id = ? AND owner_id = ? AND status = 'approved' AND starts_at = ? AND ends_at = ?",
      args: [id, user.sub, String(rental.starts_at), String(rental.ends_at)],
    })).rows[0];
    if (!unchanged) return c.json({ error: "invalid_status", message: "This rental changed. Refresh before trying again." }, 409);
    return c.json({ error: "handover_conflict", message: "This vehicle is still in active custody or overlaps another reservation. Do not hand over the car." }, 409);
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.handed_over", actorId: user.sub, actorRole: "owner", payload: { handedOverAt: handedOver.toISOString() } });
  return c.json({ ok: true });
});

/** The owner has the car back. No damage: everything is paid out atomically.
 * A damage claim or renter disagreement holds the deposit for Finance to rule on. */
selfDriveRoutes.post("/car/rentals/:id/return", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    damageClaim: z.number().int().min(0).max(1_000_000_000).optional(),
    returnPin: z.string().trim().min(4).max(12).optional(),
    disputed: z.boolean().optional(),
    disputeReason: z.string().trim().max(500).optional(),
    keysReturned: z.boolean().optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);

  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND owner_id = ? AND environment = ?", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  if (rental.status !== "active") {
    return c.json({ error: "invalid_status", message: "Only a rental in progress can be returned." }, 409);
  }

  const s = await getCarSettings();
  const isDemo = String(rental.vehicle_id ?? "").startsWith("demo-rent-") && environment === "sandbox";
  const claim = Math.min(parsed.data.damageClaim ?? 0, Number(rental.deposit_amount));
  const isDispute = claim > 0 || parsed.data.disputed === true;

  const isLive = environment === "live";
  const mustInspect = isLive || (s.selfDrive.inspectionsRequired && !isDemo);
  const mustTwoParty = isLive || (s.selfDrive.twoPartyHandoverRequired && !isDemo);

  if (mustInspect) {
    const [hasInspTbl, hasPhotoTbl, hasPinHash, hasPinBind, hasKeysCol] = await Promise.all([
      hasTable("rental_inspections"),
      hasTable("rental_inspection_photos"),
      hasColumn("rentals", "return_pin_hash"),
      hasColumn("rentals", "return_pin_inspection_id"),
      hasColumn("rentals", "keys_returned_confirmed"),
    ]);
    if (!hasInspTbl || !hasPhotoTbl || (!isDispute && mustTwoParty && (!hasPinHash || (isLive && !hasPinBind))) || (isLive && !hasKeysCol)) {
      return c.json({ error: "custody_prerequisites_missing", message: "Return inspection and custody storage is required before completing return." }, 503);
    }
    const completeReturn = await getCompleteInspectionForPhase(id, "return", true);
    if (!completeReturn) {
      return c.json({
        error: "inspection_required",
        message: "A complete 360° return walkaround inspection covering all 7 required angles is required before completing return.",
      }, 409);
    }
    if (isLive && (completeReturn.odometer_km == null || completeReturn.fuel_level_percent == null)) {
      return c.json({
        error: "inspection_readings_required",
        message: "Record both odometer reading and fuel level on the return inspection before completing return.",
      }, 409);
    }
    // Two-party custody confirmation required for clean payout; disagreement escalates to disputed.
    if (!isDispute && mustTwoParty) {
      if (!completeReturn.acknowledged_by || !rental.renter_return_ack_at) {
        return c.json({
          error: "renter_return_acknowledgment_required",
          message: "The renter must acknowledge the return inspection, or submit as disputed for Peebee review.",
        }, 409);
      }
      if (hasPinBind) {
        if (
          String(rental.return_pin_inspection_id ?? "") !== String(completeReturn.id)
          || Number(rental.return_pin_inspection_version ?? 0) !== Number(completeReturn.version ?? 1)
        ) {
          return c.json({
            error: "inspection_version_changed",
            message: "The return inspection was modified after renter confirmation. Ask the renter to re-confirm for a fresh PIN.",
          }, 409);
        }
      }
      if (!parsed.data.returnPin || !rental.return_pin_hash || sha256Hex(parsed.data.returnPin) !== String(rental.return_pin_hash)) {
        return c.json({
          error: "invalid_return_pin",
          message: "Enter the single-use return PIN provided by the renter, or escalate as disputed.",
        }, 409);
      }
      if (rental.return_pin_expires_at && fromDb(String(rental.return_pin_expires_at)).getTime() < Date.now()) {
        return c.json({
          error: "return_pin_expired",
          message: "The return PIN has expired. Ask the renter to re-confirm the return inspection.",
        }, 409);
      }
    }
  }

  if (isDispute) {
    const hasKeysCol = await hasColumn("rentals", "keys_returned_confirmed");
    const keysConfirmed = parsed.data.keysReturned === true ? 1 : 0;
    const flipped = await db.execute({
      sql: `UPDATE rentals
            SET status = 'disputed',
                damage_claim = ?,
                returned_at = datetime('now'),
                ${hasKeysCol ? "keys_returned_confirmed = ?, physical_return_confirmed_at = CASE WHEN ? = 1 THEN datetime('now') ELSE NULL END, physical_return_confirmed_by = CASE WHEN ? = 1 THEN ? ELSE NULL END, " : ""}
                updated_at = datetime('now')
            WHERE id = ? AND status = 'active' AND environment = ?`,
      args: [claim, ...(hasKeysCol ? [keysConfirmed, keysConfirmed, keysConfirmed, user.sub] : []), id, environment],
    });
    if (flipped.rowsAffected === 0) return c.json({ error: "invalid_status", message: "Only a rental in progress can be returned." }, 409);
    await recordRentalEvent({ rentalId: id, environment, eventType: "rental.disputed", actorId: user.sub, actorRole: "owner", payload: { damageClaim: claim, keysReturned: keysConfirmed === 1, reason: parsed.data.disputeReason ?? null } });
    notifyUser(String(rental.renter_id), {
      title: "Return dispute on your rental",
      body: claim > 0 ? "The owner reported damage. You can submit counter-evidence before Peebee rules on your deposit." : "The return was escalated for Peebee review before settlement.",
      url: "/rent/manage",
      tag: `rental-${id}`,
    }).catch(() => {});
    return c.json({ ok: true, status: "disputed", keysReturned: keysConfirmed === 1 });
  }

  const done = await completeRental(id, ["active"], 0, user.sub);
  if (!done) return c.json({ error: "invalid_status", message: "Only a rental in progress can be returned." }, 409);
  if (await hasColumn("rentals", "return_pin_hash")) {
    const hasKeysCol = await hasColumn("rentals", "keys_returned_confirmed");
    await db.execute({
      sql: `UPDATE rentals SET return_pin_hash = NULL, return_pin_expires_at = NULL${hasKeysCol ? ", keys_returned_confirmed = 1, physical_return_confirmed_at = COALESCE(physical_return_confirmed_at, datetime('now')), physical_return_confirmed_by = COALESCE(physical_return_confirmed_by, ?)" : ""} WHERE id = ?`,
      args: [...(hasKeysCol ? [user.sub] : []), id],
    }).catch(() => {});
  }
  const settled = (await db.execute({ sql: `SELECT ${await hasColumn("rentals", "overtime_amount") ? "overtime_amount" : "0 AS overtime_amount"} FROM rentals WHERE id = ?`, args: [id] })).rows[0] as Row | undefined;
  return c.json({ ok: true, status: "completed", overtime: Number(settled?.overtime_amount ?? 0) });
});

/** Separate physical vehicle & key return confirmation on a disputed rental so financial disputes
 * stay open while physical custody is explicitly recorded (P0-3). */
selfDriveRoutes.post("/car/rentals/:id/confirm-physical-return", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ? AND status = 'disputed'", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "No disputed rental found." }, 404);
  if (user.sub !== rental.owner_id && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  if (await hasColumn("rentals", "keys_returned_confirmed")) {
    await db.execute({
      sql: "UPDATE rentals SET keys_returned_confirmed = 1, physical_return_confirmed_at = datetime('now'), physical_return_confirmed_by = ?, updated_at = datetime('now') WHERE id = ?",
      args: [user.sub, id],
    });
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.physical_return_confirmed", actorId: user.sub, actorRole: user.role === "admin" ? "admin" : "owner" });
  return c.json({ ok: true, keysReturned: true });
});

/** Late pickup / no-show cancellation after Admin-configured handoverLateMinutes (P0-4). */
selfDriveRoutes.post("/car/rentals/:id/no-show", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ? AND status = 'approved'", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "Only an approved rental awaiting handover can be marked no-show." }, 404);
  if (user.sub !== rental.owner_id && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  const { selfDrive } = await getCarSettings();
  const lateMs = (selfDrive.handoverLateMinutes ?? 240) * 60_000;
  const scheduledStart = fromDb(String(rental.scheduled_starts_at ?? rental.starts_at));
  if (Date.now() < scheduledStart.getTime() + lateMs) {
    return c.json({ error: "too_early_for_no_show", message: `No-show can only be recorded ${selfDrive.handoverLateMinutes ?? 240} minutes after the scheduled pickup time.` }, 409);
  }
  const res = await cancelOrDeclineRentalAtomically({
    rental,
    nextStatus: "cancelled",
    allowedFrom: ["approved"],
    actorId: user.sub,
    actorRole: user.role === "admin" ? "admin" : "owner",
    note: "Self-drive rental cancelled — pickup no-show",
  });
  if (!res.ok) return c.json({ error: "invalid_status" }, 409);
  if (await hasColumn("rentals", "no_show_at")) {
    await db.execute({ sql: "UPDATE rentals SET no_show_at = datetime('now'), no_show_by = ? WHERE id = ?", args: [user.sub, id] }).catch(() => {});
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.no_show", actorId: user.sub, actorRole: user.role === "admin" ? "admin" : "owner", payload: { refunded: res.refunded } });
  return c.json({ ok: true, status: "cancelled", refunded: res.refunded });
});

/** Owner vehicle maintenance / blackout calendar management (P0-4). */
selfDriveRoutes.get("/car/rentals/vehicles/:vehicleId/blackouts", async (c) => {
  if (!(await hasTable("vehicle_blackouts"))) return c.json({ blackouts: [] });
  const vehicleId = c.req.param("vehicleId") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const vehicle = (await db.execute({ sql: "SELECT id FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0];
  if (!vehicle && user.role !== "admin") return c.json({ error: "not_found" }, 404);
  const rows = await db.execute({
    sql: "SELECT id, vehicle_id, starts_at, ends_at, reason, created_at FROM vehicle_blackouts WHERE vehicle_id = ? AND environment = ? ORDER BY starts_at ASC LIMIT 50",
    args: [vehicleId, environment],
  });
  return c.json({ blackouts: rows.rows });
});

selfDriveRoutes.post("/car/rentals/vehicles/:vehicleId/blackouts", async (c) => {
  if (!(await hasTable("vehicle_blackouts"))) return c.json({ error: "blackouts_unavailable" }, 503);
  const vehicleId = c.req.param("vehicleId") as string;
  const user = c.get("user");
  const parsed = z.object({
    startsAt: z.string().max(40),
    endsAt: z.string().max(40),
    reason: z.string().trim().min(2).max(120).default("maintenance"),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const start = new Date(parsed.data.startsAt);
  const end = new Date(parsed.data.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return c.json({ error: "invalid_dates" }, 400);
  const vehicle = (await db.execute({ sql: "SELECT id FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0];
  if (!vehicle && user.role !== "admin") return c.json({ error: "not_found" }, 404);
  const environment = await getPlatformEnvironment();
  const id = newId("vblk");
  await db.execute({
    sql: "INSERT INTO vehicle_blackouts (id, vehicle_id, environment, starts_at, ends_at, reason, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [id, vehicleId, environment, toDb(start), toDb(end), parsed.data.reason, user.sub],
  });
  return c.json({ id, ok: true }, 201);
});

selfDriveRoutes.delete("/car/rentals/vehicles/:vehicleId/blackouts/:blackoutId", async (c) => {
  if (!(await hasTable("vehicle_blackouts"))) return c.json({ error: "not_found" }, 404);
  const vehicleId = c.req.param("vehicleId") as string;
  const blackoutId = c.req.param("blackoutId") as string;
  const user = c.get("user");
  const vehicle = (await db.execute({ sql: "SELECT id FROM vehicles WHERE id = ? AND owner_id = ?", args: [vehicleId, user.sub] })).rows[0];
  if (!vehicle && user.role !== "admin") return c.json({ error: "not_found" }, 404);
  const environment = await getPlatformEnvironment();
  await db.execute({ sql: "DELETE FROM vehicle_blackouts WHERE id = ? AND vehicle_id = ? AND environment = ?", args: [blackoutId, vehicleId, environment] });
  return c.json({ ok: true });
});

// ---- Renter: browse, quote, request, follow, cancel, incident, dispute, extend --------

selfDriveRoutes.get("/car/rentals/listings", async (c) => {
  const q = z.object({
    startsAt: z.string().max(40),
    endsAt: z.string().max(40),
    categoryId: z.string().optional(),
    pickupArea: z.string().trim().max(120).optional(),
  }).safeParse(c.req.query());
  if (!q.success) return c.json({ error: "invalid_query" }, 400);
  const start = new Date(q.data.startsAt);
  const end = new Date(q.data.endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    return c.json({ error: "invalid_dates", message: "Choose a valid pickup and return time." }, 400);
  }
  const days = rentalDays(start, end);
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const { selfDrive } = await getCarSettings();
  const hasPeriods = await hasColumn("rental_listings", "hourly_enabled");
  const hasEnvironment = await hasColumn("rental_listings", "environment");
  const hasScopedPk = await hasColumn("rental_listings", "pickup_area");
  const hasProfiles = await hasColumn("vehicles", "model_catalog_id") && await hasColumn("vehicles", "service_class") && await hasColumn("vehicles", "condition_grade") && await hasColumn("vehicles", "seat_capacity") && await hasColumn("vehicles", "features_json");
  const hasServiceDate = await hasColumn("vehicles", "last_service_date");
  const hasVehIns = await hasColumn("vehicles", "insurance_expiry");
  const hasVehInsVer = await hasColumn("vehicles", "insurance_verified_at");
  const hasListingVer = await hasColumn("rental_listings", "insurance_verified");
  const endDay = end.toISOString().slice(0, 10);
  const conflict = await buildVehicleCalendarConflictSql({ vehicleExpr: "v.id", environment, start, end });
  const isLive = environment === "live";

  const rows = (await db.execute({
    sql: `SELECT v.id, v.plate, v.make, v.model, v.colour, v.year, cat.name AS category_name, cat.seats,
                 l.daily_price, l.deposit_amount, l.notes, l.updated_at AS listing_updated_at, u.name AS owner_name
                 ${hasPeriods ? ", l.hourly_enabled, l.half_day_enabled, l.full_day_enabled" : ""}
                 ${hasScopedPk ? ", l.pickup_area, l.pickup_address, l.pickup_lat, l.pickup_lng, l.insurance_expires_on, l.roadworthy_expires_on" : ""}
                 ${hasProfiles ? ", v.model_catalog_id, v.service_class, v.condition_grade, v.seat_capacity, v.features_json" : ""}
                 ${hasServiceDate ? ", v.last_service_date" : ""}
          FROM rental_listings l
          JOIN vehicles v ON v.id = l.vehicle_id AND v.status = 'approved'
          JOIN vehicle_categories cat ON cat.id = v.category_id
          JOIN users u ON u.id = v.owner_id
          LEFT JOIN car_partners op ON op.user_id = v.owner_id
          WHERE l.active = 1
            ${hasEnvironment ? "AND l.environment = ?" : ""}
            AND (v.id LIKE 'demo-rent-%' OR op.owner_status = 'approved')
            ${isLive && hasListingVer
              ? `AND ((l.insurance_expires_on IS NOT NULL AND l.insurance_expires_on >= ? AND COALESCE(l.insurance_verified, 0) = 1)${hasVehIns && hasVehInsVer ? " OR (v.insurance_expiry IS NOT NULL AND v.insurance_expiry >= ? AND v.insurance_verified_at IS NOT NULL)" : ""})
                 AND (l.roadworthy_expires_on IS NOT NULL AND l.roadworthy_expires_on >= ? AND COALESCE(l.roadworthy_verified, 0) = 1)`
              : `${hasScopedPk ? "AND (l.insurance_expires_on IS NULL OR l.insurance_expires_on >= ?) AND (l.roadworthy_expires_on IS NULL OR l.roadworthy_expires_on >= ?)" : ""}
                 ${hasVehIns ? "AND (v.insurance_expiry IS NULL OR v.insurance_expiry >= ?)" : ""}`}
            AND v.owner_id != ?
            ${q.data.categoryId ? "AND v.category_id = ?" : ""}
            ${hasScopedPk && q.data.pickupArea ? "AND (l.pickup_area IS NULL OR LOWER(l.pickup_area) LIKE LOWER(?))" : ""}
            AND ${conflict.sql}
          ORDER BY l.daily_price ASC LIMIT 100`,
    args: [
      ...(hasEnvironment ? [environment] : []),
      ...(isLive && hasListingVer
        ? [endDay, ...(hasVehIns && hasVehInsVer ? [endDay] : []), endDay]
        : [...(hasScopedPk ? [endDay, endDay] : []), ...(hasVehIns ? [endDay] : [])]),
      user.sub,
      ...(q.data.categoryId ? [q.data.categoryId] : []),
      ...(hasScopedPk && q.data.pickupArea ? [`%${q.data.pickupArea}%`] : []),
      ...conflict.args,
    ],
  })).rows as Row[];

  const photoMap: Record<string, string[]> = {};
  if (await hasTable("vehicle_photos")) {
    const photos = await db.execute({
      sql: `SELECT p.vehicle_id, p.id FROM vehicle_photos p JOIN rental_listings l ON l.vehicle_id = p.vehicle_id WHERE l.active = 1${hasEnvironment ? " AND l.environment = ?" : ""} ORDER BY p.sort`,
      args: hasEnvironment ? [environment] : [],
    });
    for (const p of photos.rows as Row[]) (photoMap[String(p.vehicle_id)] ??= []).push(String(p.id));
  }

  return c.json({
    days,
    termsVersion: selfDrive.termsVersion ?? "2026-12-v1",
    minRenterAge: selfDrive.minRenterAge ?? 23,
    overtimeGraceHours: selfDrive.overtimeGraceHours,
    vehicles: rows.map((v) => {
      const hourlyEnabled = !hasPeriods || Number(v.hourly_enabled) === 1;
      const halfDayEnabled = !hasPeriods || Number(v.half_day_enabled) === 1;
      const fullDayEnabled = !hasPeriods || Number(v.full_day_enabled) === 1;
      const quoteVersion = computeQuoteVersion({
        vehicleId: String(v.id),
        environment,
        dailyPrice: Number(v.daily_price),
        deposit: Number(v.deposit_amount),
        hourlyEnabled,
        halfDayEnabled,
        fullDayEnabled,
        updatedAt: v.listing_updated_at ? String(v.listing_updated_at) : null,
      });
      return {
        id: v.id,
        name: [v.colour, v.make, v.model].filter(Boolean).join(" ") || String(v.category_name),
        year: v.year ? Number(v.year) : null,
        category: v.category_name,
        seats: hasProfiles ? Number(v.seat_capacity) || v.seats : v.seats,
        ownerName: String(v.owner_name ?? "Vehicle owner"),
        dailyPrice: Number(v.daily_price),
        hourlyPrice: rentalHourlyPrice(Number(v.daily_price)),
        halfDayPrice: Math.round(Number(v.daily_price) * 0.6),
        deposit: Number(v.deposit_amount),
        rent: Number(v.daily_price) * days,
        notes: v.notes,
        quoteVersion,
        ...(hasScopedPk ? { pickupArea: v.pickup_area ?? null, pickupAddress: v.pickup_address ?? null, pickupLat: v.pickup_lat ?? null, pickupLng: v.pickup_lng ?? null } : {}),
        ...(hasProfiles ? (() => {
          const model = CAR_MODEL_CATALOG.find((m) => m.id === v.model_catalog_id);
          let features: string[] = [];
          try { features = JSON.parse(String(v.features_json ?? "[]")); } catch { /* ignore malformed owner data */ }
          return {
            serviceClass: v.service_class, condition: v.condition_grade, modelCatalogId: v.model_catalog_id,
            fuelLitresPerKm: model?.fuelLitresPerKm ?? null, luggageLitres: model?.luggageLitres ?? null,
            luggageNote: model?.luggageNote ?? null, standardDailyPrice: model?.standardDailyUgx ?? null, features,
          };
        })() : {}),
        ...(hasServiceDate ? { lastServiceDate: v.last_service_date } : {}),
        photos: photoMap[String(v.id)] ?? [],
        hourlyEnabled,
        halfDayEnabled,
        fullDayEnabled,
      };
    }),
  });
});

const requestSchema = z.object({
  vehicleId: z.string().min(1),
  startsAt: z.string().max(40),
  endsAt: z.string().max(40),
  licenceNumber: z.string().trim().min(4).max(30),
  licenceExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  periodType: z.enum(["hourly", "half_day", "full_day"]).default("full_day"),
  quoteId: z.string().trim().max(64).optional(),
  expectedTotal: z.number().int().min(0).optional(),
  quoteVersion: z.string().trim().max(64).optional(),
  termsAccepted: z.boolean().optional(),
  termsVersion: z.string().trim().max(40).optional(),
  ageConfirmed: z.boolean().optional(),
  requestIdempotencyKey: z.string().trim().min(8).max(100).optional(),
});

selfDriveRoutes.post("/car/rentals/quote", requireRole("customer"), async (c) => {
  const user = c.get("user");
  const parsed = z.object({
    vehicleId: z.string().min(1),
    startsAt: z.string().max(40),
    endsAt: z.string().max(40),
    periodType: z.enum(["hourly", "half_day", "full_day"]).default("full_day"),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const rawStart = new Date(parsed.data.startsAt);
  const rawEnd = new Date(parsed.data.endsAt);
  const norm = normalizeRentalInterval(rawStart, rawEnd, parsed.data.periodType);
  if (!norm.ok) return c.json({ error: norm.error, message: norm.message }, 400);
  const start = norm.value.start;
  const end = norm.value.end;
  const environment = await getPlatformEnvironment();
  const { selfDrive } = await getCarSettings();
  const hasPeriods = await hasColumn("rental_listings", "hourly_enabled");
  const hasEnvironment = await hasColumn("rental_listings", "environment");
  const listing = (await db.execute({
    sql: `SELECT l.daily_price, l.deposit_amount, l.updated_at${hasPeriods ? ", l.hourly_enabled, l.half_day_enabled, l.full_day_enabled" : ""}
          FROM rental_listings l JOIN vehicles v ON v.id = l.vehicle_id AND v.status = 'approved'
          WHERE l.vehicle_id = ? AND l.active = 1${hasEnvironment ? " AND l.environment = ?" : ""}`,
    args: [parsed.data.vehicleId, ...(hasEnvironment ? [environment] : [])],
  })).rows[0] as Row | undefined;
  if (!listing) return c.json({ error: "not_available", message: "That vehicle isn't available for hire." }, 404);
  const hourlyEnabled = !hasPeriods || Number(listing.hourly_enabled) === 1;
  const halfDayEnabled = !hasPeriods || Number(listing.half_day_enabled) === 1;
  const fullDayEnabled = !hasPeriods || Number(listing.full_day_enabled) === 1;
  const rent = rentalPrice(Number(listing.daily_price), start, end, parsed.data.periodType);
  const deposit = Number(listing.deposit_amount);
  const total = rent + deposit;
  const quoteVersion = computeQuoteVersion({
    vehicleId: parsed.data.vehicleId,
    environment,
    dailyPrice: Number(listing.daily_price),
    deposit,
    hourlyEnabled,
    halfDayEnabled,
    fullDayEnabled,
    updatedAt: listing.updated_at ? String(listing.updated_at) : null,
  });
  const termsVersion = selfDrive.termsVersion ?? "2026-12-v1";
  const expiresAt = new Date(Date.now() + 15 * 60_000);
  let quoteId: string | undefined;
  if (await hasTable("rental_quotes")) {
    quoteId = newId("rqte");
    await db.execute({
      sql: `INSERT INTO rental_quotes (id, renter_id, vehicle_id, environment, period_type, starts_at, ends_at, days, hours, daily_price, rent_amount, deposit_amount, total_amount, quote_version, terms_version, expires_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        quoteId, user.sub, parsed.data.vehicleId, environment, parsed.data.periodType,
        toDb(start), toDb(end), norm.value.days, norm.value.hours,
        Number(listing.daily_price), rent, deposit, total, quoteVersion, termsVersion, toDb(expiresAt),
      ],
    });
  }
  return c.json({
    ...(quoteId ? { quoteId } : {}),
    vehicleId: parsed.data.vehicleId,
    periodType: parsed.data.periodType,
    startsAt: start.toISOString(),
    endsAt: end.toISOString(),
    days: norm.value.days,
    hours: norm.value.hours,
    dailyPrice: Number(listing.daily_price),
    hourlyPrice: rentalHourlyPrice(Number(listing.daily_price)),
    rent,
    deposit,
    total,
    quoteVersion,
    expiresAt: expiresAt.toISOString(),
    overtimeGraceHours: selfDrive.overtimeGraceHours,
    termsVersion,
    minRenterAge: selfDrive.minRenterAge ?? 23,
    calendarTimeZone: "Africa/Kampala",
    cheaperAlternative: cheaperPeriodAlternative({
      periodType: parsed.data.periodType,
      hours: norm.value.hours,
      dailyPrice: Number(listing.daily_price),
      currentRent: rent,
      allowedPeriods: [
        ...(hourlyEnabled ? (["hourly"] as const) : []),
        ...(halfDayEnabled ? (["half_day"] as const) : []),
        ...(fullDayEnabled ? (["full_day"] as const) : []),
      ],
    }),
  });
});

selfDriveRoutes.post("/car/rentals", requireRole("customer"), async (c) => {
  const user = c.get("user");
  const parsed = requestSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const d = parsed.data;
  const { selfDrive } = await getCarSettings();
  const environment = await getPlatformEnvironment();
  const isLive = environment === "live";
  const isSandboxDemo = environment === "sandbox" && d.vehicleId.startsWith("demo-rent-");
  const activeTermsVersion = selfDrive.termsVersion ?? "2026-12-v1";

  // SD-06 / SD3-01: Mandatory explicit consent, current terms version, age confirmation, and idempotency key for live bookings.
  if (d.termsAccepted === false || (isLive && d.termsAccepted !== true)) {
    return c.json({ error: "terms_required", message: "You must explicitly accept the current rental terms before booking." }, 400);
  }
  if (d.ageConfirmed === false || (isLive && d.ageConfirmed !== true)) {
    return c.json({ error: "age_requirement_not_met", message: `You must confirm you are at least ${selfDrive.minRenterAge ?? 23} years old to rent a car.` }, 400);
  }
  if ((d.termsVersion && d.termsVersion !== activeTermsVersion) || (isLive && d.termsVersion !== activeTermsVersion)) {
    return c.json({ error: "terms_version_changed", message: "Rental terms have been updated. Please review and accept the latest terms.", termsVersion: activeTermsVersion }, 409);
  }
  if (isLive && !d.requestIdempotencyKey) {
    return c.json({ error: "idempotency_key_required", message: "A booking request key is required for live rentals to prevent duplicate charges." }, 400);
  }

  // P0-1: Canonical duration & period normalization (eliminates day/hour boundary rounding bugs).
  const rawStart = new Date(d.startsAt);
  const rawEnd = new Date(d.endsAt);
  const period = d.periodType;
  const norm = normalizeRentalInterval(rawStart, rawEnd, period);
  if (!norm.ok) return c.json({ error: norm.error, message: norm.message }, 400);
  const start = norm.value.start;
  const end = norm.value.end;
  if (start.getTime() < Date.now() - 5 * 60000) return c.json({ error: "invalid_dates", message: "The pickup time has passed." }, 400);
  const days = norm.value.days;
  if (days > selfDrive.maxDays) return c.json({ error: "too_long", message: `You can rent for up to ${selfDrive.maxDays} days.` }, 400);

  // Durable booking idempotency (SD-06)
  const hasIdempotencyCols = await hasColumn("rentals", "request_idempotency_key");
  const requestFingerprint = sha256Hex(JSON.stringify({
    vehicleId: d.vehicleId,
    startsAt: toDb(start),
    endsAt: toDb(end),
    periodType: period,
    licenceNumber: d.licenceNumber,
    licenceExpiry: d.licenceExpiry,
    quoteId: d.quoteId ?? null,
    expectedTotal: d.expectedTotal ?? null,
    quoteVersion: d.quoteVersion ?? null,
  }));
  if (d.requestIdempotencyKey && hasIdempotencyCols) {
    const existing = (await db.execute({
      sql: "SELECT * FROM rentals WHERE renter_id = ? AND environment = ? AND request_idempotency_key = ?",
      args: [user.sub, environment, d.requestIdempotencyKey],
    })).rows[0] as Row | undefined;
    if (existing) {
      if (existing.request_fingerprint && String(existing.request_fingerprint) !== requestFingerprint) {
        return c.json({ error: "idempotency_conflict", message: "This request key was already used with different booking details." }, 409);
      }
      return c.json({
        id: existing.id,
        days: Number(existing.days),
        rent: Number(existing.rent_amount),
        deposit: Number(existing.deposit_amount),
        total: Number(existing.rent_amount) + Number(existing.deposit_amount),
        periodType: existing.period_type ?? period,
        status: existing.status,
        idempotentReplay: true,
      }, 200);
    }
  }

  const endDay = end.toISOString().slice(0, 10);
  if (!isSandboxDemo) {
    if (!(await hasTable("selfdrive_renter_kyc"))) return c.json({ error: "verification_unavailable", message: "Renter verification is being set up. Please try again later." }, 503);
    const [hasPermitCols, hasPermitVer] = await Promise.all([
      hasColumn("selfdrive_renter_kyc", "permit_number"),
      hasColumn("selfdrive_renter_kyc", "permit_verified"),
    ]);
    const renterProfile = (await db.execute({
      sql: `SELECT status${hasPermitCols ? ", permit_number, permit_expiry, permit_photo_key, date_of_birth, review_expires_at" : ""}${hasPermitVer ? ", permit_verified" : ""} FROM selfdrive_renter_kyc WHERE user_id = ?`,
      args: [user.sub],
    })).rows[0] as Row | undefined;
    if (renterProfile?.status !== "approved") {
      return c.json({
        error: "verification_required",
        message: renterProfile?.status === "pending"
          ? "Your renter identity and residence documents are under review. You can book after approval."
          : renterProfile?.status === "rejected"
          ? "Update your renter identity and residence documents before booking."
          : "Complete your renter identity and residence profile before booking.",
      }, 409);
    }
    if (isLive && (!hasPermitCols || !hasPermitVer)) {
      return c.json({ error: "verification_unavailable", message: "Renter permit verification schema is not ready." }, 503);
    }
    if (hasPermitCols) {
      if (isLive && hasPermitVer) {
        if (Number(renterProfile.permit_verified ?? 0) !== 1 || !renterProfile.permit_photo_key || !renterProfile.permit_number || !renterProfile.permit_expiry) {
          return c.json({ error: "permit_not_verified", message: "Your driving permit must be independently verified by Peebee staff before live bookings." }, 409);
        }
        if (!renterProfile.date_of_birth) {
          return c.json({ error: "dob_missing", message: "A verified date of birth is required for live self-drive rentals." }, 409);
        }
        if (!renterProfile.review_expires_at) {
          return c.json({ error: "verification_expired", message: "Your renter verification record must be renewed before booking." }, 409);
        }
      }
      if (renterProfile.review_expires_at && String(renterProfile.review_expires_at) < endDay) {
        return c.json({ error: "verification_expired", message: "Your renter verification has expired. Renew your documents before booking." }, 409);
      }
      if (renterProfile.date_of_birth) {
        const age = ageYearsOnDate(String(renterProfile.date_of_birth));
        if (age == null || age < (selfDrive.minRenterAge ?? 23)) {
          return c.json({ error: "age_requirement_not_met", message: `You must be at least ${selfDrive.minRenterAge ?? 23} years old to rent a car.` }, 400);
        }
      }
      if (renterProfile.permit_number && String(renterProfile.permit_number).trim().toUpperCase() !== d.licenceNumber.trim().toUpperCase()) {
        return c.json({ error: "permit_mismatch", message: "Driving permit differs from your verified permit on file. Submit the updated permit for review first." }, 409);
      }
      if (renterProfile.permit_expiry) {
        const vExp = parseCalendarDate(String(renterProfile.permit_expiry));
        if (!vExp || vExp.endOfDayKampala.getTime() < end.getTime()) {
          return c.json({ error: "licence_expires", message: "Your verified driving permit expires before the rental ends." }, 400);
        }
      }
    }
  }

  // The licence expiry must be a real calendar date and cover the whole rental.
  const parsedExpiry = parseCalendarDate(d.licenceExpiry);
  if (!parsedExpiry) return c.json({ error: "invalid_licence_expiry", message: "Enter a valid licence expiry date." }, 400);
  if (parsedExpiry.endOfDayKampala.getTime() < end.getTime()) return c.json({ error: "licence_expires", message: "Your licence expires before the rental ends." }, 400);

  const [hasPeriods, hasEnvironment, hasListingIns, hasListingVer, hasVehIns, hasVehInsVer] = await Promise.all([
    hasColumn("rental_listings", "hourly_enabled"),
    hasColumn("rental_listings", "environment"),
    hasColumn("rental_listings", "insurance_expires_on"),
    hasColumn("rental_listings", "insurance_verified"),
    hasColumn("vehicles", "insurance_expiry"),
    hasColumn("vehicles", "insurance_verified_at"),
  ]);
  const listing = (await db.execute({
    sql: `SELECT l.daily_price, l.deposit_amount, l.updated_at, v.owner_id${hasPeriods ? ", l.hourly_enabled, l.half_day_enabled, l.full_day_enabled" : ""}${hasListingIns ? ", l.insurance_expires_on, l.roadworthy_expires_on" : ""}${hasListingVer ? ", l.insurance_verified, l.roadworthy_verified" : ""}${hasVehIns ? ", v.insurance_expiry AS vehicle_insurance_expiry" : ""}${hasVehInsVer ? ", v.insurance_verified_at AS vehicle_insurance_verified_at" : ""}
          FROM rental_listings l JOIN vehicles v ON v.id = l.vehicle_id AND v.status = 'approved'
          ${isSandboxDemo ? "" : "JOIN car_partners op ON op.user_id = v.owner_id AND op.owner_status = 'approved'"}
          WHERE l.vehicle_id = ? AND l.active = 1${hasEnvironment ? " AND l.environment = ?" : ""}`,
    args: [d.vehicleId, ...(hasEnvironment ? [environment] : [])],
  })).rows[0] as Row | undefined;
  if (!listing) return c.json({ error: "not_available", message: "That vehicle isn't available for hire." }, 404);
  if (listing.owner_id === user.sub) return c.json({ error: "own_vehicle", message: "You can't rent your own vehicle." }, 409);
  if (!isSandboxDemo) {
    if ((listing.insurance_expires_on && String(listing.insurance_expires_on) < endDay) || (listing.vehicle_insurance_expiry && String(listing.vehicle_insurance_expiry) < endDay)) {
      return c.json({ error: "insurance_expired", message: "This vehicle's rental insurance expires before your return date." }, 409);
    }
    if (listing.roadworthy_expires_on && String(listing.roadworthy_expires_on) < endDay) {
      return c.json({ error: "roadworthy_expired", message: "This vehicle's roadworthiness certificate expires before your return date." }, 409);
    }
    if (isLive) {
      if (!hasListingIns || !hasListingVer) {
        return c.json({ error: "compliance_schema_missing", message: "Vehicle compliance verification is not ready." }, 503);
      }
      const hasVerifiedIns =
        (listing.insurance_expires_on && String(listing.insurance_expires_on) >= endDay && Number(listing.insurance_verified ?? 0) === 1)
        || (hasVehIns && hasVehInsVer && listing.vehicle_insurance_expiry && String(listing.vehicle_insurance_expiry) >= endDay && Boolean(listing.vehicle_insurance_verified_at));
      if (!hasVerifiedIns) {
        return c.json({ error: "insurance_unverified", message: "This vehicle lacks independently verified insurance covering your rental period." }, 409);
      }
      const hasVerifiedRoadworthy = Boolean(listing.roadworthy_expires_on && String(listing.roadworthy_expires_on) >= endDay && Number(listing.roadworthy_verified ?? 0) === 1);
      if (!hasVerifiedRoadworthy) {
        return c.json({ error: "roadworthy_unverified", message: "This vehicle lacks an independently verified roadworthiness certificate covering your rental period." }, 409);
      }
    }
  }

  const hourlyEnabled = !hasPeriods || Number(listing.hourly_enabled) === 1;
  const halfDayEnabled = !hasPeriods || Number(listing.half_day_enabled) === 1;
  const fullDayEnabled = !hasPeriods || Number(listing.full_day_enabled) === 1;
  if (hasPeriods) {
    const enabled = period === "hourly" ? hourlyEnabled : period === "half_day" ? halfDayEnabled : fullDayEnabled;
    if (!enabled) return c.json({ error: "period_unavailable", message: "This owner does not offer that rental period." }, 409);
  }

  const rent = rentalPrice(Number(listing.daily_price), start, end, period);
  const hourlyPrice = rentalHourlyPrice(Number(listing.daily_price));
  const deposit = Number(listing.deposit_amount);
  const total = rent + deposit;
  const currentQuoteVersion = computeQuoteVersion({
    vehicleId: d.vehicleId,
    environment,
    dailyPrice: Number(listing.daily_price),
    deposit,
    hourlyEnabled,
    halfDayEnabled,
    fullDayEnabled,
    updatedAt: listing.updated_at ? String(listing.updated_at) : null,
  });

  // SD-06 / SD3-01: Mandatory accepted server-authoritative quote verification in live mode.
  if (d.quoteId && (await hasTable("rental_quotes"))) {
    const qRow = (await db.execute({
      sql: "SELECT * FROM rental_quotes WHERE id = ? AND renter_id = ? AND environment = ?",
      args: [d.quoteId, user.sub, environment],
    })).rows[0] as Row | undefined;
    if (!qRow) {
      return c.json({ error: "quote_invalid", message: "Your booking quote was not found. Request a fresh quote and confirm again." }, 409);
    }
    if (fromDb(String(qRow.expires_at)).getTime() < Date.now()) {
      return c.json({ error: "quote_expired", message: "Your booking quote has expired. Request a fresh quote and confirm again." }, 409);
    }
    if (
      String(qRow.vehicle_id) !== d.vehicleId
      || String(qRow.period_type) !== period
      || String(qRow.starts_at) !== toDb(start)
      || String(qRow.ends_at) !== toDb(end)
      || String(qRow.terms_version) !== activeTermsVersion
      || String(qRow.quote_version) !== currentQuoteVersion
      || Number(qRow.total_amount) !== total
    ) {
      return c.json({
        error: "quote_changed",
        message: "The vehicle price, dates, or terms changed since your quote. Review the new total and confirm again.",
        quote: { rent, deposit, total, dailyPrice: Number(listing.daily_price), quoteVersion: currentQuoteVersion, termsVersion: activeTermsVersion },
      }, 409);
    }
  } else if (isLive && (d.expectedTotal == null || !d.quoteVersion)) {
    return c.json({
      error: "quote_required",
      message: "Confirm an active server quote (expectedTotal and quoteVersion, or quoteId) before committing live funds.",
      quote: { rent, deposit, total, dailyPrice: Number(listing.daily_price), quoteVersion: currentQuoteVersion, termsVersion: activeTermsVersion },
    }, 400);
  }

  // Price & quote version check — reject without debit if owner changed pricing after customer review.
  if (
    (d.expectedTotal != null && d.expectedTotal !== total)
    || (d.quoteVersion != null && d.quoteVersion !== currentQuoteVersion)
  ) {
    return c.json({
      error: "quote_changed",
      message: "The owner updated this car's price. Review the new total and confirm again.",
      quote: { rent, deposit, total, dailyPrice: Number(listing.daily_price), quoteVersion: currentQuoteVersion },
    }, 409);
  }

  // Pre-check wallet activation & balance for clear 402 error before atomic batch.
  if (!(await personalWalletIsActive(user.sub))) {
    return c.json({ error: "insufficient_wallet", message: "Activate your personal wallet and top up to book a self-drive car." }, 402);
  }
  const balanceCol = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
  const userWalletRow = (await db.execute({ sql: `SELECT ${balanceCol} AS bal FROM users WHERE id = ?`, args: [user.sub] })).rows[0] as Row | undefined;
  if (Number(userWalletRow?.bal ?? 0) < total) {
    return c.json({ error: "insufficient_wallet", message: `You need UGX ${total.toLocaleString("en-UG")} in your wallet (rent plus a refundable deposit). Top up and try again.` }, 402);
  }

  const id = newId("rnt");
  const rentalHasPeriods = await hasColumn("rentals", "period_type");
  const hasHardeningCols = await hasColumn("rentals", "funded_amount");
  const hasDepositCols = await hasColumn("rentals", "deposit_ledger_tx");
  const rentalStart = isSandboxDemo ? new Date() : start;
  const rentalEnd = isSandboxDemo ? new Date(rentalStart.getTime() + end.getTime() - start.getTime()) : end;

  const walletDebitStmts = await primaryWalletMovementStatements({
    userId: user.sub,
    amount: total,
    environment,
    type: "order_payment",
    note: "Self-drive rental — rent and deposit held",
    actorId: user.sub,
    idempotencyKey: `car-rental-hold:${id}`,
  });
  if (!walletDebitStmts) {
    return c.json({ error: "insufficient_wallet", message: `You need UGX ${total.toLocaleString("en-UG")} in your wallet (rent plus a refundable deposit). Top up and try again.` }, 402);
  }

  const ledgerHold = deposit > 0
    ? await buildLedgerPostStatements({
        kind: "rental_deposit_hold",
        idempotencyKey: `rental_deposit_hold_${id}`,
        environment,
        referenceType: "rental",
        referenceId: id,
        description: `Rental deposit escrow hold (${id})`,
        actorId: user.sub,
        postings: [
          { ownerType: "customer", ownerId: user.sub, purpose: "deposit_escrow", environment, amount: -deposit },
          { ownerType: "platform", ownerId: "peebee", purpose: "rental_deposit_escrow", environment, amount: deposit },
        ],
      })
    : null;

  // SD-01: Single atomic batch — reservation + overlap/custody guard + wallet debit + deposit escrow ledger.
  // If ANY step fails, SQLite/D1 rolls back everything so no unfunded rental can ever exist.
  const hasProvenanceCol = await hasColumn("rentals", "funding_provenance");
  const hasQuoteIdCol = await hasColumn("rentals", "quote_id");
  const insertCols = [
    "id", "vehicle_id", "owner_id", "renter_id", "starts_at", "ends_at", "days",
    "daily_price", "rent_amount", "deposit_amount", "platform_percent", "licence_number", "licence_expiry", "environment",
    ...(rentalHasPeriods ? ["period_type", "hourly_price"] : []),
    ...(isSandboxDemo ? ["status", "handed_over_at"] : []),
    ...(hasDepositCols ? ["deposit_ledger_tx", "deposit_status"] : []),
    ...(hasHardeningCols ? [
      "funded_amount", "funding_status", "request_idempotency_key", "request_fingerprint",
      "quote_version", "expected_total", "terms_accepted_at", "terms_version", "age_confirmed",
      "overtime_grace_hours", "scheduled_starts_at", "scheduled_ends_at",
    ] : []),
    ...(hasProvenanceCol ? ["funding_provenance"] : []),
    ...(hasQuoteIdCol ? ["quote_id"] : []),
  ];
  const insertVals = [
    "?", "?", "?", "?", "?", "?", "?",
    "?", "?", "?", "?", "?", "?", "?",
    ...(rentalHasPeriods ? ["?", "?"] : []),
    ...(isSandboxDemo ? ["'active'", "datetime('now')"] : []),
    ...(hasDepositCols ? ["?", "'held'"] : []),
    ...(hasHardeningCols ? [
      "?", "'funded'", "?", "?",
      "?", "?", "?", "?", "?",
      "?", "?", "?",
    ] : []),
    ...(hasProvenanceCol ? ["'verified_ledger'"] : []),
    ...(hasQuoteIdCol ? ["?"] : []),
  ];
  const insertArgs: unknown[] = [
    id, d.vehicleId, String(listing.owner_id), user.sub, toDb(rentalStart), toDb(rentalEnd), days,
    Number(listing.daily_price), rent, deposit, selfDrive.platformPercent!, d.licenceNumber, d.licenceExpiry, environment,
    ...(rentalHasPeriods ? [period, hourlyPrice] : []),
    ...(hasDepositCols ? [ledgerHold?.txId ?? null] : []),
    ...(hasHardeningCols ? [
      total, d.requestIdempotencyKey ?? null, requestFingerprint,
      d.quoteVersion ?? currentQuoteVersion, d.expectedTotal ?? total,
      d.termsAccepted ? toDb(new Date()) : null, d.termsVersion ?? selfDrive.termsVersion ?? "2026-12-v1", d.ageConfirmed ? 1 : 0,
      selfDrive.overtimeGraceHours, toDb(start), toDb(end),
    ] : []),
    ...(hasQuoteIdCol ? [d.quoteId ?? null] : []),
  ];

  const conflict = await buildVehicleCalendarConflictSql({
    vehicleExpr: "?",
    environment,
    start: rentalStart < start ? rentalStart : start,
    end: rentalEnd > end ? rentalEnd : end,
  });
  const conflictVehicleArgs = conflict.sql.match(/= \?/g)?.length ?? 0;
  // Build clean SQL using literal bound vehicleId in each conflict subquery by passing a CTE or replacing vehicleExpr
  const conflictWithParam = await buildVehicleCalendarConflictSql({
    vehicleExpr: "v_target.id",
    environment,
    start: rentalStart < start ? rentalStart : start,
    end: rentalEnd > end ? rentalEnd : end,
  });
  void conflict;
  void conflictVehicleArgs;

  const reserveStmt: DbStatement = {
    sql: `INSERT INTO rentals (${insertCols.join(", ")})
          SELECT ${insertVals.join(", ")}
          FROM vehicles v_target
          WHERE v_target.id = ?
            AND ${conflictWithParam.sql}`,
    args: [
      ...insertArgs,
      d.vehicleId,
      ...conflictWithParam.args,
    ],
  };

  const batch: DbStatement[] = [
    reserveStmt,
    requireChangedRow,
    ...walletDebitStmts,
    ...(ledgerHold?.statements ?? []),
  ];

  try {
    await executeBatch(batch);
  } catch (err) {
    if (isAtomicAbort(err)) {
      // Distinguish vehicle availability conflict vs insufficient wallet balance.
      const conflict = (await db.execute({
        sql: `SELECT 1 FROM rentals r
              WHERE r.vehicle_id = ? AND r.environment = ?
                AND (r.status = 'active' OR (r.status IN ${ACTIVE} AND ((r.starts_at < ? AND r.ends_at > ?) OR (r.starts_at < ? AND r.ends_at > ?))))
              LIMIT 1`,
        args: [d.vehicleId, environment, toDb(end), toDb(start), toDb(rentalEnd), toDb(rentalStart)],
      })).rows.length > 0;
      if (conflict) {
        return c.json({ error: "not_available", message: "That vehicle is currently in active custody or was just booked for these dates." }, 409);
      }
      return c.json({ error: "insufficient_wallet", message: `You need UGX ${total.toLocaleString("en-UG")} in your wallet (rent plus a refundable deposit). Top up and try again.` }, 402);
    }
    throw err;
  }

  await recordRentalEvent({
    rentalId: id,
    environment,
    eventType: "rental.requested",
    actorId: user.sub,
    actorRole: "renter",
    payload: { rent, deposit, total, periodType: period, quoteVersion: currentQuoteVersion },
  });

  if (!isSandboxDemo) {
    notifyUser(String(listing.owner_id), {
      title: "New car rental request",
      body: `${period.replace("_", " ")} · UGX ${rent.toLocaleString("en-UG")}. Approve or decline it.`,
      url: "/rentals",
      tag: `rental-${id}`,
    }).catch(() => {});
  }
  return c.json({ id, days, rent, deposit, total, periodType: period, quoteVersion: currentQuoteVersion, status: isSandboxDemo ? "active" : "requested" }, 201);
});

selfDriveRoutes.get("/car/rentals/mine", async (c) => {
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rows = await db.execute({
    sql: `SELECT r.*, v.plate, v.make, v.model, u.name AS owner_name FROM rentals r JOIN vehicles v ON v.id = r.vehicle_id JOIN users u ON u.id = r.owner_id
          WHERE r.renter_id = ? AND r.environment = ? ORDER BY r.created_at DESC LIMIT 50`,
    args: [user.sub, environment],
  });
  return c.json({
    rentals: rows.rows.map((r) => ({
      ...publicRental(r as Row),
      vehicle: [(r as Row).make, (r as Row).model].filter(Boolean).join(" ") || (r as Row).plate,
    })),
  });
});

selfDriveRoutes.post("/car/rentals/:id/cancel", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND renter_id = ? AND environment = ?", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);

  let res: { ok: boolean; refunded: number };
  try {
    res = await cancelOrDeclineRentalAtomically({
      rental,
      nextStatus: "cancelled",
      allowedFrom: ["requested", "approved"],
      actorId: user.sub,
      actorRole: "renter",
      note: "Self-drive rental cancelled — returned",
    });
  } catch (err) {
    if (err instanceof Error && err.message === "ambiguous_funding_quarantined") {
      return c.json({ error: "ambiguous_funding_quarantined", message: "This legacy rental requires Finance verification before refunding." }, 409);
    }
    throw err;
  }
  if (!res.ok) return c.json({ error: "invalid_status", message: "This rental can't be cancelled now." }, 409);
  return c.json({ ok: true, refunded: res.refunded });
});

/** Renter submits counter-evidence / response on a disputed rental. */
selfDriveRoutes.post("/car/rentals/:id/dispute-response", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({ note: z.string().trim().min(5).max(1000) }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND renter_id = ? AND environment = ? AND status = 'disputed'", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "No disputed rental found." }, 404);
  if (await hasColumn("rentals", "renter_dispute_note")) {
    await db.execute({
      sql: "UPDATE rentals SET renter_dispute_note = ?, updated_at = datetime('now') WHERE id = ?",
      args: [parsed.data.note, id],
    });
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.dispute_response", actorId: user.sub, actorRole: "renter", payload: { note: parsed.data.note } });
  return c.json({ ok: true });
});

/** Report an incident during custody (breakdown, collision, theft, lost_keys, overdue, replacement_requested). */
selfDriveRoutes.post("/car/rentals/:id/incident", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    type: z.enum(["overdue", "breakdown", "collision", "theft", "lost_keys", "replacement_requested"]),
    notes: z.string().trim().min(3).max(1000),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ?", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  const isRenter = user.sub === rental.renter_id;
  const isOwner = user.sub === rental.owner_id;
  if (!isRenter && !isOwner && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  if (!["approved", "active", "disputed"].includes(String(rental.status))) {
    return c.json({ error: "invalid_status", message: "Incidents can only be logged on open rentals." }, 409);
  }
  if (await hasColumn("rentals", "incident_status")) {
    await db.execute({
      sql: "UPDATE rentals SET incident_status = ?, incident_notes = ?, incident_reported_at = datetime('now'), incident_reported_by = ?, updated_at = datetime('now') WHERE id = ?",
      args: [parsed.data.type, parsed.data.notes, user.sub, id],
    });
  }
  const actorRole = user.role === "admin" ? "admin" : isRenter ? "renter" : "owner";
  await recordRentalEvent({ rentalId: id, environment, eventType: `rental.incident.${parsed.data.type}`, actorId: user.sub, actorRole, payload: { notes: parsed.data.notes } });
  const counterparty = isRenter ? String(rental.owner_id) : String(rental.renter_id);
  notifyUser(counterparty, {
    title: `Rental incident reported (${parsed.data.type.replace("_", " ")})`,
    body: parsed.data.notes.slice(0, 140),
    url: isRenter ? "/rentals" : "/rent/manage",
    tag: `rental-incident-${id}`,
  }).catch(() => {});
  return c.json({ ok: true, incidentStatus: parsed.data.type }, 201);
});

/** List extension requests for a rental (visible to renter, owner, admin). */
selfDriveRoutes.get("/car/rentals/:id/extensions", async (c) => {
  if (!(await hasTable("rental_extensions"))) return c.json({ extensions: [] });
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT renter_id, owner_id FROM rentals WHERE id = ? AND environment = ?", args: [id, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  if (user.sub !== rental.renter_id && user.sub !== rental.owner_id && user.role !== "admin") return c.json({ error: "forbidden" }, 403);
  const rows = await db.execute({
    sql: "SELECT * FROM rental_extensions WHERE rental_id = ? AND environment = ? ORDER BY created_at DESC LIMIT 20",
    args: [id, environment],
  });
  return c.json({
    extensions: (rows.rows as Row[]).map((e) => ({
      id: e.id,
      rental_id: e.rental_id,
      requested_ends_at: fromDb(String(e.requested_ends_at)).toISOString(),
      additional_rent: Number(e.additional_rent),
      status: e.status,
      expires_at: e.expires_at ? fromDb(String(e.expires_at)).toISOString() : null,
      created_at: e.created_at ? fromDb(String(e.created_at)).toISOString() : null,
    })),
  });
});

/** Read the current extension price without creating a request or reserving time. */
selfDriveRoutes.get("/car/rentals/:id/extensions/quote", requireRole("customer"), async (c) => {
  if (!(await hasTable("rental_extensions"))) return c.json({ error: "extensions_unavailable" }, 503);
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const environment = await getPlatformEnvironment();
  const { selfDrive } = await getCarSettings();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND renter_id = ? AND environment = ? AND status = 'active'", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "Only an active rental can be extended." }, 404);
  const currentEnd = fromDb(String(rental.ends_at));
  const requestedEnd = new Date(c.req.query("requestedEndsAt") ?? "");
  if (!Number.isFinite(requestedEnd.getTime()) || requestedEnd <= currentEnd) {
    return c.json({ error: "invalid_dates", message: "The new return time must be after the current return time." }, 400);
  }
  if (rentalDays(fromDb(String(rental.starts_at)), requestedEnd) > selfDrive.maxDays) {
    return c.json({ error: "too_long", message: `Total rental duration cannot exceed ${selfDrive.maxDays} days.` }, 400);
  }
  return c.json({
    rentalId: id,
    currentEndsAt: currentEnd.toISOString(),
    requestedEndsAt: requestedEnd.toISOString(),
    additionalRent: extensionCharge(rental, currentEnd, requestedEnd),
    termsVersion: selfDrive.termsVersion ?? "2026-12-v1",
  });
});

function extensionCharge(rental: Row, currentEnd: Date, requestedEnd: Date): number {
  const diffMs = Math.max(0, requestedEnd.getTime() - currentEnd.getTime());
  const extraHours = Math.max(1, Math.ceil(diffMs / 3_600_000));
  const dailyPrice = Math.max(0, Number(rental.daily_price) || 0);
  const hourlyPrice = Number(rental.hourly_price) || rentalHourlyPrice(dailyPrice);
  const fullDays = Math.floor(extraHours / 24);
  const remHours = extraHours % 24;
  if (dailyPrice > 0) {
    return fullDays * dailyPrice + Math.min(dailyPrice, remHours * hourlyPrice);
  }
  return extraHours * hourlyPrice;
}

/** Request an authorized rental extension (checks live eligibility, mandatory quote/terms consent, unified calendar). */
selfDriveRoutes.post("/car/rentals/:id/extensions", requireRole("customer"), async (c) => {
  if (!(await hasTable("rental_extensions"))) return c.json({ error: "extensions_unavailable" }, 503);
  const id = c.req.param("id") as string;
  const user = c.get("user");
  const parsed = z.object({
    requestedEndsAt: z.string().max(40),
    acceptPrice: z.boolean().optional(),
    termsAccepted: z.boolean().optional(),
    termsVersion: z.string().trim().max(40).optional(),
    expectedAdditionalRent: z.number().int().min(0).optional(),
    expectedCurrentEndsAt: z.string().max(40).optional(),
  }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const isLive = environment === "live";
  const { selfDrive } = await getCarSettings();
  const activeTermsVersion = selfDrive.termsVersion ?? "2026-12-v1";
  if (parsed.data.acceptPrice === false || (isLive && parsed.data.acceptPrice !== true)) {
    return c.json({ error: "consent_required", message: "You must explicitly accept the extension charge." }, 400);
  }
  if (parsed.data.termsAccepted === false || (isLive && parsed.data.termsAccepted !== true)) {
    return c.json({ error: "terms_required", message: "You must accept the current rental terms before extending." }, 400);
  }
  if ((parsed.data.termsVersion && parsed.data.termsVersion !== activeTermsVersion) || (isLive && parsed.data.termsVersion !== activeTermsVersion)) {
    return c.json({ error: "terms_version_changed", message: "Rental terms have been updated. Review and accept the latest terms.", termsVersion: activeTermsVersion }, 409);
  }
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND renter_id = ? AND environment = ? AND status = 'active'", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found", message: "Only an active rental can be extended." }, 404);
  const currentEnd = fromDb(String(rental.ends_at));
  if (parsed.data.expectedCurrentEndsAt != null && Date.parse(parsed.data.expectedCurrentEndsAt) !== currentEnd.getTime()) {
    return c.json({ error: "quote_changed", message: "The current return time changed. Review the extension again." }, 409);
  }
  const requestedEnd = new Date(parsed.data.requestedEndsAt);
  if (Number.isNaN(requestedEnd.getTime()) || requestedEnd.getTime() <= currentEnd.getTime()) {
    return c.json({ error: "invalid_dates", message: "The new return time must be after the current return time." }, 400);
  }
  const totalDays = rentalDays(fromDb(String(rental.starts_at)), requestedEnd);
  if (totalDays > selfDrive.maxDays) return c.json({ error: "too_long", message: `Total rental duration cannot exceed ${selfDrive.maxDays} days.` }, 400);

  // P0-2 / P0-4 / SD3-02: Re-verify eligibility (including verified permit & insurance/roadworthy coverage through requestedEnd).
  const elig = await checkLiveEligibility(rental, requestedEnd);
  if (!elig.ok) return c.json({ error: elig.error, message: elig.message }, 409);

  // Unified cross-service calendar check for [currentEnd, requestedEnd].
  const conflict = await buildVehicleCalendarConflictSql({
    vehicleExpr: "v_target.id",
    environment,
    start: currentEnd,
    end: requestedEnd,
    excludeRentalId: id,
  });
  const avail = (await db.execute({
    sql: `SELECT 1 FROM vehicles v_target WHERE v_target.id = ? AND ${conflict.sql}`,
    args: [String(rental.vehicle_id), ...conflict.args],
  })).rows.length > 0;
  if (!avail) return c.json({ error: "extension_conflict", message: "Another booking or maintenance window overlaps the requested extension." }, 409);

  const additionalRent = extensionCharge(rental, currentEnd, requestedEnd);
  if (isLive && parsed.data.expectedAdditionalRent == null) {
    return c.json({ error: "quote_required", message: "Confirm the exact extension charge before requesting.", additionalRent }, 400);
  }
  if (parsed.data.expectedAdditionalRent != null && parsed.data.expectedAdditionalRent !== additionalRent) {
    return c.json({ error: "quote_changed", message: "The extension price changed. Review and confirm the updated charge.", additionalRent }, 409);
  }
  const extId = newId("rext");
  const expiresAt = new Date(Date.now() + 2 * 3_600_000);
  const [hasExtMeta, hasExtTerms] = await Promise.all([
    hasColumn("rental_extensions", "base_ends_at"),
    hasColumn("rental_extensions", "terms_version"),
  ]);
  if (hasExtMeta) {
    await db.execute({
      sql: `INSERT INTO rental_extensions (id, rental_id, environment, requested_ends_at, additional_rent, status, requested_by, base_ends_at, quote_version, renter_accepted_at, expires_at${hasExtTerms ? ", terms_version" : ""})
            VALUES (?, ?, ?, ?, ?, 'requested', ?, ?, ?, datetime('now'), ?${hasExtTerms ? ", ?" : ""})`,
      args: [extId, id, environment, toDb(requestedEnd), additionalRent, user.sub, String(rental.ends_at), sha256Hex(`${id}|${rental.ends_at}|${toDb(requestedEnd)}|${additionalRent}`).slice(0, 16), toDb(expiresAt), ...(hasExtTerms ? [activeTermsVersion] : [])],
    });
  } else {
    await db.execute({
      sql: "INSERT INTO rental_extensions (id, rental_id, environment, requested_ends_at, additional_rent, status, requested_by) VALUES (?, ?, ?, ?, ?, 'requested', ?)",
      args: [extId, id, environment, toDb(requestedEnd), additionalRent, user.sub],
    });
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.extension_requested", actorId: user.sub, actorRole: "renter", payload: { extId, requestedEndsAt: requestedEnd.toISOString(), additionalRent, termsVersion: activeTermsVersion } });
  return c.json({ id: extId, additionalRent, requestedEndsAt: requestedEnd.toISOString(), expiresAt: expiresAt.toISOString(), termsVersion: activeTermsVersion, status: "requested" }, 201);
});

selfDriveRoutes.post("/car/rentals/:id/extensions/:extId/decision", async (c) => {
  if (!(await hasTable("rental_extensions"))) return c.json({ error: "extensions_unavailable" }, 503);
  const id = c.req.param("id") as string;
  const extId = c.req.param("extId") as string;
  const user = c.get("user");
  const parsed = z.object({ approve: z.boolean() }).safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return c.json({ error: "invalid_body" }, 400);
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND owner_id = ? AND environment = ? AND status = 'active'", args: [id, user.sub, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  const ext = (await db.execute({ sql: "SELECT * FROM rental_extensions WHERE id = ? AND rental_id = ? AND environment = ? AND status = 'requested'", args: [extId, id, environment] })).rows[0] as Row | undefined;
  if (!ext) return c.json({ error: "not_found" }, 404);

  if (!parsed.data.approve) {
    await db.execute({ sql: "UPDATE rental_extensions SET status = 'declined', decided_by = ?, decided_at = datetime('now') WHERE id = ? AND status = 'requested'", args: [user.sub, extId] });
    return c.json({ ok: true, status: "declined" });
  }

  // P0-4: Reject expired or stale extensions (base_ends_at changed since request) and re-check live eligibility.
  if (ext.expires_at && fromDb(String(ext.expires_at)).getTime() < Date.now()) {
    await db.execute({ sql: "UPDATE rental_extensions SET status = 'cancelled', decided_by = ?, decided_at = datetime('now') WHERE id = ? AND status = 'requested'", args: [user.sub, extId] }).catch(() => {});
    return c.json({ error: "extension_expired", message: "This extension request has expired. Ask the renter to submit a fresh request." }, 409);
  }
  if (ext.base_ends_at && String(ext.base_ends_at) !== String(rental.ends_at)) {
    return c.json({ error: "extension_stale", message: "The rental end time changed since this extension was requested. Ask the renter to request again." }, 409);
  }
  const requestedEnd = fromDb(String(ext.requested_ends_at));
  const currentEnd = fromDb(String(rental.ends_at));
  if (requestedEnd.getTime() <= currentEnd.getTime()) {
    return c.json({ error: "invalid_dates", message: "Extension cannot shorten the rental." }, 409);
  }
  const elig = await checkLiveEligibility(rental, requestedEnd);
  if (!elig.ok) return c.json({ error: elig.error, message: elig.message }, 409);

  const additionalRent = Number(ext.additional_rent);
  const debitStmts = await primaryWalletMovementStatements({
    userId: String(rental.renter_id),
    amount: additionalRent,
    environment,
    type: "order_payment",
    note: `Self-drive rental extension (${id})`,
    actorId: user.sub,
    idempotencyKey: `car-rental-ext:${extId}`,
  });
  if (!debitStmts) return c.json({ error: "insufficient_wallet", message: "Renter wallet cannot cover the extension." }, 402);

  const conflict = await buildVehicleCalendarConflictSql({
    vehicleExpr: "rentals.vehicle_id",
    environment,
    start: currentEnd,
    end: requestedEnd,
    excludeRentalId: id,
  });

  try {
    await executeBatch([
      {
        sql: "UPDATE rental_extensions SET status = 'approved', decided_by = ?, decided_at = datetime('now') WHERE id = ? AND status = 'requested'",
        args: [user.sub, extId],
      },
      requireChangedRow,
      {
        sql: `UPDATE rentals
              SET ends_at = ?, rent_amount = rent_amount + ?, funded_amount = funded_amount + ?, updated_at = datetime('now')
              WHERE id = ? AND status = 'active' AND environment = ? AND ends_at = ?
                AND ${conflict.sql}`,
        args: [String(ext.requested_ends_at), additionalRent, additionalRent, id, environment, String(rental.ends_at), ...conflict.args],
      },
      requireChangedRow,
      ...debitStmts,
    ]);
  } catch (err) {
    if (isAtomicAbort(err)) return c.json({ error: "extension_failed", message: "Could not approve extension (check wallet balance or overlapping bookings)." }, 409);
    throw err;
  }
  await recordRentalEvent({ rentalId: id, environment, eventType: "rental.extension_approved", actorId: user.sub, actorRole: "owner", payload: { extId, additionalRent } });
  return c.json({ ok: true, status: "approved" });
});

// Sandbox fleet owners are simulated; let the renter complete the demo journey ONLY for sandbox demo rentals.
selfDriveRoutes.post("/car/rentals/:id/demo-return", async (c) => {
  const id = c.req.param("id") as string;
  const user = c.get("user");
  if ((await getPlatformEnvironment()) !== "sandbox") return c.json({ error: "not_found" }, 404);
  const rental = (await db.execute({
    sql: "SELECT r.* FROM rentals r JOIN vehicles v ON v.id = r.vehicle_id WHERE r.id = ? AND r.renter_id = ? AND r.environment = 'sandbox' AND v.id LIKE 'demo-rent-%'",
    args: [id, user.sub],
  })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  const done = await completeRental(id, ["active"], 0, user.sub);
  if (!done) return c.json({ error: "invalid_status", message: "This demo rental is not in progress." }, 409);
  return c.json({ ok: true, status: "completed" });
});

// ---- Photo Walkaround Inspections (Pickup & Return 360°) -------------------------

const inspectionSchema = z.object({
  phase: z.enum(["pickup", "return"]),
  odometerKm: z.number().int().min(0).max(2_000_000).optional(),
  fuelLevelPercent: z.number().int().min(0).max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
  deviceTimestamp: z.string().max(50).optional(),
  photos: z.array(z.object({
    slot: z.enum(["front", "rear", "left", "right", "interior", "odometer", "fuel", "damage_extra"]),
    dataUrl: z.string().optional(),
    note: z.string().trim().max(500).optional(),
    deviceTimestamp: z.string().max(50).optional(),
  })).optional(),
});

selfDriveRoutes.post("/car/rentals/:id/inspections", async (c) => {
  const rentalId = c.req.param("id") as string;
  const user = c.get("user");
  if (!(await hasTable("rental_inspections")) || !(await hasTable("rental_inspection_photos"))) {
    return c.json({ error: "inspections_unavailable", message: "Vehicle inspections are not available yet." }, 503);
  }
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ?", args: [rentalId, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  const isRenter = user.sub === rental.renter_id;
  const isOwner = user.sub === rental.owner_id;
  const isAdmin = user.role === "admin";
  if (!isRenter && !isOwner && !isAdmin) return c.json({ error: "forbidden" }, 403);
  const role = isAdmin ? "admin" : isRenter ? "renter" : "owner";

  const contentType = c.req.header("content-type") || "";
  let phase: "pickup" | "return" = "pickup";
  let odometerKm: number | null = null;
  let fuelLevelPercent: number | null = null;
  let notes: string | null = null;
  type PhotoItem = { slot: string; note?: string | null; deviceTimestamp?: string | null; bytes: Uint8Array; mime: string };
  const incomingPhotos: PhotoItem[] = [];

  if (contentType.includes("multipart/form-data")) {
    const form = await c.req.formData().catch(() => null);
    if (!form) return c.json({ error: "invalid_body" }, 400);
    const p = String(form.get("phase") ?? "pickup");
    if (p !== "pickup" && p !== "return") return c.json({ error: "invalid_phase" }, 400);
    phase = p;
    const o = form.get("odometerKm");
    if (o) odometerKm = Math.max(0, parseInt(String(o), 10) || 0);
    const f = form.get("fuelLevelPercent");
    if (f) fuelLevelPercent = Math.min(100, Math.max(0, parseInt(String(f), 10) || 0));
    notes = form.get("notes") ? String(form.get("notes")).slice(0, 1000) : null;
    for (const [key, val] of form.entries()) {
      if (val instanceof File) {
        let slot = key.replace(/^(photo_|slot_)/, "");
        if (!VALID_INSPECTION_SLOTS.has(slot)) slot = "damage_extra";
        const mime = baseMimeType(val.type);
        if (!INSPECTION_PHOTO_MIME.has(mime)) {
          return c.json({ error: "invalid_photo", message: "Inspection photos must be JPG, PNG or WebP." }, 400);
        }
        const bytes = new Uint8Array(await val.arrayBuffer());
        const imgErr = validateImageBytes(bytes, mime);
        if (imgErr) return c.json({ error: "invalid_photo", message: imgErr }, 400);
        incomingPhotos.push({ slot, note: null, deviceTimestamp: new Date().toISOString(), bytes, mime });
      }
    }
  } else {
    const parsed = inspectionSchema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return c.json({ error: "invalid_body", issues: parsed.error.issues }, 400);
    phase = parsed.data.phase;
    odometerKm = parsed.data.odometerKm ?? null;
    fuelLevelPercent = parsed.data.fuelLevelPercent ?? null;
    notes = parsed.data.notes ?? null;
    for (const p of parsed.data.photos ?? []) {
      if (!p.dataUrl) continue;
      const decoded = decodeDataUrl(p.dataUrl);
      if (!decoded || !INSPECTION_PHOTO_MIME.has(decoded.mime)) {
        return c.json({ error: "invalid_photo", message: "Inspection photos must be valid JPG, PNG or WebP data URLs." }, 400);
      }
      const imgErr = validateImageBytes(decoded.bytes, decoded.mime);
      if (imgErr) return c.json({ error: "invalid_photo", message: imgErr }, 400);
      incomingPhotos.push({
        slot: p.slot,
        note: p.note ?? null,
        deviceTimestamp: p.deviceTimestamp ?? parsed.data.deviceTimestamp ?? new Date().toISOString(),
        bytes: decoded.bytes,
        mime: decoded.mime,
      });
    }
  }

  // SD-03: Strict stage gating — pickup ONLY when approved; return ONLY when active (or disputed for counter-evidence).
  const currentStatus = String(rental.status);
  if (phase === "pickup" && currentStatus !== "approved") {
    return c.json({
      error: "inspection_locked",
      message: currentStatus === "requested"
        ? "Pickup inspection can only be recorded after the owner approves the rental."
        : "Pickup inspection evidence is locked after handover.",
    }, 409);
  }
  if (phase === "return" && currentStatus !== "active" && currentStatus !== "disputed") {
    return c.json({
      error: "inspection_locked",
      message: ["requested", "approved"].includes(currentStatus)
        ? "Return inspection cannot be recorded before the vehicle is handed over."
        : "Return inspection evidence is locked after completion.",
    }, 409);
  }

  const existing = (await db.execute({
    sql: "SELECT id FROM rental_inspections WHERE rental_id = ? AND phase = ? AND inspector_role = ?",
    args: [rentalId, phase, role],
  })).rows[0] as Row | undefined;
  const existingPhotoCount = existing
    ? Number(((await db.execute({ sql: "SELECT COUNT(*) AS n FROM rental_inspection_photos WHERE inspection_id = ?", args: [String(existing.id)] })).rows[0] as Row | undefined)?.n ?? 0)
    : 0;
  if (incomingPhotos.length === 0 && existingPhotoCount === 0 && (await getCarSettings()).selfDrive.inspectionsRequired) {
    return c.json({ error: "photos_required", message: "Attach inspection photos to record the walkaround." }, 400);
  }

  // P0-3: Reject identical photo hashes reused across distinct required slots in the same inspection.
  const seenRequiredHashes = new Set<string>();
  for (const item of incomingPhotos) {
    if ((REQUIRED_INSPECTION_SLOTS as readonly string[]).includes(item.slot)) {
      const h = sha256Hex(item.bytes);
      if (seenRequiredHashes.has(h)) {
        return c.json({ error: "duplicate_inspection_photo", message: "Each required inspection angle must have a distinct photo." }, 400);
      }
      seenRequiredHashes.add(h);
    }
  }

  const inspectionId = existing ? String(existing.id) : newId("rinsp");
  const hasVersionCols = await hasColumn("rental_inspections", "version");
  const hasPhotoMetaCols = await hasColumn("rental_inspection_photos", "sha256");
  const hasPinBindCols = await hasColumn("rentals", "handover_pin_inspection_id");

  // Upload to R2 first; fail closed and clean up on ANY upload or DB error (SD-03).
  const bucket = getR2Bucket();
  const uploadedKeys: string[] = [];
  const createdPhotos: Array<{ id: string; slot: string; note: string | null; device_timestamp: string | null; url: string; sha256: string }> = [];

  try {
    const stagedPhotos: Array<{ photoId: string; slot: string; key: string; note: string | null; deviceTimestamp: string | null; sha256: string; byteSize: number; mime: string }> = [];
    for (const item of incomingPhotos) {
      const photoId = newId("rpho");
      const ext = extensionForMime(item.mime, "jpg");
      const key = `rental-inspections/${environment}/${rentalId}/${phase}/${photoId}.${ext}`;
      await bucket.put(key, item.bytes, { httpMetadata: { contentType: item.mime } });
      uploadedKeys.push(key);
      stagedPhotos.push({
        photoId,
        slot: item.slot,
        key,
        note: item.note ?? null,
        deviceTimestamp: item.deviceTimestamp ?? null,
        sha256: sha256Hex(item.bytes),
        byteSize: item.bytes.length,
        mime: item.mime,
      });
    }

    const statements: DbStatement[] = [];
    if (existing) {
      statements.push({
        sql: `UPDATE rental_inspections
              SET odometer_km = COALESCE(?, odometer_km),
                  fuel_level_percent = COALESCE(?, fuel_level_percent),
                  notes = COALESCE(?, notes),
                  ${hasVersionCols ? "version = version + 1, acknowledged_by = NULL, acknowledged_at = NULL, " : ""}
                  completed_at = datetime('now')
              WHERE id = ?`,
        args: [odometerKm, fuelLevelPercent, notes, inspectionId],
      });
    } else {
      statements.push({
        sql: `INSERT INTO rental_inspections (id, rental_id, phase, inspector_id, inspector_role, odometer_km, fuel_level_percent, notes${hasVersionCols ? ", version, environment" : ""}, completed_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?${hasVersionCols ? ", 1, ?" : ""}, datetime('now'))`,
        args: [inspectionId, rentalId, phase, user.sub, role, odometerKm, fuelLevelPercent, notes, ...(hasVersionCols ? [environment] : [])],
      });
    }

    for (const p of stagedPhotos) {
      statements.push({
        sql: hasPhotoMetaCols
          ? `INSERT INTO rental_inspection_photos (id, inspection_id, slot, photo_key, note, device_timestamp, sha256, byte_size, mime_type, server_received_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`
          : `INSERT INTO rental_inspection_photos (id, inspection_id, slot, photo_key, note, device_timestamp, created_at)
             VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
        args: hasPhotoMetaCols
          ? [p.photoId, inspectionId, p.slot, p.key, p.note, p.deviceTimestamp, p.sha256, p.byteSize, p.mime]
          : [p.photoId, inspectionId, p.slot, p.key, p.note, p.deviceTimestamp],
      });
      createdPhotos.push({
        id: p.photoId,
        slot: p.slot,
        note: p.note,
        device_timestamp: p.deviceTimestamp,
        url: `/v1/car/rentals/inspections/photos/${p.photoId}`,
        sha256: p.sha256,
      });
    }

    if (phase === "pickup" && (await hasColumn("rentals", "pickup_inspection_id"))) {
      statements.push({
        sql: `UPDATE rentals SET pickup_inspection_id = ?, ${hasVersionCols ? "renter_handover_ack_at = NULL, handover_pin_hash = NULL, " : ""}${hasPinBindCols ? "handover_pin_inspection_id = NULL, handover_pin_inspection_version = NULL, " : ""}updated_at = datetime('now') WHERE id = ?`,
        args: [inspectionId, rentalId],
      });
    } else if (phase === "return" && (await hasColumn("rentals", "return_inspection_id"))) {
      statements.push({
        sql: `UPDATE rentals SET return_inspection_id = ?, ${hasVersionCols ? "renter_return_ack_at = NULL, return_pin_hash = NULL, " : ""}${hasPinBindCols ? "return_pin_inspection_id = NULL, return_pin_inspection_version = NULL, " : ""}updated_at = datetime('now') WHERE id = ?`,
        args: [inspectionId, rentalId],
      });
    }

    await executeBatch(statements);
  } catch (err) {
    await Promise.all(uploadedKeys.map((k) => bucket.delete(k).catch(() => undefined)));
    console.error("Failed to save inspection evidence:", err);
    return c.json({ error: "upload_failed", message: "Could not save inspection photos. Please retry." }, 502);
  }

  return c.json({ ok: true, inspectionId, photosCount: createdPhotos.length, photos: createdPhotos });
});

/** Two-party attestation: renter (or owner) acknowledges a complete inspection version.
 * When the renter acknowledges a complete pickup/return inspection, issues a single-use 6-digit PIN. */
selfDriveRoutes.post("/car/rentals/:id/inspections/:inspectionId/acknowledge", async (c) => {
  const rentalId = c.req.param("id") as string;
  const inspectionId = c.req.param("inspectionId") as string;
  const user = c.get("user");
  const parsed = z.object({ version: z.number().int().min(1).optional() }).safeParse(await c.req.json().catch(() => ({})));
  const environment = await getPlatformEnvironment();
  const rental = (await db.execute({ sql: "SELECT * FROM rentals WHERE id = ? AND environment = ?", args: [rentalId, environment] })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  const isRenter = user.sub === rental.renter_id;
  const isOwner = user.sub === rental.owner_id;
  if (!isRenter && !isOwner) return c.json({ error: "forbidden" }, 403);

  const insp = (await db.execute({ sql: "SELECT * FROM rental_inspections WHERE id = ? AND rental_id = ?", args: [inspectionId, rentalId] })).rows[0] as Row | undefined;
  if (!insp) return c.json({ error: "not_found" }, 404);
  if (parsed.success && parsed.data.version != null && insp.version != null && Number(insp.version) !== parsed.data.version) {
    return c.json({ error: "inspection_version_changed", message: "The inspection was updated. Refresh and review the latest photos." }, 409);
  }

  const slotsRows = (await db.execute({ sql: "SELECT DISTINCT slot FROM rental_inspection_photos WHERE inspection_id = ?", args: [inspectionId] })).rows as Row[];
  const slots = new Set(slotsRows.map((r) => String(r.slot)));
  const missing = REQUIRED_INSPECTION_SLOTS.filter((s) => !slots.has(s));
  if (missing.length > 0) {
    return c.json({ error: "incomplete_inspection", message: `Missing required inspection photos: ${missing.join(", ")}.`, missing }, 409);
  }

  if (await hasColumn("rental_inspections", "acknowledged_by")) {
    await db.execute({
      sql: "UPDATE rental_inspections SET acknowledged_by = ?, acknowledged_at = datetime('now') WHERE id = ?",
      args: [user.sub, inspectionId],
    });
  }

  const phase = String(insp.phase);
  const inspVersion = Number(insp.version ?? 1);
  const hasPinBindCols = await hasColumn("rentals", "handover_pin_inspection_id");
  if (isRenter && (await hasColumn("rentals", "handover_pin_hash"))) {
    const pin = generateSixDigitPin();
    const expiresAt = new Date(Date.now() + 30 * 60_000);
    if (phase === "pickup") {
      await db.execute({
        sql: `UPDATE rentals
              SET renter_handover_ack_at = datetime('now'),
                  renter_handover_inspection_id = ?,
                  handover_pin_hash = ?,
                  handover_pin_expires_at = ?,
                  ${hasPinBindCols ? "handover_pin_inspection_id = ?, handover_pin_inspection_version = ?, " : ""}
                  updated_at = datetime('now')
              WHERE id = ?`,
        args: [inspectionId, sha256Hex(pin), toDb(expiresAt), ...(hasPinBindCols ? [inspectionId, inspVersion] : []), rentalId],
      });
      await recordRentalEvent({ rentalId, environment, eventType: "rental.pickup_acknowledged", actorId: user.sub, actorRole: "renter", payload: { inspectionId, version: inspVersion } });
      return c.json({ ok: true, phase: "pickup", version: inspVersion, handoverPin: pin, expiresAt: expiresAt.toISOString() });
    }
    if (phase === "return") {
      await db.execute({
        sql: `UPDATE rentals
              SET renter_return_ack_at = datetime('now'),
                  renter_return_inspection_id = ?,
                  return_pin_hash = ?,
                  return_pin_expires_at = ?,
                  ${hasPinBindCols ? "return_pin_inspection_id = ?, return_pin_inspection_version = ?, " : ""}
                  updated_at = datetime('now')
              WHERE id = ?`,
        args: [inspectionId, sha256Hex(pin), toDb(expiresAt), ...(hasPinBindCols ? [inspectionId, inspVersion] : []), rentalId],
      });
      await recordRentalEvent({ rentalId, environment, eventType: "rental.return_acknowledged", actorId: user.sub, actorRole: "renter", payload: { inspectionId, version: inspVersion } });
      return c.json({ ok: true, phase: "return", version: inspVersion, returnPin: pin, expiresAt: expiresAt.toISOString() });
    }
  }

  return c.json({ ok: true, phase });
});

selfDriveRoutes.get("/car/rentals/:id/inspections", async (c) => {
  const rentalId = c.req.param("id") as string;
  const user = c.get("user");
  if (!(await hasTable("rental_inspections")) || !(await hasTable("rental_inspection_photos"))) {
    return c.json({ pickup: null, return: null, allInspections: [] });
  }
  const environment = await getPlatformEnvironment();
  // SD-04: Enforce environment boundary on private inspection reads.
  const rental = (await db.execute({
    sql: "SELECT renter_id, owner_id, environment FROM rentals WHERE id = ? AND environment = ?",
    args: [rentalId, environment],
  })).rows[0] as Row | undefined;
  if (!rental) return c.json({ error: "not_found" }, 404);
  if (user.sub !== rental.renter_id && user.sub !== rental.owner_id && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  const inspections = (await db.execute({
    sql: "SELECT * FROM rental_inspections WHERE rental_id = ? ORDER BY completed_at ASC",
    args: [rentalId],
  })).rows as Row[];

  const photos = (await db.execute({
    sql: `SELECT p.* FROM rental_inspection_photos p JOIN rental_inspections i ON i.id = p.inspection_id WHERE i.rental_id = ? ORDER BY p.created_at ASC`,
    args: [rentalId],
  })).rows as Row[];

  const photoMap: Record<string, Row[]> = {};
  for (const p of photos) {
    (photoMap[String(p.inspection_id)] ??= []).push(p);
  }

  const formatInspection = (insp: Row | undefined) => {
    if (!insp) return null;
    const items = photoMap[String(insp.id)] ?? [];
    return {
      id: insp.id,
      rental_id: insp.rental_id,
      phase: insp.phase,
      inspector_id: insp.inspector_id,
      inspector_role: insp.inspector_role,
      odometer_km: insp.odometer_km,
      fuel_level_percent: insp.fuel_level_percent,
      notes: insp.notes,
      version: insp.version ?? 1,
      acknowledged_by: insp.acknowledged_by ?? null,
      acknowledged_at: insp.acknowledged_at ? fromDb(String(insp.acknowledged_at)).toISOString() : null,
      completed_at: insp.completed_at ? fromDb(String(insp.completed_at)).toISOString() : null,
      photos: items.map((p) => ({
        id: p.id,
        slot: p.slot,
        photo_key: p.photo_key,
        url: `/v1/car/rentals/inspections/photos/${p.id}`,
        note: p.note,
        device_timestamp: p.device_timestamp,
        sha256: p.sha256 ?? null,
        created_at: p.created_at ? fromDb(String(p.created_at)).toISOString() : null,
      })),
    };
  };

  const pickup = inspections.filter((i) => i.phase === "pickup").pop();
  const ret = inspections.filter((i) => i.phase === "return").pop();

  return c.json({
    pickup: formatInspection(pickup),
    return: formatInspection(ret),
    allInspections: inspections.map((i) => formatInspection(i)),
  });
});

selfDriveRoutes.get("/car/rentals/inspections/photos/:photoId", async (c) => {
  const photoId = c.req.param("photoId") as string;
  const user = c.get("user");
  if (!(await hasTable("rental_inspection_photos"))) return c.json({ error: "not_found" }, 404);
  const environment = await getPlatformEnvironment();
  // SD-04: Scope private inspection photo access to the active platform environment.
  const row = (await db.execute({
    sql: `SELECT p.photo_key, r.renter_id, r.owner_id, r.environment
          FROM rental_inspection_photos p
          JOIN rental_inspections i ON i.id = p.inspection_id
          JOIN rentals r ON r.id = i.rental_id
          WHERE p.id = ? AND r.environment = ?`,
    args: [photoId, environment],
  })).rows[0] as Row | undefined;
  if (!row) return c.json({ error: "not_found" }, 404);
  if (user.sub !== row.renter_id && user.sub !== row.owner_id && user.role !== "admin") {
    return c.json({ error: "forbidden" }, 403);
  }
  const object = await getR2Bucket().get(String(row.photo_key));
  if (!object) return c.json({ error: "not_found" }, 404);
  return new Response(object.body, {
    headers: {
      ...uploadResponseHeaders(object.httpMetadata?.contentType, "image/jpeg"),
      "Cache-Control": "private, no-store",
    },
  });
});

/** Requests the owner never answered lose their hold and the renter's verified funds are returned atomically. */
export async function sweepRentalRequests(): Promise<number> {
  if (!(await hasTable("rentals"))) return 0;
  const { selfDrive } = await getCarSettings();
  const stale = await db.execute({
    sql: "SELECT * FROM rentals WHERE status = 'requested' AND created_at <= datetime('now', ?) LIMIT 100",
    args: [`-${selfDrive.approveWithinHours} hours`],
  });
  let n = 0;
  for (const rental of stale.rows as Row[]) {
    try {
      const res = await cancelOrDeclineRentalAtomically({
        rental,
        nextStatus: "cancelled",
        allowedFrom: ["requested"],
        actorId: String(rental.renter_id),
        actorRole: "system",
        note: "Self-drive request expired — returned",
      });
      if (res.ok) n += 1;
    } catch (err) {
      if (err instanceof Error && err.message === "ambiguous_funding_quarantined") continue;
      throw err;
    }
  }
  return n;
}
