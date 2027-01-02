"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, HardDrive, RefreshCw, Video } from "lucide-react";
import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { adminRequest, requestErrorMessage } from "../../../lib/admin-request";

type MediaSettings = {
  activeMediaProvider: "cloudinary" | "cloudflare_stream";
  paidCourseProviderOverride: "use_active" | "cloudflare_stream" | "cloudinary_authenticated";
  fallbackProvider: "none" | "cloudinary" | "cloudflare_stream";
  allowYoutubeCuration: boolean;
  maxVideoMinutesPerJob: number;
};

type ProviderHealth = {
  provider: "cloudinary" | "cloudflare_stream";
  ok: boolean;
  configured: boolean;
  supportsSignedPlayback: boolean;
  message?: string;
};

type StorageStats = {
  migrationApplied: boolean;
  byProvider: Array<{
    provider: string;
    assetCount: number;
    readyCount: number;
    totalBytes: number;
    totalDurationSeconds: number;
  }>;
};

export default function LearnMediaSettingsPage() {
  const [settings, setSettings] = useState<MediaSettings | null>(null);
  const [providers, setProviders] = useState<ProviderHealth[]>([]);
  const [storage, setStorage] = useState<StorageStats | null>(null);
  const [migrationReady, setMigrationReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await adminRequest<{
        settings: MediaSettings;
        migrationReady: boolean;
        storage: StorageStats;
        providers: ProviderHealth[];
      }>("/v1/admin/learn-studio/media");
      setSettings(data.settings);
      setMigrationReady(data.migrationReady);
      setStorage(data.storage);
      setProviders(data.providers);
      setError(null);
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function testProvider(provider: "cloudinary" | "cloudflare_stream") {
    setNotice(null);
    setError(null);
    try {
      const res = await adminRequest<ProviderHealth>(`/v1/admin/learn-studio/media/health-check/${provider}`, {
        method: "POST",
      });
      setProviders((prev) => prev.map((p) => (p.provider === provider ? res : p)));
      setNotice(res.ok ? `${provider} credentials verified.` : res.message ?? `${provider} check failed.`);
    } catch (err) {
      setError(requestErrorMessage(err));
    }
  }

  async function save() {
    if (!settings) return;
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const res = await adminRequest<{ settings: MediaSettings }>("/v1/admin/learn-studio/media/settings", {
        method: "PUT",
        body: JSON.stringify(settings),
      });
      setSettings(res.settings);
      setNotice("Peebee Learn media settings saved.");
    } catch (err) {
      setError(requestErrorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsPageShell
      title="Peebee Learn Video & Media Providers"
      description="Switch the active upload destination for new courses with zero breakage for existing lessons."
      loading={loading}
    >
      {!migrationReady && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs font-medium text-amber-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          Apply manual D1 migration <code>0386_learn_video_to_course.sql</code> before enabling Video-to-Course.
        </div>
      )}

      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 p-4 text-xs font-medium text-red-800">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {error}
        </div>
      )}

      {notice && (
        <div className="mb-4 flex items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs font-medium text-emerald-800">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      {settings && (
        <div className="space-y-6">
          <section className="space-y-4 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <div className="flex items-center gap-2">
              <Video className="h-5 w-5 text-gold" />
              <h2 className="text-base font-bold text-ink">Upload Routing</h2>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Active media provider (new uploads)</span>
                <select
                  value={settings.activeMediaProvider}
                  onChange={(e) =>
                    setSettings({ ...settings, activeMediaProvider: e.target.value as MediaSettings["activeMediaProvider"] })
                  }
                  className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
                >
                  <option value="cloudinary">Cloudinary</option>
                  <option value="cloudflare_stream">Cloudflare Stream</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Paid course provider override</span>
                <select
                  value={settings.paidCourseProviderOverride}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      paidCourseProviderOverride: e.target.value as MediaSettings["paidCourseProviderOverride"],
                    })
                  }
                  className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
                >
                  <option value="use_active">Use active provider</option>
                  <option value="cloudflare_stream">Force Cloudflare Stream (signed)</option>
                  <option value="cloudinary_authenticated">Force Cloudinary Authenticated (signed)</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Fallback provider</span>
                <select
                  value={settings.fallbackProvider}
                  onChange={(e) =>
                    setSettings({ ...settings, fallbackProvider: e.target.value as MediaSettings["fallbackProvider"] })
                  }
                  className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
                >
                  <option value="none">None</option>
                  <option value="cloudinary">Cloudinary</option>
                  <option value="cloudflare_stream">Cloudflare Stream</option>
                </select>
              </label>

              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Max video minutes per job</span>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={settings.maxVideoMinutesPerJob}
                  onChange={(e) => setSettings({ ...settings, maxVideoMinutesPerJob: Number(e.target.value) })}
                  className="w-full rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))] px-3 py-2 text-sm text-ink"
                />
              </label>
            </div>

            <label className="flex items-center justify-between border-t border-[var(--border-faint)] pt-4 text-sm font-semibold text-ink">
              <span>Allow YouTube embed-only curation</span>
              <input
                type="checkbox"
                checked={settings.allowYoutubeCuration}
                onChange={(e) => setSettings({ ...settings, allowYoutubeCuration: e.target.checked })}
                className="h-4 w-4"
              />
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={save}
              className="rounded-xl bg-gold px-5 py-2.5 text-sm font-bold text-ink disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save settings"}
            </button>
          </section>

          <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <h2 className="text-base font-bold text-ink">Provider Credential Health</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {providers.map((p) => (
                <div key={p.provider} className="flex items-center justify-between rounded-2xl bg-[rgb(var(--surface-muted))] p-4">
                  <div>
                    <p className="text-sm font-bold text-ink">{p.provider}</p>
                    <p className="text-xs text-ink-500">
                      {p.ok ? "Healthy & ready" : p.message ?? "Not configured"}
                      {p.supportsSignedPlayback ? " · signed playback supported" : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => testProvider(p.provider)}
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-faint)] px-3 py-1.5 text-xs font-semibold text-ink"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Test
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-3 rounded-3xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-5">
            <div className="flex items-center gap-2">
              <HardDrive className="h-5 w-5 text-gold" />
              <h2 className="text-base font-bold text-ink">Storage &amp; Duration by Provider</h2>
            </div>
            {storage?.byProvider.length ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-ink-500">
                    <tr>
                      <th className="py-2">Provider</th>
                      <th className="py-2">Assets</th>
                      <th className="py-2">Ready</th>
                      <th className="py-2">Size (MB)</th>
                      <th className="py-2">Duration (min)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-faint)] text-ink">
                    {storage.byProvider.map((row) => (
                      <tr key={row.provider}>
                        <td className="py-2 font-semibold">{row.provider}</td>
                        <td className="py-2">{row.assetCount}</td>
                        <td className="py-2">{row.readyCount}</td>
                        <td className="py-2">{(row.totalBytes / (1024 * 1024)).toFixed(1)}</td>
                        <td className="py-2">{(row.totalDurationSeconds / 60).toFixed(1)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-ink-500">No video assets uploaded yet.</p>
            )}
          </section>
        </div>
      )}
    </SettingsPageShell>
  );
}
