"use client";
import { Bell, ChevronRight, Receipt, DoorOpen, Grid2X2, LockKeyhole, UserCheck, Users } from "lucide-react";
import { useState } from "react";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../../lib/nav-primary-action";
import { useRegisterClarionHeader } from "../clarion-header-context";
import { PbChoiceCard } from "../../ui/PeebeeControls";
import { Sheet, Thumb } from "./GroupBits";
import { admissionLabels, timeAgo, type GroupInvite, type GroupNotification, type GroupSummary } from "./model";

export type GroupFilter = "all" | "open" | "approval";
const FILTERS: { value: GroupFilter; label: string }[] = [{ value: "all", label: "All" }, { value: "open", label: "Open" }, { value: "approval", label: "Approval" }];

export function stateLabel(g: GroupSummary) {
  return g.my_status === "active" ? "Member" : g.my_status === "pending" ? (g.admission === "private" ? "Invitation" : "Waiting for approval") : g.my_status === "removed" ? "Unavailable" : g.admission === "approval" ? "Ask to join" : "Free to join";
}

export function GroupsHome({ groups, myGroups, loading, loadingMore, hasMore, onLoadMore, search, setSearch, filter, setFilter, onOpen, onCreate, onReceipts, invites = [], notifications = [], unreadCount = 0, onAcceptInvite, onDeclineInvite, onOpenAlerts, onOpenNotification }: {
  groups: GroupSummary[]; myGroups?: GroupSummary[]; loading: boolean; loadingMore?: boolean; hasMore?: boolean; onLoadMore?: () => void; search: string; setSearch: (q: string) => void; filter: GroupFilter; setFilter: (f: GroupFilter) => void; onOpen: (g: GroupSummary) => void; onCreate?: () => void; onReceipts: () => void;
  invites?: GroupInvite[]; notifications?: GroupNotification[]; unreadCount?: number;
  onAcceptInvite?: (groupId: string) => void; onDeclineInvite?: (groupId: string) => void; onOpenAlerts?: () => void; onOpenNotification?: (n: GroupNotification) => void;
}) {
  const [sheet, setSheet] = useState<"filter" | "alerts" | null>(null);
  const q = search.trim().toLowerCase();
  const matches = (g: GroupSummary) => (!q || (g.name + " " + g.description).toLowerCase().includes(q)) && (filter === "all" || g.admission === filter);
  const shown = groups.filter(matches);
  const mineSource = myGroups ?? groups;
  const mine = mineSource.filter(g => g.my_status === "active" && matches(g));
  const pending = mineSource.filter(g => g.my_status === "pending" && !invites.some(i => i.group_id === g.id));
  const discover = shown.filter(g => !g.my_status);
  const alertCount = unreadCount + invites.length + pending.length;
  useRegisterClarionHeader({
    tabs: FILTERS.map(f => ({ id: f.value, label: f.label, icon: f.value === "all" ? <Grid2X2 size={16} aria-hidden /> : undefined })),
    activeTab: filter,
    onSelectTab: id => setFilter(id as GroupFilter),
    onOpenFilter: () => setSheet("filter"),
    filterCount: filter !== "all" ? 1 : 0,
    filterAriaLabel: "Filter groups",
    createAction: onCreate ? { label: "Create group", onClick: onCreate } : null,
    notifications: { count: alertCount, label: "Invitations and requests", onClick: () => { setSheet("alerts"); onOpenAlerts?.(); } },
  });
  useRegisterNavPrimaryAction(sheet === "filter" ? { label: "Show " + (mine.length + discover.length), actionsLabel: "Group filter actions", icon: ChevronRight, onClick: () => setSheet(null), companion: { label: "Clear", onClick: () => { setFilter("all"); setSearch(""); } } } : sheet === "alerts" ? { label: "Done", icon: ChevronRight, onClick: () => setSheet(null) } : null, 4);
  useRegisterNavBack(!!sheet, () => setSheet(null), 4);
  return <section className="gx gx-home" aria-label="Groups" data-groups-screen="home">
    {loading ? <div role="status" aria-label="Loading groups" className="gx-sec"><div className="gx-skel" style={{ height: 24, width: 140 }} /><div className="gx-bleed">{[0, 1, 2].map(i => <div key={i} className="gx-skel" style={{ flex: "none", width: 136, height: 132 }} />)}</div><div className="gx-skel" style={{ height: 240 }} /><div className="gx-skel" style={{ height: 240 }} /></div> : <>
      {mine.length > 0 && <section className="gx-sec" aria-label="Your groups"><h2 className="gx-h2">Your groups</h2>
        <div className="gx-bleed" role="list" aria-label="Your groups list">{mine.map(g => <button key={g.id} role="listitem" type="button" className="gx-mini" onClick={() => onOpen(g)} aria-label={g.name}><Thumb cover={g.cover} name={g.name} /><b>{g.name}</b></button>)}</div></section>}
      {discover.length > 0 && <section className="gx-sec" aria-label="Discover groups"><h2 className="gx-h2">Discover</h2>
        <div className="gx-discover gx-sec">{discover.map(g => <button key={g.id} type="button" className="gx-gcard" aria-label={g.name} onClick={() => onOpen(g)}>
          <div className="im"><Thumb cover={g.cover} name={g.name} /><span className="gx-pill gx-pill--glass">{g.admission === "private" ? <LockKeyhole size={14} aria-hidden /> : g.admission === "approval" ? <UserCheck size={14} aria-hidden /> : <DoorOpen size={14} aria-hidden />}{admissionLabels[g.admission]}</span></div>
          <div className="bd"><div className="gx-sp"><h3>{g.name}</h3>{g.description && <p>{g.description}</p>}</div><ChevronRight size={22} aria-hidden /></div>
        </button>)}</div>
        {hasMore && onLoadMore && <button type="button" className="pb-btn" disabled={loadingMore} onClick={onLoadMore}>{loadingMore ? "Loading…" : "Load more groups"}</button>}
      </section>}
      {!mine.length && !discover.length && <div className="gx-empty"><span className="pb-ico"><Users size={32} aria-hidden /></span><h2>{q || filter !== "all" ? "No groups found" : "No groups yet"}</h2>{(q || filter !== "all") && <button type="button" className="pb-btn" onClick={() => { setSearch(""); setFilter("all"); }}>Clear search</button>}</div>}
    </>}
    <Sheet open={sheet === "filter"} title="Filter groups" onClose={() => setSheet(null)}>
      <p className="pb-label">Who can join</p>
      <div className="gx-tiles gx-tiles--3">{([["all", "Any"], ["open", "Open"], ["approval", "Approval"]] as const).map(([v, l]) => <PbChoiceCard key={v} layout="compact" title={l} selected={filter === v} onSelect={() => setFilter(v)} />)}</div>
    </Sheet>
    <Sheet open={sheet === "alerts"} title="Invitations and requests" onClose={() => setSheet(null)}>
      {invites.length > 0 && <div className="pb-list">{invites.map(inv => <div key={inv.group_id} className="gx-card" style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <Thumb cover={inv.cover ?? null} name={inv.group_name} className="gx-thumb--sq" />
        <div className="gx-sp"><span className="gx-t">{inv.group_name}</span><br /><span className="gx-s">Invited by {inv.inviter_name ?? "Admin"}</span></div>
        <button type="button" className="pb-btn" onClick={() => onDeclineInvite?.(inv.group_id)}>Decline</button>
        <button type="button" className="pb-btn pb-btn--gold" onClick={() => { setSheet(null); onAcceptInvite?.(inv.group_id); }}>Join</button>
      </div>)}</div>}
      {pending.length > 0 && <div className="pb-list">{pending.map(g => <button key={g.id} type="button" className="gx-card gx-card--button" onClick={() => { setSheet(null); onOpen(g); }}><Thumb cover={g.cover} name={g.name} className="gx-thumb--sq" /><span className="gx-sp"><span className="gx-t">{g.name}</span><br /><span className="gx-s">{stateLabel(g)}</span></span><ChevronRight size={20} aria-hidden /></button>)}</div>}
      {notifications.length > 0 && <div className="pb-list">{notifications.map(n => <button key={n.id} type="button" className="gx-card gx-card--button" onClick={() => { setSheet(null); onOpenNotification?.(n); }}>
        <span className="gx-sp"><span className="gx-t">{n.group_name}</span><br /><span className="gx-s">{n.actor_name ? `${n.actor_name} · ` : ""}{n.type.replace(/_/g, " ")} · {timeAgo(n.created_at)}</span></span>
        {!n.read_at && <span aria-label="Unread" style={{ width: 8, height: 8, borderRadius: 99, background: "var(--gold, #d4af37)", flex: "none" }} />}
        <ChevronRight size={20} aria-hidden />
      </button>)}</div>}
      {!invites.length && !pending.length && !notifications.length && <div className="gx-empty"><span className="pb-ico"><Bell size={30} aria-hidden /></span><h2>Nothing waiting</h2></div>}
      <button type="button" className="gx-card gx-card--button" onClick={() => { setSheet(null); onReceipts(); }}><span className="pb-ico pb-ico--grey"><Receipt size={22} aria-hidden /></span><span className="gx-sp gx-t">Receipts</span><ChevronRight size={20} aria-hidden /></button>
    </Sheet>
  </section>;
}
