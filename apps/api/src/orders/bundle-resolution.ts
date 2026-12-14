import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getDeliverySettings } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";
import { walletIsFrozen } from "../wallet/freeze.js";
import { postLedgerTransaction, type LedgerPosting } from "../ledger/service.js";
import { appendShoppingRefund, shoppingFunding, ShoppingConflict } from "./shopping-integrity.js";
import { bundleRefundQuote } from "./bundle-refund-quote.js";

type Row = Record<string, unknown>;
export async function quoteIssue(issue: Row): Promise<ReturnType<typeof bundleRefundQuote>> {
  if (issue.final_total != null && Number(issue.final_total) !== Number(issue.estimated_total))
    return { support: true, reason: "The order total changed and needs review." };
  const snapshots = await hasTable("bundle_item_discount_allocations");
  const items = (
    await db.execute({
      sql: `SELECT li.id,li.unit_price,li.quantity${snapshots ? ",a.quantity AS saved_quantity,a.unit_price AS saved_price,a.proportional_discount,a.specific_discount,a.specific_free_units" : ""}
    FROM list_items li ${snapshots ? "LEFT JOIN bundle_item_discount_allocations a ON a.item_id=li.id AND a.order_id=?" : ""}
    WHERE li.list_id=? ORDER BY li.created_at,li.id`,
      args: snapshots ? [String(issue.order_id), String(issue.list_id)] : [String(issue.list_id)],
    })
  ).rows;
  if (items.some((item) => item.unit_price == null && item.saved_price == null))
    return { support: true, reason: "The order's item prices need review." };
  if (
    items.some(
      (item) =>
        item.saved_quantity != null &&
        (Number(item.saved_quantity) !== Number(item.quantity) || Number(item.saved_price) !== Number(item.unit_price)),
    )
  ) {
    return { support: true, reason: "The order's items changed after checkout and need review." };
  }
  const { bundleDiscountRefundPolicy } = await getDeliverySettings();
  return bundleRefundQuote({
    items: items.map((item) => ({
      id: String(item.id),
      unitPrice: Number(item.saved_price ?? item.unit_price),
      quantity: Number(item.saved_quantity ?? item.quantity),
      proportionalDiscount: item.proportional_discount == null ? undefined : Number(item.proportional_discount),
      specificDiscount: item.specific_discount == null ? undefined : Number(item.specific_discount),
      specificFreeUnits: item.specific_free_units == null ? undefined : Number(item.specific_free_units),
    })),
    merchandiseTotal: Number(issue.estimated_total ?? 0) - Number(issue.delivery_fee ?? 0),
    policy:
      issue.refund_review === "item_discount" || issue.refund_review === "proportional"
        ? issue.refund_review
        : bundleDiscountRefundPolicy,
    ...(issue.kind === "unavailable" ? { itemId: String(issue.item_id), quantity: Number(issue.unavailable_quantity) } : {}),
  });
}

export async function combinedFare(bundle: string) {
  return Number(
    (
      await db.execute({
        sql: `SELECT SUM(o.delivery_fee+
    (SELECT COALESCE(SUM(CASE WHEN r.funded_order=o.id THEN r.reserve ELSE r.separate_reserve END),0)
      FROM bundle_resolutions r WHERE r.funded_order=o.id OR r.separate_order=o.id)) n
    FROM orders o WHERE o.delivery_bundle_id=? AND o.stage!='Cancelled'`,
        args: [bundle],
      })
    ).rows[0].n,
  );
}

export async function reservedFare(id: string) {
  if (!(await hasTable("bundle_resolutions"))) return 0;
  return Number(
    (
      await db.execute({
        sql: `SELECT COALESCE(SUM(CASE WHEN funded_order=? THEN reserve ELSE separate_reserve END),0) n
    FROM bundle_resolutions WHERE funded_order=? OR separate_order=?`,
        args: [id, id, id],
      })
    ).rows[0].n,
  );
}

const conflict = (message: string): never => {
  throw new ShoppingConflict(message);
};
export async function resolveIssue(
  bundle: string,
  issueId: string,
  customer: string,
  environment: "live" | "sandbox",
  input: { decision: "refund" | "separate"; amount: number; charge: number },
) {
  const issue = (
    await db.execute({
      sql: `SELECT i.*,o.list_id,o.estimated_total,o.final_total,o.delivery_fee
    FROM bundle_delivery_issues i JOIN orders o ON o.id=i.order_id
    WHERE i.id=? AND i.bundle_id=? AND o.delivery_bundle_id=i.bundle_id AND o.environment=? AND o.customer_id=?
    AND i.status IN ('pending','waiting') AND ((i.no_response_action IS NULL AND i.rider_id=o.rider_id) OR
      (i.no_response_action='return_store' AND o.rider_id IS NULL AND EXISTS (SELECT 1 FROM bundle_return_payments WHERE issue_id=i.id)))`,
      args: [issueId, bundle, environment, customer],
    })
  ).rows[0];
  if (!issue) return conflict("This issue has changed. Refresh the order.");
  const id = String(issue.order_id),
    rider = issue.no_response_action ? null : String(issue.rider_id);
  const members = (
    await db.execute({
      sql: `SELECT o.* FROM orders o WHERE delivery_bundle_id=? AND stage!='Cancelled'
    ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END,created_at,id`,
      args: [bundle, bundle],
    })
  ).rows;
  const order = members.find((o) => o.id === id),
    other = members.find((o) => o.id !== id);
  if (
    !order ||
    !order.store_id ||
    members.some(
      (o) =>
        o.customer_id !== customer ||
        o.environment !== environment ||
        o.rider_id !== rider ||
        !["Shop", "Approve"].includes(String(o.stage)) ||
        o.payment_rail !== "escrow",
    )
  )
    return conflict("This pickup needs support review.");
  const split = input.decision === "separate";
  if (split && issue.kind !== "delay") return conflict("An unavailable item cannot be dispatched.");
  const quote = await quoteIssue(issue);
  if ("support" in quote) return conflict(quote.reason);
  const refund = split ? 0 : quote.amount;
  if (input.amount !== refund) return conflict("The refund changed. Refresh the order.");
  const lines = (
    await db.execute({ sql: "SELECT id,quantity,unit_price FROM list_items WHERE list_id=?", args: [String(order.list_id)] })
  ).rows;
  const item = lines.find((l) => l.id === issue.item_id);
  const qty = Number(issue.unavailable_quantity);
  const detach = issue.kind === "delay" || (lines.length === 1 && Number(item?.quantity) === qty);
  if (detach && !other) return conflict("Contact support to cancel the last pickup and reconcile delivery.");
  const next = detach ? String(other!.id) : bundle;
  if (
    (await hasTable("travel_charges")) &&
    (await db.execute({ sql: "SELECT 1 FROM travel_charges WHERE order_id=?", args: [id] })).rows.length
  )
    return conflict("Support must reconcile this sponsored payment.");
  const funding = await shoppingFunding(order);
  const total = Number(order.estimated_total);
  if (funding.pending || funding.discount || funding.budget !== total || total !== Number(issue.estimated_total))
    return conflict("The funded amount changed. Contact support.");
  const merchant = order.funds_model === "merchant_allocations_v1";
  const settings = await getDeliverySettings();
  const carried = await reservedFare(id);
  const fare = Number(order.delivery_fee);
  const reserve = detach ? fare + carried : 0;
  const separateReserve = split ? (await combinedFare(bundle)) - fare - carried : 0;
  const extra = split ? reserve + separateReserve : 0;
  if (extra && settings.bundleShortfallPolicy === "support" && !issue.funding_approved_by)
    return conflict("Support must approve the additional trip.");
  const charge = settings.bundleShortfallPolicy === "customer_approval" ? extra : 0;
  if (charge !== input.charge) return conflict("Review the new delivery charge before approving.");
  if (charge && (await walletIsFrozen(customer))) return conflict("Your wallet is frozen.");
  const statements: DbStatement[] = [];
  const postings: LedgerPosting[] = [];
  const add = (sql: string, args: DbStatement["args"], required = false) => {
    statements.push({ sql, args });
    if (required) statements.push(requireChangedRow);
  };
  add(
    `UPDATE bundle_delivery_issues SET status='resolved',updated_at=datetime('now')
    WHERE id=? AND bundle_id=? AND status=? AND no_response_action IS ?
    AND NOT EXISTS(SELECT 1 FROM bundle_custody_returns r JOIN orders o ON o.id=r.order_id WHERE o.delivery_bundle_id=? AND r.status='requested')
    AND NOT EXISTS(SELECT 1 FROM bundle_pickup_confirmations WHERE order_id=?)
    AND NOT EXISTS(SELECT 1 FROM substitutions WHERE order_id=? AND status='pending')
    AND NOT EXISTS(SELECT 1 FROM fee_proposals WHERE order_id=? AND status='pending')
    AND NOT EXISTS(SELECT 1 FROM order_relay_legs WHERE order_id=? AND (paid_at IS NOT NULL OR handed_over_at IS NOT NULL))
    AND (SELECT COUNT(*) FROM orders WHERE delivery_bundle_id=? AND stage!='Cancelled')=?
    AND (SELECT COUNT(*) FROM orders WHERE delivery_bundle_id=? AND rider_id IS ? AND stage IN ('Shop','Approve'))=?
    AND NOT EXISTS(SELECT 1 FROM payments WHERE order_id=? AND (status IN ('pending','unknown') OR (type='disbursement' AND status='successful')))
    AND (SELECT SUM(CASE WHEN type='collection' THEN amount WHEN type='refund' THEN -amount ELSE 0 END) FROM payments WHERE order_id=? AND status='successful')=?`,
    [
      issueId,
      bundle,
      issue.status,
      issue.no_response_action,
      bundle,
      id,
      id,
      id,
      id,
      bundle,
      members.length,
      bundle,
      rider,
      members.length,
      id,
      id,
      funding.collected - funding.refunded,
    ],
    true,
  );
  for (const line of lines)
    add(
      "UPDATE list_items SET quantity=quantity WHERE id=? AND list_id=? AND quantity=? AND unit_price=? AND (SELECT COUNT(*) FROM list_items WHERE list_id=?)=?",
      [line.id, order.list_id, line.quantity, line.unit_price, order.list_id, lines.length],
      true,
    );
  if (merchant)
    add(
      `UPDATE order_budgets SET principal_refunded=principal_refunded+?,updated_at=datetime('now')
    WHERE order_id=? AND principal_allocated=0 AND principal_funded-principal_refunded=?
    AND NOT EXISTS(SELECT 1 FROM merchant_payments WHERE order_id=? AND status='awaiting_confirmation')`,
      [refund, id, total - fare, id],
      true,
    );
  if (refund) {
    postings.push(
      merchant
        ? { ownerType: "order", ownerId: id, purpose: "shopping_principal", amount: -refund, environment }
        : { ownerType: "provider", ownerId: "legacy-collections", purpose: "clearing", amount: -refund, environment },
    );
    await appendShoppingRefund(order, { actorId: customer, refund }, statements, postings);
  }
  if (charge) {
    const balance = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
    add(`UPDATE users SET ${balance}=${balance}-? WHERE id=? AND ${balance}>=?`, [charge, customer, charge], true);
    add(
      `INSERT INTO wallet_ledger(id,user_id,type,amount,balance_after,order_id,note,actor_id,environment)
      SELECT ?,id,'adjustment',?,${balance},?,'Approved separate delivery',id,? FROM users WHERE id=?`,
      [newId("wl"), -charge, id, environment, customer],
      true,
    );
  }
  if (extra)
    postings.push(
      charge
        ? { ownerType: "customer", ownerId: customer, purpose: "wallet_payable", environment, amount: -charge }
        : { ownerType: "platform", ownerId: "peebee", purpose: "bundle_delivery_expense", environment, amount: -extra },
    );
  const escrow = (o: Row, amount: number): LedgerPosting => ({
    ownerType: "order",
    ownerId: String(o.id),
    purpose: o.funds_model === "merchant_allocations_v1" ? "settlement_escrow" : "bundle_delivery_reserve",
    environment,
    amount,
  });
  if (reserve) {
    if (!split && carried) postings.push(escrow(order, -carried));
    if (!split && fare)
      postings.push(
        merchant
          ? escrow(order, -fare)
          : { ownerType: "provider", ownerId: "legacy-collections", purpose: "clearing", amount: -fare, environment },
      );
    postings.push(escrow(other!, reserve));
  }
  if (separateReserve) postings.push(escrow(order, separateReserve));
  add(
    `INSERT INTO bundle_resolutions(issue_id,decision,refund,funded_order,reserve,separate_order,separate_reserve,customer_charge,actor_id)
    VALUES(?,?,?,?,?,?,?,?,?)`,
    [issueId, input.decision, refund, next, reserve, split ? id : null, separateReserve, charge, customer],
  );
  if (detach) {
    add(
      `UPDATE orders SET delivery_bundle_id=?,stage=?,rider_id=NULL,matching_deadline_at=NULL,matching_mode='first_to_claim',
      pin_code=NULL,rider_lat=NULL,rider_lng=NULL,updated_at=datetime('now') WHERE id=? AND delivery_bundle_id=? AND rider_id IS ?
      AND estimated_total=? AND COALESCE(final_total,estimated_total)=?`,
      [split ? id : null, split ? "Match" : "Cancelled", id, bundle, rider, total, total],
      true,
    );
    add("UPDATE rider_order_locks SET order_id=? WHERE order_id=? AND rider_id=?", [next, id, rider]);
    if (!split) add("UPDATE lists SET status='cancelled',updated_at=datetime('now') WHERE id=?", [order.list_id]);
    add("UPDATE chat_messages SET rider_id=NULL WHERE order_id=?", [id]);
    if (next !== bundle) {
      add("UPDATE orders SET delivery_bundle_id=? WHERE delivery_bundle_id=? AND id!=? AND stage!='Cancelled'", [
        next,
        bundle,
        id,
      ]);
      add("UPDATE bundle_delivery_issues SET bundle_id=? WHERE bundle_id=? AND status!='resolved'", [next, bundle]);
    }
    // Relay children have identical legs with zero fares. Copy the original weights for the new lead.
    const target = next === bundle ? id : next;
    if (split || next !== bundle)
      add(
        `UPDATE order_relay_legs SET fee=(SELECT l.fee FROM order_relay_legs l WHERE l.order_id=? AND l.leg=order_relay_legs.leg)
      WHERE order_id=? AND paid_at IS NULL AND EXISTS (SELECT 1 FROM order_relay_legs l WHERE l.order_id=? AND l.leg=order_relay_legs.leg)`,
        [bundle, target, bundle],
      );
  } else {
    if (!item) return conflict("The unavailable item has changed.");
    const remaining = Number(item.quantity) - qty;
    add(
      "UPDATE orders SET estimated_total=estimated_total-?,final_total=final_total-?,updated_at=datetime('now') WHERE id=? AND estimated_total=? AND COALESCE(final_total,estimated_total)=?",
      [refund, refund, id, total, total],
      true,
    );
    if (remaining) {
      const discount = qty * Number(item.unit_price) - refund;
      add(
        `UPDATE bundle_item_discount_allocations SET quantity=?,gross_amount=?*unit_price,
        proportional_discount=proportional_discount-?, specific_discount=specific_discount-?,
        specific_free_units=MAX(0,specific_free_units-?) WHERE item_id=?`,
        [remaining, remaining, discount, discount, qty, String(item.id)],
      );
      add(
        "UPDATE list_items SET quantity=? WHERE id=? AND quantity=? AND unit_price=?",
        [remaining, item.id, item.quantity, item.unit_price],
        true,
      );
    } else {
      add("DELETE FROM bundle_item_discount_allocations WHERE item_id=?", [item.id]);
      add("DELETE FROM list_items WHERE id=? AND quantity=? AND unit_price=?", [item.id, item.quantity, item.unit_price], true);
    }
  }
  if (!rider)
    add(
      "UPDATE orders SET stage='Match',matching_mode='first_to_claim',matching_deadline_at=NULL,updated_at=datetime('now') WHERE delivery_bundle_id=? AND rider_id IS NULL AND stage IN ('Shop','Approve')",
      [next],
    );
  if (!split)
    add(
      `UPDATE store_loyalty_events SET earned_ugx=CASE WHEN spent_ugx>0 THEN CAST(earned_ugx*MAX(0,spent_ugx-?)/spent_ugx AS INTEGER) ELSE 0 END,
    spent_ugx=MAX(0,spent_ugx-?),status=CASE WHEN ? THEN 'void' ELSE status END WHERE order_id=? AND status='pending'`,
      [refund, refund, detach ? 1 : 0, id],
    );
  const note = split
    ? "Delayed store dispatched separately."
    : `Cancelled unavailable or delayed goods. UGX ${refund} returned to the paying wallet.`;
  for (const key of new Set([id, next]))
    add("INSERT INTO order_events(id,order_id,stage,note,actor_id) SELECT ?,id,stage,?,? FROM orders WHERE id=?", [
      newId("evt"),
      note,
      customer,
      key,
    ]);
  if (postings.length) {
    const result = await postLedgerTransaction({
      kind: "bundle_resolution",
      idempotencyKey: "bundle:" + issueId,
      referenceType: "order",
      referenceId: id,
      environment,
      actorId: customer,
      postings,
      additionalStatements: statements,
    });
    if (result.duplicate) return conflict("This pickup has already been resolved.");
  } else await executeBatch(statements);
  await Promise.allSettled([
    notifyUser(customer, { title: "Delivery updated", body: note, url: "/orders/" + next, tag: issueId }),
    rider &&
      notifyUser(rider, {
        title: "Pickup list updated",
        body: "Check the remaining items before starting delivery.",
        url: "/jobs/" + next,
        tag: issueId,
      }),
  ]);
  return { ok: true, refund, charge, next, splitOrder: split ? id : null };
}

/** Move protected delivery money into the legacy payout pool exactly once.
 * Merchant orders already hold it in the normal settlement escrow. */
export async function releaseLegacyReserve(order: Row, amount: number, statements: DbStatement[] = []) {
  if (!amount || order.funds_model === "merchant_allocations_v1") return;
  const id = String(order.id),
    environment = order.environment === "sandbox" ? "sandbox" : "live";
  await postLedgerTransaction({
    kind: "bundle_fare_released",
    idempotencyKey: "bundle-fare:" + id,
    environment,
    referenceType: "order",
    referenceId: id,
    postings: [
      { ownerType: "order", ownerId: id, purpose: "bundle_delivery_reserve", environment, amount: -amount },
      { ownerType: "provider", ownerId: "legacy-collections", purpose: "clearing", environment, amount },
    ],
    additionalStatements: statements,
  });
}
