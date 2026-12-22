"use client";

import { hasPermission } from "@peebee/shared";
import { useEffect, useState, type FormEvent } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../../components/SettingsPageShell";
import { CARD } from "../../../../components/channels/ui";
import { getStoredToken } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

type Config = { enabled: boolean; maxCashUgx: number; allowCorrections: boolean };
const DEFAULT: Config = { enabled: false, maxCashUgx: 1_000_000, allowCorrections: true };
async function request<T>(method = "GET", body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new Error("Sign in as an administrator.");
  const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"}/v1/admin/clarion/circle-cash/config`, {
    method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }), cache: "no-store",
  });
  if (!response.ok) throw new Error("Could not load or save Circle cash policy.");
  return response.json() as Promise<T>;
}
export default function CircleCashSettingsPage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [config, setConfig] = useState<Config>(DEFAULT);
  const [schemaReady, setSchemaReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void request<{ config: Config; schemaReady: boolean }>()
      .then(result => { if (active) { setConfig(result.config); setSchemaReady(result.schemaReady); } })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : "Could not load settings."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true); setSaved(false); setError(null);
    try {
      const result = await request<{ config: Config }>("PUT", config);
      setConfig(result.config); setSaved(true);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not save settings."); }
    finally { setSaving(false); }
  }
  return <SettingsPageShell title="Clarion · Circles Cash Records" description="A private cash record and independent review pilot. No wallet funds move here." loading={loading}>
    <form onSubmit={save} className="space-y-5">
      <section className={CARD}>
        <h2 className="text-lg font-bold">Rollout</h2>
        <p role="status">{schemaReady ? "Migration detected" : "Migration 0229 is not applied. Keep this feature off."}</p>
        <label className="mt-4 flex items-center gap-3"><input type="checkbox" checked={config.enabled} disabled={!canEdit || !schemaReady} onChange={e => setConfig(v => ({ ...v, enabled: e.target.checked }))} /> Enable cash records</label>
        <p className="text-sm">Only a Circle member can record their own cash. Another Circle administrator must review it. Confirmation is an attested record, not a wallet settlement.</p>
      </section>
      <section className={CARD}>
        <h2 className="text-lg font-bold">Record policy</h2>
        <label className="mt-4 block">Largest single cash record (UGX)<input className="mt-2 w-full" type="number" min="1" max="100000000" value={config.maxCashUgx} disabled={!canEdit} onChange={e => setConfig(v => ({ ...v, maxCashUgx: Number(e.target.value) }))} /></label>
        <label className="mt-4 flex items-center gap-3"><input type="checkbox" checked={config.allowCorrections} disabled={!canEdit} onChange={e => setConfig(v => ({ ...v, allowCorrections: e.target.checked }))} /> Allow append-only corrections</label>
      </section>
      {canEdit && <SettingsSaveBar busy={saving} error={error} saved={saved} />}
      {!canEdit && error && <p role="alert">{error}</p>}
    </form>
  </SettingsPageShell>;
}
