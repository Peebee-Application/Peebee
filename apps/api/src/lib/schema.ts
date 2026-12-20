import { db } from "../db/client.js";

/**
 * Whether a column exists in the live database. Migrations here are applied by
 * hand, not by the deploy, so new code can reach production before the
 * migration it depends on. Features that add a column use this to fall back to
 * their previous behaviour until it lands, instead of failing every request
 * that touches the table.
 *
 * A "yes" is remembered for the life of the isolate, so a hot path pays for
 * the pragma once. A "no" is re-checked after a short while so the feature
 * switches on soon after the migration is applied. Remembering "no" for the
 * whole isolate would hide a migration applied by hand until that isolate died.
 */
const answers = new Map<string, { exists: boolean; at: number }>();
const NO_TTL_MS = 30_000;

function remembered(key: string): boolean | undefined {
  const known = answers.get(key);
  if (!known) return undefined;
  if (known.exists || Date.now() - known.at < NO_TTL_MS) return known.exists;
  return undefined;
}

export async function hasColumn(table: string, column: string): Promise<boolean> {
  if (!/^[a-z0-9_]+$/i.test(table)) return false;
  const key = `${table}.${column}`;
  const known = remembered(key);
  if (known !== undefined) return known;
  let exists = false;
  try {
    const res = await db.execute({ sql: `SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`, args: [column] });
    exists = res.rows.length > 0;
  } catch {
    exists = false;
  }
  answers.set(key, { exists, at: Date.now() });
  return exists;
}

/** Check all columns a feature writes, with one schema query per table on a cold cache. */
export async function hasColumns(table: string, columns: readonly string[]): Promise<boolean> {
  if (!/^[a-z0-9_]+$/i.test(table)) return false;
  const unknown = columns.filter((column) => remembered(`${table}.${column}`) === undefined);
  if (unknown.length) {
    try {
      const res = await db.execute({
        sql: `SELECT name FROM pragma_table_info('${table}') WHERE name IN (${unknown.map(() => "?").join(", ")})`,
        args: [...unknown],
      });
      const found = new Set(res.rows.map((row) => String(row.name)));
      for (const column of unknown) answers.set(`${table}.${column}`, { exists: found.has(column), at: Date.now() });
    } catch {
      for (const column of unknown) answers.set(`${table}.${column}`, { exists: false, at: Date.now() });
    }
  }
  return columns.every((column) => remembered(`${table}.${column}`) === true);
}

/** Same idea for a whole table: code that reads a table added by a hand-applied migration. */
export async function hasTable(table: string): Promise<boolean> {
  return tableExistsCheap(table);
}

/**
 * Does a table exist? Reads only that table's column list (about a dozen rows) through pragma_table_info.
 * Looking the name up in sqlite_master has no index and reads every row of the schema (500+ here), and D1 bills
 * every row read. Present tables are remembered for the life of the isolate; a missing table is checked again
 * after a short wait so a hand-applied migration shows up without a new isolate.
 */
export async function tableExistsCheap(name: string): Promise<boolean> {
  if (!/^[a-z0-9_]+$/i.test(name)) return false;
  const key = `table.${name}`;
  const known = remembered(key);
  if (known !== undefined) return known;
  let exists = false;
  try {
    const res = await db.execute({ sql: `SELECT 1 FROM pragma_table_info('${name}') LIMIT 1`, args: [] });
    exists = res.rows.length > 0;
  } catch {
    exists = false;
  }
  answers.set(key, { exists, at: Date.now() });
  return exists;
}

/** True when every named table exists. For the "is this hand-applied migration in yet" readiness checks. */
export async function tablesExist(names: readonly string[]): Promise<boolean> {
  return (await Promise.all(names.map((name) => tableExistsCheap(name)))).every(Boolean);
}

/** For tests that swap databases. */
export function resetSchemaCache(): void {
  answers.clear();
}
