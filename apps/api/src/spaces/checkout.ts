import { Hono } from "hono";
import { z } from "zod";
import type { Values } from "@peebee/shared";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { requireAuth } from "../auth/middleware.js";
import { newId } from "../lib/ids.js";
import { getPlatformEnvironment as env } from "../lib/settings.js";
import { postLedgerTransaction } from "../ledger/service.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { personalWalletIsActive } from "../wallet/personal-wallet.js";
import { alertUser } from "./bookings.js";
import { active, getSpacesConfig } from "./config.js";

export const checkoutRoutes = new Hono();
const app = checkoutRoutes;
app.use("*", requireAuth);

type BookingRow = {
  id: string;
  space_id: string;
  customer: string;
  starts: number;
  ends: number;
  detail: string;
  status: string;
  owner_id: string;
  cluster: string;
  private_json: string;
  revision: number;
  space_status: string;
  space_expires: number;
  space_blacklisted: number;
};

type CheckoutQuote = {
  row: BookingRow;
  detail: Values;
  item: string;
  receiptId: string;
  receiptKind: "payment" | "receipt";
  amount: number;
  deposit: number;
  fee: number;
  extensionLine?: Values;
};

const paySchema = z.object({
  item: z.string().min(1).max(120).default("initial"),
  amount: z.number().int().nonnegative(),
});

const resolveSchema = z.object({
  receipt: z.string().min(1).max(120),
  action: z.enum(["release", "refund", "return_deposit"]),
});

function accessSnapshot(privateJson: string): string {
  const priv: Values = JSON.parse(privateJson || "{}");
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(priv).filter(([k]) => ["exact_lat", "exact_lng", "plot_unit", "access_notes"].includes(k)),
    ),
  );
}

async function loadBooking(id: string): Promise<BookingRow | undefined> {
  const row = (
    await db.execute({
      sql: `SELECT b.id, b.space_id, b.customer, b.starts, b.ends, b.detail, b.status,
                   s.owner_id, s.cluster, s.private_json, s.revision,
                   s.status AS space_status, s.expires AS space_expires, s.blacklisted AS space_blacklisted
            FROM space_bookings b
            JOIN spaces s ON s.id = b.space_id
            WHERE b.id = ? AND s.environment = 'live'`,
      args: [id],
    })
  ).rows[0];
  return row as unknown as BookingRow | undefined;
}

function spaceIsActive(row: BookingRow, revision: number): boolean {
  return (
    row.space_status === "verified_active" &&
    Number(row.space_expires) > Math.floor(Date.now() / 1000) &&
    !Number(row.space_blacklisted) &&
    Number(row.revision) === revision
  );
}

async function buildQuote(id: string, user: string, item: string): Promise<CheckoutQuote | null> {
  if ((await env()) !== "live" || !(await getSpacesConfig()).enabled) return null;
  const row = await loadBooking(id);
  if (!row || row.customer !== user) return null;
  const detail: Values = JSON.parse(String(row.detail || "{}"));
  if (detail.currency !== "UGX") return null;

  if (item === "initial") {
    if (row.status !== "accepted") return null;
    if (!spaceIsActive(row, Number(detail.revision))) return null;
    if (row.cluster === "stay") {
      const held = (
        await db.execute({
          sql: "SELECT 1 FROM stay_intervals WHERE id = ? AND status = 'held' AND hold_until_ms > ?",
          args: [id, Date.now()],
        })
      ).rows[0];
      if (!held) return null;
    } else if (Number(row.starts) <= Date.now()) {
      return null;
    }
    const amount = Number(detail.total);
    const deposit = Number(detail.deposit ?? 0);
    const fee = Number(detail.included_platform_fee ?? 0);
    if (!Number.isSafeInteger(amount) || amount < 0 || !Number.isSafeInteger(deposit) || !Number.isSafeInteger(fee)) {
      return null;
    }
    return {
      row,
      detail,
      item: "initial",
      receiptId: `receipt_${id}`,
      receiptKind: "payment",
      amount,
      deposit,
      fee,
    };
  }

  if (row.status !== "confirmed") return null;
  const invoice = (
    await db.execute({
      sql: `SELECT * FROM space_events
            WHERE booking = ? AND id = ?
              AND (kind = 'rent_invoice' OR (kind = 'extension' AND confirmed_by IS NOT NULL))`,
      args: [id, item],
    })
  ).rows[0];
  if (!invoice) return null;

  const receiptId = `receipt_${item}`;
  const alreadyPaid = (
    await db.execute({
      sql: "SELECT 1 FROM space_events WHERE booking = ? AND id = ?",
      args: [id, receiptId],
    })
  ).rows[0];
  if (alreadyPaid) return null;

  const line: Values = JSON.parse(String(invoice.payload || "{}"));
  const amount = Number(line.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) return null;

  const config = await getSpacesConfig();
  const feeBps = detail.fee_bps != null ? Number(detail.fee_bps) : config.feeBps;
  const fee = Math.round((amount * feeBps) / 10000);
  if (!Number.isSafeInteger(fee)) return null;

  const isExtension = String(invoice.kind) === "extension";
  if (isExtension) {
    if (
      !spaceIsActive(row, Number(detail.revision)) ||
      Number(row.ends) !== Number(line.from) ||
      Number(row.ends) <= Date.now()
    ) {
      return null;
    }
  }

  return {
    row,
    detail,
    item,
    receiptId,
    receiptKind: "receipt",
    amount,
    deposit: 0,
    fee,
    extensionLine: isExtension ? line : undefined,
  };
}

app.get("/:id", async (c) => {
  const id = c.req.param("id")!;
  const user = c.get("user").sub;
  const item = (c.req.query("item") || "initial").trim() || "initial";
  const quote = await buildQuote(id, user, item);
  if (!quote) {
    if ((await env()) !== "live") return c.json({error:"unavailable"},409);
    const row = await loadBooking(id);
    if (!row || row.customer !== user) return c.json({error:"unavailable"},409);
    const receiptId = item === "initial" ? "receipt_"+id : "receipt_"+item;
    const receipt = (await db.execute({sql:"SELECT payload FROM space_events WHERE id=? AND booking=? AND actor=? AND kind IN ('payment','receipt')",args:[receiptId,id,user]})).rows[0];
    if (receipt) {
      const payload=JSON.parse(String(receipt.payload));
      if (await paidReceipt(id,user,item,Number(payload.amount))) return c.json({
        title:JSON.parse(row.detail).title,cluster:row.cluster,item,amount:Number(payload.amount),
        deposit:Number(payload.deposit),fee:Number(payload.fee),currency:"UGX",paid:true,receipt:receiptId,
      });
    }
    return c.json({ error: "unavailable", message: "This payment is not available." }, 409);
  }
  return c.json({
    title: quote.detail.title,
    cluster: quote.row.cluster,
    item: quote.item,
    amount: quote.amount,
    deposit: quote.deposit,
    fee: quote.fee,
    currency: "UGX",
  });
});

async function paidReceipt(id: string, user: string, item: string, amount: number) {
  const row = await loadBooking(id);
  if (!row || row.customer !== user || (await env()) !== "live") return null;
  const receiptId = item === "initial" ? "receipt_" + id : "receipt_" + item;
  const found = (await db.execute({
    sql: "SELECT id,payload FROM space_events WHERE booking=? AND actor=? AND id=? AND kind IN ('payment','receipt')",
    args: [id,user,receiptId],
  })).rows[0];
  if (!found) return null;
  const payload = JSON.parse(String(found.payload));
  if (payload.method !== "Wallet" || +payload.amount !== amount) return false;
  if (amount > 0 && !(await db.execute({
    sql:"SELECT 1 FROM ledger_transactions WHERE kind='space_escrow_hold' AND reference_type='space_booking' AND reference_id=? AND environment='live' AND idempotency_key=?",
    args:[id,"space-pay:"+receiptId],
  })).rows.length) return false;
  return { receipt: receiptId };
}

app.post("/:id", async (c) => {
  const id = c.req.param("id")!;
  const user = c.get("user").sub;
  const parsed = paySchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid" }, 400);

  const replay = await paidReceipt(id, user, parsed.data.item, parsed.data.amount);
  if (replay) return c.json({ ok: true, ...replay });
  if (replay === false) return c.json({ error: "price_changed" }, 409);
  const quote = await buildQuote(id, user, parsed.data.item);
  if (!quote) {
    const receipt = await paidReceipt(id,user,parsed.data.item,parsed.data.amount);
    if (receipt) return c.json({ok:true,...receipt});
    return c.json({ error: "unavailable", message: "This payment is not available." }, 409);
  }
  if (parsed.data.amount !== quote.amount) {
    return c.json({ error: "price_changed", message: "Refresh to review the current amount." }, 409);
  }

  const now = Date.now();
  const stateStatements: DbStatement[] = [];

  if (quote.item === "initial") {
    if (quote.row.cluster === "stay") {
      stateStatements.push(
        {
          sql: "UPDATE stay_intervals SET status = 'confirmed' WHERE id = ? AND status = 'held' AND hold_until_ms > ?",
          args: [id, now],
        },
        requireChangedRow,
      );
    }
    stateStatements.push(
      {
        sql: `UPDATE space_bookings
              SET status = 'confirmed', paid_at = unixepoch(), access_json = ?
              WHERE id = ? AND status = 'accepted'
                AND EXISTS (SELECT 1 FROM spaces WHERE id = ? AND revision = ? AND ${active})
                AND NOT EXISTS(SELECT 1 FROM space_bookings old JOIN spaces facility ON facility.id=old.space_id
                  WHERE old.space_id=space_bookings.space_id AND facility.cluster='storage' AND old.id<>space_bookings.id
                  AND old.ends<=? AND old.status='confirmed'
                  AND EXISTS(SELECT 1 FROM space_events i WHERE i.booking=old.id AND i.kind='intake')
                  AND NOT EXISTS(SELECT 1 FROM space_events r WHERE r.booking=old.id AND r.kind='release' AND r.confirmed_at IS NOT NULL))`,
        args: [accessSnapshot(quote.row.private_json), id, quote.row.space_id, Number(quote.detail.revision), now],
      },
      requireChangedRow,
    );
  } else {
    stateStatements.push({
      sql: "UPDATE space_bookings SET paid_at=paid_at WHERE id=? AND status='confirmed'",
      args:[id],
    },requireChangedRow);
  }
  if (quote.extensionLine) {
    stateStatements.push(
      {
        sql: `UPDATE space_bookings
              SET ends = ?, detail = json_set(detail, '$.units', ?)
              WHERE id = ? AND ends = ? AND ends > ?
                AND EXISTS (SELECT 1 FROM spaces WHERE id = ? AND ${active} AND revision = ?)`,
        args: [
          Number(quote.extensionLine.until),
          String(Number(quote.detail.units) + Number(quote.extensionLine.units)),
          id,
          Number(quote.extensionLine.from),
          now,
          quote.row.space_id,
          Number(quote.detail.revision),
        ],
      },
      requireChangedRow,
    );
  }

  const receiptPayload =
    quote.receiptKind === "payment"
      ? {
          method: "Wallet",
          amount: String(quote.amount),
          deposit: String(quote.deposit),
          fee: String(quote.fee),
          currency: "UGX",
        }
      : {
          event: quote.item,
          method: "Wallet",
          amount: String(quote.amount),
          deposit: "0",
          fee: String(quote.fee),
          currency: "UGX",
        };

  stateStatements.push({
    sql: "INSERT INTO space_events (id, booking, actor, kind, payload) VALUES (?, ?, ?, ?, ?)",
    args: [quote.receiptId, id, user, quote.receiptKind, JSON.stringify(receiptPayload)],
  });

  if (quote.amount === 0) {
    try {
      await executeBatch(stateStatements);
    } catch {
      return c.json({ error: "unavailable", message: "This booking can no longer be confirmed." }, 409);
    }
  } else {
    if (!(await personalWalletIsActive(user))) {
      return c.json(
        { error: "personal_wallet_not_active", message: "Activate your personal wallet before paying." },
        409,
      );
    }
    if (await walletIsFrozen(user)) {
      return c.json({ error: "wallet_frozen", message: "Your wallet is currently frozen." }, 409);
    }
    const walletStatements: DbStatement[] = [
      {
        sql: `UPDATE users
              SET wallet_balance = wallet_balance - ?, updated_at = datetime('now')
              WHERE id = ? AND wallet_balance >= ? AND primary_wallet_frozen_at IS NULL`,
        args: [quote.amount, user, quote.amount],
      },
      requireChangedRow,
      {
        sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, note, actor_id, environment)
              VALUES (?, ?, 'order_payment', ?, (SELECT wallet_balance FROM users WHERE id = ?), ?, ?, 'live')`,
        args: [newId("wl"), user, -quote.amount, user, `Spaces payment ${id} (${quote.item})`, user],
      },
      ...stateStatements,
    ];
    try {
      const tx = await postLedgerTransaction({
        kind: "space_escrow_hold",
        idempotencyKey: `space-pay:${quote.receiptId}`,
        environment: "live",
        referenceType: "space_booking",
        referenceId: id,
        actorId: user,
        description: `Spaces payment held in escrow (${quote.item})`,
        postings: [
          { ownerType: "customer", ownerId: user, purpose: "wallet", environment: "live", amount: -quote.amount },
          { ownerType: "order", ownerId: id, purpose: "service_escrow", environment: "live", amount: quote.amount },
        ],
        additionalStatements: walletStatements,
      });
      if (tx.duplicate) {
        const receipt = await paidReceipt(id,user,quote.item,quote.amount);
        return receipt ? c.json({ok:true,...receipt}) : c.json({error:"unavailable"},409);
      }
    } catch {
      const receipt = await paidReceipt(id,user,quote.item,quote.amount);
      if (receipt) return c.json({ok:true,...receipt});
      return c.json(
        { error: "unavailable", message: "Check your wallet balance and availability, then try again." },
        409,
      );
    }
  }

  await alertUser(String(quote.row.owner_id), String(quote.row.cluster), id);
  return c.json({ ok: true, receipt: quote.receiptId });
});

app.post("/:id/resolve", async (c) => {
  const id = c.req.param("id")!;
  const user = c.get("user").sub;
  const parsed = resolveSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "invalid" }, 400);
  if ((await env()) !== "live") return c.json({ error: "unavailable" }, 409);

  const row = await loadBooking(id);
  const { receipt, action } = parsed.data;
  if (!row) return c.notFound();
  if (action === "release" && row.customer !== user) return c.notFound();
  if ((action === "refund" || action === "return_deposit") && row.owner_id !== user) return c.notFound();

  const receiptRow = (
    await db.execute({
      sql: "SELECT id, kind, payload FROM space_events WHERE booking = ? AND id = ? AND kind IN ('payment', 'receipt')",
      args: [id, receipt],
    })
  ).rows[0];
  if (!receiptRow) return c.notFound();

  const rp: Values = JSON.parse(String(receiptRow.payload || "{}"));
  if (rp.method !== "Wallet") return c.json({ error: "unavailable" }, 409);

  const total = Number(rp.amount ?? 0);
  const deposit = Number(rp.deposit ?? 0);
  const fee = Number(rp.fee ?? 0);
  const held = total - deposit;
  if (!Number.isSafeInteger(total) || !Number.isSafeInteger(deposit) || !Number.isSafeInteger(fee) || total<0 || deposit<0 || fee<0 || fee>held || held < 0) {
    return c.json({ error: "unavailable" }, 409);
  }

  if (action === "release") {
    const settleId = `settle_${receipt}`;
    const existing = (
      await db.execute({
        sql: "SELECT kind FROM space_events WHERE booking = ? AND id = ?",
        args: [id, settleId],
      })
    ).rows[0];
    if (existing) {
      return String(existing.kind) === "owner_credit"
        ? c.json({ ok: true })
        : c.json({ error: "already_settled", message: "This payment has already been refunded." }, 409);
    }
    if (!["confirmed","closed"].includes(row.status) || held <= 0 || Date.now() < Number(row.starts)) {
      return c.json({ error: "unavailable", message: "Escrow can only be released after the booking starts." }, 409);
    }
    const openIssue = (
      await db.execute({
        sql: "SELECT 1 FROM space_events WHERE booking = ? AND kind IN ('report', 'support') AND confirmed_at IS NULL LIMIT 1",
        args: [id],
      })
    ).rows[0];
    if (openIssue) {
      return c.json({ error: "open_issue", message: "Open reports or support cases block escrow release." }, 409);
    }
    const delivery = (await db.execute({
      sql: "SELECT 1 FROM space_events WHERE booking=? AND kind='intake' AND confirmed_at IS NOT NULL",
      args:[id],
    })).rows[0];
    if (!delivery) return c.json({error:"handover_required",message:"Independently confirm actual arrival or intake first."},409);
    if (receiptRow.kind === "receipt") {
      const invoice = (await db.execute({sql:"SELECT kind,payload FROM space_events WHERE booking=? AND id=?",args:[id,rp.event]})).rows[0];
      if (!invoice) return c.json({error:"unavailable"},409);
      const line = JSON.parse(String(invoice.payload));
      const effective = invoice.kind === "extension" ? Number(line.from) : Date.parse(line.due);
      if (!Number.isFinite(effective) || Date.now() < effective) return c.json({error:"service_period_not_started"},409);
    }
    const ownerId = String(row.owner_id);
    if (!(await personalWalletIsActive(ownerId)) || (await walletIsFrozen(ownerId))) {
      return c.json({ error: "owner_wallet_unavailable", message: "The owner's personal wallet is unavailable." }, 409);
    }
    const payout = held - fee;
    if (!Number.isSafeInteger(payout) || payout < 0) return c.json({ error: "unavailable" }, 409);

    const postings = [
      { ownerType: "order" as const, ownerId: id, purpose: "service_escrow", environment: "live" as const, amount: -held },
      ...(payout > 0
        ? [{ ownerType: "customer" as const, ownerId: ownerId, purpose: "wallet", environment: "live" as const, amount: payout }]
        : []),
      ...(fee > 0
        ? [{ ownerType: "platform" as const, ownerId: "peebee", purpose: "service_commission", environment: "live" as const, amount: fee }]
        : []),
    ];

    const additionalStatements: DbStatement[] = [
      {sql: `UPDATE space_bookings SET paid_at=paid_at WHERE id=? AND status IN ('confirmed','closed')
        AND starts<=? AND EXISTS(SELECT 1 FROM spaces WHERE id=space_bookings.space_id AND environment='live' AND owner_id=? AND ${active})
        AND EXISTS(SELECT 1 FROM space_events i JOIN spaces s ON s.id=space_bookings.space_id
          WHERE i.booking=space_bookings.id AND i.kind='intake' AND i.confirmed_at IS NOT NULL
          AND unixepoch(i.recorded_at)*1000+999>=space_bookings.starts
          AND unixepoch(i.recorded_at)*1000<space_bookings.ends
          AND (s.cluster<>'storage' OR CAST(json_extract(i.payload,'$.count') AS INTEGER) BETWEEN 1 AND CAST(json_extract(space_bookings.detail,'$.quantity') AS INTEGER)))
        AND NOT EXISTS(SELECT 1 FROM space_events WHERE booking=space_bookings.id AND kind IN ('report','support') AND confirmed_at IS NULL)`,
        args:[id,Date.now(),ownerId]},
      requireChangedRow,
      ...(payout > 0
        ? [
            {
              sql: `UPDATE users
                    SET wallet_balance = wallet_balance + ?, updated_at = datetime('now')
                    WHERE id = ? AND primary_wallet_frozen_at IS NULL`,
              args: [payout, ownerId],
            },
            requireChangedRow,
            {
              sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, counterparty_id, note, actor_id, environment)
                    VALUES (?, ?, 'transfer_in', ?, (SELECT wallet_balance FROM users WHERE id = ?), ?, ?, ?, 'live')`,
              args: [newId("wl"), ownerId, payout, ownerId, user, `Spaces escrow release ${id}`, user],
            },
          ]
        : []),
      {
        sql: "INSERT INTO space_events (id, booking, actor, kind, payload) VALUES (?, ?, ?, 'owner_credit', ?)",
        args: [settleId, id, user, JSON.stringify({ receipt, amount: String(payout), fee: String(fee), currency: "UGX" })],
      },
    ];

    try {
      await postLedgerTransaction({
        kind: "space_escrow_release",
        idempotencyKey: `space-release:${receipt}`,
        environment: "live",
        referenceType: "space_booking",
        referenceId: id,
        actorId: user,
        description: "Spaces escrow released to verified owner",
        postings,
        additionalStatements,
      });
    } catch {
      return c.json({ error: "unavailable", message: "Escrow could not be released right now." }, 409);
    }

    await alertUser(ownerId, String(row.cluster), id);
    return c.json({ ok: true });
  }

  if (action === "return_deposit") {
    const depositEventId = `deposit_${receipt}`;
    const existing = (
      await db.execute({
        sql: "SELECT 1 FROM space_events WHERE booking = ? AND id = ?",
        args: [id, depositEventId],
      })
    ).rows[0];
    if (existing) return c.json({ ok: true });
    if (deposit <= 0) return c.json({ error: "unavailable", message: "No security deposit is held." }, 409);

    const customerId = String(row.customer);
    try {
      await postLedgerTransaction({
        kind: "space_deposit_return",
        idempotencyKey: `space-deposit:${receipt}`,
        environment: "live",
        referenceType: "space_booking",
        referenceId: id,
        actorId: user,
        description: "Spaces security deposit returned to customer",
        postings: [
          { ownerType: "order", ownerId: id, purpose: "service_escrow", environment: "live", amount: -deposit },
          { ownerType: "customer", ownerId: customerId, purpose: "wallet", environment: "live", amount: deposit },
        ],
        additionalStatements: [
          {
            sql: "UPDATE users SET wallet_balance = wallet_balance + ?, updated_at = datetime('now') WHERE id = ?",
            args: [deposit, customerId],
          },
          requireChangedRow,
          {
            sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, counterparty_id, note, actor_id, environment)
                  VALUES (?, ?, 'refund', ?, (SELECT wallet_balance FROM users WHERE id = ?), ?, ?, ?, 'live')`,
            args: [newId("wl"), customerId, deposit, customerId, user, `Spaces security deposit return ${id}`, user],
          },
          {
            sql: "INSERT INTO space_events (id, booking, actor, kind, payload) VALUES (?, ?, ?, 'deposit_return', ?)",
            args: [depositEventId, id, user, JSON.stringify({ receipt, amount: String(deposit), currency: "UGX" })],
          },
        ],
      });
    } catch {
      return c.json({ error: "unavailable", message: "Deposit could not be returned right now." }, 409);
    }

    await alertUser(customerId, String(row.cluster), id);
    return c.json({ ok: true });
  }

  // action === "refund"
  const settleId = `settle_${receipt}`;
  const existing = (
    await db.execute({
      sql: "SELECT kind FROM space_events WHERE booking = ? AND id = ?",
      args: [id, settleId],
    })
  ).rows[0];
  if (existing) {
    return String(existing.kind) === "refund"
      ? c.json({ ok: true })
      : c.json({ error: "already_settled", message: "This payment has already been released." }, 409);
  }
  if (held <= 0) return c.json({ error: "unavailable" }, 409);

  const isInitial = String(receiptRow.kind) === "payment";
  const beforeStart = Date.now() < Number(row.starts);
  if (isInitial && beforeStart && deposit > 0) {
    const depositReturned = (
      await db.execute({
        sql: "SELECT 1 FROM space_events WHERE booking = ? AND id = ?",
        args: [id, `deposit_${receipt}`],
      })
    ).rows[0];
    if (!depositReturned) {
      return c.json(
        { error: "deposit_held", message: "Return the security deposit before refunding the initial payment." },
        409,
      );
    }
  }

  const customerId = String(row.customer);
  const noOutstandingCustody = `(NOT EXISTS(SELECT 1 FROM spaces s WHERE s.id=space_bookings.space_id AND s.cluster='storage')
    OR NOT EXISTS(SELECT 1 FROM space_events e WHERE e.booking=space_bookings.id AND e.kind='intake')
    OR EXISTS(SELECT 1 FROM space_events i JOIN space_events r ON r.booking=i.booking
      WHERE i.booking=space_bookings.id AND i.kind='intake' AND r.kind='release'
      AND i.confirmed_at IS NOT NULL AND r.confirmed_at IS NOT NULL
      AND json_extract(i.payload,'$.count')=json_extract(r.payload,'$.count')))`;
  try {
    await postLedgerTransaction({
      kind: "space_escrow_refund",
      idempotencyKey: `space-refund:${receipt}`,
      environment: "live",
      referenceType: "space_booking",
      referenceId: id,
      actorId: user,
      description: "Spaces payment refunded to customer",
      postings: [
        { ownerType: "order", ownerId: id, purpose: "service_escrow", environment: "live", amount: -held },
        { ownerType: "customer", ownerId: customerId, purpose: "wallet", environment: "live", amount: held },
      ],
      additionalStatements: [
        {sql: `UPDATE space_bookings SET paid_at=paid_at WHERE id=? AND status IN ('confirmed','closed')
          AND ${noOutstandingCustody}
          AND (?=0 OR (status='confirmed' AND starts>? AND NOT EXISTS(SELECT 1 FROM space_events WHERE booking=space_bookings.id AND kind='intake')
            AND NOT EXISTS(SELECT 1 FROM space_events e WHERE e.booking=space_bookings.id AND e.kind='receipt'
              AND NOT EXISTS(SELECT 1 FROM space_events r WHERE r.id='settle_'||e.id AND r.kind='refund'))))`,
          args:[id,Number(isInitial && beforeStart),Date.now()]},
        requireChangedRow,
        {
          sql: "UPDATE users SET wallet_balance = wallet_balance + ?, updated_at = datetime('now') WHERE id = ?",
          args: [held, customerId],
        },
        requireChangedRow,
        {
          sql: `INSERT INTO wallet_ledger (id, user_id, type, amount, balance_after, counterparty_id, note, actor_id, environment)
                VALUES (?, ?, 'refund', ?, (SELECT wallet_balance FROM users WHERE id = ?), ?, ?, ?, 'live')`,
          args: [newId("wl"), customerId, held, customerId, user, `Spaces payment refund ${id}`, user],
        },
        {
          sql: "INSERT INTO space_events (id, booking, actor, kind, payload) VALUES (?, ?, ?, 'refund', ?)",
          args: [settleId, id, user, JSON.stringify({ receipt, amount: String(held), currency: "UGX", effect: isInitial && beforeStart ? "cancelled_before_arrival" : "payment_adjustment_only" })],
        },
        ...(isInitial && beforeStart
          ? [
              {
                sql: "UPDATE space_bookings SET status = 'cancelled', access_json=NULL WHERE id = ? AND status = 'confirmed'",
                args: [id],
              },
              requireChangedRow,
              ...(row.cluster === "stay" ? [{
                sql:"UPDATE stay_intervals SET status='released' WHERE id=? AND listing_id=? AND status='confirmed'",
                args:[id,row.space_id],
              },requireChangedRow] : []),
            ]
          : []),
      ],
    });
  } catch {
    return c.json({ error: "unavailable", message: "Refund could not be processed right now." }, 409);
  }

  await alertUser(customerId, String(row.cluster), id);
  return c.json({ ok: true });
});
