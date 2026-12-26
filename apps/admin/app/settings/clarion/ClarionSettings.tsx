"use client";

import {
  CHANNELS_FIELDS,
  CLARION_PRACTICE_CATALOGUE,
  CLARION_PRACTICE_MODULE_LABELS,
  type ClarionPracticeModule,
  hasPermission,
  channelsFieldArea,
  channelsSettingsPatch,
  sanitizeChannelsConfig,
  type ClarionArea,
  type ChannelsConfig,
  type ChannelsField,
} from "@peebee/shared";
import { AlertCircle, CheckCircle2, ClipboardCheck, FlaskConical, Megaphone } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { ProjectInstitutionReview } from "../../../components/channels/ProjectInstitutionReview";
import { ProjectRecoveryReview } from "../../../components/channels/ProjectRecoveryReview";
import { CARD, Field, Pill, SectionHead, SwitchRow } from "../../../components/channels/ui";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

function getAt(obj: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}

function setAt(obj: ChannelsConfig, path: string, value: unknown): ChannelsConfig {
  const next = JSON.parse(JSON.stringify(obj)) as Record<string, unknown>;
  const keys = path.split(".");
  let o = next;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]!] = value;
  return next as ChannelsConfig;
}

function ProjectPilotAccountPicker({value,disabled,onChange}:{value:string;disabled:boolean;onChange:(v:string)=>void}){
  const [query,setQuery]=useState(""),[account,setAccount]=useState<{id:string;name:string}|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState("");
  const accounts=value.split(",").map(v=>v.trim()).filter(Boolean);
  async function lookup(){if(!query.trim()||busy)return;setBusy(true);setError("");setAccount(null);try{const found=await api.adminResolveProjectPilotAccount(query.trim());setAccount(found.account);}catch{setError("No unique active real customer was found. Use their verified email or exact account ID.");}finally{setBusy(false);}}
  return <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
    <Field id="pilot-account-lookup" label="Resolve an approved pilot customer" hint="Exact verified email or account ID. This lookup does not contact them or enable live Projects."><input id="pilot-account-lookup" value={query} disabled={busy||disabled} onChange={e=>{setQuery(e.target.value);setAccount(null);setError("");}} placeholder="Verified email or account ID" className="w-full text-sm text-ink outline-none"/></Field>
    <button type="button" className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm font-semibold" disabled={busy||disabled||!query.trim()} onClick={()=>void lookup()}>{busy?"Checking…":"Find account"}</button>
    {error&&<p role="alert" className="text-sm text-ink">{error}</p>}
    {account&&<div className="space-y-1"><p className="text-sm font-semibold">{account.name}</p><p className="break-all text-xs text-ink-500">Account ID: {account.id}</p><button type="button" className="rounded-xl border border-[var(--border-faint)] px-3 py-2 text-sm font-semibold" disabled={disabled||accounts.includes(account.id)||accounts.length>=20} onClick={()=>{onChange([...accounts,account.id].join(","));setQuery("");setAccount(null);}}>Add to approved accounts (unsaved)</button></div>}
    <p className="text-xs text-ink-500">{accounts.length} selected. Review the saved approved IDs and save settings explicitly.</p>
  </div>;
}

function FieldControl({
  field,
  value,
  disabled,
  onChange,
}: {
  field: ChannelsField;
  value: unknown;
  disabled: boolean;
  onChange: (v: unknown) => void;
}) {
  const id = `f-${field.path}`;
  switch (field.kind) {
    case "bool":
      return <SwitchRow title={field.label} hint={field.hint} on={value === true} disabled={disabled} onChange={onChange} />;
    case "int":
      return (
        <Field id={id} label={`${field.label}${field.unit ? ` (${field.unit})` : ""}`} hint={field.hint}>
          <input
            id={id}
            type="number"
            inputMode="numeric"
            min={field.min}
            max={field.max}
            step={1}
            disabled={disabled}
            value={Number(value)}
            onChange={(e) => onChange(Number(e.target.value))}
            className="w-full text-sm text-ink outline-none"
          />
        </Field>
      );
    case "enum":
      return (
        <Field id={id} label={field.label} hint={field.hint}>
          <select
            id={id}
            disabled={disabled}
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-full text-sm text-ink outline-none"
          >
            {field.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </Field>
      );
    case "text":
      return (
        <Field id={id} label={field.label} hint={field.hint}>
          <input
            id={id}
            type={field.path.startsWith("website.") ? "url" : "text"}
            disabled={disabled}
            maxLength={field.maxLength}
            value={String(value)}
            onChange={(e) => onChange(e.target.value)}
            className="w-full text-sm text-ink outline-none"
          />
        </Field>
      );
    case "multi": {
      const list = Array.isArray(value) ? (value as string[]) : [];
      return (
        <div>
          <p className="mb-2 text-xs font-bold text-ink-500">{field.label}</p>
          {field.hint && <p className="mb-2 text-[10px] text-ink-500">{field.hint}</p>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {field.options.map((o) => {
              const on = list.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  disabled={disabled}
                  aria-pressed={on}
                  onClick={() => onChange(on ? list.filter((v) => v !== o.value) : [...list, o.value])}
                  className="select-card text-left"
                >
                  <span className="select-card__title text-sm text-ink">{o.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      );
    }
  }
}

const pages = {
  calls: { label: "Campaigns & calls", title: "Fundraising", hint: "Set approval rules, goals, payment methods, fees and releases." },
  celebrations: { label: "Celebrations", title: "Invitations and gifts", hint: "Manage RSVPs, guest passes, venue visibility, wallet gifts and birthday reminders." },
  projects: { label: "Projects", title: "Project settings", hint: "Configure the restricted private live pilot, broad nonfinancial planning, supplier confirmations and sandbox-only payment controls." },
  groups: { label: "Groups", title: "Group membership and activity", hint: "Manage free and paid tiers, admission, publishing, offers and moderation limits." },
  website: { label: "Website links", title: "Clarion website footer", hint: "Set official social profiles and app store links. Empty links leave the icons visible without a destination." },
} satisfies Record<ClarionArea, { label: string; title: string; hint: string }>;

export default function ClarionSettings({ area }: { area: ClarionArea }) {
  const page = pages[area];
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [config, setConfig] = useState<ChannelsConfig | null>(null);
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof api.adminChannelsOverview>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([api.adminChannelsConfig(), area === "calls" ? api.adminChannelsOverview() : null])
      .then(([c, o]) => {
        if (!active) return;
        setConfig(sanitizeChannelsConfig(c.config));
        setOverview(o);
      })
      .catch((err) => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [area]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !canManage) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await api.adminSaveChannelsConfig(channelsSettingsPatch(config, area));
      setConfig(sanitizeChannelsConfig(res.config));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const stats = overview?.stats;
  const fields = CHANNELS_FIELDS.filter((f) => channelsFieldArea(f) === area && f.section !== "attachments" && f.section !== "practiceDiscovery");

  return (
    <SettingsPageShell
      title={page.label}
      description={area === "calls" ? "Manage fundraising calls and private circle attachments." : "Clarion"}
      loading={loading}
    >
      {!config && error && <p role="alert">{error}</p>}
      {config && (
        <>
          {stats && (
            <section className={CARD}>
              <SectionHead
                icon={<ClipboardCheck className="h-5 w-5" />}
                title="Clarion at a glance"
                hint="Live fundraising calls and moderation queues"
              />
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {(
                  [
                    ["Calls waiting", stats.causesWaiting, "/settings/clarion/review"],
                    ["Live calls", stats.liveCauses, "/settings/clarion/review"],
                    ["Verifications", stats.kycPending, "/settings/channels/review?tab=kyc"],
                    ["Fundraiser reports", stats.openCauseReports ?? "View", "/settings/clarion/review?tab=reports"],
                  ] as const
                ).map(([label, value, href]) => (
                  <Link
                    key={label}
                    href={href}
                    className="rounded-2xl bg-[rgb(var(--surface-muted))] p-3 transition hover:ring-1 hover:ring-gold/50 active:opacity-70"
                  >
                    <p className="text-lg font-extrabold text-ink">{value}</p>
                    <p className="text-xs text-ink-500">{label}</p>
                  </Link>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-1">
                {canManage && <Link href="/settings/clarion/petitions" className="inline-block text-sm font-bold text-gold">Petitions &amp; review queue →</Link>}
                <Link
                  href="/settings/clarion/review"
                  className="inline-block text-sm font-bold text-gold hover:underline"
                >
                  Open Clarion review queue →
                </Link>
                <Link
                  href="/settings/channels"
                  className="inline-block text-xs font-semibold text-ink-500 hover:text-ink"
                >
                  All Channels &amp; Spotlight settings →
                </Link>
              </div>
            </section>
          )}

          {area === "projects" && hasPermission(user?.adminRole ?? null,"channels.kyc") && <ProjectInstitutionReview/>}
          {area === "projects" && hasPermission(user?.adminRole ?? null,"payments.manage") && <ProjectRecoveryReview/>}
          <form onSubmit={save} className="space-y-6 pb-12">
            {error && (
              <div className="flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <p>{error}</p>
              </div>
            )}
            {saved && (
              <div className="flex items-center gap-3 rounded-2xl bg-green/10 p-4 text-sm font-semibold text-green">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <p>Clarion settings saved.</p>
              </div>
            )}

            <section className={CARD}>
              <SectionHead icon={<Megaphone className="h-5 w-5" />} title={page.title} hint={page.hint} />
              {area === "calls" && (
              <div className="flex flex-wrap gap-2 text-xs">
                <Pill tone={config.enabled ? "green" : "grey"}>
                  Channels master {config.enabled ? "on" : "off"}
                </Pill>
                <Pill tone={config.causes.enabled ? "green" : "grey"}>
                  Clarion causes {config.causes.enabled ? "on" : "off"}
                </Pill>
                <Pill tone={config.attachments.allowPrivateCircles ? "green" : "grey"}>
                  Private circles {config.attachments.allowPrivateCircles ? "on" : "off"}
                </Pill>
              </div>
              )}
              {area==="projects"&&hasPermission(user?.adminRole??null,"customers.view")&&<ProjectPilotAccountPicker value={config.projects.livePilotAccountIds} disabled={!canManage||saving} onChange={v=>setConfig(c=>c?setAt(c,"projects.livePilotAccountIds",v):c)}/>}
              {fields.map((f) => (
                <FieldControl
                  key={f.path}
                  field={f}
                  value={getAt(config, f.path)}
                  disabled={!canManage || saving}
                  onChange={(v) => setConfig((c) => (c ? setAt(c, f.path, v) : c))}
                />
              ))}
            </section>

            {area === "calls" && (
            <section id="practice-discovery" className={CARD}>
              <SectionHead
                icon={<FlaskConical className="h-5 w-5" />}
                title="Live Practice discovery"
                hint="Control the Explore Clarion in Practice collection and individual examples on live discovery. Turning examples on or off never alters live modules or live records."
              />
              <SwitchRow
                title="Show Practice examples on live Clarion"
                hint="Displays clearly labelled Practice Example cards on live Clarion Home and module discovery pages."
                on={config.practiceDiscovery.enabled}
                disabled={!canManage || saving}
                onChange={(enabled) =>
                  setConfig((c) => (c ? { ...c, practiceDiscovery: { ...c.practiceDiscovery, enabled } } : c))
                }
              />
              {(["celebrations", "campaigns", "projects", "petitions", "groups", "circles"] as ClarionPracticeModule[]).map((mod) => {
                const items = CLARION_PRACTICE_CATALOGUE.filter((item) => item.module === mod);
                const disabledSet = new Set(config.practiceDiscovery.disabledExamples);
                return (
                  <div key={mod} className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold uppercase tracking-wider text-ink-500">
                        {CLARION_PRACTICE_MODULE_LABELS[mod]} ({items.filter((i) => !disabledSet.has(i.id)).length}/{items.length} shown)
                      </h3>
                    </div>
                    <div className="space-y-2">
                      {items.map((item) => {
                        const isShown = !disabledSet.has(item.id);
                        return (
                          <SwitchRow
                            key={item.id}
                            title={`${item.liveTitle} · ${item.subtypeLabel}`}
                            hint={`${item.visibilityBadge} · ${item.metricLabel}`}
                            on={isShown}
                            disabled={!canManage || saving || !config.practiceDiscovery.enabled}
                            onChange={(checked) =>
                              setConfig((c) => {
                                if (!c) return c;
                                const next = new Set(c.practiceDiscovery.disabledExamples);
                                if (checked) next.delete(item.id);
                                else next.add(item.id);
                                return {
                                  ...c,
                                  practiceDiscovery: { ...c.practiceDiscovery, disabledExamples: [...next] },
                                };
                              })
                            }
                          />
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </section>
            )}

            {area === "calls" && <section className={CARD}>
              <SectionHead icon={<Megaphone className="h-5 w-5" />} title="Stream attachments" hint="Choose which Clarion items creators can attach to streams and videos." />
              <SwitchRow title="Private Clarion circles" hint="Off keeps attachments to public Clarion items"
                on={config.attachments.allowPrivateCircles} disabled={!canManage || saving}
                onChange={(v) => setConfig((c) => c && setAt(c, "attachments.allowPrivateCircles", v))} />
            </section>}
            {canManage && <SettingsSaveBar busy={saving} error={null} saved={saved} />}
          </form>
        </>
      )}
    </SettingsPageShell>
  );
}
