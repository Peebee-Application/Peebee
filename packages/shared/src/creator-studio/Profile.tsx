"use client";

import type { VideoProviderOption } from "../index.js";
import { BadgeCheck, Camera, Check, CheckCircle2, Globe, ImagePlus, KeyRound, Plus, ShieldCheck, Tag, Trash2, Video } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { OpenChannel } from "./OpenChannel.js";
import { CsArea, CsField, CsLoading, CsNotice, CsSheet } from "./kit.js";
import { useMyChannel } from "./useMyChannel.js";
import { useStudio, useStudioNavAction } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { compactNumber } from "./format.js";

const PICTURE_TYPES = "image/jpeg,image/png,image/webp";
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

function VideoAccounts() {
  const { api } = useStudio();
  const [providers, setProviders] = useState<VideoProviderOption[] | null>(null);
  const [selected, setSelected] = useState<VideoProviderOption | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const load = () => { api.videoProviders().then((r) => setProviders(r.providers.filter((p) => p.byo.allowed && p.byo.needsAccount))).catch(() => setProviders([])); };
  useEffect(load, []);
  if (!providers || providers.length === 0) return null;
  return (
    <div className="space-y-2.5">
      <span className="cs-label mb-0">Video accounts</span>
      {providers.map((p) => (
        <div key={p.key} className="cs-acct">
          <span className={`cs-acct-ico${p.byo.connected ? " cs-acct-ico--ok" : ""}`} aria-hidden><Video /></span>
          <div>
            <b>{p.displayName}</b>
            <small>{p.byo.connected ? "Connected" : "Not connected"}</small>
          </div>
          {p.byo.connected && (
            <button type="button" aria-label={`Disconnect ${p.displayName}`} onClick={async () => { if (window.confirm(`Disconnect ${p.displayName}? Videos already added keep working.`)) { await api.disconnectVideoAccount(p.key).catch(() => undefined); load(); } }} className="cs-ico cs-ico--danger">
              <Trash2 aria-hidden />
            </button>
          )}
          <button type="button" onClick={() => { setSelected(p); setValues({}); setMsg(null); }} className={p.byo.connected ? "cs-btn cs-btn--outline cs-btn--sm" : "cs-btn cs-btn--gold cs-btn--sm"}>
            {p.byo.connected ? "Update" : "Connect"}
          </button>
        </div>
      ))}

      <CsSheet
        open={!!selected}
        onClose={() => setSelected(null)}
        title={selected?.displayName ?? "Video account"}
        icon={<Video />}
        footer={
          <button type="button" disabled={busy} onClick={() => formRef.current?.requestSubmit()} className="cs-btn cs-btn--gold cs-full">
            <ShieldCheck aria-hidden />{busy ? "Checking…" : "Save and check"}
          </button>
        }
      >
        {selected && (
          <form
            ref={formRef}
            className="space-y-3"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setMsg(null);
              try {
                await api.connectVideoAccount(selected.key, Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())));
                setMsg({ ok: true, text: "Connected. The keys work." });
                load();
              } catch (err) {
                setMsg({ ok: false, text: errorMessage(err) });
              } finally {
                setBusy(false);
              }
            }}
          >
            {selected.byo.fields.map((f) => (
              <CsField
                key={f.key}
                id={`va-${selected.key}-${f.key}`}
                label={`${f.label}${f.set ? " (saved)" : ""}`}
                prefix={f.secret ? <KeyRound /> : undefined}
                type={f.secret ? "password" : "text"}
                autoComplete="off"
                value={values[f.key] ?? ""}
                onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
                placeholder={f.set ? "Leave blank to keep" : f.placeholder}
                hint={f.helpText}
                required={f.required && !f.set}
              />
            ))}
            {msg && <CsNotice tone={msg.ok ? "ok" : "error"} icon={msg.ok ? <CheckCircle2 /> : undefined}>{msg.text}</CsNotice>}
          </form>
        )}
      </CsSheet>
    </div>
  );
}

/** Channel profile (Screens 44–45): banner + overlapping avatar, clean fields, link rows, and video account sheet. */
export default function ProfilePage() {
  const { api, uploadPicture } = useStudio();
  const { channel, config, loading, reload } = useMyChannel();
  const [displayName, setDisplayName] = useState("");
  const [handle, setHandle] = useState("");
  const [bio, setBio] = useState("");
  const [category, setCategory] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [links, setLinks] = useState<Array<{ label: string; url: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!channel) return;
    setDisplayName(channel.displayName); setHandle(channel.handle); setBio(channel.bio); setCategory(channel.category ?? "");
    setAvatarUrl(channel.avatarUrl); setBannerUrl(channel.bannerUrl); setLinks(channel.links);
  }, [channel]);

  const inNav = useStudioNavAction(!loading && channel ? { label: busy ? "Saving…" : "Save changes", icon: Check, busy, disabled: busy, onClick: () => formRef.current?.requestSubmit() } : null);

  if (loading) return <CsLoading />;
  if (!channel) return config ? <OpenChannel config={config} onOpened={reload} /> : null;

  async function pick(kind: "avatar" | "banner", file: File | undefined) {
    if (!file) return;
    try {
      const up = await uploadPicture(file);
      if (kind === "avatar") { setAvatar(up.path); setAvatarUrl(up.url); } else { setBanner(up.path); setBannerUrl(up.url); }
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      await api.updateMyChannel({ displayName, handle, bio, category, links: links.filter((l) => l.url.trim()), ...(avatar ? { avatarPath: avatar } : {}), ...(banner ? { bannerPath: banner } : {}) });
      setMsg({ ok: true, text: "Saved." });
      await reload();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  const maxLinks = config?.maxLinks ?? 0;

  return (
    <div className="cs">
      <h1 className="page-title">Profile</h1>
      <section className="cs-card cs-prof-light" aria-label="Banner and picture">
        <label className={bannerUrl ? "cs-prof-banner has-img" : "cs-prof-banner"}>
          {bannerUrl && /* eslint-disable-next-line @next/next/no-img-element */ <img src={bannerUrl} alt="" />}
          <span><ImagePlus aria-hidden />{bannerUrl ? "Change banner" : "Add banner"}</span>
          <input type="file" accept={PICTURE_TYPES} className="sr-only-cs" onChange={(e) => void pick("banner", e.target.files?.[0])} />
        </label>
        <div className="cs-prof-id">
          <label className="cs-prof-av" aria-label="Change picture">
            {avatarUrl ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatarUrl} alt="" /> : initials(displayName || channel.displayName)}
            <span className="cs-prof-cam"><Camera aria-hidden /></span>
            <input type="file" accept={PICTURE_TYPES} className="sr-only-cs" onChange={(e) => void pick("avatar", e.target.files?.[0])} />
          </label>
          <div className="cs-prof-copy">
            <b>{displayName || channel.displayName}{channel.verified && <BadgeCheck aria-label="Verified" />}</b>
            <small>{compactNumber(channel.followerCount)} followers</small>
          </div>
        </div>
      </section>

      <form ref={formRef} onSubmit={save} className="space-y-3">
        <CsField id="pf-name" label="Channel name" value={displayName} onChange={setDisplayName} maxLength={60} required />
        <CsField id="pf-handle" label="Handle" prefix="@" value={handle} onChange={(v) => setHandle(v.toLowerCase().replace(/[^a-z0-9._]/g, ""))} maxLength={config?.handle?.max ?? 30} />
        <CsArea id="pf-bio" label="About" value={bio} onChange={setBio} rows={2} maxLength={config?.maxBioChars ?? 300} />
        <CsField id="pf-cat" label="Category" prefix={<Tag />} value={category} onChange={setCategory} maxLength={40} placeholder="Cooking, music, farming…" />
        {maxLinks > 0 && (
          <div className="space-y-2">
            <span className="cs-label mb-0">Links</span>
            {links.map((l, i) => (
              <div key={i} className="cs-link">
                <span className="cs-link-ico" aria-hidden><Globe /></span>
                <input id={`pf-l${i}`} aria-label="Link address (https)" value={l.url} onChange={(e) => setLinks((p) => p.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} placeholder="https://…" />
                <button type="button" aria-label="Remove link" onClick={() => setLinks((p) => p.filter((_, j) => j !== i))} className="cs-ico cs-ico--danger"><Trash2 aria-hidden /></button>
              </div>
            ))}
            {links.length < maxLinks && (
              <button type="button" onClick={() => setLinks((p) => [...p, { label: "", url: "" }])} className="cs-btn cs-btn--outline cs-full"><Plus aria-hidden />Add a link</button>
            )}
          </div>
        )}
        {msg && <CsNotice tone={msg.ok ? "ok" : "error"}>{msg.text}</CsNotice>}
        {!inNav && <button type="submit" disabled={busy} className="cs-btn cs-btn--gold cs-full"><Check aria-hidden />{busy ? "Saving…" : "Save changes"}</button>}
      </form>
      <VideoAccounts />
    </div>
  );
}
