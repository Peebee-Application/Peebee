"use client";

import { DateTimePicker } from "@peebee/shared/date-time-picker";
import { hasPermission } from "@peebee/shared";
import { useCallback, useEffect, useState } from "react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { Switch } from "../../../components/ui/Switch";
import { api, getStoredToken } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";

type Overview = {
  config: { enabled: boolean; message: string; eta: string | null; hasPreviewKey: boolean };
  ready: boolean;
  migration: string;
  emailReady: boolean;
  counts: { total: number; waiting: number; notified: number; failed: number };
  notifyPending: boolean;
  messageMax: number;
};

const fieldClass = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-[15px] outline-none focus:border-gold";

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${api.baseUrl}/v1/${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${getStoredToken() ?? ""}` },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { message?: string }).message || "Request failed");
  return body as T;
}

/** ISO → the value a datetime-local field shows, in Kampala time (UTC+3, no daylight saving). */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(Date.parse(iso) + 3 * 3600_000);
  return d.toISOString().slice(0, 16);
}
function fromLocalInput(value: string): string | null {
  return value ? `${value}:00+03:00` : null;
}

export default function WebsiteMaintenancePage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [data, setData] = useState<Overview | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [message, setMessage] = useState("");
  const [eta, setEta] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewLink, setPreviewLink] = useState<string | null>(null);

  const apply = useCallback((o: Overview) => {
    setData(o);
    setEnabled(o.config.enabled);
    setMessage(o.config.message);
    setEta(toLocalInput(o.config.eta));
  }, []);

  useEffect(() => {
    if (!canManage) return;
    call<Overview>("admin/website-maintenance").then(apply).catch((e) => setError((e as Error).message)).finally(() => setLoading(false));
  }, [canManage, apply]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null); setSaved(false);
    try {
      apply(await call<Overview>("admin/website-maintenance", { method: "PUT", body: JSON.stringify({ enabled, message, eta: fromLocalInput(eta) }) }));
      setSaved(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function newPreviewLink() {
    setError(null);
    try {
      const res = await call<{ key: string; link: string }>("admin/website-maintenance/preview-key", { method: "POST" });
      setPreviewLink(res.link);
      setData((cur) => (cur ? { ...cur, config: { ...cur.config, hasPreviewKey: true } } : cur));
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!canManage) {
    return (
      <SettingsPageShell title="Website maintenance" loading={false}>
        <p className="text-sm text-ink-500">You don&apos;t have permission to manage this.</p>
      </SettingsPageShell>
    );
  }

  const switchLocked = Boolean(data && !data.ready && !data.config.enabled);

  return (
    <SettingsPageShell
      title="Website maintenance"
      description="Show a maintenance page on peebee.online and www.peebee.online. The Peebee apps, the API, merchant stores and the stores.peebee.online sign-up site keep working."
      loading={loading}
    >
      {data && (
        <form onSubmit={onSubmit} className="space-y-5">
          {!data.ready && (
            <section className="home-card space-y-1">
              <p className="text-sm font-semibold text-ink">Waiting for the database update</p>
              <p className="text-xs text-ink-500">Apply migration {data.migration} with the &quot;Apply reviewed database migration&quot; workflow first. Until then the switch stays off and the website is unchanged.</p>
            </section>
          )}
          {!data.emailReady && (
            <section className="home-card space-y-1">
              <p className="text-sm font-semibold text-ink">No email provider set up</p>
              <p className="text-xs text-ink-500">Add a Resend key in Settings → Email API keys, or the &quot;We&apos;re back&quot; emails wait until one is saved.</p>
            </section>
          )}
          <section className="home-card space-y-3">
            <label className={`flex items-start justify-between gap-3 text-sm ${switchLocked ? "opacity-50" : ""}`}>
              <span>
                <span className="font-semibold">Website in maintenance</span><br />
                <span className="text-xs text-ink-500">Visitors get the Peebee maintenance page (HTTP 503, not indexed by search engines). Takes effect within about a minute. Turning it off emails everyone who asked to be notified, once.</span>
              </span>
              <Switch checked={enabled} disabled={switchLocked} onChange={(e) => setEnabled(e.target.checked)} aria-label="Website in maintenance" />
            </label>
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">What visitors see</h2>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-500" htmlFor="wm-message">Message (optional)</label>
              <textarea id="wm-message" rows={3} maxLength={data.messageMax} value={message} onChange={(e) => setMessage(e.target.value)} className={fieldClass}
                placeholder="We're making some improvements to the Peebee website. The Peebee app, deliveries and rides keep running as normal." />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-semibold text-ink-500" htmlFor="wm-eta">Expected back (Kampala time, optional)</label>
              <DateTimePicker id="wm-eta" value={eta} onValueChange={(__val) => setEta(__val)} className={fieldClass} />
              <p className="text-xs text-ink-500">Shown on the page and sent to search engines as Retry-After.</p>
            </div>
          </section>
          <section className="home-card space-y-3">
            <h2 className="text-sm font-bold text-ink">Owner preview</h2>
            <p className="text-xs text-ink-500">A private link that shows the real website on your browser for 12 hours while maintenance is on. Making a new link stops the old one working.</p>
            {previewLink ? (
              <div className="space-y-1">
                <input readOnly value={previewLink} onFocus={(e) => e.target.select()} className={fieldClass} aria-label="Preview link" />
                <p className="text-xs text-ink-500">Copy it now. It is shown only once.</p>
              </div>
            ) : (
              <p className="text-xs text-ink-500">{data.config.hasPreviewKey ? "A preview link exists." : "No preview link yet."}</p>
            )}
            <button type="button" onClick={() => void newPreviewLink()} className="rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold text-ink">
              {data.config.hasPreviewKey ? "Make a new preview link" : "Make a preview link"}
            </button>
          </section>
          <section className="home-card space-y-2">
            <h2 className="text-sm font-bold text-ink">&quot;Notify me when it&apos;s back&quot;</h2>
            <p className="text-sm text-ink">{data.counts.total} signed up · {data.counts.waiting} waiting · {data.counts.notified} emailed{data.counts.failed ? ` · ${data.counts.failed} could not be emailed` : ""}</p>
            {data.notifyPending && <p className="text-xs text-ink-500">Sending &quot;We&apos;re back&quot; emails in the background. Larger lists finish over the next few minutes.</p>}
          </section>
          <SettingsSaveBar busy={busy} error={error} saved={saved} />
        </form>
      )}
    </SettingsPageShell>
  );
}
