import { db, executeBatch, requireChangedRow } from "../db/client.js";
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
    const message = settings.bundleNoResponseAction === "return_store"
      ? "Arrange to return any collected items to their original stores. Keep custody until each store confirms receipt."
      : settings.bundleNoResponseAction === "approved_holding"
        ? "Contact support to arrange an approved holding location. Keep custody until receipt is confirmed."
        : "Contact support for help with this delivery. Keep custody of any collected items.";
    try {
      await executeBatch([
        { sql: "UPDATE bundle_delivery_issues SET no_response_action=?,updated_at=datetime('now') WHERE id=? AND status='pending' AND no_response_action IS NULL", args: [settings.bundleNoResponseAction, String(issue.id)] },
        requireChangedRow,
        { sql: "INSERT INTO order_events(id,order_id,stage,note,actor_id) VALUES(?,?,'Shop',?,NULL)", args: [newId("evt"), String(issue.order_id), `No customer response. ${message}`] },
      ]);
    } catch (error) {
      const current = (await db.execute({ sql: "SELECT status,no_response_action FROM bundle_delivery_issues WHERE id=?", args: [String(issue.id)] })).rows[0];
      if (!current || current.status !== "pending" || current.no_response_action) continue;
      throw error;
    }
    count++;
    await Promise.allSettled([
      notifyUser(String(issue.rider_id), { title: "Customer has not responded", body: message, url: `/jobs/${issue.order_id}`, tag: `bundle-timeout-${issue.id}` }),
      notifyUser(String(issue.customer_id), { title: "Your delivery needs attention", body: "The response window has ended. Contact support about your delivery.", url: `/orders/${issue.order_id}`, tag: `bundle-timeout-${issue.id}` }),
    ]);
  }
  return count;
}
