"use client";

import { CheckCircle2, ChevronRight, Clapperboard, Clock, HandCoins, Library, Paperclip, Plus, Radio, RefreshCw, Share2, Tv, Users, Video, WifiOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { compactNumber, ugx } from "@peebee/shared/creator-studio/format";
import { CsNotice } from "@peebee/shared/creator-studio/kit";
import { OpenChannel } from "@peebee/shared/creator-studio/OpenChannel";
import { StudioLink, useStudio } from "@peebee/shared/creator-studio/runtime";
import { useMyChannel } from "@peebee/shared/creator-studio/useMyChannel";
import { useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";
import { BottomDrawer } from "../BottomDrawer";

/** Generic Stream Studio Home landing page: quick stats, earnings, Create tiles, and Manage links. */
export default function StudioHome() {
  const { api } = useStudio();
  const router = useRouter();
  const { channel, config, loading, error, reload } = useMyChannel();
  const [earnings, setEarnings] = useState<{ availableUgx: number; members: number } | null>(null);
  const [inReview, setInReview] = useState(0);
  const [upcoming, setUpcoming] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [shared, setShared] = useState(false);
  const live = !!config?.live?.enabled;
  const broadcasts = !!(config?.live?.broadcastsEnabled || config?.live?.premieresEnabled);
  const paid = !!(config?.monetization?.enabled || config?.rewards?.enabled);

  useEffect(() => {
    if (!channel) return;
    let active = true;
    if (paid || config?.causes?.enabled) api.creatorEarnings().then((r) => { if (active) setEarnings(r); }).catch(() => { if (active) setEarnings(null); });
    api.myPosts().then((r) => { if (active) setInReview(r.posts.filter((p) => p.status === "review").length); }).catch(() => undefined);
    if (broadcasts) api.myAirings().then((r) => { if (active) setUpcoming(r.airings.filter((a) => a.status !== "ended").length); }).catch(() => undefined);
    return () => { active = false; };
  }, [api, channel, config, paid, broadcasts]);

  useRegisterNavPrimaryAction(error && !config ? { tone: "gold", label: "Try again", icon: RefreshCw, onClick: () => reload() } : null);

  if (loading) {
    return (
      <div className="sth-skel" aria-busy="true" aria-label="Loading Stream Studio">
        <span className="sth-skel-bar" />
        <span className="sth-skel-head" />
        <div className="sth-skel-grid"><span /><span /><span /><span /></div>
      </div>
    );
  }
  if (error && !config) {
    return (
      <div className="sth-home">
        <CsNotice tone="error" icon={<WifiOff />}>{error}</CsNotice>
        <div className="cs-empty-card">
          <span className="cs-empty-ico" aria-hidden><Clapperboard /></span>
          <b>Stream Studio is unavailable right now</b>
          <button type="button" onClick={() => reload()} className="cs-btn cs-btn--gold"><RefreshCw aria-hidden />Try again</button>
        </div>
      </div>
    );
  }
  if (!channel) return config ? <OpenChannel config={config} onOpened={reload} /> : null;

  async function shareChannel() {
    const url = `${window.location.origin}/c/${channel!.handle}`;
    try {
      if (navigator.share) await navigator.share({ title: channel!.displayName, url });
      else await navigator.clipboard.writeText(url);
      setShared(true);
      setTimeout(() => setShared(false), 1800);
    } catch { /* user cancelled share */ }
  }

  const createTiles: Array<{ id: string; label: string; icon: ReactNode; href?: string; onClick?: () => void; badge?: number; tone?: "live" }> = [
    { id: "post", label: "Post", icon: <Plus aria-hidden />, href: "/studio/new" },
    ...(live ? [{ id: "live", label: "Go Live", icon: <Radio aria-hidden />, href: "/live", tone: "live" as const }] : []),
    ...(broadcasts ? [{ id: "broadcasts", label: "Broadcast", icon: <Tv aria-hidden />, href: "/studio/broadcast", badge: upcoming }] : []),
    { id: "attach", label: "Attach to stream", icon: <Paperclip aria-hidden />, onClick: () => setAttachOpen(true) },
  ];

  return (
    <div className="sth-home">
      {channel.postCount === 0 && (
        <div className="sth-open-banner" role="status">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden />
          <span>Your channel is open</span>
          <button type="button" onClick={() => void shareChannel()} className="sth-open-share"><Share2 aria-hidden />{shared ? "Copied" : "Share"}</button>
        </div>
      )}

      <dl className="grid grid-cols-3 gap-2.5" aria-label="Studio overview">
        <div className="cs-wstat text-center"><dt className="text-xs font-semibold text-ink-500">Followers</dt><dd className="mt-1 text-xl font-extrabold text-ink tabular-nums">{compactNumber(channel.followerCount)}</dd></div>
        <div className="cs-wstat text-center"><dt className="text-xs font-semibold text-ink-500">Content</dt><dd className="mt-1 text-xl font-extrabold text-ink tabular-nums">{compactNumber(channel.postCount)}</dd></div>
        <div className="cs-wstat text-center"><dt className="text-xs font-semibold text-ink-500">Members</dt><dd className="mt-1 text-xl font-extrabold text-ink tabular-nums">{earnings ? compactNumber(earnings.members) : "–"}</dd></div>
      </dl>

      {earnings && paid && (
        <StudioLink href="/studio/money" className="sth-earn" aria-label={`Earnings ${ugx(earnings.availableUgx)}`}>
          <span className="sth-earn-ico"><HandCoins aria-hidden /></span>
          <span className="sth-earn-label">Earnings</span>
          <span className="sth-earn-amt">{ugx(earnings.availableUgx)}</span>
          <ChevronRight aria-hidden />
        </StudioLink>
      )}

      {channel.status === "suspended" && <CsNotice tone="error">Channel suspended</CsNotice>}
      {inReview > 0 && (
        <StudioLink href="/studio/posts" className="sth-review-pill">
          <Clock aria-hidden /><span>{inReview} in review</span>
        </StudioLink>
      )}

      <section aria-labelledby="studio-create">
        <h2 id="studio-create" className="sth-sec"><Radio aria-hidden />Create</h2>
        <ul className="sth-grid">
          {createTiles.map((tile) => {
            const body = <>
              <span className="sth-tile-ico">{tile.icon}</span>
              <span className="sth-tile-label">{tile.label}</span>
              {!!tile.badge && <span className="sth-badge" aria-label={`${tile.badge} upcoming`}>{tile.badge}</span>}
            </>;
            const cls = `sth-tile${tile.tone === "live" ? " sth-tile--live" : ""}`;
            return <li key={tile.id}>{tile.href ? <StudioLink href={tile.href} className={cls}>{body}</StudioLink> : <button type="button" className={cls} onClick={tile.onClick} aria-haspopup="dialog">{body}</button>}</li>;
          })}
        </ul>
      </section>

      <section aria-labelledby="studio-manage">
        <h2 id="studio-manage" className="sth-sec"><Clapperboard aria-hidden />Manage</h2>
        <div className="grid gap-2.5">
          <StudioLink href="/studio/profile" className="sth-result">
            <span className="sth-result-ico" aria-hidden><Clapperboard /></span>
            <span className="sth-result-copy"><b>Channel</b><small>Branding, details & video accounts</small></span>
            <span className="sth-result-chev" aria-hidden><ChevronRight /></span>
          </StudioLink>
          <StudioLink href="/studio/members" className="sth-result">
            <span className="sth-result-ico" aria-hidden><Users /></span>
            <span className="sth-result-copy"><b>Members</b><small>Subscribers & membership tiers</small></span>
            <span className="sth-result-chev" aria-hidden><ChevronRight /></span>
          </StudioLink>
          <StudioLink href="/studio/posts" className="sth-result">
            <span className="sth-result-ico" aria-hidden><Library /></span>
            <span className="sth-result-copy"><b>Content</b><small>Library, drafts, scheduled & archive</small></span>
            <span className="sth-result-chev" aria-hidden><ChevronRight /></span>
          </StudioLink>
        </div>
      </section>

      <BottomDrawer isOpen={attachOpen} onClose={() => setAttachOpen(false)} title="Attach to stream">
        <div className="sth-sheet">
          <div className="sth-pair">
            <button type="button" className="sth-choice" onClick={() => { setAttachOpen(false); router.push("/studio/new?type=video&attach=1"); }}>
              <span className="sth-choice-ico" aria-hidden><Video /></span>
              <span>Video</span>
            </button>
            {live && (
              <button type="button" className="sth-choice sth-choice--primary" onClick={() => { setAttachOpen(false); router.push("/live"); }}>
                <span className="sth-choice-ico sth-choice-ico--live" aria-hidden><Radio /></span>
                <span>Live stream</span>
              </button>
            )}
          </div>
        </div>
      </BottomDrawer>
    </div>
  );
}
