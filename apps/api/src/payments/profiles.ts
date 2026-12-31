/**
 * Multi-profile payment aggregator credentials and scoped routing rules.
 *
 * Lets the SAME aggregator hold multiple independent API key sets (profiles)
 * and routes transactions dynamically with strict precedence:
 *   1. Unit override   (e.g., `eat.restaurants`, `ride.boda`)
 *   2. Module override (e.g., `eat`, `buy`, `ride`, `bills`)
 *   3. Global rule     (optional platform-wide rule)
 *   4. Legacy fallback (`settings.payments_active_providers` + `payment_credentials`)
 *
 * Migrations are applied manually to live D1, so every query degrades
 * gracefully when migration `0382_payment_profiles_and_routing.sql` has not
 * yet been applied.
 */
import {
  PAYMENT_MODULES,
  PAYMENT_UNITS,
  type PaymentProfileInfo,
  type PaymentProviderIdentity,
  type PaymentRoutingOverview,
  type PaymentRoutingResolution,
  type PaymentRoutingRule,
  type PaymentScopeType,
} from "@peebee/shared";
import { db } from "../db/client.js";
import { decryptSecret, encryptSecret } from "../lib/crypto.js";
import { newId } from "../lib/ids.js";
import { getActiveProviders } from "../lib/settings.js";
import {
  PROVIDER_CAPABILITIES,
  PROVIDER_CREDENTIAL_FIELDS,
  credentialLengthError,
  getCredential,
  isProviderConfigured,
  providerUsesTestCredentials,
} from "./credentials.js";
import { getPaymentAdapter } from "./service.js";

const PROVIDER_LABELS: Record<PaymentProviderIdentity, string> = {
  pesapal: "Pesapal",
  rukapay: "RukaPay",
  payway: "PayWay",
  interswitch: "Interswitch (Quickteller)",
  flutterwave: "Flutterwave",
  mtn: "MTN MoMo",
  airtel: "Airtel Money",
  yo: "Yo! Payments",
};

type ProfileRow = {
  id: string;
  provider: string;
  label: string;
  environment: string;
  is_default: number;
  enabled: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type RuleRow = {
  id: string;
  scope_type: string;
  scope_key: string;
  profile_id: string;
  priority: number;
  enabled: number;
  updated_at: string;
  profile_label: string;
  provider: string;
};

function isMissingTable(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /no such table|does not exist/i.test(msg);
}

async function readProfileSecret(profileId: string, field: string): Promise<string | undefined> {
  const res = await db.execute({
    sql: "SELECT value FROM payment_profile_credentials WHERE profile_id = ? AND field = ?",
    args: [profileId, field],
  });
  const row = res.rows[0] as unknown as { value: string } | undefined;
  if (!row) return undefined;
  try {
    return await decryptSecret(row.value);
  } catch {
    return undefined;
  }
}

export async function getProfileCredential(
  profileId: string,
  provider: PaymentProviderIdentity,
  field: string,
): Promise<string | undefined> {
  try {
    const stored = await readProfileSecret(profileId, field);
    if (stored) return stored;
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }
  return getCredential(provider, field);
}

async function hydrateProfile(row: ProfileRow): Promise<PaymentProfileInfo> {
  const provider = row.provider as PaymentProviderIdentity;
  const defs = PROVIDER_CREDENTIAL_FIELDS[provider] ?? [];
  const statuses = await Promise.all(
    defs.map(async (f) => {
      const value = await readProfileSecret(row.id, f.key).catch(() => undefined);
      return {
        key: f.key,
        label: f.label,
        secret: f.secret,
        required: f.required,
        placeholder: f.placeholder,
        helpText: f.helpText,
        set: !!value,
        raw: value,
      };
    }),
  );
  const configured = defs.filter((f) => f.required).every((req) => statuses.find((s) => s.key === req.key)?.set);
  let testMode = row.environment === "sandbox";
  if (!testMode && configured) {
    if (provider === "flutterwave") {
      const key = statuses.find((s) => s.key === "secretKey")?.raw ?? "";
      testMode = key.toUpperCase().startsWith("FLWSECK_TEST");
    } else {
      const env = (statuses.find((s) => s.key === "targetEnv")?.raw ?? "sandbox").trim().toLowerCase();
      testMode = env === "" || env === "sandbox";
    }
  }
  const caps = PROVIDER_CAPABILITIES[provider] ?? [];
  const adapter = getPaymentAdapter(provider);
  return {
    id: row.id,
    provider,
    providerDisplayName: adapter?.displayName ?? PROVIDER_LABELS[provider] ?? provider,
    label: row.label,
    environment: row.environment === "sandbox" ? "sandbox" : "live",
    isDefault: row.is_default === 1,
    enabled: row.enabled === 1,
    notes: row.notes,
    configured,
    testMode,
    supportsDisbursement: caps.includes("disbursement"),
    supportsBills: caps.includes("bills"),
    credentialFields: statuses.map(({ raw: _raw, ...rest }) => rest),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getPaymentRoutingOverview(): Promise<PaymentRoutingOverview> {
  try {
    const [profilesRes, rulesRes] = await Promise.all([
      db.execute({
        sql: "SELECT id, provider, label, environment, is_default, enabled, notes, created_at, updated_at FROM payment_profiles ORDER BY provider ASC, is_default DESC, label ASC",
        args: [],
      }),
      db.execute({
        sql: `SELECT r.id, r.scope_type, r.scope_key, r.profile_id, r.priority, r.enabled, r.updated_at,
                     p.label AS profile_label, p.provider AS provider
              FROM payment_routing_rules r
              INNER JOIN payment_profiles p ON p.id = r.profile_id
              ORDER BY CASE r.scope_type WHEN 'unit' THEN 1 WHEN 'module' THEN 2 ELSE 3 END,
                       r.scope_key ASC, r.priority ASC`,
        args: [],
      }),
    ]);
    const profiles = await Promise.all((profilesRes.rows as unknown as ProfileRow[]).map(hydrateProfile));
    const rules: PaymentRoutingRule[] = (rulesRes.rows as unknown as RuleRow[]).map((r) => ({
      id: r.id,
      scopeType: r.scope_type as PaymentScopeType,
      scopeKey: r.scope_key,
      profileId: r.profile_id,
      profileLabel: r.profile_label,
      provider: r.provider as PaymentProviderIdentity,
      priority: Number(r.priority),
      enabled: r.enabled === 1,
      updatedAt: r.updated_at,
    }));
    return {
      schemaReady: true,
      profiles,
      rules,
      modules: [...PAYMENT_MODULES],
      units: [...PAYMENT_UNITS],
    };
  } catch (err) {
    if (isMissingTable(err)) {
      return {
        schemaReady: false,
        profiles: [],
        rules: [],
        modules: [...PAYMENT_MODULES],
        units: [...PAYMENT_UNITS],
      };
    }
    throw err;
  }
}

export async function createPaymentProfile(input: {
  provider: PaymentProviderIdentity;
  label: string;
  environment?: "live" | "sandbox";
  isDefault?: boolean;
  enabled?: boolean;
  notes?: string;
}): Promise<PaymentProfileInfo> {
  const id = newId("pp");
  const env = input.environment === "sandbox" ? "sandbox" : "live";
  const isDefault = input.isDefault ? 1 : 0;
  const enabled = input.enabled === false ? 0 : 1;
  if (isDefault) {
    await db.execute({
      sql: "UPDATE payment_profiles SET is_default = 0 WHERE provider = ?",
      args: [input.provider],
    });
  }
  await db.execute({
    sql: `INSERT INTO payment_profiles (id, provider, label, environment, is_default, enabled, notes, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    args: [id, input.provider, input.label.trim(), env, isDefault, enabled, input.notes?.trim() || null],
  });
  const res = await db.execute({
    sql: "SELECT id, provider, label, environment, is_default, enabled, notes, created_at, updated_at FROM payment_profiles WHERE id = ?",
    args: [id],
  });
  return hydrateProfile(res.rows[0] as unknown as ProfileRow);
}

export async function updatePaymentProfile(
  id: string,
  input: { label?: string; environment?: "live" | "sandbox"; isDefault?: boolean; enabled?: boolean; notes?: string | null },
): Promise<PaymentProfileInfo | null> {
  const existingRes = await db.execute({
    sql: "SELECT id, provider, label, environment, is_default, enabled, notes, created_at, updated_at FROM payment_profiles WHERE id = ?",
    args: [id],
  });
  const existing = existingRes.rows[0] as unknown as ProfileRow | undefined;
  if (!existing) return null;

  if (input.isDefault === true) {
    await db.execute({
      sql: "UPDATE payment_profiles SET is_default = 0 WHERE provider = ? AND id != ?",
      args: [existing.provider, id],
    });
  }
  await db.execute({
    sql: `UPDATE payment_profiles
          SET label = ?, environment = ?, is_default = ?, enabled = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?`,
    args: [
      input.label !== undefined ? input.label.trim() : existing.label,
      input.environment ?? existing.environment,
      input.isDefault === undefined ? existing.is_default : input.isDefault ? 1 : 0,
      input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0,
      input.notes === undefined ? existing.notes : input.notes?.trim() || null,
      id,
    ],
  });
  const res = await db.execute({
    sql: "SELECT id, provider, label, environment, is_default, enabled, notes, created_at, updated_at FROM payment_profiles WHERE id = ?",
    args: [id],
  });
  return hydrateProfile(res.rows[0] as unknown as ProfileRow);
}

export async function deletePaymentProfile(id: string): Promise<boolean> {
  const existing = await db.execute({ sql: "SELECT id FROM payment_profiles WHERE id = ?", args: [id] });
  if (!existing.rows[0]) return false;
  await db.execute({ sql: "DELETE FROM payment_routing_rules WHERE profile_id = ?", args: [id] });
  await db.execute({ sql: "DELETE FROM payment_profile_credentials WHERE profile_id = ?", args: [id] });
  await db.execute({ sql: "DELETE FROM payment_profiles WHERE id = ?", args: [id] });
  return true;
}

export async function saveProfileCredentials(
  profileId: string,
  fields: Record<string, string>,
): Promise<{ changed: string[]; error?: string; notFound?: boolean }> {
  const res = await db.execute({
    sql: "SELECT provider FROM payment_profiles WHERE id = ?",
    args: [profileId],
  });
  const row = res.rows[0] as unknown as { provider: PaymentProviderIdentity } | undefined;
  if (!row) return { changed: [], notFound: true };

  const validKeys = new Set(PROVIDER_CREDENTIAL_FIELDS[row.provider].map((f) => f.key));
  const unknown = Object.keys(fields).filter((k) => !validKeys.has(k));
  if (unknown.length > 0) return { changed: [], error: `Unknown credential field(s): ${unknown.join(", ")}` };

  const lengthErr = credentialLengthError(row.provider, fields);
  if (lengthErr) return { changed: [], error: lengthErr };

  const changed: string[] = [];
  for (const [key, value] of Object.entries(fields)) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    const encrypted = await encryptSecret(trimmed);
    await db.execute({
      sql: `INSERT INTO payment_profile_credentials (profile_id, field, value, updated_at)
            VALUES (?, ?, ?, datetime('now'))
            ON CONFLICT(profile_id, field) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      args: [profileId, key, encrypted],
    });
    changed.push(key);
  }
  if (changed.length > 0) {
    await db.execute({ sql: "UPDATE payment_profiles SET updated_at = datetime('now') WHERE id = ?", args: [profileId] });
  }
  return { changed };
}

export async function clearProfileCredential(profileId: string, field: string): Promise<boolean> {
  const res = await db.execute({
    sql: "DELETE FROM payment_profile_credentials WHERE profile_id = ? AND field = ?",
    args: [profileId, field],
  });
  return (res.rowsAffected ?? 0) > 0;
}

export async function createPaymentRoutingRule(input: {
  scopeType: PaymentScopeType;
  scopeKey: string;
  profileId: string;
  priority?: number;
  enabled?: boolean;
}): Promise<PaymentRoutingRule | null> {
  const pRes = await db.execute({
    sql: "SELECT id, label, provider FROM payment_profiles WHERE id = ?",
    args: [input.profileId],
  });
  const profile = pRes.rows[0] as unknown as { id: string; label: string; provider: string } | undefined;
  if (!profile) return null;

  const id = newId("pr");
  const scopeKey = input.scopeType === "global" ? "*" : input.scopeKey.trim();
  const priority = Number.isFinite(input.priority) ? Math.max(1, Math.min(9999, Math.floor(input.priority!))) : 100;
  const enabled = input.enabled === false ? 0 : 1;

  await db.execute({
    sql: `INSERT INTO payment_routing_rules (id, scope_type, scope_key, profile_id, priority, enabled, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, datetime('now'))`,
    args: [id, input.scopeType, scopeKey, input.profileId, priority, enabled],
  });
  const rRes = await db.execute({
    sql: `SELECT r.id, r.scope_type, r.scope_key, r.profile_id, r.priority, r.enabled, r.updated_at,
                 p.label AS profile_label, p.provider AS provider
          FROM payment_routing_rules r
          INNER JOIN payment_profiles p ON p.id = r.profile_id
          WHERE r.id = ?`,
    args: [id],
  });
  const r = rRes.rows[0] as unknown as RuleRow;
  return {
    id: r.id,
    scopeType: r.scope_type as PaymentScopeType,
    scopeKey: r.scope_key,
    profileId: r.profile_id,
    profileLabel: r.profile_label,
    provider: r.provider as PaymentProviderIdentity,
    priority: Number(r.priority),
    enabled: r.enabled === 1,
    updatedAt: r.updated_at,
  };
}

export async function updatePaymentRoutingRule(
  id: string,
  input: { profileId?: string; priority?: number; enabled?: boolean },
): Promise<PaymentRoutingRule | null> {
  const existingRes = await db.execute({
    sql: "SELECT id, profile_id, priority, enabled FROM payment_routing_rules WHERE id = ?",
    args: [id],
  });
  const existing = existingRes.rows[0] as unknown as { id: string; profile_id: string; priority: number; enabled: number } | undefined;
  if (!existing) return null;

  await db.execute({
    sql: `UPDATE payment_routing_rules SET profile_id = ?, priority = ?, enabled = ?, updated_at = datetime('now') WHERE id = ?`,
    args: [
      input.profileId ?? existing.profile_id,
      input.priority !== undefined ? Math.max(1, Math.min(9999, Math.floor(input.priority))) : existing.priority,
      input.enabled === undefined ? existing.enabled : input.enabled ? 1 : 0,
      id,
    ],
  });
  const rRes = await db.execute({
    sql: `SELECT r.id, r.scope_type, r.scope_key, r.profile_id, r.priority, r.enabled, r.updated_at,
                 p.label AS profile_label, p.provider AS provider
          FROM payment_routing_rules r
          INNER JOIN payment_profiles p ON p.id = r.profile_id
          WHERE r.id = ?`,
    args: [id],
  });
  const r = rRes.rows[0] as unknown as RuleRow | undefined;
  if (!r) return null;
  return {
    id: r.id,
    scopeType: r.scope_type as PaymentScopeType,
    scopeKey: r.scope_key,
    profileId: r.profile_id,
    profileLabel: r.profile_label,
    provider: r.provider as PaymentProviderIdentity,
    priority: Number(r.priority),
    enabled: r.enabled === 1,
    updatedAt: r.updated_at,
  };
}

export async function deletePaymentRoutingRule(id: string): Promise<boolean> {
  const res = await db.execute({ sql: "DELETE FROM payment_routing_rules WHERE id = ?", args: [id] });
  return (res.rowsAffected ?? 0) > 0;
}

/**
 * Resolves which aggregator + key profile handles a given scope.
 * Precedence: unit override -> module override -> global rule -> legacy default.
 */
export async function resolvePaymentRouting(input: { module?: string; unit?: string }): Promise<PaymentRoutingResolution> {
  const unitKey = input.unit?.trim() || undefined;
  const inferredModule = unitKey ? PAYMENT_UNITS.find((u) => u.key === unitKey)?.module : undefined;
  const moduleKey = input.module?.trim() || inferredModule;

  try {
    const res = await db.execute({
      sql: `SELECT r.scope_type, r.scope_key, r.priority,
                   p.id, p.provider, p.label, p.environment, p.is_default, p.enabled, p.notes, p.created_at, p.updated_at
            FROM payment_routing_rules r
            INNER JOIN payment_profiles p ON p.id = r.profile_id
            WHERE r.enabled = 1 AND p.enabled = 1
              AND (
                (r.scope_type = 'unit' AND r.scope_key = ?)
                OR (r.scope_type = 'module' AND r.scope_key = ?)
                OR (r.scope_type = 'global')
              )
            ORDER BY CASE r.scope_type WHEN 'unit' THEN 1 WHEN 'module' THEN 2 ELSE 3 END,
                     r.priority ASC`,
      args: [unitKey ?? "", moduleKey ?? ""],
    });
    const candidates = res.rows as unknown as (ProfileRow & { scope_type: PaymentScopeType; scope_key: string })[];
    for (const candidate of candidates) {
      const profile = await hydrateProfile(candidate);
      if (!profile.configured) continue;
      return {
        matchedScopeType: candidate.scope_type,
        matchedScopeKey: candidate.scope_key,
        profileId: profile.id,
        profileLabel: profile.label,
        provider: profile.provider,
        configured: true,
        testMode: profile.testMode,
        reason:
          candidate.scope_type === "unit"
            ? `Matched unit override "${candidate.scope_key}" → ${profile.label} (${profile.providerDisplayName})`
            : candidate.scope_type === "module"
              ? `Matched module override "${candidate.scope_key}" → ${profile.label} (${profile.providerDisplayName})`
              : `Matched global routing rule → ${profile.label} (${profile.providerDisplayName})`,
      };
    }
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }

  // Fallback to legacy global active providers + payment_credentials table.
  const active = await getActiveProviders();
  for (const identity of active) {
    const configured = await isProviderConfigured(identity);
    if (!configured) continue;
    return {
      matchedScopeType: "legacy_default",
      matchedScopeKey: identity,
      profileId: null,
      profileLabel: `${PROVIDER_LABELS[identity] ?? identity} (Default keys)`,
      provider: identity,
      configured: true,
      testMode: await providerUsesTestCredentials(identity),
      reason: `No scoped override configured; fell back to default aggregator "${identity}".`,
    };
  }

  return {
    matchedScopeType: "none",
    matchedScopeKey: null,
    profileId: null,
    profileLabel: null,
    provider: null,
    configured: false,
    testMode: false,
    reason: "No configured key profile or default aggregator matched this scope.",
  };
}
