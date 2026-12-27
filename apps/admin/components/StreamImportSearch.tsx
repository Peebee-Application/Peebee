"use client";

import { Select } from "@peebee/shared/select";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, Clock3, Film, Loader2, Play, Search, SlidersHorizontal, Sparkles, Users, X, Youtube } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../lib/api";
import { IMPORT_PLATFORMS, PLATFORM_LABELS, importRequest, type ImportPlatform, type ImportBot, type ImportFilters, type ImportSource, type ImportVideo } from "../lib/stream-imports";
import { videoPreview } from "../lib/video-preview";
import { Switch } from "./ui/Switch";
import "./stream-import-studio.css";

export const DEFAULT_IMPORT_FILTERS: ImportFilters = { maxDurationSeconds: 180, minViews: 0, maxAgeDays: 0, verticalOnly: false, excludeKeywords: "", sort: "relevance" };
const compact = (n: number | null) => n === null ? "—" : new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
const duration = (n: number | null) => n === null ? "—" : `${Math.floor(n / 60)}:${String(Math.floor(n % 60)).padStart(2, "0")}`;

function VideoDialog({ video, selected, index, total, onClose, onToggle, onPrevious, onNext }: {
  video: ImportVideo; selected: boolean; index: number; total: number;
  onClose: () => void; onToggle: () => void; onPrevious: () => void; onNext: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const embed = videoPreview(video.url);
  useEffect(() => {
    const element = dialog.current;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    element?.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = overflow; if (trigger?.isConnected) trigger.focus({ preventScroll: true }); };
  }, []);
  function close() { dialog.current?.close(); onClose(); }
  return <dialog ref={dialog} className="stream-preview" aria-labelledby="stream-preview-title" onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="stream-preview-layout">
      <div className="stream-player">{embed ? <iframe key={video.url} title={`Play ${video.title}`} src={embed.src} sandbox="allow-scripts allow-same-origin allow-presentation allow-popups" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" referrerPolicy="strict-origin-when-cross-origin" allowFullScreen /> : <div className="stream-player-unavailable"><Film /><p>Preview unavailable for this source.</p></div>}<button type="button" className="stream-preview-close" aria-label="Close preview" onClick={close}><X size={20} /></button></div>
      <div className="stream-preview-details">
        <div className="stream-preview-top"><span className="stream-eyebrow">VIDEO PREVIEW · {index + 1} / {total}</span></div>
        <span className="stream-platform-note">{embed ? PLATFORM_LABELS[embed.platform] : "Video"}</span>
        <h2 id="stream-preview-title">{video.title}</h2><p className="stream-preview-creator">{video.creator || "Original creator"}</p>
        <div className="stream-preview-stats"><span><strong>{compact(video.views)}</strong> views</span><span><strong>{duration(video.duration)}</strong> duration</span></div>
        <p className="stream-preview-note">Watch here, then select the videos you want in Stream. Selected videos are downloaded to Cloudinary when you publish.</p>
        <button type="button" className={`stream-action ${selected ? "stream-action-selected" : "stream-action-primary"}`} aria-pressed={selected} onClick={onToggle}>{selected ? <CheckCheck size={18} /> : <Check size={18} />}{selected ? "Selected for publishing" : "Select this video"}</button>
        <div className="stream-preview-navigation"><button type="button" disabled={index === 0} onClick={onPrevious}><ArrowLeft size={17} /> Previous</button><button type="button" disabled={index === total - 1} onClick={onNext}>Next video <ArrowRight size={17} /></button></div>
        {/^https?:\/\//i.test(video.url) && <a className="stream-source-link" href={video.url} target="_blank" rel="noopener noreferrer">Open original if playback is unavailable ↗</a>}
      </div>
    </div>
  </dialog>;
}

export function StreamImportSearch({ bots, onRule, onPublished, searchTimeoutSeconds = 60 }: { bots: ImportBot[]; onRule: (source: ImportSource) => void; onPublished: () => Promise<void>; searchTimeoutSeconds?: number }) {
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<ImportPlatform>("youtube");
  const [searchId, setSearchId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [status, setStatus] = useState("idle");
  const [results, setResults] = useState<ImportVideo[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [filters, setFilters] = useState<ImportFilters>(DEFAULT_IMPORT_FILTERS);
  const [botId, setBotId] = useState("");
  const [repeatMinutes, setRepeatMinutes] = useState(60);
  const [count, setCount] = useState(2);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [searchTime, setSearchTime] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [showSchedule, setShowSchedule] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const lastSelected = useRef<string | null>(null);
  const searchStartedAt = useRef(0);
  const activeBots = bots.filter(b => b.active);

  useEffect(() => {
    if (!searchId || !["queued", "running"].includes(status)) return;
    let stopped = false;
    async function poll() {
      try {
        if (Date.now() - searchStartedAt.current > (searchTimeoutSeconds + 10) * 1000) {
          if (!stopped) { setStatus("failed"); setMessage(""); setError("The background search is taking too long. Try again, or use direct search in Settings."); }
          return;
        }
        const response = await importRequest<{ status: string; results: ImportVideo[]; error: string | null }>(`/admin/stream-imports/search/${searchId}`, undefined, undefined, AbortSignal.timeout(Math.max(1, (searchTimeoutSeconds + 10) * 1000 - (Date.now() - searchStartedAt.current))));
        if (stopped) return;
        setStatus(response.status); setResults(response.results); setSearchTime(Date.now() / 1000);
        if (response.error) setError(response.error);
        if (response.status === "complete") setMessage("");
      } catch (e) { if (!stopped) { setError(errorMessage(e)); setStatus("failed"); } }
    }
    void poll();
    const timer = window.setInterval(() => void poll(), 5000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [searchId, status, searchTimeoutSeconds]);

  const excluded = filters.excludeKeywords.toLowerCase().split(",").map(s => s.trim()).filter(Boolean);
  const visible = results.filter(v => v.duration !== null && v.duration > 0 && v.duration <= filters.maxDurationSeconds && (!filters.minViews || (v.views !== null && v.views >= filters.minViews)) && (!filters.maxAgeDays || (v.timestamp !== null && v.timestamp >= searchTime - filters.maxAgeDays * 86400)) && (!filters.verticalOnly || (v.width !== null && v.height !== null && v.height > v.width)) && !excluded.some(w => `${v.title} ${v.creator}`.toLowerCase().includes(w)));
  if (filters.sort === "views") visible.sort((a, b) => (b.views ?? 0) - (a.views ?? 0));
  if (filters.sort === "newest") visible.sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0));
  const selection = results.filter(v => selected.includes(v.url));
  const hiddenSelected = selection.length - visible.filter(v => selected.includes(v.url)).length;
  const previewIndex = visible.findIndex(v => v.url === previewUrl);
  const preview = previewIndex >= 0 ? visible[previewIndex] : null;
  const searching = ["queued", "running"].includes(status);
  const filterCount = Number(filters.minViews > 0) + Number(filters.maxAgeDays > 0) + Number(filters.verticalOnly) + Number(!!filters.excludeKeywords) + Number(filters.maxDurationSeconds !== 180);

  function toggleVideo(url: string, range = false) {
    if (range && lastSelected.current) {
      const start = visible.findIndex(v => v.url === lastSelected.current);
      const end = visible.findIndex(v => v.url === url);
      if (start >= 0 && end >= 0) {
        setSelected(old => [...new Set([...old, ...visible.slice(Math.min(start, end), Math.max(start, end) + 1).map(v => v.url)])]);
        lastSelected.current = url;
        return;
      }
    }
    setSelected(old => old.includes(url) ? old.filter(u => u !== url) : [...old, url]);
    lastSelected.current = url;
  }

  async function search(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(null); setMessage("");
    searchStartedAt.current = Date.now();
    setSearchId(null); setStatus("running"); setResults([]); setSelected([]); setPreviewUrl(null);
    try {
      const response = await importRequest<{ searchId: string; dispatched: boolean; query?: string; platform?: ImportPlatform; status?: string; results?: ImportVideo[] }>("/admin/stream-imports/search", { query, platform }, undefined, AbortSignal.timeout((searchTimeoutSeconds + 10) * 1000));
      if (response.platform) setPlatform(response.platform);
      setSearchId(response.searchId); setSearchQuery(response.query ?? query); setStatus(response.status ?? "queued"); setResults(response.results ?? []); setSearchTime(Date.now() / 1000);
      setMessage(response.status === "complete" ? "" : response.dispatched ? "Finding videos for you…" : "Waiting for the background runner. You can switch to direct search in Settings.");
    } catch (err) { setStatus("failed"); setMessage(""); setError(err instanceof DOMException && ["TimeoutError", "AbortError"].includes(err.name) ? "Search timed out. Please try a narrower search or another source." : errorMessage(err)); } finally { setBusy(false); }
  }

  async function publish() {
    setBusy(true); setError(null);
    try {
      const response = await importRequest<{ queued: number; duplicates: number }>("/admin/stream-imports/publish", { searchId, botId, urls: selection.map(v => v.url), filters: { maxDurationSeconds: 3600, minViews: 0, maxAgeDays: 0, verticalOnly: false, excludeKeywords: "", sort: "relevance" } });
      setMessage(`${response.queued} ${response.queued === 1 ? "video" : "videos"} queued for Cloudinary and Stream.${response.duplicates ? ` ${response.duplicates} already imported.` : ""} Follow progress in Publishing queue.`);
      setSelected([]); await onPublished();
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  }

  return <section className="stream-discovery" aria-label="Video discovery studio">
    <div className="stream-discovery-heading"><div><h2>Discover videos</h2><p>Watch the previews. Build a batch. Publish to Stream.</p></div><div className="stream-destination"><span className="stream-destination-dot" /> Cloudinary destination</div></div>
    <div className="stream-search-panel">
      <div className="stream-search-top"><div className="filter-bar stream-platforms" aria-label="Search platform">{IMPORT_PLATFORMS.map(p => <button type="button" key={p} aria-pressed={platform === p} className={platform === p ? "is-active" : ""} onClick={() => setPlatform(p)}>{p === "youtube" ? <Youtube size={17} /> : <Film size={17} />}{PLATFORM_LABELS[p]}</button>)}</div><span className="stream-search-hint">Search across creators, topics & trends</span></div>
      <form className="stream-search-form" onSubmit={search}>
        <div className="field-box stream-query"><Search size={22} aria-hidden /><input aria-label="Search terms" required maxLength={200} value={query} placeholder="Try Ugandan street food, travel, football…" onChange={e => setQuery(e.target.value)} /><kbd>↵</kbd></div>
        <button disabled={busy || searching} className="stream-action stream-action-primary">{searching ? <Loader2 size={19} className="stream-spin" /> : <Search size={19} />}<span>{searching ? "Searching" : "Find videos"}</span></button>
      </form>
      <div className="stream-filter-strip">
        <button type="button" className={`stream-filter-trigger ${showFilters ? "is-active" : ""}`} aria-label="Filters" aria-expanded={showFilters} aria-controls="stream-filters" onClick={() => setShowFilters(!showFilters)}><SlidersHorizontal size={16} /> Filters{filterCount > 0 && <span className="stream-count">{filterCount}</span>}</button>
        <span className="stream-filter-summary"><Clock3 size={14} /> Up to {filters.maxDurationSeconds}s</span>
        {filters.minViews > 0 && <span className="stream-filter-summary">{compact(filters.minViews)}+ views</span>}{filters.verticalOnly && <span className="stream-filter-summary">Vertical only</span>}
        <div className="stream-filter-spacer" /><label className="stream-sort"><span>Sort</span><Select sizing="stretch" aria-label="Order results" value={filters.sort} onValueChange={(__val) => setFilters({ ...filters, sort: __val as ImportFilters["sort"] })}><option value="relevance">Relevance</option><option value="views">Most viewed</option><option value="newest">Newest first</option></Select></label>
      </div>
      {showFilters && <div id="stream-filters" className="stream-filter-panel">
        {([["maxDurationSeconds", "Maximum length (seconds)", 5], ["minViews", "Minimum views", 0], ["maxAgeDays", "Posted within days (0 = any)", 0]] as const).map(([key, label, min]) => <label key={key}><span>{label}</span><input type="number" min={min} value={filters[key]} onChange={e => setFilters({ ...filters, [key]: Number(e.target.value) })} /></label>)}
        <label><span>Exclude words</span><input value={filters.excludeKeywords} placeholder="Separate with commas" onChange={e => setFilters({ ...filters, excludeKeywords: e.target.value })} /></label>
        <label className="stream-switch-label"><Switch checked={filters.verticalOnly} onChange={e => setFilters({ ...filters, verticalOnly: e.target.checked })} />Vertical videos only</label><button type="button" className="stream-text-button" onClick={() => setFilters({ ...DEFAULT_IMPORT_FILTERS })}>Reset filters</button>
      </div>}
    </div>
    {message && <div className="stream-notice" role="status">{searching ? <Loader2 size={17} className="stream-spin" /> : <Check size={17} />}<span>{message}</span></div>}
    {error && <div className="stream-notice" role="alert"><span>{error}</span><button type="button" aria-label="Dismiss error" onClick={() => setError(null)}><X size={16} /></button></div>}
    {status === "complete" && <>
      <div className="stream-results-toolbar"><div><h3>{searchQuery || "Search results"}</h3><span>{visible.length} videos to explore{hiddenSelected ? ` · ${hiddenSelected} selected outside these filters` : ""}</span></div><div className="stream-selection-tools"><button type="button" onClick={() => setSelected(old => [...new Set([...old, ...visible.map(v => v.url)])])}><CheckCheck size={16} /> Select all{visible.length > 0 ? ` ${visible.length}` : ""}</button>{selection.length > 0 && <button type="button" onClick={() => setSelected([])}>Clear</button>}</div></div>
      <div className="stream-video-grid">{visible.map((video, index) => {
        const isSelected = selected.includes(video.url);
        const source = videoPreview(video.url)?.platform ?? platform;
        return <article key={video.url} className={`stream-video-card ${isSelected ? "is-selected" : ""}`}>
          <div className="stream-video-cover"><button type="button" className="stream-cover-play" aria-label={`Play ${video.title}`} onClick={() => setPreviewUrl(video.url)}>
            {video.thumbnail ? <Image unoptimized src={video.thumbnail} alt="" width={405} height={720} className="stream-video-image" /> : <div className="stream-cover-empty"><Film size={36} /><span>Video preview</span></div>}
            <span className="stream-cover-shade" /><span className="stream-play-circle"><Play size={25} fill="currentColor" /></span><span className="stream-cover-caption">Watch preview</span>
          </button><button type="button" role="checkbox" aria-checked={isSelected} aria-label={`Select ${video.title}`} className="stream-video-check" onClick={e => toggleVideo(video.url, e.shiftKey)}>{isSelected ? <Check size={17} strokeWidth={3} /> : <span />}</button>
            <span className="stream-video-platform">{source === "youtube" ? <Youtube size={14} /> : <Film size={14} />}{PLATFORM_LABELS[source]}</span><span className="stream-video-duration">{duration(video.duration)}</span>{isSelected && <span className="stream-selection-number">{selection.findIndex(v => v.url === video.url) + 1}</span>}
          </div><div className="stream-video-copy"><button type="button" className="stream-video-title" onClick={() => setPreviewUrl(video.url)}>{video.title}</button><p>{video.creator || "Original creator"}</p><div className="stream-video-meta"><span>{compact(video.views)} views</span><span>Video {index + 1}</span></div></div>
        </article>;
      })}</div>
      {!visible.length && <div className="stream-empty"><SlidersHorizontal size={30} /><h3>No videos match these filters</h3><p>Try a shorter search or loosen your filters.</p><button type="button" className="stream-text-button" onClick={() => setFilters({ ...DEFAULT_IMPORT_FILTERS })}>Reset filters</button></div>}
    </>}
    {searching && <div className="stream-video-grid" aria-label="Loading videos">{[0, 1, 2, 3].map(i => <div key={i} className="stream-loading-card"><div className="admin-skeleton" /><span className="admin-skeleton" /><span className="admin-skeleton" /></div>)}</div>}
    {status === "idle" && <div className="stream-empty"><div className="stream-empty-icon"><Play size={30} /></div><h3>Your next batch starts here.</h3><p>Search a topic, play the previews, and select the videos you want to share.</p><div className="stream-suggestions">{["Ugandan street food", "Kampala travel", "Football skills"].map(s => <button type="button" key={s} onClick={() => setQuery(s)}>{s}<ArrowRight size={14} /></button>)}</div></div>}
    {(selection.length > 0 || status === "complete") && <div className={`stream-bulk-bar ${selection.length ? "has-selection" : ""}`} aria-label="Bulk publishing actions">
      <div className="stream-bulk-count"><span><CheckCheck size={20} /></span><div><strong>{selection.length} selected</strong><small>{selection.length ? "Ready for your next post" : "Select videos to build your batch"}</small></div></div>
      <div className="stream-bulk-controls"><label className="field-box stream-bot-picker"><Users size={17} /><Select sizing="stretch" aria-label="Assign to bot" value={botId} onValueChange={(__val) => setBotId(__val)}><option value="">Assign to a bot</option>{activeBots.map(bot => <option key={bot.user_id} value={bot.user_id}>{bot.name}</option>)}</Select><ChevronDown size={14} /></label><button type="button" className="stream-action stream-action-primary" disabled={busy || !botId || !selection.length || !searchId} onClick={() => void publish()}>{busy ? <Loader2 size={18} className="stream-spin" /> : <ArrowRight size={18} />}Publish{selection.length ? ` ${selection.length}` : " selected"}</button></div>
    </div>}
    <div className="stream-automation-prompt"><div className="stream-automation-icon"><Sparkles size={21} /></div><div><h3>Find a search that works? Put it on repeat.</h3><p>Save the filters, pick a bot, and let new matches flow into Stream.</p></div><button type="button" className="stream-action stream-action-secondary" disabled={!query.trim()} onClick={() => setShowSchedule(!showSchedule)} aria-expanded={showSchedule}><Clock3 size={17} />Automate search</button></div>
    {showSchedule && <div className="stream-schedule-panel"><div><h3>Make this a recurring search</h3><p>“{query}” · {PLATFORM_LABELS[platform]} · your current filters</p></div><div className="stream-schedule-fields"><label><span>Publish as</span><Select sizing="stretch" aria-label="Scheduled bot" value={botId} onValueChange={(__val) => setBotId(__val)}><option value="">Choose a bot</option>{activeBots.map(bot => <option key={bot.user_id} value={bot.user_id}>{bot.name}</option>)}</Select></label><label><span>Every (minutes)</span><input type="number" min={5} max={10080} value={repeatMinutes} onChange={e => setRepeatMinutes(Number(e.target.value))} /></label><label><span>New videos per run</span><input type="number" min={1} max={50} value={count} onChange={e => setCount(Number(e.target.value))} /></label></div><button type="button" className="stream-action stream-action-primary" disabled={!query.trim() || !botId} onClick={() => { onRule({ id: crypto.randomUUID(), query: query.trim(), platform, url: "", botId, filters, selectCount: count, intervalMinutes: repeatMinutes, enabled: true }); setShowSchedule(false); setMessage("Search rule added. Save your automation settings to activate it."); }}><Check size={17} />Add scheduled search rule</button></div>}
    {preview && <VideoDialog video={preview} selected={selected.includes(preview.url)} index={previewIndex} total={visible.length} onClose={() => setPreviewUrl(null)} onToggle={() => toggleVideo(preview.url)} onPrevious={() => setPreviewUrl(visible[previewIndex - 1]?.url ?? preview.url)} onNext={() => setPreviewUrl(visible[previewIndex + 1]?.url ?? preview.url)} />}
    <div className="stream-studio-footnote"><Users size={14} />{activeBots.length} active curators · Original creator credit included</div>
  </section>;
}
