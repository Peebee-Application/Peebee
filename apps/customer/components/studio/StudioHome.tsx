"use client";

import { BadgeCheck, ChevronRight, Clapperboard, HandCoins, Paperclip, Plus, Radio, Tv, Video } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { Avatar } from "@peebee/shared/creator-studio/display";
import { compactNumber, ugx } from "@peebee/shared/creator-studio/format";
import { OpenChannel } from "@peebee/shared/creator-studio/OpenChannel";
import { StudioLink, useStudio } from "@peebee/shared/creator-studio/runtime";
import { Notice } from "@peebee/shared/creator-studio/ui";
import { useMyChannel } from "@peebee/shared/creator-studio/useMyChannel";
import { BottomDrawer } from "../BottomDrawer";

/** Customer Studio home (Concept A, Clarion layout). The provider app keeps the shared home. */
export default function StudioHome() {
  const { api } = useStudio();
  const router = useRouter();
  const { channel, config, loading, error, reload } = useMyChannel();
  const [earnings, setEarnings] = useState<{ availableUgx: number; members: number } | null>(null);
  const [inReview, setInReview] = useState(0);
  const [upcoming, setUpcoming] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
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

  if (loading) return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;
  if (error && !config) return <Notice tone="error">{error}</Notice>;
  if (!channel) return config ? <OpenChannel config={config} onOpened={reload} /> : null;

  const tiles: Array<{ id: string; label: string; icon: ReactNode; href?: string; onClick?: () => void; badge?: number; tone?: "live" }> = [
    { id: "post", label: "Create a post", icon: <Plus aria-hidden />, href: "/studio/new" },
    ...(live ? [{ id: "live", label: "Go live", icon: <Radio aria-hidden />, href: "/live", tone: "live" as const }] : []),
    ...(broadcasts ? [{ id: "broadcasts", label: "Broadcasts", icon: <Tv aria-hidden />, href: "/studio/broadcast", badge: upcoming }] : []),
    { id: "attach", label: "Attach to stream", icon: <Paperclip aria-hidden />, onClick: () => setAttachOpen(true) },
  ];

  return (
    <div className="sth-home">
      <section className="sth-profile" aria-label="Your channel">
        <div className="sth-id">
          <span className="sth-av"><Avatar name={channel.displayName} url={channel.avatarUrl} size={52} /></span>
          <div className="sth-id-copy">
            <p className="sth-name">{channel.displayName}{channel.verified && <BadgeCheck aria-label="Verified" />}</p>
            <p className="sth-handle">@{channel.handle}</p>
          </div>
          <StudioLink href={`/c/${channel.handle}`} className="sth-view">View</StudioLink>
        </div>
        <dl className="sth-stats">
          <div><dt>Followers</dt><dd>{compactNumber(channel.followerCount)}</dd></div>
          <div><dt>Posts</dt><dd>{compactNumber(channel.postCount)}</dd></div>
          <div><dt>Members</dt><dd>{earnings ? compactNumber(earnings.members) : "–"}</dd></div>
        </dl>
      </section>

      {earnings && paid && (
        <StudioLink href="/studio/money" className="sth-earn" aria-label={`Earnings ${ugx(earnings.availableUgx)}`}>
          <span className="sth-earn-ico"><HandCoins aria-hidden /></span>
          <span className="sth-earn-label">Earnings</span>
          <span className="sth-earn-amt">{ugx(earnings.availableUgx)}</span>
          <ChevronRight aria-hidden />
        </StudioLink>
      )}

      {channel.status === "suspended" && <Notice tone="error">Channel suspended</Notice>}
      {inReview > 0 && <StudioLink href="/studio/posts" className="block"><Notice tone="info">{inReview} in review</Notice></StudioLink>}

      <section aria-labelledby="studio-create">
        <h2 id="studio-create" className="sth-sec"><Clapperboard aria-hidden />Create</h2>
        <ul className="sth-grid">
          {tiles.map((tile) => {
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

      <BottomDrawer isOpen={attachOpen} onClose={() => setAttachOpen(false)} title="Attach to stream">
        <div className="sth-sheet">
          <div className="sth-pair">
            <button type="button" className="sth-choice" onClick={() => { setAttachOpen(false); router.push("/studio/new?type=video&attach=1"); }}><Video aria-hidden />Video</button>
            {live && <button type="button" className="sth-choice sth-choice--primary" onClick={() => { setAttachOpen(false); router.push("/live"); }}><Radio aria-hidden />Live stream</button>}
          </div>
        </div>
      </BottomDrawer>
    </div>
  );
}
