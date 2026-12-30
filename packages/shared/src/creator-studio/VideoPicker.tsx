"use client";

import type { VideoAssetView, VideoProviderOption } from "../index.js";
import { CheckCircle2, Film, Hash, Link2, Plug, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { StudioLink, useStudio } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { CsField, CsNotice, CsSegmented } from "./kit.js";
import { isVideoPreparing, videoPreparationDetail, watchVideoPreparation } from "./video-preparation.js";

type Mode = "upload" | "bring";

/**
 * Adds a video to a post (Screens 06 & 07): upload it or bring one from your account/link.
 */
export function VideoPicker({ protectedPlayback, asset, onAsset }: { protectedPlayback: boolean; asset: VideoAssetView | null; onAsset: (a: VideoAssetView | null) => void }) {
  const { api, uploadToProvider } = useStudio();
  const [providers, setProviders] = useState<VideoProviderOption[] | null>(null);
  const [maxSeconds, setMaxSeconds] = useState(600);
  const [mode, setMode] = useState<Mode>("upload");
  const [choice, setChoice] = useState<string>("platform");
  const [bringProvider, setBringProvider] = useState<string>("link");
  const [reference, setReference] = useState("");
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stopCheck = useRef<(() => void) | null>(null);
  const [checkUnavailable, setCheckUnavailable] = useState(false);

  useEffect(() => { api.videoProviders().then((r) => { setProviders(r.providers); setMaxSeconds(r.maxDurationSeconds); }).catch((e) => setError(errorMessage(e))); }, []);

  const assetId = asset?.id;
  const preparing = asset ? isVideoPreparing(asset.status) : false;
  useEffect(() => {
    setCheckUnavailable(false);
    if (!assetId || !preparing || progress !== null || busy) return;
    const stop = watchVideoPreparation(async () => (await api.videoAsset(assetId)).asset, onAsset, setCheckUnavailable);
    stopCheck.current = stop;
    return () => { stop(); if (stopCheck.current === stop) stopCheck.current = null; };
  }, [api, assetId, preparing, progress, busy, onAsset]);

  const platformOk = providers?.some((p) => p.platform.available && p.supportsDirectUpload && (!protectedPlayback || p.supportsProtectedPlayback)) ?? false;
  const mine = (providers ?? []).filter((p) => p.byo.allowed && p.byo.connected && p.supportsDirectUpload && (!protectedPlayback || p.supportsProtectedPlayback));
  const bringable = (providers ?? []).filter((p) => p.byo.allowed && (p.key === "link" || p.byo.connected));
  const byoEnabled = (providers ?? []).some((p) => p.byo.allowed);
  const disconnected = (providers ?? []).filter((p) => p.byo.allowed && !p.byo.connected && p.key !== "link");

  useEffect(() => {
    if (!providers) return;
    if (choice === "platform" && !platformOk && mine.length > 0) setChoice(mine[0]!.key);
    if (bringable.length > 0 && !bringable.some((p) => p.key === bringProvider)) setBringProvider(bringable[0]!.key);
  }, [providers, platformOk, mine, bringable, choice, bringProvider]);

  async function onFile(file: File) {
    if (busy) return;
    setBusy(true);
    setError(null);
    setProgress(0);
    try {
      const source = choice === "platform" ? "platform" : "byo";
      const { asset: created, upload } = await api.startVideoUpload({ source, provider: source === "byo" ? (choice as never) : undefined, title: file.name.replace(/\.[^.]+$/, ""), protectedPlayback });
      onAsset(created);
      if (created.provider !== "mock") await uploadToProvider(file, upload, setProgress);
      setProgress(null);
      onAsset({ ...created, status: "processing" });
    } catch (err) {
      setProgress(null);
      setError(errorMessage(err));
      onAsset(null);
    } finally {
      setBusy(false);
    }
  }

  async function bring() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.importVideo({ provider: bringProvider as never, reference: reference.trim() });
      onAsset(r.asset);
      setReference("");
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (asset) {
    const notLocked = protectedPlayback && asset.visibility !== "protected";
    const pct = progress !== null ? Math.round(Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0)) * 100) : null;
    return (
      <div className="space-y-2.5">
        <div className="cs-audio-row">
          <span className="cs-h-ico" aria-hidden>
            {asset.status === "ready" ? <CheckCircle2 className="text-[rgb(var(--color-green))]" /> : (asset.status === "failed" || asset.status === "deleted") ? <Film className="text-red-600" /> : <div className="h-5 w-5 animate-spin rounded-full border-2 border-gold border-t-transparent" />}
          </span>
          <div>
            <b>{asset.title || "Your video"}</b>
            <small role="status">{videoPreparationDetail(asset, progress, checkUnavailable)}</small>
          </div>
          <button type="button" disabled={busy} onClick={() => { stopCheck.current?.(); setCheckUnavailable(false); onAsset(null); }} className="cs-btn cs-btn--outline cs-btn--sm">Change</button>
        </div>
        {pct !== null && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs font-bold text-ink"><span>Uploading {pct}%</span></div>
            <div className="h-2 overflow-hidden rounded-full bg-[rgb(var(--surface-muted))]"><div className="h-full bg-gold transition-all" style={{ width: `${pct}%` }} /></div>
          </div>
        )}
        {notLocked && <CsNotice tone="error">This video was added as public, so it cannot be locked. Change it and upload again with locking on.</CsNotice>}
      </div>
    );
  }

  if (providers && !platformOk && mine.length === 0 && !byoEnabled) {
    return <CsNotice tone="info">Video uploads are not available yet.</CsNotice>;
  }

  return (
    <div className="space-y-3">
      <CsSegmented<Mode>
        ariaLabel="Add a video"
        value={mode}
        onChange={setMode}
        options={[
          { id: "upload", label: "Upload", icon: <Upload aria-hidden /> },
          ...(byoEnabled ? [{ id: "bring" as const, label: "Bring a video", icon: <Link2 aria-hidden /> }] : []),
        ]}
      />
      {mode === "upload" && (
        <div className="space-y-3">
          {(platformOk ? 1 : 0) + mine.length > 1 && (
            <div className="cs-pills-row">
              {platformOk && <button type="button" onClick={() => setChoice("platform")} className={choice === "platform" ? "cs-pill-tab is-on" : "cs-pill-tab"}>Peebee</button>}
              {mine.map((p) => <button key={p.key} type="button" onClick={() => setChoice(p.key)} className={choice === p.key ? "cs-pill-tab is-on" : "cs-pill-tab"}>My {p.displayName}</button>)}
            </div>
          )}
          <input ref={fileRef} type="file" accept="video/*" className="sr-only-cs" aria-label="Choose a video file" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ""; }} />
          <button type="button" onClick={() => fileRef.current?.click()} disabled={busy || (!platformOk && mine.length === 0)} className="cs-btn cs-btn--gold cs-full">
            <Upload aria-hidden />{busy ? "Starting…" : "Choose a video"}
          </button>
          <p className="cs-muted">Up to {Math.floor(maxSeconds / 60)} minutes. {protectedPlayback ? "Locked so only allowed viewers can play it." : ""}</p>
          {!platformOk && mine.length === 0 && <CsNotice tone="info">{protectedPlayback ? "No provider that can lock videos is set up yet." : "No video provider is set up yet."}</CsNotice>}
        </div>
      )}
      {mode === "bring" && (
        <div className="space-y-3">
          <div className="cs-pills-row" role="tablist" aria-label="Where is it now?">
            {bringable.map((p) => (
              <button key={p.key} type="button" role="tab" aria-selected={bringProvider === p.key} onClick={() => setBringProvider(p.key)} className={bringProvider === p.key ? "cs-pill-tab is-on" : "cs-pill-tab"}>
                {p.displayName}
              </button>
            ))}
          </div>
          <CsField
            id="vp-ref"
            label={bringProvider === "link" ? "Video address (https)" : "Video ID"}
            prefix={bringProvider === "link" ? <Link2 /> : <Hash />}
            value={reference}
            onChange={setReference}
            placeholder={bringProvider === "link" ? "https://…/video.mp4" : "Paste video ID"}
          />
          <div className="cs-pair">
            <button type="button" onClick={() => setMode("upload")} className="cs-btn cs-btn--outline">Cancel</button>
            <button type="button" onClick={() => void bring()} disabled={busy || !reference.trim()} className="cs-btn cs-btn--gold">{busy ? "Checking…" : "Add video"}</button>
          </div>
          {disconnected.length > 0 && (
            <div className="cs-notice">
              <span className="cs-notice-ico" aria-hidden><Plug /></span>
              <span className="flex-1 text-xs">Connect {disconnected.map((p) => p.displayName).join(" or ")} first</span>
              <StudioLink href="/studio/profile" className="cs-btn cs-btn--outline cs-btn--sm">Profile</StudioLink>
            </div>
          )}
        </div>
      )}
      {error && <CsNotice tone="error">{error}</CsNotice>}
    </div>
  );
}
