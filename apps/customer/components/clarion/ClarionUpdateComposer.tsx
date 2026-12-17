"use client";

/* eslint-disable @next/next/no-img-element */
import { friendlyErrorMessage, type ClarionUpdateInput } from "@peebee/shared";
import { ImageIcon, ImagePlus, Images, Megaphone, NotebookPen, Sparkles, X } from "lucide-react";
import { useState } from "react";
import { api } from "../../lib/api";
import { uploadPicture } from "../../lib/channels";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import "./clarion-updates.css";

type Kind = "text" | "announcement" | "meeting" | "media" | "gallery";
const KINDS: Array<{ id: Kind; label: string; icon: typeof Megaphone }> = [
  { id: "text", label: "Update", icon: Sparkles },
  { id: "announcement", label: "Announcement", icon: Megaphone },
  { id: "meeting", label: "Meeting note", icon: NotebookPen },
  { id: "media", label: "Photo", icon: ImageIcon },
  { id: "gallery", label: "Gallery", icon: Images },
];
type Pic = { path: string; url: string; caption: string };

/** Posting to a campaign's updates: a few words, an announcement, a meeting note, a photo, or a gallery with a caption per photo. */
export function ClarionUpdateComposer({ causeId, legacyText, setLegacyText, onPosted }: { causeId: string; legacyText: string; setLegacyText: (v: string) => void; onPosted: () => void }) {
  const [kind, setKind] = useState<Kind>("text");
  const [title, setTitle] = useState("");
  const [pics, setPics] = useState<Pic[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const body = legacyText;
  const needsPics = kind === "media" ? 1 : kind === "gallery" ? 2 : 0;
  const ready = !busy && !uploading && pics.length >= needsPics && (kind === "media" || kind === "gallery" ? !!title.trim() : (title.trim() + body.trim()).length >= 3);

  async function pick(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    setError(null);
    try {
      const list = Array.from(files).slice(0, kind === "media" ? 1 : 30 - pics.length);
      const up = await Promise.all(list.map(async f => {
        const u = await uploadPicture(f);
        return { path: u.path || u.url, url: u.url, caption: "" };
      }));
      setPics(cur => (kind === "media" ? up.slice(0, 1) : [...cur, ...up].slice(0, 30)));
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setUploading(false);
    }
  }

  async function post() {
    if (!ready) return;
    setBusy(true);
    setError(null);
    const input: ClarionUpdateInput = kind === "gallery"
      ? { kind, title: title.trim(), body: body.trim() || null, media: pics.map(p => ({ mediaType: "image" as const, path: p.path, caption: p.caption.trim() || null })) }
      : kind === "media"
        ? { kind, title: title.trim(), body: body.trim() || null, mediaPath: pics[0]?.path ?? null, mediaType: "image" }
        : { kind, title: title.trim() || null, body: body.trim() || null };
    try {
      try {
        await api.postClarionUpdate("cause", causeId, input);
      } catch (err) {
        // Before the updates timeline is switched on, plain text still posts the old way.
        if (kind === "text" && /migration|not available/i.test(String((err as Error)?.message ?? "")) && !isCustomerUiPractice()) await api.postCauseUpdate(causeId, [title.trim(), body.trim()].filter(Boolean).join("\n"));
        else throw err;
      }
      setTitle(""); setLegacyText(""); setPics([]);
      onPosted();
    } catch (err) {
      setError(friendlyErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="clr-panel cms" aria-label="Post an update">
      <p className="clr-label-text"><Megaphone size={18} aria-hidden /> Post an update</p>
      <div className="cms-seg cuc-seg" role="radiogroup" aria-label="Kind of update">
        {KINDS.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="radio" aria-checked={kind === id} onClick={() => { setKind(id); if (id === "media") setPics(p => p.slice(0, 1)); }}><Icon aria-hidden />{label}</button>
        ))}
      </div>
      <label className="clr-label">Title<input className="clr-field" value={title} maxLength={100} onChange={e => setTitle(e.target.value)} /></label>
      <label className="clr-label"><span>{kind === "gallery" ? "About this gallery" : "What’s new?"} {(kind === "media" || kind === "gallery") && <small>optional</small>}</span><textarea className="clr-field clr-textarea" rows={3} maxLength={1000} value={body} onChange={e => setLegacyText(e.target.value)} /></label>
      {needsPics > 0 && (
        <div className="cuc-pics">
          {pics.map((p, i) => (
            <div key={p.url + i} className="cuc-pic">
              <img src={p.url} alt="" />
              <button type="button" aria-label="Remove photo" onClick={() => setPics(cur => cur.filter((_, j) => j !== i))}><X aria-hidden /></button>
              {kind === "gallery" && <input className="clr-field" value={p.caption} maxLength={300} placeholder="Caption" aria-label={"Caption for photo " + (i + 1)} onChange={e => setPics(cur => cur.map((x, j) => (j === i ? { ...x, caption: e.target.value } : x)))} />}
            </div>
          ))}
          {(kind === "gallery" ? pics.length < 30 : pics.length < 1) && (
            <label className="cuc-add"><ImagePlus size={26} aria-hidden /><span>{uploading ? "Uploading…" : kind === "gallery" ? "Add photos" : "Add a photo"}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp" multiple={kind === "gallery"} className="sr-only" onChange={e => { void pick(e.target.files); e.currentTarget.value = ""; }} /></label>
          )}
        </div>
      )}
      {error && <p role="alert" className="clr-note clr-note--error">{error}</p>}
      <button type="button" className="clr-btn" disabled={!ready} onClick={() => void post()}>{busy ? "Posting…" : "Post update"}</button>
    </div>
  );
}
