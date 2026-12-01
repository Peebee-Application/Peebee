"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { errorMessage } from "../lib/api";
import { importRequest, type ImportBot, type ImportFilters, type ImportSource, type ImportVideo } from "../lib/stream-imports";
import { Switch } from "./ui/Switch";

const field = "w-full rounded-xl border border-[var(--border-faint)] px-3 py-2.5 text-sm outline-none focus:border-gold";
export const DEFAULT_IMPORT_FILTERS: ImportFilters = { maxDurationSeconds: 180, minViews: 0, maxAgeDays: 0, verticalOnly: false, excludeKeywords: "", sort: "relevance" };

export function StreamImportSearch({ bots, onRule, onPublished }: { bots: ImportBot[]; onRule: (source: ImportSource) => void; onPublished: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<"youtube" | "tiktok">("youtube");
  const [searchId, setSearchId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [status, setStatus] = useState("idle");
  const [results, setResults] = useState<ImportVideo[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [filters, setFilters] = useState<ImportFilters>(DEFAULT_IMPORT_FILTERS);
  const [botId, setBotId] = useState("");
  const [interval, setInterval] = useState(60);
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searchTime, setSearchTime] = useState(0);
  useEffect(() => {
    if (!searchId || !["queued", "running"].includes(status)) return;
    let stopped = false;
    async function poll() {
      try {
        const response = await importRequest<{ status: string; results: ImportVideo[]; error: string | null }>(`/admin/stream-imports/search/${searchId}`);
        if (!stopped) { setStatus(response.status); setResults(response.results); setSearchTime(Date.now() / 1000); if (response.error) setError(response.error); }
      } catch (e) { if (!stopped) { setError(errorMessage(e)); setStatus("failed"); } }
    }
    const timer = window.setInterval(() => void poll(), 5000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [searchId, status]);
  const excluded = filters.excludeKeywords.toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  const visible = results.filter(v => v.duration !== null && v.duration > 0 && v.duration <= filters.maxDurationSeconds && (!filters.minViews || (v.views !== null && v.views >= filters.minViews)) && (!filters.maxAgeDays || (v.timestamp !== null && v.timestamp >= searchTime - filters.maxAgeDays * 86400)) && (!filters.verticalOnly || (v.width !== null && v.height !== null && v.height > v.width)) && !excluded.some(w => `${v.title} ${v.creator}`.toLowerCase().includes(w)));
  if (filters.sort === "views") visible.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
  if (filters.sort === "newest") visible.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  const selection = visible.filter(v => selected.includes(v.url));
  const searching = ["queued", "running"].includes(status);
  return <section className="space-y-4 rounded-2xl bg-[rgb(var(--surface-card))] p-4">
    <h2 className="text-lg font-bold">Find videos</h2>
    <form className="flex flex-wrap items-end gap-3" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError(null); setMessage("");
      try {
        const response = await importRequest<{ searchId: string; dispatched: boolean; query?: string }>("/admin/stream-imports/search", { query, platform });
        setSearchId(response.searchId); setSearchQuery(response.query ?? query); setStatus("queued"); setResults([]); setSelected([]);
        setMessage(response.dispatched ? "Searching on the hosted runner…" : "Search queued for the next hosted runner cycle.");
      } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
    }}>
      <label className="min-w-48 flex-1 space-y-1 text-sm"><span>Search terms</span><input required maxLength={200} value={query} placeholder="Ugandan cooking, Kampala travel…" className={field} onChange={e => setQuery(e.target.value)} /></label>
      <label className="space-y-1 text-sm"><span>Platform</span><select value={platform} className={field} onChange={e => setPlatform(e.target.value as "youtube" | "tiktok")}><option value="youtube">YouTube / Shorts</option><option value="tiktok">TikTok</option></select></label>
      <button disabled={busy || searching} className="admin-btn-gold px-5 py-3">{searching ? "Searching…" : "Search"}</button>
    </form>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {([["maxDurationSeconds", "Maximum length (seconds)", 5], ["minViews", "Minimum views", 0], ["maxAgeDays", "Posted within days (0 = any)", 0]] as const).map(([key, label, min]) => <label key={key} className="space-y-1 text-sm"><span>{label}</span><input type="number" min={min} value={filters[key]} className={field} onChange={e => setFilters({ ...filters, [key]: Number(e.target.value) })} /></label>)}
      <label className="space-y-1 text-sm"><span>Exclude words (comma separated)</span><input value={filters.excludeKeywords} className={field} onChange={e => setFilters({ ...filters, excludeKeywords: e.target.value })} /></label>
      <label className="space-y-1 text-sm"><span>Order results</span><select value={filters.sort} className={field} onChange={e => setFilters({ ...filters, sort: e.target.value as ImportFilters["sort"] })}><option value="relevance">Relevance</option><option value="views">Most viewed</option><option value="newest">Newest</option></select></label>
      <label className="flex items-center gap-2 text-sm"><Switch checked={filters.verticalOnly} onChange={e => setFilters({ ...filters, verticalOnly: e.target.checked })} />Vertical videos only</label>
    </div>
    <p className="text-xs text-ink-500">Filters apply immediately to returned results. Videos with missing metadata are excluded when a filter needs it. Vertical format and duration identify short-form candidates; they do not certify YouTube’s Shorts classification.</p>
    {message && <p role="status" className="text-sm">{message}</p>}{error && <p role="alert" className="text-sm">{error}</p>}
    {status === "complete" && <>
      <div className="flex flex-wrap gap-4 text-sm"><span>{visible.length} matching · {selection.length} selected</span><button type="button" className="underline" onClick={() => setSelected(visible.map(v => v.url))}>Select all matching</button><button type="button" className="underline" onClick={() => setSelected([])}>Clear selection</button></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{visible.map(video => <article key={video.url} className="overflow-hidden rounded-xl border border-[var(--border-faint)]">
        {video.thumbnail && <Image unoptimized src={video.thumbnail} alt="" width={320} height={180} className="aspect-video w-full object-cover" />}
        <div className="space-y-2 p-3"><label className="flex items-start gap-2 text-sm font-bold"><input type="checkbox" checked={selected.includes(video.url)} onChange={e => setSelected(e.target.checked ? [...selected, video.url] : selected.filter(u => u !== video.url))} />{video.title}</label><p className="text-xs text-ink-500">{video.creator} · {video.duration ?? "?"}s · {video.views?.toLocaleString() ?? "?"} views</p><a href={video.url} target="_blank" rel="noreferrer" className="text-sm underline">Preview original video</a></div>
      </article>)}</div>
      {!visible.length && <p className="text-sm">No matches. Loosen the filters or search again.</p>}
    </>}
    <div className="space-y-3 border-t border-[var(--border-faint)] pt-4">
      <label className="block space-y-1 text-sm"><span>Assign to bot</span><select aria-label="Assign to bot" value={botId} className={field} onChange={e => setBotId(e.target.value)}><option value="">Choose bot account</option>{bots.filter(b => b.active).map(bot => <option key={bot.user_id} value={bot.user_id}>{bot.name}</option>)}</select></label>
      <button type="button" disabled={busy || !botId || !selection.length || !searchId} className="admin-btn-gold px-5 py-3" onClick={async () => {
        setBusy(true); setError(null);
        try { const response = await importRequest<{ queued: number; duplicates: number }>("/admin/stream-imports/publish", { searchId, botId, urls: selection.map(v => v.url), filters }); setMessage(`${response.queued} videos queued for Cloudinary and Stream; ${response.duplicates} already imported or queued. Review and daily limits apply.`); setSelected([]); await onPublished(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
      }}>Publish {selection.length || "selected"} videos</button>
    </div>
    <div className="space-y-3 border-t border-[var(--border-faint)] pt-4">
      <h3 className="font-bold">Automate this search</h3><p className="text-sm text-ink-500">Repeat these search terms and filters, select new matching videos in the chosen order, and post as the selected bot.</p>
      <div className="grid gap-3 sm:grid-cols-2"><label className="space-y-1 text-sm"><span>Repeat every (minutes)</span><input type="number" min={5} max={10080} className={field} value={interval} onChange={e => setInterval(Number(e.target.value))} /></label><label className="space-y-1 text-sm"><span>Auto-select up to videos per run</span><input type="number" min={1} max={50} className={field} value={count} onChange={e => setCount(Number(e.target.value))} /></label></div>
      <button type="button" disabled={!query.trim() || !botId} className="admin-btn-gold px-4 py-2" onClick={() => { onRule({ id: crypto.randomUUID(), query: query.trim(), platform, url: "", botId, filters, selectCount: count, intervalMinutes: interval, enabled: true }); setMessage("Search rule added below. Save settings to activate it, and enable scheduled imports."); }}>Add scheduled search rule</button>
      {searchQuery && searchQuery !== query && <p className="text-xs text-ink-500">Results shown are for “{searchQuery}”. The scheduled rule will use the search terms currently entered above.</p>}
    </div>
  </section>;
}
