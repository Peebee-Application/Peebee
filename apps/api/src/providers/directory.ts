import type { ProviderAccount, ProviderDirectory, ProviderType } from "@peebee/shared/provider-workspaces";
import { db } from "../db/client.js";
import { tablesExist, hasColumn } from "../lib/schema.js";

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
  { type: "studio", tables: ["channels", "posts"], environment: true,
    sql: `SELECT id, display_name AS name, status, 'owner' AS membership FROM channels WHERE owner_id = ? AND environment = ?` },
  { type: "learn", tables: ["edu_schools"],
    sql: `SELECT id, name, status, 'owner' AS membership FROM edu_schools WHERE owner_id = ?` },
  { type: "pharmacy", tables: ["merchant_members", "merchants", "stores", "pharmacy_approvals"], environment: true,
    sql: `SELECT s.id, s.name,
      CASE WHEN pa.status = 'approved' AND (m.status <> 'active' OR s.status <> 'active')
        THEN 'pending_business_activation' ELSE pa.status END AS status,
      mm.role AS membership FROM merchant_members mm
      JOIN merchants m ON m.id = mm.merchant_id JOIN stores s ON s.merchant_id = m.id
      JOIN pharmacy_approvals pa ON pa.store_id = s.id
      WHERE mm.user_id = ? AND mm.status = 'active' AND mm.role IN ('owner', 'manager') AND m.environment = ?` },
  { type: "care", tables: ["care_facilities", "care_facility_staff", "care_practitioners"],
    sql: `SELECT f.id, f.name, f.verification_status AS status, f.facility_type AS membership
      FROM care_facilities f
      WHERE f.owner_user_id = ? OR EXISTS (
        SELECT 1 FROM care_facility_staff s WHERE s.facility_id = f.id AND s.user_id = ? AND s.status = 'active'
      )
      UNION ALL
      SELECT p.id, p.full_name AS name, p.verification_status AS status, p.practitioner_type AS membership
      FROM care_practitioners p WHERE p.user_id = ?` },
];

/** Read-only projection. Domain endpoints remain responsible for every permission and approval. */
export async function providerDirectory(userId: string, environment: "live" | "sandbox"): Promise<Omit<ProviderDirectory, "enabled" | "providerEnabled">> {
  const accounts: ProviderAccount[] = [];
  const discovery = { gas: "separate_login" } as ProviderDirectory["discovery"];
  for (const adapter of adapters) {
    if (!(await tablesExist(adapter.tables))) {
      discovery[adapter.type] = "upgrade_pending";
      continue;
    }
    const args = adapter.type === "work" ? [userId, environment, userId, userId]
      : adapter.type === "care" ? [userId, userId, userId]
      : adapter.type === "car" ? [userId, userId]
      : adapter.environment ? [userId, environment] : [userId];
    const result = await db.execute({ sql: adapter.sql, args });
    discovery[adapter.type] = "available";
    for (const row of result.rows) accounts.push({ type: adapter.type, id: String(row.id), name: String(row.name), status: String(row.status), membership: String(row.membership) });
  }
  if (await tablesExist(['fuel_station_managers','fuel_pump_attendants','fuel_station_outlets','fuel_stations'])
      && await hasColumn('fuel_station_managers','user_id') && await hasColumn('fuel_pump_attendants','user_id')) {
    discovery.gas='available';
    for (const [table,membership] of [['fuel_station_managers','manager'],['fuel_pump_attendants','attendant']] as const) {
      const rows=await db.execute({sql:`SELECT a.id,o.name,a.status FROM ${table} a JOIN fuel_station_outlets o ON o.id=a.outlet_id WHERE a.user_id=?`,args:[userId]});
      for(const row of rows.rows)accounts.push({type:'gas',id:String(row.id),name:String(row.name),status:String(row.status),membership});
    }
  }
  return { accounts, discovery };
}
