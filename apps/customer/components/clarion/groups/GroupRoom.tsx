"use client";
import { BarChart3, ChevronRight, Crown, Ellipsis, Flag, Gift, Heart, LockKeyhole, LogOut, Megaphone, MessageCircle, Newspaper, Pin, Receipt, RefreshCw, Settings, Share2, Star, UserPlus, Users } from "lucide-react";
import type { ReactNode } from "react";
import { PbProgress, PbSegmented } from "../../ui/PeebeeControls";
import { RelatedDeliveryProjects } from "../RelatedDeliveryProjects";
import { GroupImage } from "../GroupPhotoPicker";
import { Avatar, MemberStack, Thumb } from "./GroupBits";
import { admissionLabels, handoverLabels, kindLabels, offerLeft, pollOptions, pollPercentages, roleLabels, tierLabels, type Detail, type Post, type Target } from "./model";

export type RoomView = "chat" | "posts" | "info";
type Handlers = {
  openOffer: (p: Post) => void; openHandover?: (p: Post) => void; openPoll: (p: Post, option?: number) => void; openComments: (id: string) => void; openActions: (t: Target) => void; toggleLike: (p: Post) => void;
  share: () => void; openMembers: () => void; openMembership: () => void; openManage: () => void; openReports: () => void; openInvite: () => void; openReceipts: () => void;
  leave: () => void; refresh: () => void; releaseHeld: (postId: string) => void; quickMessage: (text: string) => void;
};

export function GroupRoom({ detail, view, setView, message, setMessage, busy, moderator, owner, h }: { detail: Detail; view: RoomView; setView: (v: RoomView) => void; message: string; setMessage: (m: string) => void; busy: boolean; moderator: boolean; owner: boolean; h: Handlers }) {
  const { group, me } = detail;
  const activeMembers = detail.members.filter(m => m.status === "active");
  const offers = detail.posts.filter(p => p.kind === "offer");
  const canAct = (detail.policy.reportsReady || moderator);
  const more = (t: Target, label: string) => canAct ? <button type="button" className="more" aria-label={label} onClick={() => h.openActions(t)}><Ellipsis size={20} aria-hidden /></button> : null;
  return <article className="gx gx-room" aria-labelledby="group-title" data-groups-screen={"room-" + view}>
    <header className="gx-hd">
      <Thumb cover={group.cover} name={group.name} />
      <div className="gx-sp"><h1 id="group-title">{group.name}</h1><div className="gx-row"><MemberStack members={detail.members} /><span className="gx-s">{activeMembers.length ? activeMembers.length + (activeMembers.length === 1 ? " member" : " members") : tierLabels[me.tier] + " · " + roleLabels[me.role]}</span></div></div>
      {owner ? <button type="button" className="gx-ib" aria-label="Manage group" onClick={h.openManage}><Settings size={22} /></button> : group.admission !== "private" && <button type="button" className="gx-ib" aria-label="Share group" onClick={h.share}><Share2 size={22} /></button>}
    </header>
    <PbSegmented label="Group channels" value={view} onChange={setView} options={[{ value: "chat", label: "Chat" }, { value: "posts", label: "Posts", count: detail.posts.length }, { value: "info", label: "Info" }]} />
    {view !== "info" && detail.heldReservations?.map(pid => <div key={pid} className="gx-pend"><Gift size={22} aria-hidden /><span className="gx-sp gx-t">Held item</span><button type="button" className="pb-btn" disabled={busy} onClick={() => h.releaseHeld(pid)}>Cancel reservation</button></div>)}
    {view === "chat" && <section className="gx-sec" aria-label="Group chat">
      {offers.map(p => <button key={p.id} type="button" className="gx-pin" aria-label={"Pinned offer: " + p.title} onClick={() => h.openOffer(p)}><span className="pb-ico"><Pin size={22} aria-hidden /></span><span className="gx-sp"><span className="gx-t">{p.title}</span><br /><span className="gx-s">{p.my_handover_status === "collected" ? "Collected" : p.my_reservation === "reserved" ? "Reserved for you" : offerLeft(p) + " left"}</span></span><ChevronRight size={22} aria-hidden /></button>)}
      {!detail.messages.length ? <div className="gx-empty"><span className="pb-ico"><MessageCircle size={32} aria-hidden /></span><h2>Say hello</h2><div className="gx-quick">{["Hello all!", "When do we meet?", "Welcome!"].map(t => <button key={t} type="button" className="pb-chip" onClick={() => h.quickMessage(t)}>{t}</button>)}</div></div>
        : <ul className="gx-chat" aria-live="polite">{[...detail.messages].reverse().map(m => { const mine = m.user_id === me.user_id; return <li key={m.id} className={"gx-msg" + (mine ? " me" : "")}>{!mine && <Avatar name={m.author_name} size="sm" />}<div className="bb">{!mine && <b>{m.author_name ?? "Member"}</b>}{m.body}</div>{!mine && more({ kind: "message", targetId: m.id }, "Message options")}</li>; })}</ul>}
      <form className="gx-composer" onSubmit={e => e.preventDefault()}><label htmlFor="group-message" className="sr-only">Message the group</label><textarea id="group-message" rows={1} placeholder="Message" value={message} maxLength={1000} onChange={e => setMessage(e.target.value)} /></form>
    </section>}
    {view === "posts" && <section className="gx-sec" aria-label="Posts and polls">
      {!detail.posts.length && <div className="gx-empty"><span className="pb-ico"><Newspaper size={32} aria-hidden /></span><h2>No posts yet</h2></div>}
      {detail.posts.map(p => <PostCard key={p.id} p={p} busy={busy} moderator={moderator} h={h} canShare={group.admission !== "private"} menu={more({ kind: "post", targetId: p.id }, "Post options")} />)}
    </section>}
    {view === "info" && <section className="gx-sec" aria-label="Group info">
      {group.description && <p className="gx-lead">{group.description}</p>}
      <div className="gx-tiles gx-tiles--3"><div className="gx-tile"><small>Members</small><b>{activeMembers.length || "—"}</b></div><div className="gx-tile"><small>Join</small><b>{admissionLabels[group.admission]}</b></div><div className="gx-tile"><small>You</small><b>{tierLabels[me.tier]}</b></div></div>
      {activeMembers.length > 0 && <div className="gx-sec"><h2 className="gx-h2">Members<button type="button" onClick={h.openMembers}>See all<ChevronRight size={16} aria-hidden /></button></h2><div className="gx-people">{activeMembers.slice(0, 12).map(m => <span key={m.user_id}><Avatar name={m.member_name} size="lg" /><b>{m.member_name ?? "Member"}</b></span>)}</div></div>}
      <div className="pb-list">
        {detail.billingAvailable && <InfoRow icon={<Star size={22} aria-hidden />} label="Membership" sub={tierLabels[me.tier]} onClick={h.openMembership} />}
        {moderator && !activeMembers.length && <InfoRow icon={<Users size={22} aria-hidden />} label="Members" onClick={h.openMembers} />}
        {moderator && detail.policy.profilesReady && <InfoRow icon={<UserPlus size={22} aria-hidden />} label="Invite members" onClick={h.openInvite} />}
        {moderator && detail.policy.reportsReady && <InfoRow icon={<Flag size={22} aria-hidden />} label="Reports" onClick={h.openReports} />}
        <InfoRow icon={<Receipt size={22} aria-hidden />} label="Receipts" onClick={h.openReceipts} />
        <InfoRow icon={<RefreshCw size={22} aria-hidden />} label="Refresh" onClick={h.refresh} />
        {!owner && <InfoRow icon={<LogOut size={22} aria-hidden />} label="Leave group" danger onClick={h.leave} />}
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
function PostCard({ p, busy, moderator, h, menu, canShare }: { p: Post; busy: boolean; moderator: boolean; h: Handlers; menu: ReactNode; canShare: boolean }) {
  const Icon = kindIcon[p.kind];
  const options = pollOptions(p), counts = options.map((_, i) => p.poll_results?.find(x => x.option === i)?.votes ?? 0), total = counts.reduce((s, n) => s + n, 0), pcts = pollPercentages(counts), voted = p.my_vote !== null;
  const left = offerLeft(p), soldOut = p.my_reservation !== "reserved" && p.offer_reserved >= (p.offer_quantity ?? 0);
  const collected = p.my_handover_status === "collected";
  const pickup = p.kind === "offer" ? pickupLabel(p) : "";
  return <article className="gx-card gx-post" aria-label={p.title}>
    <div className="gx-row"><Avatar name={p.author_name} /><div className="gx-sp"><div className="gx-t">{p.author_name ?? "Member"}</div><div className="gx-s gx-row" style={{ gap: 6 }}><Icon size={14} aria-hidden />{kindLabels[p.kind]}{p.visibility_tier !== "free" && <><LockKeyhole size={14} aria-label="Members only" />{tierLabels[p.visibility_tier as "standard"]}</>}</div></div>{p.visibility_tier === "vip" && <span className="gx-pill gx-pill--gold"><Crown size={14} aria-hidden />VIP</span>}{menu}</div>
    {p.thumbnail && <GroupImage src={p.thumbnail} alt="" className="ph" />}
    <h3>{p.title}</h3>
    {p.body && <p className="body">{p.body}</p>}
    {p.kind === "poll" && <div className="pb-list" role="group" aria-label="Poll options">{options.map((o, i) => { const votes = counts[i], pct = pcts[i]; return <button key={i} type="button" className="gx-opt" aria-pressed={p.my_vote === i} disabled={busy || voted} onClick={() => h.openPoll(p, i)}>{voted && <i style={{ width: pct + "%" }} />}<span>{o}</span>{voted && <span>{votes} · {pct}%</span>}</button>; })}{voted && <p role="status" className="gx-s">Vote recorded · {total} {total === 1 ? "vote" : "votes"}.</p>}</div>}
    {p.kind === "offer" && <div className="gx-sec">{pickup && <p className="gx-s">Pick-up: {pickup}</p>}{p.my_handover_status && <div className="gx-row"><span className={"gx-pill " + (collected ? "gx-pill--green" : p.my_handover_status === "ready" ? "gx-pill--gold" : "")}>{handoverLabels[p.my_handover_status]}</span>{p.pickup_location && <span className="gx-s">{p.pickup_location}</span>}</div>}<div className="gx-row"><span className="gx-sp gx-t">{left} left</span><span className="gx-s">of {p.offer_quantity ?? 0}{(p.offer_collected ?? 0) > 0 ? ` · ${p.offer_collected} collected` : ""}</span></div><PbProgress value={left} max={Math.max(1, p.offer_quantity ?? 0)} label="Items left" /><div className={moderator && h.openHandover ? "pb-pair" : undefined}><button type="button" className={"pb-btn" + (p.my_reservation === "reserved" || collected ? "" : " pb-btn--gold")} disabled={busy || soldOut || collected} onClick={() => h.openOffer(p)}>{collected ? "Collected" : p.my_reservation === "reserved" ? "Cancel reservation" : soldOut ? "All reserved" : "Reserve one"}</button>{moderator && h.openHandover && <button type="button" className="pb-btn" disabled={busy} onClick={() => h.openHandover?.(p)}>Handovers</button>}</div></div>}
    <div className="gx-acts"><button type="button" aria-pressed={!!p.liked_by_me} onClick={() => h.toggleLike(p)}><Heart size={18} fill={p.liked_by_me ? "currentColor" : "none"} aria-hidden />{p.like_count ?? 0}</button><button type="button" onClick={() => h.openComments(p.id)}><MessageCircle size={18} aria-hidden />Comments</button>{canShare && <button type="button" onClick={h.share}><Share2 size={18} aria-hidden />Share</button>}</div>
  </article>;
}
