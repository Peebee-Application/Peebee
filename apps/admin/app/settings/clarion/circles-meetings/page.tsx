"use client";

import {
  DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG,
  clarionJaasIdentityIssue,
  hasPermission,
  sanitizeClarionCircleMeetingsConfig,
  type ClarionCircleMeetingsConfig,
  type CircleChannelConfig,
  type ClarionCircleMeetingsReadiness,
} from "@peebee/shared";
import { Bell, Radio, ShieldCheck, Users } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { CARD, Field, Pill, SectionHead, SwitchRow } from "../../../../components/channels/ui";
import { SettingsPageShell, SettingsSaveBar } from "../../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

type Stats = {
  circles: number;
  scheduledMeetings: number;
  activeMeetings: number;
  remindersDispatched: number;
  remindersFailed: number;
};

export default function AdminClarionCirclesMeetingsPage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.adminRole ?? null, "settings.manage");

  const [config, setConfig] = useState<ClarionCircleMeetingsConfig>(DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG);
  const [offsetsText, setOffsetsText] = useState<string>("15, 10, 5");
  const [readiness, setReadiness] = useState<ClarionCircleMeetingsReadiness | null>(null);
  const [schemaReady, setSchemaReady] = useState<boolean>(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [privateKeyDraft, setPrivateKeyDraft] = useState("");
  const [removePrivateKey, setRemovePrivateKey] = useState(false);
  const [readingPrivateKey, setReadingPrivateKey] = useState(false);
  const privateKeyRead = useRef(0);
  const privateKeyInput = useRef<HTMLInputElement>(null);
  const [finance,setFinance]=useState<{enabled:boolean;liveEnabled:boolean;invitesEnabled:boolean;environment:"sandbox"|"live";schemaReady:boolean;governanceSchemaReady:boolean;electionsEnabled:boolean;loanPolicyEnabled:boolean;installmentSchemaReady:boolean;installmentsEnabled:boolean;portfolioEnabled:boolean;fineSchemaReady:boolean;finesEnabled:boolean}|null>(null);
  const [financeError,setFinanceError]=useState("");
  const [financeBusy,setFinanceBusy]=useState(false);
  const [channels,setChannels]=useState<CircleChannelConfig|null>(null);
  const [channelTtl,setChannelTtl]=useState("180");
  useEffect(()=>{void api.adminCircleChannelConfig().then(r=>{setChannels(r);setChannelTtl(String(r.ttlSeconds));}).catch(()=>{});},[]);
  async function toggleChannel(feature:"short_menu"|"sms_preview",enabled:boolean){setFinanceBusy(true);setFinanceError("");try{const r=await api.adminCircleChannelToggle(feature,enabled,feature==="short_menu"?Number(channelTtl):undefined);setChannels(r);setChannelTtl(String(r.ttlSeconds));}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}

  useEffect(()=>{void api.adminCircleFinanceConfig().then(setFinance).catch(e=>setFinanceError(errorMessage(e)));},[]);
  async function toggleFinance(){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminSaveCircleFinanceConfig(!finance.enabled);setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleInvites(){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminCircleInvitesConfig(!finance.invitesEnabled);setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleGovernance(feature:"elections"|"loan_policy"|"installments"|"portfolio"|"fines"){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminCircleGovernanceConfig(feature,!({elections:finance.electionsEnabled,loan_policy:finance.loanPolicyEnabled,installments:finance.installmentsEnabled,portfolio:finance.portfolioEnabled,fines:finance.finesEnabled}[feature]));setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  const [privateKeyFilename, setPrivateKeyFilename] = useState("");

  useEffect(() => {
    let active = true;
    void api
      .adminClarionCircleMeetingsConfig()
      .then((res) => {
        if (!active) return;
        const clean = sanitizeClarionCircleMeetingsConfig(res.config);
        setConfig(clean);
        setOffsetsText(clean.reminderOffsetsMinutes.join(", "));
        setReadiness(res.readiness);
        setSchemaReady(res.schemaReady);
        setStats(res.stats);
      })
      .catch((e) => {
        if (active) setError(errorMessage(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      privateKeyRead.current++;
    };
  }, []);

  function parseOffsetsInput(raw: string): number[] {
    const nums = raw
      .split(/[,\s]+/)
      .map((s) => Math.round(Number(s.trim())))
      .filter((n) => Number.isFinite(n) && n >= 1 && n <= 1440);
    const unique = Array.from(new Set(nums)).sort((a, b) => b - a).slice(0, 6);
    return unique.length > 0 ? unique : [15, 10, 5];
  }

  function updateConfig(updater: (prev: ClarionCircleMeetingsConfig) => ClarionCircleMeetingsConfig) {
    setSaved(false);
    setConfig(updater);
  }

  async function readPrivateKeyFile(file: File) {
    const readId = ++privateKeyRead.current;
    setSaved(false);
    setError(null);
    // A rejected replacement must not leave an older, unsaved upload queued.
    setPrivateKeyDraft("");
    setPrivateKeyFilename("");
    setReadingPrivateKey(false);
    if (file.size > 16000) {
      setError("Private key files must be at most 16 KB.");
      return;
    }
    setReadingPrivateKey(true);
    try {
      const pem = (await file.text()).trim();
      if (privateKeyRead.current !== readId) return;
      if (!pem) {
        setError("The selected private key file is empty. Choose the .pk or PEM file again.");
        return;
      }
      setPrivateKeyDraft(pem);
      setPrivateKeyFilename(file.name);
      setRemovePrivateKey(false);
    } catch {
      if (privateKeyRead.current === readId) setError("Could not read the private key file. Choose it again or paste the PEM below.");
    } finally {
      if (privateKeyRead.current === readId) setReadingPrivateKey(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit || readingPrivateKey) return;
    if (!removePrivateKey && privateKeyDraft.trim()) {
      const issue = clarionJaasIdentityIssue(config);
      if (issue) {
        setError(issue.message);
        const inputId = { jitsiDomain: "jitsi-domain", jitsiAppId: "jitsi-app-id", jitsiKeyId: "jitsi-key-id" }[issue.field];
        document.getElementById(inputId)?.focus({ preventScroll: true });
        return;
      }
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const payload: ClarionCircleMeetingsConfig & { jitsiPrivateKey?: string | null } = {
        ...config,
        ...(removePrivateKey ? { jitsiPrivateKey: null } : privateKeyDraft.trim() ? { jitsiPrivateKey: privateKeyDraft.trim() } : {}),
        reminderOffsetsMinutes: parseOffsetsInput(offsetsText),
      };
      const res = await api.adminSaveClarionCircleMeetingsConfig(payload);
      const clean = sanitizeClarionCircleMeetingsConfig(res.config);
      setConfig(clean);
      setOffsetsText(clean.reminderOffsetsMinutes.join(", "));
      setReadiness(res.readiness);
      setPrivateKeyDraft("");
      setPrivateKeyFilename("");
      setRemovePrivateKey(false);
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsPageShell
      title="Clarion · Circles Meetings"
      description="Centralized reminder policy (15/10/5 min), live audio feature flag, and 8x8 JaaS readiness for private Clarion Circles."
      loading={loading}
    >
      <section className={CARD}>
        <SectionHead icon={<ShieldCheck className="h-5 w-5"/>} title="SACCO financial operations" hint="Independent sandbox gate for the persistent savings and loan lifecycle. Does not enable live funds or change meeting credentials."/>
        {finance?<><p className="text-sm">Environment: {finance.environment}. Finance migration 0232: {finance.schemaReady?"ready":"not applied"}. Sandbox finance: {finance.enabled?"enabled":"off"}. Live finance: {finance.liveEnabled?"enabled":"off"}.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.enabled&&(!finance.schemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleFinance()}>{finance.enabled?"Disable sandbox finance":"Enable controlled sandbox finance"}</button><p className="text-sm">Private account-code invitations: {finance.invitesEnabled?"enabled":"off"}. Invitations require recipient consent and do not authorize payments.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.invitesEnabled&&!finance.schemaReady)} onClick={()=>void toggleInvites()}>{finance.invitesEnabled?"Disable invitations":"Enable private invitations"}</button>
        <p className="text-sm">Optional governance migration 0267: {finance.governanceSchemaReady?"ready":"not applied"}. Election titles never grant wallet authority.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.electionsEnabled&&(!finance.governanceSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("elections")}>{finance.electionsEnabled?"Disable new officer elections":"Enable officer elections (sandbox)"}</button>
        <p className="text-sm">Disabling stops new elections. Already-open elections can conclude and the roster/history stays available.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.loanPolicyEnabled&&(!finance.governanceSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("loan_policy")}>{finance.loanPolicyEnabled?"Disable customized new-cycle loan approvals":"Enable custom loan approvals (sandbox)"}</button>
        <p className="text-sm">Disabling does not weaken previously accepted cycle rules. Independent approval, no self-approval and ledger verification always apply.</p><p className="text-sm">Installments and portfolio migration 0270: {finance.installmentSchemaReady?"ready":"not applied"}.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.installmentsEnabled&&(!finance.installmentSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("installments")}>{finance.installmentsEnabled?"Disable installments for new cycles":"Enable installments for new cycles (sandbox)"}</button><p className="text-sm">Existing agreed schedules stay intact. No automatic penalties or loan settlements.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.portfolioEnabled&&(!finance.installmentSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("portfolio")}>{finance.portfolioEnabled?"Disable optional portfolio view":"Enable loan portfolio and CSV (sandbox)"}</button><p className="text-sm">Only active finance officers can view portfolio totals. Required reconciliation reports remain available.</p><p className="text-sm">Optional fine migration 0271: {finance.fineSchemaReady?"ready":"not applied"}. Fixed, consented rules only; two independent approvals and member payment confirmation.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.finesEnabled&&(!finance.fineSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("fines")}>{finance.finesEnabled?"Disable new fine assessments and rules":"Enable agreed fines (sandbox)"}</button><p className="text-sm">Disabling stops new policies and assessments. Existing assessments keep dispute, waiver, approved payment/refund, history and reconciliation rights. No automatic debits or real funds.</p>{channels&&<div className="space-y-2"><h3 className="font-bold">Low-bandwidth channel previews</h3><p className="text-sm">Short-menu migration 0272: {channels.schemaReady?"ready":"not applied"}. Telecom operator gateway not connected: operator short code, authenticated callback and verified account binding are required before dial-in.</p><label className="block">New menu expiry (seconds, 60–600)<input type="number" min={60} max={600} value={channelTtl} disabled={!canEdit||financeBusy} onChange={e=>setChannelTtl(e.target.value)}/></label><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!channels.shortMenuEnabled&&(!channels.schemaReady||channels.environment!=="sandbox"))} onClick={()=>void toggleChannel("short_menu",!channels.shortMenuEnabled)}>{channels.shortMenuEnabled?"Disable new short-menu steps":"Enable authenticated short-menu preview"}</button>{channels.shortMenuEnabled&&<button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy} onClick={()=>void toggleChannel("short_menu",true)}>Save expiry for new sessions</button>}<p className="text-sm">Existing SMS provider: {channels.smsProvider}; credentials detected: {channels.smsCredentialsPresent?"yes":"no"}; delivery not verified. Preview never sends a message.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!channels.smsPreviewEnabled&&channels.environment!=="sandbox")} onClick={()=>void toggleChannel("sms_preview",!channels.smsPreviewEnabled)}>{channels.smsPreviewEnabled?"Disable private SMS template preview":"Enable private SMS template preview"}</button></div>}</>:<p className="text-sm">Finance readiness unavailable.</p>}
        {financeError&&<p role="alert">{financeError}</p>}
      </section>
      <form onSubmit={onSubmit} className="space-y-5">
        {/* Readiness & Stats */}
        <section className={CARD}>
          <SectionHead
            icon={<Radio className="h-5 w-5" aria-hidden />}
            title="Calling Provider & Rollout Readiness"
            hint="Circles uses dedicated credentials. Local validation checks RSA parsing and complete configuration; it does not verify the key registration or a real call at 8x8."
          />
          <div className="flex flex-wrap gap-2">
            <Pill tone={schemaReady ? "green" : "red"}>
              {schemaReady ? "Migration 0226 ready" : "Migration 0226 pending"}
            </Pill>
            <Pill tone={readiness?.audioReady ? "green" : "gold"}>
              {readiness?.credentialsConfigured ? `Local signing configured (${readiness.domain})` : "Circles credentials incomplete or invalid"}
            </Pill>
            <Pill tone={readiness?.pushReady ? "green" : "gold"}>
              {readiness?.pushReady ? "Web Push VAPID configured" : "Web Push VAPID missing"}
            </Pill>
            <Pill tone={config.enabled ? "green" : "grey"}>
              {config.enabled ? "Live meetings ON" : "Live meetings OFF (safe default)"}
            </Pill>
          </div>
          <p className="text-xs text-ink-500">Provider connectivity: unverified. A successful authorized test call is required before rollout.</p>

          {readiness && readiness.missing.length > 0 && (
            <div className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-xs text-ink">
              <p className="font-semibold">Required before enabling live audio in production:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-500">
                {readiness.missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="mt-2 text-ink-500">Upload the dedicated Circles key below. Learn classroom credentials are managed separately.</p>
            </div>
          )}

          {stats && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {[
                ["Active Circles", stats.circles],
                ["Scheduled", stats.scheduledMeetings],
                ["Live now", stats.activeMeetings],
                ["Reminders sent", stats.remindersDispatched],
                ["Reminder errors", stats.remindersFailed],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-xl bg-[rgb(var(--surface-muted))] p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">{label}</p>
                  <p className="mt-1 text-xl font-bold text-ink">{value}</p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Master Switch & Lifecycle */}
        <section className={CARD}>
          <SectionHead
            icon={<Users className="h-5 w-5" aria-hidden />}
            title="Live Meetings & Lifecycle Rules"
            hint="Practice mode stays isolated and simulated regardless of this setting."
          />
          <SwitchRow
            title="Enable live Clarion Circle meetings"
            hint="When off, no live room tokens are issued and scheduled reminders do not fire."
            on={config.enabled}
            disabled={!canEdit || saving}
            onChange={(v) => updateConfig((c) => ({ ...c, enabled: v }))}
          />
          <SwitchRow
            title="Allow automatic room start at scheduled time"
            hint="Circle admins can opt a scheduled meeting into auto-start. Auto-start opens the room only; it never auto-joins members or opens microphones."
            on={config.autoStartAllowed}
            disabled={!canEdit || saving}
            onChange={(v) => updateConfig((c) => ({ ...c, autoStartAllowed: v }))}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id="no-show-expiry"
              label="No-show expiry (minutes)"
              hint="Unstarted manual meetings conclude automatically after this window (5–240)."
            >
              <input
                id="no-show-expiry"
                type="number"
                min={5}
                max={240}
                disabled={!canEdit || saving}
                value={config.noShowExpiryMinutes}
                onChange={(e) => updateConfig((c) => ({ ...c, noShowExpiryMinutes: Number(e.target.value) }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field
              id="max-duration"
              label="Maximum meeting duration (minutes)"
              hint="Safety ceiling before an active meeting automatically concludes (15–480)."
            >
              <input
                id="max-duration"
                type="number"
                min={15}
                max={480}
                disabled={!canEdit || saving}
                value={config.maxDurationMinutes}
                onChange={(e) => updateConfig((c) => ({ ...c, maxDurationMinutes: Number(e.target.value) }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field
              id="token-ttl"
              label="Room credential TTL (minutes)"
              hint="Short-lived signed JWT lifetime before silent refresh and membership recheck (5–60)."
            >
              <input
                id="token-ttl"
                type="number"
                min={5}
                max={60}
                disabled={!canEdit || saving}
                value={config.tokenTtlMinutes}
                onChange={(e) => updateConfig((c) => ({ ...c, tokenTtlMinutes: Number(e.target.value) }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field
              id="presence-timeout"
              label="Presence timeout (seconds)"
              hint="Time without heartbeat before a member appears as reconnecting (15–300)."
            >
              <input
                id="presence-timeout"
                type="number"
                min={15}
                max={300}
                disabled={!canEdit || saving}
                value={config.presenceTimeoutSeconds}
                onChange={(e) => updateConfig((c) => ({ ...c, presenceTimeoutSeconds: Number(e.target.value) }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
          </div>
        </section>

        {/* Centralized System Reminder Policy */}
        <section className={CARD}>
          <SectionHead
            icon={<Bell className="h-5 w-5" aria-hidden />}
            title="System Reminder Policy"
            hint="Governed centrally by Peebee Admin. Circle members and Circle administrators cannot override reminder offsets."
          />
          <SwitchRow
            title="Enable automated pre-meeting reminders"
            hint="Dispatches distinct idempotent system notifications to active Circle members ahead of scheduled meetings."
            on={config.remindersEnabled}
            disabled={!canEdit || saving}
            onChange={(v) => updateConfig((c) => ({ ...c, remindersEnabled: v }))}
          />
          <Field
            id="reminder-offsets"
            label="Reminder offsets before start (minutes, comma-separated)"
            hint="Default: 15, 10, 5. Values between 1 and 1440 minutes (up to 6 offsets)."
          >
            <input
              id="reminder-offsets"
              type="text"
              disabled={!canEdit || saving}
              value={offsetsText}
              onChange={(e) => {
                const next = e.target.value;
                setOffsetsText(next);
                updateConfig((c) => ({ ...c, reminderOffsetsMinutes: parseOffsetsInput(next) }));
              }}
              className="w-full text-sm text-ink outline-none"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <SwitchRow
              title="Web Push notifications"
              hint="Minimal lock-screen copy with deep link to the private Circle room."
              on={config.reminderChannels.push}
              disabled={!canEdit || saving}
              onChange={(v) => updateConfig((c) => ({ ...c, reminderChannels: { ...c.reminderChannels, push: v } }))}
            />
            <SwitchRow
              title="In-app meeting reminders"
              hint="Shows active upcoming reminder banners inside Clarion Circles."
              on={config.reminderChannels.inApp}
              disabled={!canEdit || saving}
              onChange={(v) => updateConfig((c) => ({ ...c, reminderChannels: { ...c.reminderChannels, inApp: v } }))}
            />
          </div>
        </section>

        {/* Dedicated JaaS Provider Credentials */}
        <section className={CARD}>
          <SectionHead
            icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
            title="Circles 8x8 JaaS Credentials"
            hint="Enter the dedicated Circles domain, App ID, Key ID and private key together. Nothing is inherited from Learn. Changing the domain or IDs requires re-uploading the matching key."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="jitsi-domain" label="JaaS Domain" hint="Required: type 8x8.vc or your JaaS hostname here. The placeholder is not saved.">
              <input
                id="jitsi-domain"
                type="text"
                disabled={!canEdit || saving}
                placeholder="8x8.vc"
                value={config.jitsiDomain}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiDomain: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field id="jitsi-prefix" label="Room prefix" hint="Combined with unguessable server-generated meeting secret.">
              <input
                id="jitsi-prefix"
                type="text"
                disabled={!canEdit || saving}
                value={config.jitsiRoomPrefix}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiRoomPrefix: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field id="jitsi-app-id" label="JaaS App ID" hint="Dedicated Circles App ID from the 8x8 JaaS Console.">
              <input
                id="jitsi-app-id"
                type="text"
                disabled={!canEdit || saving}
                placeholder="vpaas-magic-cookie-…"
                value={config.jitsiAppId}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiAppId: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field id="jitsi-key-id" label="JaaS Key ID" hint="ID next to the Circles public key in 8x8. Must match the uploaded private key.">
              <input
                id="jitsi-key-id"
                type="text"
                disabled={!canEdit || saving}
                placeholder="vpaas-magic-cookie-…/key-id"
                value={config.jitsiKeyId}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiKeyId: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
          </div>
          <div className="space-y-3 rounded-2xl border border-[var(--border-faint)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label htmlFor="circles-private-key" className="block text-xs font-bold text-ink">JaaS Private Key (.pk / PEM)</label>
                <p className="text-xs text-ink-500">Stored AES-256-GCM encrypted at rest and never returned. Unencrypted RSA PEM, 2048–8192 bits; maximum 16 KB.</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {readiness?.hasPrivateKey && !removePrivateKey && <span className="text-xs text-ink-500">Key configured ({readiness.privateKeySource === "worker" ? "Worker secret" : "Admin upload"})</span>}
                <button type="button" disabled={!canEdit || saving || readingPrivateKey}
                  onClick={() => privateKeyInput.current?.click()}
                  className="rounded-full bg-gold px-3 py-1 text-xs font-bold text-ink-gold disabled:opacity-50">
                  {readiness?.hasPrivateKey ? "Choose replacement .pk file" : "Choose .pk file"}
                </button>
                {/* Keep the native control out of layout/focus. A clipped sr-only input can scroll
                    the desktop's fixed shell out of the viewport when its label opens the picker. */}
                <input ref={privateKeyInput} type="file" accept=".pk,.pem,.key,text/plain" disabled={!canEdit || saving || readingPrivateKey} hidden
                  onChange={(e) => {
                    const input = e.currentTarget;
                    const file = input.files?.[0];
                    input.value = "";
                    if (file) void readPrivateKeyFile(file);
                  }} />
                {(readiness?.hasPrivateKey || removePrivateKey) && <button type="button" disabled={!canEdit || saving}
                  onClick={() => { privateKeyRead.current++; setReadingPrivateKey(false); setRemovePrivateKey((v) => !v); setPrivateKeyDraft(""); setPrivateKeyFilename(""); setSaved(false); }}
                  className="rounded-full border border-[var(--border-faint)] px-3 py-1 text-xs font-semibold text-ink-500">
                  {removePrivateKey ? "Undo remove" : "Remove key"}
                </button>}
              </div>
            </div>
            <p className="text-xs text-ink-500">Choose your .pk or PEM file, select Open in the file picker, then Save settings. Selecting a file does not save it yet.</p>
            <Field id="circles-private-key" label="Paste PEM or upload a file" hint="Save settings to apply the upload, replacement or removal. Removal also disables Worker secret fallback.">
              <textarea id="circles-private-key" rows={3} maxLength={16000} autoComplete="off" spellCheck={false}
                disabled={!canEdit || saving || removePrivateKey} value={privateKeyDraft}
                onChange={(e) => { privateKeyRead.current++; setReadingPrivateKey(false); setPrivateKeyDraft(e.currentTarget.value); setPrivateKeyFilename(""); setSaved(false); }}
                placeholder={removePrivateKey ? "Private key will be removed when you save." : readiness?.hasPrivateKey ? "Key stored. Upload or paste the matching key to rotate it." : "-----BEGIN PRIVATE KEY-----"}
                className="w-full font-mono text-xs text-ink outline-none" />
            </Field>
            {readingPrivateKey && <p role="status" className="text-xs text-ink-500">Reading private key file…</p>}
            {privateKeyDraft && <p role="status" className="text-xs text-ink-500">{privateKeyFilename ? `Selected: ${privateKeyFilename}. ` : ""}New key pending. Complete the Circles domain, App ID and Key ID, then Save settings.</p>}
          </div>
        </section>

        {canEdit && <fieldset disabled={readingPrivateKey} className="contents"><SettingsSaveBar busy={saving} error={error} saved={saved} /></fieldset>}
      </form>
    </SettingsPageShell>
  );
}
