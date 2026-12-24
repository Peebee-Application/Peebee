"use client";
import { ChevronRight, Crown, Flag, Search, Settings, Star, UserCheck, Users, X } from "lucide-react";
import { PbBadge, PbCheckbox, PbChips, PbRadioGroup, PbSegmented } from "../../ui/PeebeeControls";
import { Avatar } from "./GroupBits";
import { roleLabels, roleRank, tierLabels, type Detail, type Member, type Report, type Role, type Tier } from "./model";

export type MemberTab = "all" | "admins" | "requests";

export function ManageDashboard({ detail, reports, open }: { detail: Detail; reports: number; open: (to: "requests" | "reports" | "members" | "tiers" | "settings") => void }) {
  const active = detail.members.filter(m => m.status === "active"), pending = detail.members.filter(m => m.status === "pending").length;
  const tiles: { id: "requests" | "reports" | "members" | "tiers" | "settings"; label: string; icon: typeof Users; badge?: number; show: boolean }[] = [
    { id: "requests", label: "Requests", icon: UserCheck, badge: pending, show: detail.group.admission !== "private" },
    { id: "reports", label: "Reports", icon: Flag, badge: reports, show: detail.policy.reportsReady },
    { id: "members", label: "Members", icon: Users, show: true },
    { id: "tiers", label: "Paid tiers", icon: Star, show: !!detail.billingAvailable },
    { id: "settings", label: "Settings", icon: Settings, show: true },
  ];
  const shown = tiles.filter(t => t.show);
  return <section className="gx gx-manage" aria-label="Manage group" data-groups-screen="manage">
    <h1 className="page-title">Manage</h1>
    <div className="gx-char gx-sec"><div className="gx-row"><div className="gx-sp"><p className="k">{detail.group.name}</p><p className="big">{active.length}<small>members</small></p></div><span className="pb-ico"><Crown size={24} aria-hidden /></span></div>
      <div className="gx-tiles gx-tiles--3"><div className="gx-tile"><small>Standard</small><b>{active.filter(m => m.tier === "standard").length}</b></div><div className="gx-tile"><small>VIP</small><b>{active.filter(m => m.tier === "vip").length}</b></div><div className="gx-tile"><small>Waiting</small><b>{pending}</b></div></div></div>
    <div className="gx-tiles">{shown.map((t, i) => <button key={t.id} type="button" className={"gx-act" + (i === shown.length - 1 && shown.length % 2 ? " gx-act--row" : "")} onClick={() => open(t.id)}><span className="pb-ico"><t.icon size={24} aria-hidden /></span>{t.label}<PbBadge count={t.badge ?? 0} /></button>)}</div>
  </section>;
}

export function canManage(detail: Detail, m: Member) {
  return roleRank[detail.me.role] >= 3 && m.role !== "owner" && (detail.me.role === "owner" || roleRank[m.role] < roleRank[detail.me.role]);
}

export function MembersScreen({ detail, tab, setTab, search, setSearch, busy, approve, decline, manage }: { detail: Detail; tab: MemberTab; setTab: (t: MemberTab) => void; search: string; setSearch: (s: string) => void; busy: boolean; approve: (m: Member) => void; decline: (m: Member) => void; manage: (m: Member) => void }) {
  const moderator = roleRank[detail.me.role] >= 3, pendingCount = detail.members.filter(m => m.status === "pending").length;
  const list = detail.members.filter(m => (m.member_name ?? "Member").toLowerCase().includes(search.toLowerCase()) && (tab === "all" ? m.status !== "pending" : tab === "admins" ? roleRank[m.role] >= 3 : m.status === "pending"));
  return <section className="gx gx-members" aria-label="Members" data-groups-screen={"members-" + tab}>
    <h1 className="page-title">Members</h1>
    <label className="gx-search field-box"><Search size={20} aria-hidden /><span className="sr-only">Search members</span><input placeholder="Search members" value={search} onChange={e => setSearch(e.target.value)} />{search && <button type="button" aria-label="Clear search" onClick={() => setSearch("")}><X size={18} /></button>}</label>
    {moderator && <PbSegmented label="Member filters" value={tab} onChange={setTab} options={[{ value: "all", label: "All" }, { value: "admins", label: "Admins" }, { value: "requests", label: "Requests", count: pendingCount }]} />}
    {!list.length ? <div className="gx-empty"><span className="pb-ico"><Users size={30} aria-hidden /></span><h2>{tab === "requests" ? "No requests" : "No members found"}</h2></div>
      : <div className="pb-list">{list.map(m => <div key={m.user_id} className={"gx-card" + (m.status === "pending" ? " gx-req" : "")}>
        <div className="gx-row"><Avatar name={m.member_name} /><div className="gx-sp"><div className="gx-t">{m.member_name ?? "Member"}</div><div className="gx-s">{m.status === "pending" ? "Waiting" : roleLabels[m.role] + " · " + tierLabels[m.tier]}</div></div>
          {m.status !== "pending" && canManage(detail, m) && m.status !== "removed" && <button type="button" className="pb-round" aria-label="Manage member" onClick={() => manage(m)}><ChevronRight size={22} /></button>}</div>
        {m.status === "pending" && canManage(detail, m) && detail.group.admission !== "private" && <div className="pb-pair"><button type="button" className="pb-btn" disabled={busy} onClick={() => decline(m)}>Decline</button><button type="button" className="pb-btn pb-btn--gold" disabled={busy} onClick={() => approve(m)}>Approve</button></div>}
      </div>)}</div>}
  </section>;
}

export function MemberSheetBody({ detail, member, busy, setRole, setTier, remove }: { detail: Detail; member: Member; busy: boolean; setRole: (r: Role) => void; setTier: (t: Tier) => void; remove: () => void }) {
  const owner = detail.me.role === "owner";
  return <>
    <div className="gx-row"><Avatar name={member.member_name} size="lg" /><div className="gx-sp"><div className="gx-t">{member.member_name ?? "Member"}</div><div className="gx-s">{roleLabels[member.role]} · {tierLabels[member.tier]}</div></div></div>
    {owner && member.status === "active" && <><p className="pb-label">Role</p><PbRadioGroup label="Role" value={member.role} disabled={busy} onChange={setRole} options={(["member", "publisher", "moderator"] as Role[]).map(r => ({ value: r, label: roleLabels[r] }))} />
      {detail.complimentaryTiersAllowed && <><p className="pb-label">Complimentary tier</p><PbChips label="Complimentary tier" value={member.tier} onChange={setTier} options={(["free", "standard", "vip"] as Tier[]).map(t => ({ value: t, label: tierLabels[t] }))} /></>}</>}
    <button type="button" className="pb-btn pb-btn--red-outline" disabled={busy} onClick={remove}>Remove member</button>
  </>;
}

export function ReportsScreen({ reports, busy, act, escalate }: { reports: Report[]; busy: boolean; act: (r: Report, action: "hide" | "dismiss") => void; escalate?: (r: Report) => void }) {
  return <section className="gx gx-reports" aria-label="Reports" data-groups-screen="reports">
    <h1 className="page-title">Reports</h1>
    {!reports.length ? <div className="gx-empty"><span className="pb-ico"><Flag size={30} aria-hidden /></span><h2>No open reports</h2></div>
      : <div className="pb-list">{reports.map(r => <article key={r.id} className="gx-card gx-sec"><div className="gx-row"><span className="pb-ico pb-ico--red"><Flag size={20} aria-hidden /></span><div className="gx-sp"><div className="gx-t">{r.reason}</div><div className="gx-s">{r.kind}</div></div></div>
        {r.snapshot && <p className="gx-status">{r.snapshot}</p>}
        <div className="pb-pair"><button type="button" className="pb-btn" disabled={busy} onClick={() => act(r, "dismiss")}>Dismiss</button><button type="button" className="pb-btn pb-btn--gold" disabled={busy} onClick={() => act(r, "hide")}>Hide content</button></div>
        {escalate && <button type="button" className="pb-btn pb-btn--red-outline" disabled={busy} onClick={() => escalate(r)}>Escalate to Peebee</button>}</article>)}</div>}
  </section>;
}

export function InviteScreen({ contacts, selected, setSelected, search, setSearch, busy }: { contacts: { recipientId: string; name: string }[]; selected: string[]; setSelected: (ids: string[]) => void; search: string; setSearch: (s: string) => void; busy: boolean }) {
  const list = contacts.filter(c => c.name.toLowerCase().includes(search.toLowerCase()));
  return <section className="gx gx-invite" aria-label="Invite contacts" data-groups-screen="invite">
    <h1 className="page-title">Invite</h1>
    <label className="gx-search field-box"><Search size={20} aria-hidden /><span className="sr-only">Search contacts</span><input placeholder="Search contacts" value={search} onChange={e => setSearch(e.target.value)} /></label>
    {!contacts.length && !busy ? <div className="gx-empty"><span className="pb-ico"><Users size={30} aria-hidden /></span><h2>No saved contacts</h2></div>
      : <div className="pb-list">{list.map(c => <PbCheckbox key={c.recipientId} label={c.name} checked={selected.includes(c.recipientId)} onChange={on => setSelected(on ? [...selected, c.recipientId] : selected.filter(x => x !== c.recipientId))}><Avatar name={c.name} /><span className="pb-row__text"><b>{c.name}</b></span></PbCheckbox>)}</div>}
  </section>;
}
