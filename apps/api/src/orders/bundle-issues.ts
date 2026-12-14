import { postLedgerTransaction } from "../ledger/service.js";
import { db, executeBatch, requireChangedRow, type DbStatement } from "../db/client.js";
import { newId } from "../lib/ids.js";
import { hasTable } from "../lib/schema.js";
import { getDeliverySettings, getPlatformEnvironment } from "../lib/settings.js";
import { notifyUser } from "../lib/webpush.js";

/** Records the configured action once when a customer has not answered. */
export async function sweepBundleIssues(): Promise<number> {
  if (!(await hasTable("bundle_delivery_issues"))) return 0;
  const settings = await getDeliverySettings();
  const environment = await getPlatformEnvironment();
  const candidates = await db.execute({
    sql: `SELECT i.id,i.order_id,i.rider_id,o.customer_id FROM bundle_delivery_issues i
          JOIN orders o ON o.id=i.order_id
          WHERE i.status='pending' AND i.no_response_action IS NULL AND o.environment=?
          AND i.created_at <= datetime('now', ?) ORDER BY i.created_at LIMIT 50`,
    args: [environment, `-${settings.bundleResponseMinutes} minutes`],
  });
  let count = 0;
  for (const issue of candidates.rows) {
    const message =
      settings.bundleNoResponseAction === "return_store"
        ? "Arrange to return any collected items to their original stores. Keep custody until each store confirms receipt."
        : settings.bundleNoResponseAction === "approved_holding"
          ? "Contact support to arrange an approved holding location. Keep custody until receipt is confirmed."
          : "Contact support for help with this delivery. Keep custody of any collected items.";
    try {
      await executeBatch([
        {
          sql: "UPDATE bundle_delivery_issues SET no_response_action=?,updated_at=datetime('now') WHERE id=? AND status='pending' AND no_response_action IS NULL",
          args: [settings.bundleNoResponseAction, String(issue.id)],
        },
        requireChangedRow,
        {
          sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Shop',?,NULL)",
          args: [newId("evt"), String(issue.order_id), `No customer response. ${message}`],
        },
      ]);
    } catch (error) {
      const current = (
        await db.execute({
          sql: "SELECT status,no_response_action FROM bundle_delivery_issues WHERE id=?",
          args: [String(issue.id)],
        })
      ).rows[0];
      if (!current || current.status !== "pending" || current.no_response_action) continue;
      throw error;
    }
    count++;
    await Promise.allSettled([
      notifyUser(String(issue.rider_id), {
        title: "Customer has not responded",
        body: message,
        url: `/jobs/${issue.order_id}`,
        tag: `bundle-timeout-${issue.id}`,
      }),
      notifyUser(String(issue.customer_id), {
        title: "Your delivery needs attention",
        body: "The response window has ended. Contact support about your delivery.",
        url: `/orders/${issue.order_id}`,
        tag: `bundle-timeout-${issue.id}`,
      }),
    ]);
  }
  await finishBundleReturns();
  await payCompletedWaits(environment, settings.bundleWaitRate, settings.bundleResponseMinutes);
  return count;
}

/** Retryable independently of the merchant's receipt. Never release a rider still holding goods. */
export async function finishBundleReturns() {
  if (!(await hasTable("bundle_return_payments"))) return;
  const environment = await getPlatformEnvironment();
  const settings = await getDeliverySettings();
  const due = await db.execute({
    sql: `SELECT i.id,i.bundle_id,i.rider_id,i.order_id,o.customer_id,
      COUNT(DISTINCT r.order_id) AS returned,
      MAX(0,CAST((unixepoch(i.updated_at)-unixepoch(i.created_at))/60 AS INTEGER)) AS minutes
    FROM bundle_delivery_issues i JOIN orders o ON o.id=i.order_id
    LEFT JOIN bundle_custody_returns r ON r.issue_id=i.id AND r.status='received' AND r.rider_id=i.rider_id
    WHERE i.status='pending' AND i.no_response_action='return_store' AND o.environment=? AND o.rider_id=i.rider_id
      AND o.stage IN ('Shop','Approve','Substitute')
      AND NOT EXISTS(SELECT 1 FROM bundle_return_payments p WHERE p.issue_id=i.id)
      AND NOT EXISTS(SELECT 1 FROM bundle_pickup_confirmations p JOIN orders b ON b.id=p.order_id WHERE b.delivery_bundle_id=i.bundle_id)
    GROUP BY i.id ORDER BY returned DESC LIMIT 50`,
    args: [environment],
  });
  for (const row of due.rows) {
    const issue = String(row.id),
      bundle = String(row.bundle_id),
      rider = String(row.rider_id);
    const minutes = Math.min(settings.bundleResponseMinutes, Number(row.minutes));
    // A rider's own report alone is never proof of a paid collection.
    const amount =
      Number(row.returned) > 0 ? settings.bundleReturnFee * Number(row.returned) + minutes * settings.bundleWaitRate : 0;
    const balance = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
    const statements: DbStatement[] = [
      {
        sql: `INSERT INTO bundle_return_payments(issue_id,rider_id,amount,minutes)
       SELECT id,rider_id,?,? FROM bundle_delivery_issues WHERE id=? AND rider_id=? AND status='pending' AND no_response_action='return_store'
       AND NOT EXISTS(SELECT 1 FROM bundle_pickup_confirmations p JOIN orders b ON b.id=p.order_id WHERE b.delivery_bundle_id=?)
       AND NOT EXISTS(SELECT 1 FROM orders b WHERE b.delivery_bundle_id=? AND b.stage!='Cancelled' AND (b.rider_id IS NOT ? OR b.stage NOT IN ('Shop','Approve','Substitute')))
       AND (SELECT COUNT(DISTINCT order_id) FROM bundle_custody_returns WHERE issue_id=? AND status='received')=?`,
        args: [amount, minutes, issue, rider, bundle, bundle, rider, issue, row.returned],
      },
      requireChangedRow,
      {
        sql: `UPDATE orders SET rider_id=NULL,rider_lat=NULL,rider_lng=NULL,pin_code=NULL,updated_at=datetime('now')
        WHERE delivery_bundle_id=? AND environment=? AND rider_id=? AND stage IN ('Shop','Approve','Substitute')`,
        args: [bundle, environment, rider],
      },
      { sql: "SELECT CASE WHEN changes()>0 THEN 1 ELSE json_extract('{}','abort_release') END" },
      {
        sql: "DELETE FROM rider_order_locks WHERE rider_id=? AND order_id IN (SELECT id FROM orders WHERE delivery_bundle_id=?)",
        args: [rider, bundle],
      },
      {
        sql: "UPDATE chat_messages SET rider_id=NULL WHERE order_id IN (SELECT id FROM orders WHERE delivery_bundle_id=?)",
        args: [bundle],
      },
      {
        sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Shop',?,NULL)",
        args: [newId("evt"), bundle, `Pickup paused. Rider released after custody cleared. UGX ${amount} return compensation.`],
      },
    ];
    try {
      if (amount) {
        statements.push(
          { sql: `UPDATE riders SET ${balance}=${balance}+?,updated_at=datetime('now') WHERE user_id=?`, args: [amount, rider] },
          requireChangedRow,
        );
        const result = await postLedgerTransaction({
          kind: "bundle_return",
          idempotencyKey: "return:" + issue,
          environment,
          referenceType: "order",
          referenceId: bundle,
          postings: [
            { ownerType: "platform", ownerId: "peebee", purpose: "bundle_return_expense", environment, amount: -amount },
            { ownerType: "rider", ownerId: rider, purpose: "earnings_available", environment, amount },
          ],
          additionalStatements: statements,
        });
        if (result.duplicate) continue;
      } else await executeBatch(statements);
      await Promise.allSettled([
        notifyUser(rider, {
          title: "Pickup closed",
          body: amount
            ? `UGX ${amount} for collection, return and waiting was added to your wallet.`
            : "You can take another job.",
          url: "/jobs",
          tag: issue,
        }),
        notifyUser(String(row.customer_id), {
          title: "Pickup paused",
          body: "Choose how to resume your order. Your original delivery payment is protected.",
          url: "/orders/" + bundle,
          tag: issue,
        }),
      ]);
    } catch (error) {
      console.error("Return settlement pending retry", issue, error);
    }
  }
}

/** For a completed trip with a customer-confirmed delay, pay waiting time
 * once, separately from the fare. Ignore self-reports without completion. */
async function payCompletedWaits(environment: "live" | "sandbox", rate: number, limit: number) {
  if (!rate || !(await hasTable("bundle_wait_payments"))) return;
  const due = await db.execute({
    sql: `SELECT i.bundle_id,i.rider_id,
      CAST(SUM(MAX(0,unixepoch(i.updated_at)-unixepoch(i.created_at)))/60 AS INTEGER) minutes
    FROM bundle_delivery_issues i LEFT JOIN bundle_resolutions r ON r.issue_id=i.id
    JOIN orders o ON o.id=COALESCE(r.funded_order,i.bundle_id)
    JOIN bundle_pickup_confirmations p ON p.order_id=o.id AND p.rider_id=i.rider_id
    WHERE i.status='resolved' AND i.kind='delay' AND i.no_response_action IS NULL
      AND o.stage='Settle' AND o.environment=? AND o.payment_rail='escrow'
      AND NOT EXISTS (SELECT 1 FROM bundle_wait_payments w WHERE w.bundle_id=i.bundle_id AND w.rider_id=i.rider_id)
    GROUP BY i.bundle_id,i.rider_id HAVING minutes>0 LIMIT 50`,
    args: [environment],
  });
  for (const row of due.rows) {
    const id = String(row.bundle_id),
      rider = String(row.rider_id),
      minutes = Math.min(limit, Number(row.minutes));
    const amount = rate * minutes,
      balance = environment === "sandbox" ? "wallet_balance_sandbox" : "wallet_balance";
    try {
      const paid = await postLedgerTransaction({
        kind: "bundle_wait",
        idempotencyKey: "bundle-wait:" + id + ":" + rider,
        environment,
        referenceType: "order",
        referenceId: id,
        postings: [
          { ownerType: "platform", ownerId: "peebee", purpose: "bundle_wait_expense", environment, amount: -amount },
          { ownerType: "rider", ownerId: rider, purpose: "earnings_available", environment, amount },
        ],
        additionalStatements: [
          {
            sql: "INSERT INTO bundle_wait_payments(bundle_id,rider_id,minutes,amount) VALUES(?,?,?,?)",
            args: [id, rider, minutes, amount],
          },
          { sql: `UPDATE riders SET ${balance}=${balance}+?,updated_at=datetime('now') WHERE user_id=?`, args: [amount, rider] },
          requireChangedRow,
        ],
      });
      if (!paid.duplicate)
        await notifyUser(rider, {
          title: "Waiting time paid",
          body: `UGX ${amount} added to your wallet for ${minutes} minutes.`,
          url: "/jobs",
          tag: "wait-" + id,
        }).catch(() => {});
    } catch (error) {
      console.error("Waiting payment pending retry", id, error);
    }
  }
}
