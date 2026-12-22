"use client";

import {
  DEFAULT_CLARION_CIRCLE_MEETINGS_CONFIG,
  hasPermission,
  sanitizeClarionCircleMeetingsConfig,
  type ClarionCircleMeetingsConfig,
  type ClarionCircleMeetingsReadiness,
} from "@peebee/shared";
import { Bell, Radio, ShieldCheck, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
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

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const payload: ClarionCircleMeetingsConfig = {
        ...config,
        reminderOffsetsMinutes: parseOffsetsInput(offsetsText),
      };
      const res = await api.adminSaveClarionCircleMeetingsConfig(payload);
      const clean = sanitizeClarionCircleMeetingsConfig(res.config);
      setConfig(clean);
      setOffsetsText(clean.reminderOffsetsMinutes.join(", "));
      setReadiness(res.readiness);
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
      <form onSubmit={onSubmit} className="space-y-5">
        {/* Readiness & Stats */}
        <section className={CARD}>
          <SectionHead
            icon={<Radio className="h-5 w-5" aria-hidden />}
            title="Calling Provider & Rollout Readiness"
            hint="Reuses Peebee's existing 8x8 JaaS RS256 signing integration and Web Push (VAPID) infrastructure. Fails closed if signing credentials are absent."
          />
          <div className="flex flex-wrap gap-2">
            <Pill tone={schemaReady ? "green" : "red"}>
              {schemaReady ? "Migration 0226 ready" : "Migration 0226 pending"}
            </Pill>
            <Pill tone={readiness?.audioReady ? "green" : "gold"}>
              {readiness?.audioReady ? `8x8 JaaS ready (${readiness.domain})` : "8x8 JaaS credentials incomplete"}
            </Pill>
            <Pill tone={readiness?.pushReady ? "green" : "gold"}>
              {readiness?.pushReady ? "Web Push VAPID ready" : "Web Push VAPID missing"}
            </Pill>
            <Pill tone={config.enabled ? "green" : "grey"}>
              {config.enabled ? "Live meetings ON" : "Live meetings OFF (safe default)"}
            </Pill>
          </div>

          {readiness && readiness.missing.length > 0 && (
            <div className="rounded-xl border border-gold/30 bg-gold/10 p-3 text-xs text-ink">
              <p className="font-semibold">Required before enabling live audio in production:</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-ink-500">
                {readiness.missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
              <p className="mt-2 text-ink-500">
                Manage the encrypted 8x8 JaaS private key in{" "}
                <Link href="/settings/learn" className="font-semibold text-ink underline">
                  Settings → Peebee Learn
                </Link>{" "}
                or set Worker secret <code>JITSI_JAAS_PRIVATE_KEY</code>.
              </p>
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
            disabled={!canEdit}
            onChange={(v) => updateConfig((c) => ({ ...c, enabled: v }))}
          />
          <SwitchRow
            title="Allow automatic room start at scheduled time"
            hint="Circle admins can opt a scheduled meeting into auto-start. Auto-start opens the room only; it never auto-joins members or opens microphones."
            on={config.autoStartAllowed}
            disabled={!canEdit}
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
                disabled={!canEdit}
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
                disabled={!canEdit}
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
                disabled={!canEdit}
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
                disabled={!canEdit}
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
            disabled={!canEdit}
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
              disabled={!canEdit}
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
              disabled={!canEdit}
              onChange={(v) => updateConfig((c) => ({ ...c, reminderChannels: { ...c.reminderChannels, push: v } }))}
            />
            <SwitchRow
              title="In-app meeting reminders"
              hint="Shows active upcoming reminder banners inside Clarion Circles."
              on={config.reminderChannels.inApp}
              disabled={!canEdit}
              onChange={(v) => updateConfig((c) => ({ ...c, reminderChannels: { ...c.reminderChannels, inApp: v } }))}
            />
          </div>
        </section>

        {/* Optional JaaS Provider Overrides */}
        <section className={CARD}>
          <SectionHead
            icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
            title="8x8 JaaS Provider Overrides (Optional)"
            hint="Leave Domain, App ID, and Key ID blank to reuse Peebee Learn's configured 8x8 JaaS tenant and private key."
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="jitsi-domain" label="JaaS Domain override" hint="Blank inherits learn_jitsi_domain (default 8x8.vc).">
              <input
                id="jitsi-domain"
                type="text"
                disabled={!canEdit}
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
                disabled={!canEdit}
                value={config.jitsiRoomPrefix}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiRoomPrefix: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field id="jitsi-app-id" label="JaaS App ID override" hint="Blank inherits learn_jitsi_app_id.">
              <input
                id="jitsi-app-id"
                type="text"
                disabled={!canEdit}
                placeholder="vpaas-magic-cookie-…"
                value={config.jitsiAppId}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiAppId: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
            <Field id="jitsi-key-id" label="JaaS Key ID override" hint="Blank inherits learn_jitsi_key_id.">
              <input
                id="jitsi-key-id"
                type="text"
                disabled={!canEdit}
                placeholder="vpaas-magic-cookie-…/key-id"
                value={config.jitsiKeyId}
                onChange={(e) => updateConfig((c) => ({ ...c, jitsiKeyId: e.target.value }))}
                className="w-full text-sm text-ink outline-none"
              />
            </Field>
          </div>
        </section>

        {canEdit && <SettingsSaveBar busy={saving} error={error} saved={saved} />}
      </form>
    </SettingsPageShell>
  );
}
