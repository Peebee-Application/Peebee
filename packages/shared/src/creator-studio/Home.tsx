"use client";

import { BadgeCheck, HandCoins, PlusCircle, Radio, Tv } from "lucide-react";
import { useEffect, useState } from "react";
import { OpenChannel } from "./OpenChannel.js";
import { Button, Card, Notice, Stat } from "./ui.js";
import { useMyChannel } from "./useMyChannel.js";
import { Avatar } from "./display.js";
import { useStudio, StudioLink } from "./runtime.js";
import { compactNumber, ugx } from "./format.js";

export default function StudioHome() {
  const { api, provider } = useStudio();
  const { channel, config, loading, error, reload } = useMyChannel();
  const [earnings, setEarnings] = useState<{ availableUgx: number; members: number } | null>(null);
  const [counts, setCounts] = useState<{ review: number; drafts: number; scheduled: number }>({ review: 0, drafts: 0, scheduled: 0 });

  useEffect(() => {
    if (!channel) return;
    if (config?.monetization?.enabled || config?.rewards?.enabled || config?.causes?.enabled) api.creatorEarnings().then(setEarnings).catch(() => setEarnings(null));
    api.myPosts().then((r) => setCounts({ review: r.posts.filter((p) => p.status === "review").length, drafts: r.posts.filter((p) => p.status === "draft").length, scheduled: r.posts.filter((p) => p.status === "scheduled").length })).catch(() => undefined);
  }, [channel, config]);

  if (loading) return <div className="p-8 text-center text-sm text-ink-500" aria-busy="true">Loading…</div>;
  if (error && !config) return <Notice tone="error">{error}</Notice>;
  if (!channel) return config ? <OpenChannel config={config} onOpened={reload} /> : null;

  if (provider) {
    return (
      <div className="pv-stack">
        <div className="pv-home-head">
          <div className="pv-greeting">
            <p className="pv-date-eyebrow">Creator Studio</p>
            <h1 className="pv-title flex items-center gap-2">
              {channel.displayName}
              {channel.verified && <BadgeCheck className="h-6 w-6 shrink-0 text-gold" aria-label="Verified" />}
            </h1>
            <p className="pv-summary">@{channel.handle} · <StudioLink href={`/c/${channel.handle}`} className="pv-link">View channel</StudioLink></p>
          </div>
          <div className="pv-home-acts">
            {config?.live?.enabled && <StudioLink href="/live" className="pv-button"><Radio size={16} aria-hidden />Go live</StudioLink>}
            <StudioLink href="/studio/new" className="pv-button pv-button--primary"><PlusCircle size={16} aria-hidden />New post</StudioLink>
          </div>
        </div>

        <div className="pv-kpis pv-kpis--4" aria-label="Channel summary">
          <div className="pv-kpi pv-kpi--hero">
            <span className="pv-well"><HandCoins size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Creator earnings</span>
            <strong className="pv-kpi-value">{earnings ? ugx(earnings.availableUgx) : "–"}</strong>
            <span className="pv-kpi-sub">Available balance</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--gold"><BadgeCheck size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Followers</span>
            <strong className="pv-kpi-value">{compactNumber(channel.followerCount)}</strong>
            <span className="pv-kpi-sub">Channel audience</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--blue"><Tv size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Posts</span>
            <strong className="pv-kpi-value">{compactNumber(channel.postCount)}</strong>
            <span className="pv-kpi-sub">{counts.drafts} drafts · {counts.scheduled} scheduled</span>
          </div>
          <div className="pv-kpi">
            <span className="pv-well pv-well--green"><PlusCircle size={20} aria-hidden /></span>
            <span className="pv-kpi-label">Members</span>
            <strong className="pv-kpi-value">{earnings ? compactNumber(earnings.members) : "–"}</strong>
            <span className="pv-kpi-sub pv-kpi-sub--up">Channel members</span>
          </div>
        </div>

        {channel.status === "suspended" && <Notice tone="error">Your channel is suspended. Contact support for help.</Notice>}
        {counts.review > 0 && <Notice tone="info">{counts.review} post{counts.review === 1 ? " is" : "s are"} waiting for review before showing.</Notice>}

        <div className="pv-cols-main-side">
          <div className="pv-col">
            <div className="pv-card pv-rows">
              <StudioLink href="/studio/posts" className="pv-row">
                <span className="pv-well"><Tv size={20} aria-hidden /></span>
                <span className="pv-row-text"><strong>Your posts</strong><small>{counts.drafts} drafts · {counts.scheduled} scheduled</small></span>
                <span className="pv-chip pv-chip--gold">Manage</span>
              </StudioLink>
              {(config?.live?.broadcastsEnabled || config?.live?.premieresEnabled) && (
                <StudioLink href="/studio/broadcast" className="pv-row">
                  <span className="pv-well pv-well--blue"><Radio size={20} aria-hidden /></span>
                  <span className="pv-row-text"><strong>Broadcasts &amp; premieres</strong><small>Air your videos at a set time with everyone watching together</small></span>
                  <span className="pv-chip pv-chip--blue">Open</span>
                </StudioLink>
              )}
              {earnings && (config?.monetization?.enabled || config?.rewards?.enabled) && (
                <StudioLink href="/studio/money" className="pv-row">
                  <span className="pv-well pv-well--green"><HandCoins size={20} aria-hidden /></span>
                  <span className="pv-row-text"><strong>Money &amp; payouts</strong><small>{ugx(earnings.availableUgx)} available</small></span>
                  <span className="pv-chip pv-chip--approved">Open</span>
                </StudioLink>
              )}
            </div>
          </div>
          <div className="pv-col">
            <div className="pv-card pv-rows">
              <StudioLink href="/studio/profile" className="pv-row">
                <span className="pv-well"><BadgeCheck size={20} aria-hidden /></span>
                <span className="pv-row-text"><strong>Channel profile</strong><small>Profile &amp; video accounts</small></span>
              </StudioLink>
              {config?.monetization?.enabled && config.monetization.memberships && (
                <StudioLink href="/studio/members" className="pv-row">
                  <span className="pv-well pv-well--gold"><PlusCircle size={20} aria-hidden /></span>
                  <span className="pv-row-text"><strong>Memberships</strong><small>{earnings ? `${compactNumber(earnings.members)} members` : "Tiers & perks"}</small></span>
                </StudioLink>
              )}
            </div>
            <Button variant="plain" onClick={() => void reload()} className="w-full">Refresh</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="contents">
      <Card>
        <div className="flex items-center gap-4">
          <Avatar name={channel.displayName} url={channel.avatarUrl} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="flex items-center gap-1.5 truncate text-lg font-extrabold text-ink">{channel.displayName}{channel.verified && <BadgeCheck className="h-5 w-5 shrink-0 text-gold" aria-label="Verified" />}</h1>
            <p className="truncate text-sm text-ink-500">@{channel.handle}</p>
          </div>
          <StudioLink href={`/c/${channel.handle}`} className="shrink-0 rounded-full bg-[rgb(var(--surface-muted))] px-4 py-2 text-xs font-bold text-ink">View</StudioLink>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Followers" value={compactNumber(channel.followerCount)} />
          <Stat label="Posts" value={compactNumber(channel.postCount)} />
          <Stat label="Members" value={earnings ? compactNumber(earnings.members) : "–"} />
        </div>
      </Card>

      {channel.status === "suspended" && <Notice tone="error">Your channel is suspended. Contact support for help.</Notice>}
      {counts.review > 0 && <Notice tone="info">{counts.review} post{counts.review === 1 ? " is" : "s are"} waiting for review before showing.</Notice>}

      </div>
      <div className="contents">
      <StudioLink href="/studio/new" className="flex items-center gap-3 rounded-[28px] bg-gold p-5 text-ink-gold shadow-sm"><PlusCircle className="h-7 w-7" aria-hidden /><span><span className="block text-base font-extrabold">Create a post</span><span className="text-xs opacity-80">Video, pictures, a carousel, text or a poll</span></span></StudioLink>
      {(config?.live?.broadcastsEnabled || config?.live?.premieresEnabled) && <StudioLink href="/studio/broadcast" className="flex items-center gap-3 rounded-[28px] bg-[rgb(var(--surface-card))] p-5 shadow-sm"><Tv className="h-7 w-7 text-gold" aria-hidden /><span><span className="block text-base font-extrabold text-ink">Broadcasts and premieres</span><span className="text-xs text-ink-500">Air your videos at a set time, with everyone watching together</span></span></StudioLink>}
      {config?.live?.enabled && <StudioLink href="/live" className="flex items-center gap-3 rounded-[28px] bg-red-600 p-5 text-white shadow-sm"><Radio className="h-7 w-7" aria-hidden /><span><span className="block text-base font-extrabold">Go live</span><span className="text-xs opacity-85">Use your phone camera. Followers watch and comment.</span></span></StudioLink>}

      {earnings && (config?.monetization?.enabled || config?.rewards?.enabled) && (
        <StudioLink href="/studio/money" className="flex items-center gap-3 rounded-[28px] bg-[rgb(var(--surface-card))] p-5 shadow-sm">
          <HandCoins className="h-7 w-7 text-gold" aria-hidden />
          <span className="flex-1"><span className="block text-xs text-ink-500">Your earnings</span><span className="block text-xl font-extrabold text-ink">{ugx(earnings.availableUgx)}</span></span>
          <span className="text-sm font-bold text-gold">Open</span>
        </StudioLink>
      )}
      <div className="grid grid-cols-2 gap-3 text-sm font-bold text-ink">
        <StudioLink href="/studio/posts" className="rounded-[24px] bg-[rgb(var(--surface-card))] p-4 shadow-sm">Your posts{counts.drafts + counts.scheduled > 0 && <span className="mt-1 block text-xs font-medium text-ink-500">{counts.drafts} drafts · {counts.scheduled} scheduled</span>}</StudioLink>
        <StudioLink href="/studio/profile" className="rounded-[24px] bg-[rgb(var(--surface-card))] p-4 shadow-sm">Profile &amp; video accounts</StudioLink>
        {config?.monetization?.enabled && config.monetization.memberships && <StudioLink href="/studio/members" className="rounded-[24px] bg-[rgb(var(--surface-card))] p-4 shadow-sm">Memberships</StudioLink>}
      </div>
      <Button variant="plain" onClick={() => void reload()} className="w-full">Refresh</Button>
      </div>
    </div>
  );
}
