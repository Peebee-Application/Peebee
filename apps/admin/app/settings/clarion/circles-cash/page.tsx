"use client";

import { hasPermission, type CircleCashConfig,type CircleOfflineFeature,type CircleOfflineFlags } from "@peebee/shared";
import { useEffect, useState, type FormEvent } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../../components/SettingsPageShell";
import { CARD } from "../../../../components/channels/ui";
import { api,errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

type Config=CircleCashConfig;
const DEFAULT:Config={enabled:false,maxCashUgx:1_000_000,allowCorrections:true};
export default function CircleCashSettingsPage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [config, setConfig] = useState<Config>(DEFAULT);
  const [schemaReady, setSchemaReady] = useState(false);
  const [environment,setEnvironment]=useState<"live"|"sandbox">("live");
  const [legacyCount,setLegacyCount]=useState(0);
  const [liveEnabled,setLiveEnabled]=useState(false);
  const [offline,setOffline]=useState<{schemaReady:boolean;environment:"sandbox"|"live";flags:CircleOfflineFlags}|null>(null);
  const [offlineBusy,setOfflineBusy]=useState(false);
  const labels:Record<CircleOfflineFeature,string>={cash_contribution:"Offline physical cash contributions",cash_repayment:"Offline physical cash repayment claims",enrollment:"Offline prospective enrollment"};
  async function toggleOffline(feature:CircleOfflineFeature){if(!offline)return;setOfflineBusy(true);setError(null);try{await api.adminCircleOfflineToggle(feature,!offline.flags[feature]);setOffline(await api.adminCircleOfflineConfig());}catch(e){setError(errorMessage(e));}finally{setOfflineBusy(false);}}
  useEffect(()=>{void api.adminCircleOfflineConfig().then(setOffline).catch(()=>{});},[]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void api.adminCircleCashConfig()
      .then(result => { if (active) { setConfig(result.config); setSchemaReady(result.schemaReady);setEnvironment(result.environment);setLegacyCount(result.legacyUnscopedCount);setLiveEnabled(result.liveEnabled); } })
      .catch(e => { if (active) setError(errorMessage(e)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function save(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true); setSaved(false); setError(null);
    try {
      const result = await api.adminSaveCircleCashConfig(config);
      setConfig(result.config); setSaved(true);
    } catch (e) { setError(errorMessage(e)); }
    finally { setSaving(false); }
  }
  return <SettingsPageShell title="Clarion · Circles Cash Records" description="Private physical-cash records, officer review and counted-cash reconciliation. No Peebee wallet movement." loading={loading}>
    <form onSubmit={save} className="space-y-5">
      <section className={CARD}>
        <h2 className="text-lg font-bold">Rollout</h2>
        <p role="status">{schemaReady ? "Migrations 0229, 0232 and 0254 detected" : "Required cash/environment and finance officer migrations are pending; keep off."}</p>
        <p className="text-sm">Platform environment: {environment}. Live cash flag: {liveEnabled?"on":"off"}. Quarantined legacy unscoped records: {legacyCount} (never counted in either environment).</p>
        <label className="mt-4 flex items-center gap-3"><input type="checkbox" checked={config.enabled} disabled={!canEdit || !schemaReady || (environment!=="sandbox"&&!config.enabled)} onChange={e => setConfig(v => ({ ...v, enabled: e.target.checked }))} /> Enable controlled Sandbox cash records</label>
        <button type="button" className="mt-3 rounded-lg border border-ink-200 px-3 py-2 text-sm" disabled={!canEdit || saving || (!liveEnabled && !schemaReady)} onClick={() => { setSaving(true); setError(null); void api.adminSaveCircleCashLiveConfig(!liveEnabled).then(r => setLiveEnabled(r.liveEnabled)).catch(e => setError(errorMessage(e))).finally(() => setSaving(false)); }}>{liveEnabled ? "Disable Live Circle cash records" : "Unlock Live Circle cash records (after acceptance)"}</button>
        <p className="text-sm">Only an active Circle member can record their own cash. Another independently mandated finance officer reviews the receipt and evidence note. Confirmation is an attested record, not wallet settlement or proof of custody. Former members retain their private statement. Live activation is not authorized by this sandbox switch.</p>
      </section>
      <section className={CARD}>
        <h2 className="text-lg font-bold">Record policy</h2>
        <label className="mt-4 block">Largest single cash record (UGX)<input className="mt-2 w-full" type="number" min="1" max="100000000" value={config.maxCashUgx} disabled={!canEdit} onChange={e => setConfig(v => ({ ...v, maxCashUgx: Number(e.target.value) }))} /></label>
        <label className="mt-4 flex items-center gap-3"><input type="checkbox" checked={config.allowCorrections} disabled={!canEdit} onChange={e => setConfig(v => ({ ...v, allowCorrections: e.target.checked }))} /> Allow append-only corrections</label>
      </section>
      <section className={CARD}><h2 className="text-lg font-bold">Optional offline requests</h2>
        <p className="text-sm">Migration 0268: {offline?.schemaReady?"ready":"not applied"}. Each control is independent and sandbox-only. Device drafts cannot confirm money, lend, approve a loan or enroll a new member while offline.</p>
        {offline&&(Object.keys(labels) as CircleOfflineFeature[]).map(k=><label key={k} className="mt-4 flex items-center gap-3"><input type="checkbox" checked={offline.flags[k]} disabled={!canEdit||offlineBusy||(!offline.flags[k]&&(!offline.schemaReady||offline.environment!=="sandbox"))} onChange={()=>void toggleOffline(k)}/>{labels[k]}</label>)}
        <p className="text-sm">Switching off prevents new uploads. Previously received cash records require independent review; prospective invitations require online identity review and recipient consent. Neither ever changes a digital loan or wallet balance.</p>
      </section>
      {canEdit && <SettingsSaveBar busy={saving} error={error} saved={saved} />}
      {!canEdit && error && <p role="alert">{error}</p>}
    </form>
  </SettingsPageShell>;
}
