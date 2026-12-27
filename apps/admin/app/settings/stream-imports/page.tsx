"use client";

import { hasPermission } from "@peebee/shared";
import { Select } from "@peebee/shared/select";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Clock3, Compass, Film, Settings2, Users } from "lucide-react";
import { SettingsPageShell, SettingsSaveBar } from "../../../components/SettingsPageShell";
import { Switch } from "../../../components/ui/Switch";
import { errorMessage } from "../../../lib/api";
import { useAuth } from "../../../lib/auth-context";
import { importRequest, type ImportOverview, type ImportSettings } from "../../../lib/stream-imports";
import { DEFAULT_IMPORT_FILTERS, StreamImportSearch } from "../../../components/StreamImportSearch";

const safeExternalUrl = (url: string) => (/^https?:\/\//i.test(url) ? url : undefined);

const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm outline-none focus:border-gold";
const numbers = [
  ["maxVideosPerBotPerDay", "Videos per bot per rolling day"], ["maxDurationSeconds", "Maximum video length (seconds)"],
  ["maxVideoMb", "Maximum file size (MB)"], ["maxHeight", "Maximum video height (pixels)"],
  ["discoveryLimit", "Videos checked per source"], ["jobsPerRun", "Tasks per cron run"],
  ["searchResultLimit", "Results fetched per keyword search"], ["searchTimeoutSeconds", "Search timeout (seconds)"],
  ["checkIntervalMinutes", "Check each source every (minutes)"], ["retryMinutes", "Retry delay (minutes)"],
  ["maxAttempts", "Attempts before marking failed"], ["leaseMinutes", "Task lease (minutes)"],
  ["downloadTimeoutSeconds", "Download timeout (seconds)"], ["uploadTimeoutSeconds", "Upload timeout (seconds)"],
] as const;

export default function StreamImportsPage() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [tab, setTab] = useState<"discover" | "queue" | "automation" | "bots" | "settings">("discover");
  const [config, setConfig] = useState<ImportSettings | null>(null);
  const [overview, setOverview] = useState<ImportOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const refresh = async () => setOverview(await importRequest<ImportOverview>("/admin/stream-imports"));
  useEffect(() => {
    if (!canManage) return;
    Promise.all([importRequest<{ config: ImportSettings }>("/admin/settings/stream-imports"), importRequest<ImportOverview>("/admin/stream-imports")])
      .then(([c, o]) => { setConfig(c.config); setOverview(o); }).catch(e => setError(errorMessage(e))).finally(() => setLoading(false));
  }, [canManage]);
  function change(next: ImportSettings) { setConfig(next); setSaved(false); }
  async function action(path: string, body: unknown, method?: string) {
    setBusy(true); setError(null);
    try { await importRequest(path, body, method); await refresh(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }
  return <SettingsPageShell title="Stream Studio" description="Discover, preview and publish videos to your Stream." loading={canManage && loading}>
    {!canManage && <p role="alert" className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">Your role cannot manage Stream Studio imports.</p>}
    {error && <p role="alert" className="text-sm text-ink">{error}</p>}
    {canManage && config && overview && <>
      <nav className="filter-bar stream-workspace-tabs" aria-label="Stream Studio sections">
        {([{ id: "discover", label: "Discover", icon: Compass }, { id: "queue", label: "Publishing queue", icon: Film }, { id: "automation", label: "Automations", icon: Clock3 }, { id: "bots", label: "Bot accounts", icon: Users }, { id: "settings", label: "Settings", icon: Settings2 }] as const).map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} />{label}{id === "automation" && config.sources.length > 0 && <span className="stream-count">{config.sources.length}</span>}</button>)}
      </nav>
      {(!overview.migrationApplied || !overview.runnerConfigured) && tab === "discover" && <div className="stream-notice"><span>Finish connecting your video importer to start searching.</span><button type="button" className="stream-text-button" onClick={() => setTab("settings")}>Open setup</button></div>}
      <section hidden={tab !== "settings"} className="space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
        <h2 className="font-bold">Setup</h2>
        <p className="text-sm text-ink-500">Database: {overview.migrationApplied ? "ready" : "migration required"}. Direct search: {overview.searchConfigured ? "connected" : "not connected"}. Social sources: {overview.socialPlatformsReady ? "ready" : "migration 0181 required"}. Downloader token: {overview.runnerConfigured ? "configured" : "not configured"}. Runner wake: {overview.runnerWakeConfigured ? "connected" : "not connected"}.</p>
        <p className="text-sm text-ink-500">Enable Channels and platform video, configure <Link href="/settings/video-ads" className="underline">Cloudinary in Video & ads</Link>, and connect the cron downloader. Cloudinary hosts every imported video.</p>
        {!overview.runnerWakeConfigured && <p className="text-sm text-ink-500">Publishing cannot wake the downloader until the API Worker has STREAM_IMPORT_GITHUB_TOKEN. Imports then wait for the scheduled runner and are marked failed after their retry limit.</p>}
        <Link href="/settings/channels/review" className="inline-block text-sm font-bold underline">Open content review queue</Link>
      </section>
      <section hidden={tab !== "bots"} className="space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold">Peebee bot accounts</h2><button type="button" disabled={busy || !overview.migrationApplied} className="admin-btn-gold px-4 py-2" onClick={() => void action("/admin/stream-imports/bots", {})}>Create missing bot accounts</button></div>
        <p className="text-sm text-ink-500">Eight Ugandan personas, four women and four men. Profiles identify them as automated curators. These accounts cannot sign in or earn creator rewards.</p>
        <div className="grid gap-3 md:grid-cols-2">{overview.bots.map(bot => <div key={bot.user_id} className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-faint)] p-3">
          <div className="min-w-0"><p className="font-semibold">{bot.name}</p><p className="text-xs text-ink-500">{bot.gender} · {bot.category}</p></div>
          <label className="flex items-center gap-2 text-sm"><Switch aria-label={`Enable ${bot.name}`} checked={!!bot.active} disabled={busy} onChange={e => void action(`/admin/stream-imports/bots/${bot.user_id}`, { active: e.target.checked }, "PUT")} />Active</label>
        </div>)}</div>
      </section>
      <div hidden={tab !== "discover"}><StreamImportSearch searchTimeoutSeconds={config.searchTimeoutSeconds} bots={overview.bots} onRule={source => { change({ ...config, sources: [...config.sources, source] }); setTab("automation"); }} onPublished={refresh} /></div>
      <form hidden={tab !== "automation" && tab !== "settings"} className="space-y-5" onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError(null); setSaved(false);
        try { const result = await importRequest<{ config: ImportSettings }>("/admin/settings/stream-imports", config, "PUT"); setConfig(result.config); setSaved(true); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
      }}>
        <fieldset hidden={tab !== "settings"} disabled={busy || tab !== "settings"} className="space-y-4 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
          <legend className="font-bold">Publishing controls</legend>
          {([["enabled", "Enable scheduled imports"], ["reviewRequired", "Require staff review before publishing"], ["includeSourceCredit", "Include original creator and source link"]] as const).map(([key, label]) => <label key={key} className="flex items-center gap-3 text-sm"><Switch checked={config[key]} onChange={e => change({ ...config, [key]: e.target.checked })} />{label}</label>)}
          <label className="block space-y-1 text-sm"><span>Interactive search mode</span><Select sizing="stretch" className={field} value={config.searchMode} onValueChange={(__val) => change({ ...config, searchMode: __val as ImportSettings["searchMode"] })}><option value="interactive">Search directly</option><option value="runner">Queue for the background runner</option></Select></label>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{numbers.map(([key, label]) => <label key={key} className="space-y-1 text-sm"><span>{label}</span><input type="number" min={1} required value={config[key]} className={field} onChange={e => change({ ...config, [key]: Number(e.target.value) })} /></label>)}</div>
          <p className="text-xs text-ink-500">The task lease must exceed both transfer timeouts plus three minutes. Existing Channels moderation and video limits still apply.</p>
        </fieldset>
        <fieldset hidden={tab !== "automation"} disabled={busy || tab !== "automation"} className="space-y-4 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
          <legend className="font-bold">Saved searches & sources</legend>
          <label className="flex items-center gap-3 text-sm"><Switch checked={config.enabled} onChange={e => change({ ...config, enabled: e.target.checked })} />Run scheduled searches automatically</label>
          <p className="text-sm text-ink-500">Add a YouTube video, Shorts channel or playlist, or a TikTok video/profile. Pausing or removing a source stops its pending imports; published posts stay in Stream.</p>
          {config.sources.map((source, i) => <div key={source.id} className="space-y-3 rounded-xl border border-[var(--border-faint)] p-3">
            {source.query ? <div className="space-y-2"><p className="font-semibold">{source.platform}: {source.query}</p><p className="text-xs text-ink-500">Every {source.intervalMinutes} minutes · up to {source.selectCount} new matches · maximum {source.filters.maxDurationSeconds}s · minimum {source.filters.minViews} views · {source.filters.sort}</p><p className="text-xs text-ink-500">{source.filters.verticalOnly ? "Vertical videos only. " : ""}{source.filters.maxAgeDays ? `Posted within ${source.filters.maxAgeDays} days. ` : ""}{source.filters.excludeKeywords ? `Excluding: ${source.filters.excludeKeywords}` : ""}</p></div> : <label className="block space-y-1 text-sm"><span>Source URL</span><input type="url" required value={source.url} className={field} placeholder="https://www.youtube.com/@creator/shorts" onChange={e => change({ ...config, sources: config.sources.map((s, n) => n === i ? { ...s, url: e.target.value } : s) })} /></label>}
            <label className="block space-y-1 text-sm"><span>Post as</span><Select sizing="stretch" required value={source.botId} className={field} onValueChange={(__val) => change({ ...config, sources: config.sources.map((s, n) => n === i ? { ...s, botId: __val } : s) })}><option value="">Choose bot account</option>{overview.bots.map(bot => <option key={bot.user_id} value={bot.user_id}>{bot.name}</option>)}</Select></label>
            {overview.sources.find(s => s.id === source.id)?.last_error && <p role="status" className="text-sm text-ink-500">{overview.sources.find(s => s.id === source.id)?.last_error}</p>}
            <div className="flex items-center justify-between"><label className="flex items-center gap-2 text-sm"><Switch checked={source.enabled} onChange={e => change({ ...config, sources: config.sources.map((s, n) => n === i ? { ...s, enabled: e.target.checked } : s) })} />Enabled</label><button type="button" className="text-sm underline" onClick={() => change({ ...config, sources: config.sources.filter((_, n) => n !== i) })}>Remove source</button></div>
          </div>)}
          <button type="button" className="admin-btn-gold px-4 py-2" onClick={() => change({ ...config, sources: [...config.sources, { id: crypto.randomUUID(), botId: overview.bots[0]?.user_id ?? "", url: "", query: "", platform: "youtube", filters: { ...DEFAULT_IMPORT_FILTERS }, selectCount: 2, intervalMinutes: 60, enabled: true }] })}>Add source URL</button>
        </fieldset>
        <SettingsSaveBar busy={busy} error={null} saved={saved} />
      </form>
      <section hidden={tab !== "queue"} className="space-y-3 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
        <div className="flex justify-between"><h2 className="font-bold">Recent imports</h2><button type="button" disabled={busy} className="text-sm underline" onClick={() => void refresh().catch(e => setError(errorMessage(e)))}>Refresh</button></div>
        {!overview.jobs.length && <p className="text-sm text-ink-500">No imports yet. Save a source and run the downloader.</p>}
        {overview.jobs.map(job => <div key={job.id} className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-sm">
          {safeExternalUrl(job.original_url) ? <a href={safeExternalUrl(job.original_url)} target="_blank" rel="noopener noreferrer" className="font-semibold underline">{job.title}</a> : <span className="font-semibold">{job.title}</span>}
          <p className="text-ink-500">{overview.bots.find(b => b.user_id === job.bot_id)?.name ?? "Bot"} · {job.status} · {job.attempts} attempts</p>
          {job.error && <p>{job.error}</p>}
          {(job.status === "failed" || (job.status === "queued" && !!job.error && job.attempts > 0)) && <button type="button" disabled={busy} className="underline" onClick={() => void action(`/admin/stream-imports/jobs/${job.id}/retry`, {})}>Retry import</button>}
        </div>)}
      </section>
    </>}
  </SettingsPageShell>;
}
