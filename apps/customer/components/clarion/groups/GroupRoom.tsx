"use client";
import { BarChart3, ChevronRight, Crown, PiggyBank, Ellipsis, Flag, Gift, Heart, LockKeyhole, LogOut, Megaphone, MessageCircle, Newspaper, Pin, Receipt, RefreshCw, Settings, Share2, Star, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { PbProgress } from "../../ui/PeebeeControls";
import { RelatedDeliveryProjects } from "../RelatedDeliveryProjects";
import { GroupImage } from "../GroupPhotoPicker";
import { Avatar, MemberStack, Thumb } from "./GroupBits";
import { GroupTopicsChat, type TopicsCta } from "./GroupTopics";
import { admissionLabels, kindLabels, offerLeft, pollOptions, roleLabels, tierLabels, type Detail, type Post, type Target } from "./model";

export type RoomView = "chat" | "posts" | "members" | "circles" | "more";
/** GET /clarion/groups/:id/tier (migration 0380). */
export type GroupTier = { schemaReady: boolean; groupTier: string; billingStatus: string; paymentsEnabled?: boolean; ownedCircle: { circleId: string; circleName: string; status: string; acceptedRules: boolean } | null };
type Handlers = {
  openOffer: (p: Post) => void; openPoll: (p: Post, option?: number) => void; openComments: (id: string) => void; openActions: (t: Target) => void; toggleLike: (p: Post) => void;
  share: () => void; openMembers: () => void; openMembership: () => void; openManage: () => void; openReports: () => void; openInvite: () => void; openReceipts: () => void;
  leave: () => void; refresh: () => void; releaseHeld: (postId: string) => void; quickMessage: (text: string) => void;
};

export function GroupRoom({ detail, view, message, setMessage, busy, moderator, owner, h, suspended = false, onTopicsMode, onTopicsCta, onThread, tier, goPro, acceptCircleRules }: { detail: Detail; view: RoomView; setView?: (v: RoomView) => void; message: string; setMessage: (m: string) => void; busy: boolean; moderator: boolean; owner: boolean; h: Handlers; suspended?: boolean; onTopicsMode?: (on: boolean) => void; onTopicsCta?: (cta: TopicsCta) => void; onThread?: (open: boolean) => void; tier?: GroupTier | null; goPro?: () => void; acceptCircleRules?: () => void }) {
  const { group, me } = detail;
  const activeMembers = detail.members.filter(m => m.status === "active");
  const offers = detail.posts.filter(p => p.kind === "offer");
  const canAct = (detail.policy.reportsReady || moderator);
  const isPro = tier?.groupTier === "pro";
  const more = (t: Target, label: string) => canAct ? <button type="button" className="more" aria-label={label} onClick={() => h.openActions(t)}><Ellipsis size={20} aria-hidden /></button> : null;
  // The header is only the group: picture, name (cut short with …), the Pro badge and the member count. The Group's own bottom menu switches views.
  return <article className="gx gx-room" aria-labelledby="group-title" data-groups-screen={"room-" + view}>
    <header className="gx-hd gx-hd--group">
      <Thumb cover={group.cover} name={group.name} />
      <div className="gx-sp gx-hd-txt"><div className="gx-hd-name"><h1 id="group-title">{group.name}</h1>{isPro && <span className="gx-pro" aria-label="Groups Pro"><Crown size={12} aria-hidden />Pro</span>}</div>
        <span className="gx-s">{activeMembers.length ? activeMembers.length + (activeMembers.length === 1 ? " member" : " members") : tierLabels[me.tier] + " · " + roleLabels[me.role]}</span></div>
    </header>
    {view === "chat" && detail.heldReservations?.map(pid => <div key={pid} className="gx-pend"><Gift size={22} aria-hidden /><span className="gx-sp gx-t">Held item</span><button type="button" className="pb-btn" disabled={busy} onClick={() => h.releaseHeld(pid)}>Cancel reservation</button></div>)}
    {view === "chat" && <GroupTopicsChat key={group.id} groupId={group.id} meId={me.user_id} suspended={suspended} canReport={canAct} openActions={h.openActions} onModeChange={on => onTopicsMode?.(on)} onCta={onTopicsCta} onThread={onThread}
      listExtras={offers.length ? <>{offers.map(p => <button key={p.id} type="button" className="gx-pin" aria-label={"Pinned offer: " + p.title} onClick={() => h.openOffer(p)}><span className="pb-ico"><Pin size={22} aria-hidden /></span><span className="gx-sp"><span className="gx-t">{p.title}</span><br /><span className="gx-s">{p.my_reservation === "reserved" ? "Reserved for you" : offerLeft(p) + " left"}</span></span><ChevronRight size={22} aria-hidden /></button>)}</> : null}
      fallback={<section className="gx-sec" aria-label="Group chat">
      {offers.map(p => <button key={p.id} type="button" className="gx-pin" aria-label={"Pinned offer: " + p.title} onClick={() => h.openOffer(p)}><span className="pb-ico"><Pin size={22} aria-hidden /></span><span className="gx-sp"><span className="gx-t">{p.title}</span><br /><span className="gx-s">{p.my_reservation === "reserved" ? "Reserved for you" : offerLeft(p) + " left"}</span></span><ChevronRight size={22} aria-hidden /></button>)}
      {!detail.messages.length ? <div className="gx-empty"><span className="pb-ico"><MessageCircle size={32} aria-hidden /></span><h2>Say hello</h2><div className="gx-quick">{["Hello all!", "When do we meet?", "Welcome!"].map(t => <button key={t} type="button" className="pb-chip" onClick={() => h.quickMessage(t)}>{t}</button>)}</div></div>
        : <ul className="gx-chat" aria-live="polite">{[...detail.messages].reverse().map(m => { const mine = m.user_id === me.user_id; return <li key={m.id} className={"gx-msg" + (mine ? " me" : "")}>{!mine && <Avatar name={m.author_name} size="sm" />}<div className="bb">{!mine && <b>{m.author_name ?? "Member"}</b>}{m.body}</div>{!mine && more({ kind: "message", targetId: m.id }, "Message options")}</li>; })}</ul>}
      <form className="gx-composer" onSubmit={e => e.preventDefault()}><label htmlFor="group-message" className="sr-only">Message the group</label><textarea id="group-message" rows={1} placeholder="Message" value={message} maxLength={1000} onChange={e => setMessage(e.target.value)} /></form>
    </section>} />}
    {view === "posts" && <section className="gx-sec" aria-label="Posts and polls">
      {!detail.posts.length && <div className="gx-empty"><span className="pb-ico"><Newspaper size={32} aria-hidden /></span><h2>No posts yet</h2></div>}
      {detail.posts.map(p => <PostCard key={p.id} p={p} busy={busy} h={h} canShare={group.admission !== "private"} menu={more({ kind: "post", targetId: p.id }, "Post options")} />)}
    </section>}
    {view === "members" && <section className="gx-sec" aria-label="Members">
      {activeMembers.length ? <ul className="gx-mlist">{activeMembers.slice(0, 30).map(m => <li key={m.user_id} className="gx-mrow"><Avatar name={m.member_name} size="lg" /><span className="gx-sp"><span className="gx-t gx-ttl">{m.member_name ?? "Member"}</span><span className="gx-s">{roleLabels[m.role]}</span></span></li>)}</ul>
        : <div className="gx-empty"><span className="pb-ico"><Users size={32} aria-hidden /></span><h2>Members are hidden</h2></div>}
      <div className="pb-list">
        <InfoRow icon={<Users size={22} aria-hidden />} label="All members" onClick={h.openMembers} />
        {moderator && detail.policy.reportsReady && <InfoRow icon={<Flag size={22} aria-hidden />} label="Reports" onClick={h.openReports} />}
      </div>
    </section>}
    {view === "circles" && <section className="gx-sec" aria-label="Circles">
      {tier?.ownedCircle ? (tier.ownedCircle.acceptedRules || !acceptCircleRules ? <a className="gx-card gx-card--button gx-c14" href={"/clarion/circles?open=" + encodeURIComponent(tier.ownedCircle.circleId)}>
          <span className="pb-ico"><PiggyBank size={24} aria-hidden /></span>
          <span className="gx-sp"><span className="gx-t gx-ttl">{tier.ownedCircle.circleName}</span><span className="gx-pill">Rules accepted</span></span>
          <ChevronRight size={20} aria-hidden /></a>
        : <button type="button" className="gx-card gx-card--button gx-c14" disabled={busy} onClick={acceptCircleRules}>
          <span className="pb-ico"><PiggyBank size={24} aria-hidden /></span>
          <span className="gx-sp"><span className="gx-t gx-ttl">{tier.ownedCircle.circleName}</span><span className="gx-pill gx-pill--gold">Accept rules</span></span>
          <ChevronRight size={20} aria-hidden /></button>)
        : <div className="gx-empty"><span className="pb-ico"><PiggyBank size={32} aria-hidden /></span><h2>No circle yet</h2>
          <p className="gx-s">{!tier?.schemaReady ? "Circles for groups are coming soon." : owner ? group.admission === "open" ? "Switch to Approval or Private to start one." : "Start a savings circle for this group." : "Your leaders can start one."}</p></div>}
    </section>}
    {view === "more" && <section className="gx-sec" aria-label={isPro ? "Pro" : "Manage"}>
      {isPro ? <>
        <div className="gx-card gx-c14"><span className="pb-ico"><Crown size={24} aria-hidden /></span><span className="gx-sp"><span className="gx-t">Groups Pro</span><span className="gx-s">{tier?.paymentsEnabled ? (tier.billingStatus === "active" ? "Active" : tier.billingStatus) : "Free during rollout"}</span></span></div>
        <div className="pb-list">{["Readiness", "Passbook", "Cashbook", "PIN"].map(label => <div key={label} className="gx-card" aria-disabled="true"><span className="pb-ico pb-ico--grey"><LockKeyhole size={22} aria-hidden /></span><span className="gx-sp gx-t">{label}</span><span className="gx-s">Soon</span></div>)}</div>
      </> : owner && tier?.schemaReady && goPro ? <div className="pb-list"><InfoRow icon={<Crown size={22} aria-hidden />} label="Go Pro" sub="Cashbook, Passbook, PIN" onClick={goPro} /></div> : null}
      {group.description && <p className="gx-lead">{group.description}</p>}
      <div className="gx-tiles gx-tiles--3"><div className="gx-tile"><small>Members</small><b>{activeMembers.length || "—"}</b></div><div className="gx-tile"><small>Join</small><b>{admissionLabels[group.admission]}</b></div><div className="gx-tile"><small>You</small><b>{tierLabels[me.tier]}</b></div></div>
      <div className="pb-list">
        {owner && <InfoRow icon={<Settings size={22} aria-hidden />} label="Manage" onClick={h.openManage} />}
        {detail.billingAvailable && <InfoRow icon={<Star size={22} aria-hidden />} label="Membership" sub={tierLabels[me.tier]} onClick={h.openMembership} />}
        {moderator && detail.policy.profilesReady && <InfoRow icon={<UserPlus size={22} aria-hidden />} label="Invite" onClick={h.openInvite} />}
        {group.admission !== "private" && <InfoRow icon={<Share2 size={22} aria-hidden />} label="Share" onClick={h.share} />}
        <InfoRow icon={<Receipt size={22} aria-hidden />} label="Receipts" onClick={h.openReceipts} />
        <InfoRow icon={<RefreshCw size={22} aria-hidden />} label="Refresh" onClick={h.refresh} />
        {!owner && <InfoRow icon={<LogOut size={22} aria-hidden />} label="Leave" danger onClick={h.leave} />}
      </div>
      <RelatedDeliveryProjects kind="group" targetId={group.id} />
    </section>}
  </article>;
}

function InfoRow({ icon, label, sub, onClick, danger }: { icon: ReactNode; label: string; sub?: string; onClick: () => void; danger?: boolean }) {
  return <button type="button" className="gx-card gx-card--button" onClick={onClick}><span className={"pb-ico " + (danger ? "pb-ico--red" : "pb-ico--grey")}>{icon}</span><span className="gx-sp gx-t">{label}</span>{sub && <span className="gx-s">{sub}</span>}<ChevronRight size={20} aria-hidden /></button>;
}

const kindIcon = { article: Newspaper, announcement: Megaphone, poll: BarChart3, offer: Gift } as const;
const pickupLabel = (p: Post) => [p.pickup_date, p.pickup_time ? p.pickup_time[0].toUpperCase() + p.pickup_time.slice(1) : ""].filter(Boolean).join(" · ");
function PostCard({ p, busy, h, menu, canShare }: { p: Post; busy: boolean; h: Handlers; menu: ReactNode; canShare: boolean }) {
  const Icon = kindIcon[p.kind];
  const options = pollOptions(p), total = p.poll_results?.reduce((s, r) => s + r.votes, 0) ?? 0, voted = p.my_vote !== null;
  const left = offerLeft(p), soldOut = p.my_reservation !== "reserved" && p.offer_reserved >= (p.offer_quantity ?? 0);
  const pickup = p.kind === "offer" ? pickupLabel(p) : "";
  return <article className="gx-card gx-post" aria-label={p.title}>
    <div className="gx-row"><Avatar name={p.author_name} /><div className="gx-sp"><div className="gx-t">{p.author_name ?? "Member"}</div><div className="gx-s gx-row" style={{ gap: 6 }}><Icon size={14} aria-hidden />{kindLabels[p.kind]}{p.visibility_tier !== "free" && <><LockKeyhole size={14} aria-label="Members only" />{tierLabels[p.visibility_tier as "standard"]}</>}</div></div>{p.visibility_tier === "vip" && <span className="gx-pill gx-pill--gold"><Crown size={14} aria-hidden />VIP</span>}{menu}</div>
    {p.thumbnail && <GroupImage src={p.thumbnail} alt="" className="ph" />}
    <h3>{p.title}</h3>
    {p.body && <p className="body">{p.body}</p>}
    {p.kind === "poll" && <div className="pb-list" role="group" aria-label="Poll options">{options.map((o, i) => { const votes = p.poll_results?.find(x => x.option === i)?.votes ?? 0, pct = total ? Math.round(votes / total * 100) : 0; return <button key={i} type="button" className="gx-opt" aria-pressed={p.my_vote === i} disabled={busy || voted} onClick={() => h.openPoll(p, i)}>{voted && <i style={{ width: pct + "%" }} />}<span>{o}</span>{voted && <span>{pct}%</span>}</button>; })}{voted && <p role="status" className="gx-s">Vote recorded.</p>}</div>}
    {p.kind === "offer" && <div className="gx-sec">{pickup && <p className="gx-s">Pick-up: {pickup}</p>}<div className="gx-row"><span className="gx-sp gx-t">{left} left</span><span className="gx-s">of {p.offer_quantity ?? 0}</span></div><PbProgress value={left} max={Math.max(1, p.offer_quantity ?? 0)} label="Items left" /><button type="button" className={"pb-btn" + (p.my_reservation === "reserved" ? "" : " pb-btn--gold")} disabled={busy || soldOut} onClick={() => h.openOffer(p)}>{p.my_reservation === "reserved" ? "Cancel reservation" : soldOut ? "All reserved" : "Reserve one"}</button></div>}
    <div className="gx-acts"><button type="button" aria-pressed={!!p.liked_by_me} onClick={() => h.toggleLike(p)}><Heart size={18} fill={p.liked_by_me ? "currentColor" : "none"} aria-hidden />{p.like_count ?? 0}</button><button type="button" onClick={() => h.openComments(p.id)}><MessageCircle size={18} aria-hidden />Comments</button>{canShare && <button type="button" onClick={h.share}><Share2 size={18} aria-hidden />Share</button>}</div>
  </article>;
}
