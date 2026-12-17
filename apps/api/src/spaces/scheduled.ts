import { db } from "../db/client.js";
import { hasTable } from "../lib/schema.js";
import { getSpacesConfig } from "./config.js";
import { addMonths, alertUser } from "./bookings.js";
import { getPlatformEnvironment } from "../lib/settings.js";
export async function sweepSpaces(now = Date.now()) {
  const settings = await getSpacesConfig();
  if (!settings.enabled || !(await hasTable("space_events"))) return;
  await db.execute({
    sql: "UPDATE spaces SET status='verification_in_progress',revision=revision+1,authorized_manager_id=NULL WHERE status='verified_active' AND expires<=unixepoch()",
    args: [],
  });
  const rows = (
    await db.execute({
      sql: "SELECT b.* FROM space_bookings b JOIN spaces s ON s.id=b.space_id WHERE b.status='confirmed' AND s.cluster='homes' AND s.environment=? AND b.starts<=? AND b.ends>? AND json_extract(detail,'$.kind')='booking'",
      args: [await getPlatformEnvironment(), now + settings.remindersDays * 86400000, now],
    })
  ).rows;
  for (const r of rows) {
    const d = JSON.parse(String(r.detail));
    for (let month = 1; month < +(d.initial_units ?? d.units); month++) {
      const due = addMonths(Number(r.starts), month);
      if (due > now + settings.remindersDays * 86400000) break;
      const result = await db.execute({
        sql: "INSERT OR IGNORE INTO space_events(id,booking,actor,kind,payload) VALUES(?,?,'Pbee','rent_invoice',?)",
        args: [
          r.id + "_" + month,
          r.id,
          JSON.stringify({
            month: String(month + 1),
            due: new Date(due).toISOString(),
            amount: d.base,
            currency: d.currency,
          }),
        ],
      });
      if (result.rowsAffected) await alertUser(String(r.customer), "homes", String(r.id));
    }
  }
}
