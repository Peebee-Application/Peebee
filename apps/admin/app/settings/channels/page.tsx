"use client";

import { Select } from "@peebee/shared/select";
import { CHANNELS_FIELDS, CHANNELS_SECTIONS, isClarionSection, hasPermission, channelsSettingsPatch, sanitizeChannelsConfig, type ChannelsConfig, type ChannelsField, type ChannelsSectionId } from "@peebee/shared";
import { AlertCircle, CheckCircle2, ClipboardCheck, Clapperboard } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AttachmentRulesPanel } from "../../../components/channels/AttachmentRulesPanel";
import { Field, Pill, SectionHead, SwitchRow, CARD } from "../../../components/channels/ui";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { KpiCard, ModuleTogglePill } from "../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

function getAt(obj: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined), obj);
}
function setAt(obj: ChannelsConfig, path: string, value: unknown): ChannelsConfig {
  const next = JSON.parse(JSON.stringify(obj)) as Record<string, unknown>;
  const keys = path.split(".");
  let o = next;
  for (const k of keys.slice(0, -1)) o = o[k] as Record<string, unknown>;
  o[keys[keys.length - 1]!] = value;
  return next as ChannelsConfig;
}

function FieldControl({ field, value, disabled, onChange }: { field: ChannelsField; value: unknown; disabled: boolean; onChange: (v: unknown) => void }) {
  const id = `f-${field.path}`;
  switch (field.kind) {
    case "bool":
      return <SwitchRow title={field.label} hint={field.hint} on={value === true} disabled={disabled} onChange={onChange} />;
    case "int":
      return (
        <Field id={id} label={`${field.label}${field.unit ? ` (${field.unit})` : ""}`} hint={field.hint}>
          <input id={id} type="number" inputMode="numeric" min={field.min} max={field.max} step={1} disabled={disabled} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} className="w-full text-sm text-ink outline-none" />
        </Field>
      );
    case "enum":
      return (
        <Field id={id} label={field.label} hint={field.hint}>
          <Select sizing="stretch" id={id} disabled={disabled} value={String(value)} onValueChange={(__val) => onChange(__val)} className="w-full text-sm text-ink outline-none">
            {field.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </Field>
      );
    case "text":
      return (
        <Field id={id} label={field.label} hint={field.hint}>
          <input id={id} type="text" disabled={disabled} maxLength={field.maxLength} value={String(value)} onChange={(e) => onChange(e.target.value)} className="w-full text-sm text-ink outline-none" />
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
                <button key={o.value} type="button" disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? list.filter((v) => v !== o.value) : [...list, o.value])}
                  className="select-card text-left">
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

export default function ChannelsSettingsPage() {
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
    void Promise.all([api.adminChannelsConfig(), api.adminChannelsOverview()])
      .then(([c, o]) => {
        if (!active) return;
        setConfig(sanitizeChannelsConfig(c.config));
        setOverview(o);
      })
      .catch((err) => { if (active) setError(errorMessage(err)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!config || !canManage) return;
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      const res = await api.adminSaveChannelsConfig(channelsSettingsPatch(config, "channels"));
      setConfig(sanitizeChannelsConfig(res.config));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const stats = overview?.stats;
  const masterOn = config?.enabled === true;

  return (
    <SettingsPageShell
      eyebrow="Channels & Media"
      title="Channels"
      loading={loading}
      actions={
        config ? (
          <ModuleTogglePill
            checked={masterOn}
            disabled={!canManage}
            onChange={(on) => setConfig((c) => (c ? setAt(c, "enabled", on) : c))}
          />
        ) : undefined
      }
    >
      {config && (
        <>
          {overview && !overview.migrationApplied && (
            <div className="flex items-center gap-3 rounded-2xl bg-amber-50 p-4 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertCircle className="h-5 w-5 shrink-0" />
              <p>The database update for Channels has not been applied yet (0136_channels.sql, after 0135_video_and_ads.sql). Settings can be saved, but nothing works until it is.</p>
            </div>
          )}
          {stats && (
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Link href="/settings/channels/review?tab=channels" className="block transition hover:opacity-95">
                <KpiCard icon={Clapperboard} label="Channels" value={stats.channels} />
              </Link>
              <Link href="/settings/channels/review?tab=posts" className="block transition hover:opacity-95">
                <KpiCard icon={ClipboardCheck} label="Posts to review" value={stats.postsInReview} />
              </Link>
              <Link href="/settings/channels/review?tab=kyc" className="block transition hover:opacity-95">
                <KpiCard icon={CheckCircle2} label="Verifications waiting" value={stats.kycPending} />
              </Link>
              <Link href="/settings/channels/review?tab=payouts" className="block transition hover:opacity-95">
                <KpiCard icon={AlertCircle} label="Creator payouts" value={`UGX ${stats.creatorBalancesUgx.toLocaleString()}`} />
              </Link>
            </div>
          )}

          <form onSubmit={save} className="space-y-6 pb-12">
            {error && <div className="flex items-center gap-3 rounded-2xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertCircle className="h-5 w-5 shrink-0" /><p>{error}</p></div>}
            {saved && <div className="flex items-center gap-3 rounded-2xl bg-green/10 p-4 text-sm font-semibold text-green"><CheckCircle2 className="h-5 w-5 shrink-0" /><p>Channels settings saved.</p></div>}

            <section className={CARD}>
              <SectionHead icon={<Clapperboard className="h-5 w-5" />} title="Channels" hint={masterOn ? "On" : "Off. Nothing below is visible to anyone until you turn this on."} />
              {CHANNELS_FIELDS.filter((f) => f.section === "master").map((f) => (
                <FieldControl key={f.path} field={f} value={getAt(config, f.path)} disabled={!canManage} onChange={(v) => setConfig((c) => (c ? setAt(c, f.path, v) : c))} />
              ))}
              <div className="flex flex-wrap gap-2 text-xs">
                <Pill tone={config.monetization.enabled ? "green" : "grey"}>Memberships &amp; tips {config.monetization.enabled ? "on" : "off"}</Pill>
                <Pill tone={config.kyc.withdrawalsEnabled ? "green" : "grey"}>Withdrawals {config.kyc.withdrawalsEnabled ? "on" : "off"}</Pill>
                <Pill tone={config.rewards.enabled ? "green" : "grey"}>Rewards {config.rewards.enabled ? "on" : "off"}</Pill>
              </div>
            </section>

            {CHANNELS_SECTIONS.filter(({ id }) => !isClarionSection(id)).map((section) => section.id === "attachments" ? (
              <AttachmentRulesPanel key={section.id} rules={config.attachments} disabled={!canManage} onChange={(attachments) => setConfig((c) => (c ? { ...c, attachments } : c))} />
            ) : (
              <section key={section.id} className={CARD}>
                <SectionHead icon={<Clapperboard className="h-5 w-5" />} title={section.label} hint={section.hint} />
                {CHANNELS_FIELDS.filter((f) => f.section === (section.id as ChannelsSectionId)).map((f) => (
                  <FieldControl key={f.path} field={f} value={getAt(config, f.path)} disabled={!canManage} onChange={(v) => setConfig((c) => (c ? setAt(c, f.path, v) : c))} />
                ))}
                {section.id === "rewards" && (
                  <Link href="/settings/channels/review?tab=rates" className="inline-block text-sm font-bold text-gold">Set the points exchange rate →</Link>
                )}
              </section>
            ))}

            {canManage && <SettingsSaveBar busy={saving} error={null} saved={saved} />}
          </form>
        </>
      )}
    </SettingsPageShell>
  );
}
