"use client";

import {
  CHANNELS_FIELDS,
  CLARION_PRACTICE_CATALOGUE,
  CLARION_PRACTICE_MODULE_LABELS,
  hasPermission,
  sanitizeChannelsConfig,
  type ChannelsConfig,
  type ChannelsField,
  type ClarionPracticeModule,
} from "@peebee/shared";
import { AlertCircle, CheckCircle2, ClipboardCheck, FlaskConical, Megaphone } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ProjectInstitutionReview } from "../../../components/channels/ProjectInstitutionReview";
import { ProjectRecoveryReview } from "../../../components/channels/ProjectRecoveryReview";
import { AttachmentRulesPanel } from "../../../components/channels/AttachmentRulesPanel";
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
            step={field.step ?? 1}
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

export default function ClarionSettingsPage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [config, setConfig] = useState<ChannelsConfig | null>(null);
  const [overview, setOverview] = useState<Awaited<ReturnType<typeof api.adminChannelsOverview>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [c, o] = await Promise.all([api.adminChannelsConfig(), api.adminChannelsOverview()]);
      setConfig(sanitizeChannelsConfig(c.config));
      setOverview(o);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !canManage) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await api.adminSaveChannelsConfig(config);
      setConfig(sanitizeChannelsConfig(res.config));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const stats = overview?.stats;
  const causeFields = CHANNELS_FIELDS.filter((f) => f.section === "causes");

  return (
    <SettingsPageShell
      title="Clarion"
      description="Calls, causes, fundraising verification, private Clarion circles, and attachment policies."
      loading={loading}
    >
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
                    ["Calls waiting", stats.causesWaiting, "/settings/channels/review?tab=causes"],
                    ["Live calls", stats.liveCauses, "/settings/channels/review?tab=causes"],
                    ["Verifications", stats.kycPending, "/settings/channels/review?tab=kyc"],
                    ["Open reports", stats.openReports, "/settings/channels/review?tab=reports"],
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
                <Link
                  href="/settings/channels/review?tab=causes"
                  className="inline-block text-sm font-bold text-gold hover:underline"
                >
                  Open Clarion review queue →
                </Link>
                <Link
                  href="/settings/clarion/petitions"
                  className="inline-block text-sm font-bold text-gold hover:underline"
                >
                  Clarion Petitions &amp; review queue →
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

          {hasPermission(user?.adminRole ?? null, "channels.kyc")&&<ProjectInstitutionReview/>}
          {hasPermission(user?.adminRole ?? null, "payments.manage")&&<ProjectRecoveryReview/>}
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

            <section className={CARD}>
              <SectionHead icon={<Megaphone className="h-5 w-5" />} title="Clarion website footer" hint="Set the official social profiles and store listings. Empty links keep the icons visible without opening a destination." />
              {CHANNELS_FIELDS.filter(f => f.section === "website").map(f => <FieldControl key={f.path} field={f} value={getAt(config, f.path)} disabled={!canManage || saving} onChange={v => setConfig(setAt(config, f.path, v))} />)}
            </section>

            <section className={CARD}>
              <SectionHead
                icon={<Megaphone className="h-5 w-5" />}
                title="Clarion calls & causes"
                hint="Control fundraising calls, verification, fees, and limits."
              />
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
              {causeFields.map((f) => (
                <FieldControl
                  key={f.path}
                  field={f}
                  value={getAt(config, f.path)}
                  disabled={!canManage}
                  onChange={(v) => setConfig((c) => (c ? setAt(c, f.path, v) : c))}
                />
              ))}
            </section>

            <AttachmentRulesPanel
              rules={config.attachments}
              disabled={!canManage}
              onChange={(attachments) => setConfig((c) => (c ? { ...c, attachments } : c))}
            />

            {canManage && <SettingsSaveBar busy={saving} error={null} saved={saved} />}
          </form>
        </>
      )}
    </SettingsPageShell>
  );
}
