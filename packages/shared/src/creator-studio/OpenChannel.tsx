"use client";

import { Cake, Camera, CheckCircle2, Clapperboard, Crown, HandCoins, ImagePlus, ShieldCheck, Sparkles, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ApiError } from "../index.js";
import { useStudio, useStudioNavAction } from "./runtime.js";
import { friendlyErrorMessage as errorMessage } from "../api-client.js";
import { CsArea, CsField, CsNotice, CsSwitch } from "./kit.js";
import type { ChannelsPublicConfig } from "../index.js";

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 20);
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

/** Opens a channel, or converts the account into one (Screen 01). */
export function OpenChannel({ config, onOpened }: { config: ChannelsPublicConfig; onOpened: () => void }) {
  const { api, userName, uploadPicture, provider } = useStudio();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(userName);
  const [handle, setHandle] = useState("");
  const [touched, setTouched] = useState(false);
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<{ path: string; url: string } | null>(null);
  const [age, setAge] = useState(false);
  const [check, setCheck] = useState<{ available: boolean; reason: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => { if (!touched) setHandle(slug(displayName)); }, [displayName, touched]);
  useEffect(() => {
    if (handle.length < 2) { setCheck(null); return; }
    const t = setTimeout(() => { api.channelHandleAvailable(handle).then(setCheck).catch(() => setCheck(null)); }, 350);
    return () => clearTimeout(t);
  }, [handle, api]);

  const canSubmit = !busy && displayName.trim().length > 0 && handle.length >= 2 && (check === null || check.available) && !(config.ageDeclarationRequired === true && (config.minAge ?? 0) > 0 && !age);
  const inNav = useStudioNavAction(config.channelsOpen !== false ? { label: busy ? "Opening…" : "Open my channel", icon: Clapperboard, busy, disabled: !canSubmit, onClick: () => formRef.current?.requestSubmit() } : null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const { channel } = await api.openChannel({ handle, displayName, bio, avatarPath: avatar?.path ?? null, ageConfirmed: age });
      onOpened();
      if (!provider) router.push(`/c/${channel.handle}`);
      return;
    } catch (err) {
      if (err instanceof ApiError && err.code === "already_has_channel") {
        try {
          const mine = await api.myChannel();
          if (mine.channel) { onOpened(); if (!provider) router.push(`/c/${mine.channel.handle}`); return; }
        } catch { /* fall through */ }
      }
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (config.channelsOpen === false) return <CsNotice tone="info">New channels are not being opened right now.</CsNotice>;

  return (
    <form ref={formRef} onSubmit={submit} className="cs">
      <h1 className="page-title">Start your channel</h1>

      <div className="cs-oc-av">
        <label className="cs-oc-circle" aria-label={avatar ? "Change picture" : "Add a picture"}>
          {avatar ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={avatar.url} alt="" /> : initials(displayName || userName)}
          <span className="cs-oc-cam" aria-hidden><Camera /></span>
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only-cs" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setAvatar(await uploadPicture(f)); } catch (err) { setError(errorMessage(err)); } } }} />
        </label>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-ink">Channel picture</p>
          <label className="cs-btn cs-btn--outline cs-btn--sm cursor-pointer">
            <ImagePlus aria-hidden />{avatar ? "Change picture" : "Add a picture"}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only-cs" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { setAvatar(await uploadPicture(f)); } catch (err) { setError(errorMessage(err)); } } }} />
          </label>
        </div>
      </div>

      <CsField id="oc-name" label="Channel name" value={displayName} onChange={setDisplayName} maxLength={60} required />

      <CsField
        id="oc-handle"
        label="Handle"
        prefix="@"
        value={handle}
        onChange={(v) => { setTouched(true); setHandle(v.toLowerCase().replace(/[^a-z0-9._]/g, "")); }}
        maxLength={config.handle?.max ?? 30}
        required
        suffix={check ? (
          <span className={check.available ? "text-[rgb(var(--color-green))]" : "text-red-600"} role="status">
            {check.available ? <><CheckCircle2 className="mr-0.5 inline h-3.5 w-3.5" aria-hidden />Available</> : check.reason ?? "Taken"}
          </span>
        ) : undefined}
      />

      <CsArea id="oc-bio" label="About you" value={bio} onChange={setBio} rows={3} maxLength={config.maxBioChars ?? 300} placeholder="Tell people what your channel is about." />

      {config.ageDeclarationRequired && (config.minAge ?? 0) > 0 && (
        <CsSwitch icon={<Cake />} label={`I am ${config.minAge} or older`} checked={age} onChange={setAge} />
      )}

      {error && <CsNotice tone="error">{error}</CsNotice>}

      <h2 className="cs-sec"><Sparkles aria-hidden />What you get</h2>
      <div className="cs-benefits">
        <div className="cs-benefit"><span className="cs-benefit-ico" aria-hidden><Users /></span>Followers</div>
        <div className="cs-benefit"><span className="cs-benefit-ico" aria-hidden><Crown /></span>Memberships</div>
        <div className="cs-benefit"><span className="cs-benefit-ico" aria-hidden><HandCoins /></span>Earnings</div>
        <div className="cs-benefit"><span className="cs-benefit-ico cs-benefit-ico--green" aria-hidden><ShieldCheck /></span>ID only to withdraw</div>
      </div>

      {!inNav && (
        <button type="submit" disabled={!canSubmit} className="cs-btn cs-btn--gold cs-full">
          <Clapperboard aria-hidden />{busy ? "Opening…" : "Open my channel"}
        </button>
      )}
    </form>
  );
}
