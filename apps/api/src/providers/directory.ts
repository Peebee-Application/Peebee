import type { ProviderAccount, ProviderDirectory, ProviderType } from "@peebee/shared/provider-workspaces";
import { db } from "../db/client.js";
import { tablesExist } from "../lib/schema.js";

const adapters: { type: ProviderType; tables: string[]; sql: string; environment?: boolean }[] = [
  { type: "merchant", tables: ["merchants", "merchant_members"], environment: true,
    sql: `SELECT m.id, m.display_name AS name, m.status, mm.role AS membership
      FROM merchants m JOIN merchant_members mm ON mm.merchant_id = m.id
      WHERE mm.user_id = ? AND mm.status = 'active' AND m.environment = ?` },
  { type: "food", tables: ["restaurants"], environment: true,
    sql: `SELECT id, name, status, 'owner' AS membership FROM restaurants WHERE owner_id = ? AND environment = ?` },
  { type: "rider", tables: ["riders"],
    sql: `SELECT user_id AS id, 'Rider account' AS name,
      CASE WHEN verified = 1 THEN 'verified' ELSE 'pending_verification' END AS status,
      'rider' AS membership FROM riders WHERE user_id = ?` },
  { type: "car", tables: ["car_partners"],
    sql: `SELECT user_id AS id, 'Car owner' AS name, owner_status AS status, 'owner' AS membership
      FROM car_partners WHERE user_id = ? AND owner_status <> 'none'
      UNION ALL SELECT user_id AS id, 'Car driver' AS name, driver_status AS status, 'driver' AS membership
      FROM car_partners WHERE user_id = ? AND driver_status <> 'none'` },
  { type: "work", tables: ["work_providers", "work_provider_members"], environment: true,
    sql: `SELECT p.id, p.display_name AS name, p.status,
      CASE WHEN p.user_id = ? THEN 'owner' ELSE 'staff' END AS membership
      FROM work_providers p WHERE p.environment = ? AND (p.user_id = ? OR EXISTS
      (SELECT 1 FROM work_provider_members pm WHERE pm.provider_id = p.id AND pm.user_id = ? AND pm.status = 'active'))` },
  { type: "learn", tables: ["edu_schools"],
    sql: `SELECT id, name, status, 'owner' AS membership FROM edu_schools WHERE owner_id = ?` },
  { type: "pharmacy", tables: ["merchant_members", "merchants", "stores", "pharmacy_approvals"], environment: true,
    sql: `SELECT s.id, s.name, pa.status, mm.role AS membership FROM merchant_members mm
      JOIN merchants m ON m.id = mm.merchant_id JOIN stores s ON s.merchant_id = m.id
      JOIN pharmacy_approvals pa ON pa.store_id = s.id
      WHERE mm.user_id = ? AND mm.status = 'active' AND mm.role IN ('owner', 'manager') AND m.environment = ?` },
];

/** Read-only projection. Domain endpoints remain responsible for every permission and approval. */
export async function providerDirectory(userId: string, environment: "live" | "sandbox"): Promise<Omit<ProviderDirectory, "enabled">> {
  const accounts: ProviderAccount[] = [];
  const discovery = { gas: "separate_login" } as ProviderDirectory["discovery"];
  for (const adapter of adapters) {
    if (!(await tablesExist(adapter.tables))) {
      discovery[adapter.type] = "upgrade_pending";
      continue;
    }
    const args = adapter.type === "work" ? [userId, environment, userId, userId]
      : adapter.type === "car" ? [userId, userId]
      : adapter.environment ? [userId, environment] : [userId];
    const result = await db.execute({ sql: adapter.sql, args });
    discovery[adapter.type] = "available";
    for (const row of result.rows) accounts.push({ type: adapter.type, id: String(row.id), name: String(row.name), status: String(row.status), membership: String(row.membership) });
  }
  return { accounts, discovery };
}
