"use client";

import type {
  ClarionCircleInAppReminderView,
  ClarionCircleMeetingSummary,
  ClarionCircleMemberView,
  ClarionCircleView,
} from "@peebee/shared";
import { Bell, CalendarPlus, Check, Download, LogOut, Plus, UserMinus, UserPlus, UsersRound } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { useRegisterClarionHeader } from "./clarion-header-context";
import { CircleInvitationInbox, CircleInviteManager } from "./CircleInvitations";
import { CircleElections } from "./CircleElections";
import { CircleOfflineOutbox, CircleOfflineSaved } from "./CircleOfflineOutbox";
import { CircleFinanceLive, type CircleFinanceView, type FinancePanel } from "./CircleFinanceLive";
import { CircleMeetingLive } from "./CircleMeetingLive";
import { CircleCashStatement } from "./CircleCashRecords";
import { CircleOptionalFeatures } from "./CircleOptionalFeatures";
import { useClarionSingleView } from "./clarion-single-view";
import { ClarionLivePracticeDiscovery } from "./ClarionLivePracticeDiscovery";
import { CcAvatar, CcConfirm, CcSheet, scrollToTop } from "./circles/controls";
import { cadenceLabel, CreateCircleWizard, PrefsBody, readPrefs, ScheduleMeetingScreen, writePrefs, type CirclePrefs, type NewCircle, type ScheduleInput } from "./circles/flows";
import {
  CircleCover, EmptyCircles, Heading, inDays, List, LiveMeetingCard, LoadingCircles, meetingLabel, MembersRow, NextMeetingCard, Note,
  plural, RolePill, SavingsPanel, SectionTitle, SettingsLinks, Tile, TOOL_ICONS, ToolsGrid, ugx, type CircleCardVM, type HubTool, type Row,
} from "./circles/screens";
import "./circle-meeting.css";
import "./circles/cc.css";

const COVERS = ["/clarion/circle-katabi.webp", "/clarion/circle-market.webp", "/clarion/circle-new.webp"];
const coverFor = (id: string) => COVERS[[...id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % COVERS.length];
const at = (iso: string | null | undefined) => (iso ? Date.parse(iso) : NaN);

function durationLabel(mins: number | null): string {
  if (!mins || mins < 1) return "";
  return mins < 60 ? " · " + mins + " min" : " · " + Math.floor(mins / 60) + "h " + (mins % 60) + "m";
}

function meetingLine(m: ClarionCircleMeetingSummary | null, cadence: string | null) {
  if (!m) return cadence || "No meeting yet";
  if (m.status === "active") return "Live now · " + m.connectedCount + " inside";
  if (m.status === "scheduled") return "Next · " + meetingLabel(at(m.scheduledStartAt));
  return cadence || "No meeting yet";
}

type Sub = "hub" | "money" | "approvals" | "meetings" | "schedule" | "members" | "fines" | "elections" | "cash" | "shareout" | "statement" | "settings";
const SUB_TITLES: Record<Exclude<Sub, "hub">, string> = {
  money: "Shares & loans", approvals: "Approvals", meetings: "Meetings", schedule: "Schedule meeting", members: "Members", fines: "Fines",
  elections: "Elections", cash: "Cash records", shareout: "Share-out", statement: "Statement", settings: "Settings",
};
const FINANCE_VIEW: Partial<Record<Sub, CircleFinanceView>> = { money: "money", approvals: "approvals", fines: "fines", shareout: "shareout", statement: "statement" };

/**
 * Live Clarion Circles: the same Circles screens as practice (list → circle hub → tool screens),
 * running on the signed-in member's private Circles. All money and governance actions keep their
 * existing API calls; main actions sit in the shared bottom-nav button.
 */
export function ClarionCirclesLive({ query }: { query: string }) {
  const { user, ready } = useAuth();
  const authLoading = !ready;
  const [circles, setCircles] = useState<ClarionCircleView[]>([]);
  const [reminders, setReminders] = useState<ClarionCircleInAppReminderView[]>([]);
  const [liveMeetingsEnabled, setLiveMeetingsEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedCircleId, setSelectedCircleId] = useState<string | null>(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("circle"));
  const [members, setMembers] = useState<ClarionCircleMemberView[]>([]);
  const [meetings, setMeetings] = useState<ClarionCircleMeetingSummary[]>([]);
  const [openMeetingId, setOpenMeetingId] = useState<string | null>(() => typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("meeting"));
  const [creating, setCreating] = useState(false);
  const [formerCashCircles, setFormerCashCircles] = useState<{ id: string; name: string; membership_status: string }[]>([]);
  const [formerCircles, setFormerCircles] = useState<{ id: string; name: string; membership_status: string }[]>([]);
  const [formerSelected, setFormerSelected] = useState<string | null>(null);
  const [financePanel, setFinancePanel] = useState<FinancePanel>("summary");
  const [sub, setSub] = useState<Sub>("hub");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [confirm, setConfirm] = useState<{ kind: "leave" } | { kind: "remove"; member: ClarionCircleMemberView } | null>(null);
  const [prefs, setPrefs] = useState<CirclePrefs | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [money, setMoney] = useState<{ circleId: string; paid: number; shares: number; price: number; canBorrow: number; pool: number | null; interestPct: number } | null>(null);

  const applyList = useCallback((res: Awaited<ReturnType<typeof api.clarionCirclesList>>) => {
    setCircles(res.circles);
    setReminders(res.reminders);
    setLiveMeetingsEnabled(res.liveMeetingsEnabled);
    setError(null);
  }, []);

  const loadCircles = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    try {
      const res = await api.clarionCirclesList();
      void api.circleFormerFinanceList().then((r) => setFormerCircles(r.circles)).catch(() => setFormerCircles([]));
      void api.circleCashFormerList().then((r) => setFormerCashCircles(r.circles)).catch(() => setFormerCashCircles([]));
      applyList(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load your private Circles.");
    } finally {
      setLoading(false);
    }
  }, [user, applyList]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    if (!user) {
      void Promise.resolve().then(() => { if (active) setLoading(false); });
      return () => { active = false; };
    }
    void api.clarionCirclesList()
      .then((res) => { if (active) applyList(res); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : "Could not load your private Circles."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [authLoading, user, applyList]);

  useEffect(() => {
    let active = true;
    if (user) void api.circleFormerFinanceList().then((r) => {
      if (!active) return;
      setFormerCircles(r.circles);
      const linked = new URLSearchParams(window.location.search).get("circle");
      if (linked && r.circles.some((c) => c.id === linked)) { setFormerSelected(linked); setSelectedCircleId(null); }
    }).catch(() => { if (active) setFormerCircles([]); });
    return () => { active = false; };
  }, [user]);
  useEffect(() => {
    let active = true;
    if (user) void api.circleCashFormerList().then((r) => { if (active) setFormerCashCircles(r.circles); }).catch(() => { if (active) setFormerCashCircles([]); });
    return () => { active = false; };
  }, [user]);

  const loadSelectedCircle = useCallback(async (circleId: string) => {
    try {
      const [memRes, mtgRes] = await Promise.all([api.clarionCircleMembers(circleId), api.clarionCircleMeetings(circleId)]);
      setMembers(memRes.members);
      setMeetings(mtgRes.meetings);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load Circle details.");
    }
  }, []);

  useEffect(() => {
    if (!selectedCircleId || !user) return;
    let active = true;
    void Promise.all([api.clarionCircleMembers(selectedCircleId), api.clarionCircleMeetings(selectedCircleId)])
      .then(([memRes, mtgRes]) => { if (!active) return; setMembers(memRes.members); setMeetings(mtgRes.meetings); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : "Could not load Circle details."); });
    return () => { active = false; };
  }, [selectedCircleId, user]);

  // Savings summary for the circle hub (read-only; the money screens load the full ledger).
  useEffect(() => {
    if (!selectedCircleId || !user || sub !== "hub") return;
    let active = true;
    void api.circleFinanceList(selectedCircleId).then(async (list) => {
      const current = list.cycles.find((c) => c.status !== "closed" && c.status !== "cancelled") ?? list.cycles[0];
      if (!current) return;
      const d = await api.circleFinanceDetail(selectedCircleId, current.id);
      const own = d.holdings.find((h) => h.user_id === user.id);
      const paid = own?.paid ?? 0;
      const owed = d.loans.filter((l) => l.user_id === user.id && (l.status === "disbursed" || l.status === "requested")).reduce((sum, l) => sum + l.amount + l.interest_amount - l.repaid, 0);
      const canBorrow = Math.max(0, Math.min(paid * d.cycle.max_loan_multiple - owed, Math.max(0, (d.cycle.pool_balance ?? 0) - d.cycle.reserve_amount)));
      if (active) setMoney({ circleId: selectedCircleId, paid, shares: own?.shares ?? 0, price: d.cycle.share_price, canBorrow, pool: d.cycle.pool_balance, interestPct: d.cycle.interest_bps / 100 });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [selectedCircleId, user, sub]);

  const selectedCircle = circles.find((c) => c.id === selectedCircleId) ?? null;
  const admin = selectedCircle?.myRole === "admin";
  const prefsKey = selectedCircle && user ? "peebee:circle-prefs:" + user.id + ":" + selectedCircle.id : "";
  const shownPrefs = prefs ?? (prefsKey && typeof window !== "undefined" ? readPrefs(prefsKey) : null);

  const go = (next: Sub) => { setNotice(null); setInviteOpen(false); setPrefs(null); setSub(next); if (next === "money") setFinancePanel("shares"); scrollToTop(); };
  const closeCircle = () => { setSelectedCircleId(null); setOpenMeetingId(null); setFinancePanel("summary"); setSub("hub"); setNotice(null); };

  useClarionSingleView(!!selectedCircle || !!formerSelected || creating);
  useEffect(() => { scrollToTop(); }, [selectedCircleId, formerSelected, creating]);
  useRegisterNavBack(!!selectedCircle || !!formerSelected || !!selectedCircleId, () => {
    if (inviteOpen) setInviteOpen(false);
    else if (openMeetingId) setOpenMeetingId(null);
    else if (formerSelected) { setFormerSelected(null); setFinancePanel("summary"); }
    else if (sub === "schedule") go("meetings");
    else if (sub !== "hub") go("hub");
    else closeCircle();
  }, 4);

  const inCircleHome = !selectedCircle && !selectedCircleId && !formerSelected && !creating;
  useRegisterClarionHeader(inCircleHome && user ? {
    createAction: { label: "Start a Circle", onClick: () => setCreating(true) },
  } : null);
  let action: NavPrimaryAction | null = null;
  if (selectedCircle && !openMeetingId) {
    if (sub === "hub") action = { tone: "gold", label: "Buy shares", onClick: () => go("money"), companion: { label: "Request loan", onClick: () => { go("money"); setFinancePanel("loan"); } } };
    else if (sub === "members" && admin) action = { tone: "gold", label: "Invite members", icon: UserPlus, onClick: () => setInviteOpen(true) };
    else if (sub === "meetings" && admin) action = { tone: "gold", label: "Schedule meeting", icon: CalendarPlus, onClick: () => go("schedule") };
    else if (sub === "settings") action = { tone: "gold", label: "Save", icon: Check, disabled: !prefs, onClick: () => { if (prefs && prefsKey) { writePrefs(prefsKey, prefs); setPrefs(null); setNotice("Saved"); } } };
  }
  useRegisterNavPrimaryAction(action, 2);

  async function handleCreate(input: NewCircle) {
    setBusy(true);
    setError(null);
    try {
      const res = await api.clarionCircleCreate({
        name: input.name,
        meetingCadence: cadenceLabel(input),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Africa/Kampala",
      });
      // Propose the first savings cycle with the chosen money rules. Members still review and accept it.
      await api.circleFinanceCreate(res.circle.id, {
        name: "Cycle 1",
        sharePrice: input.sharePrice,
        maxLoanMultiple: input.loanMultiple,
        reserveAmount: 0,
        interestBps: Math.round(input.interest * 100),
        loanTermDays: 30,
        loanApprovalCount: input.officersApprove ? 2 : 1,
        requireLeadership: false,
        ...(input.lateFine ? { fineRules: [{ label: "Late", amountUgx: input.lateFineAmount }] } : {}),
      }).catch(() => undefined);
      setCreating(false);
      await loadCircles();
      setSub("hub");
      setSelectedCircleId(res.circle.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create Circle.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSchedule(input: ScheduleInput) {
    if (!selectedCircle) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.clarionCircleScheduleMeeting(selectedCircle.id, {
        title: input.title,
        scheduledStartAt: input.at.toISOString(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || selectedCircle.timezone,
        autoStart: input.autoStart,
        designatedHostUserId: input.hostId || user?.id || null,
        agenda: input.agenda.map((text, idx) => ({ id: "ag-" + (idx + 1), text })),
      });
      await loadSelectedCircle(selectedCircle.id);
      await loadCircles();
      setSub("meetings");
      setOpenMeetingId(res.meeting.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not schedule meeting.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmAction() {
    if (!selectedCircle || !confirm) return;
    setBusy(true);
    try {
      if (confirm.kind === "leave") {
        await api.clarionCircleLeave(selectedCircle.id);
        setConfirm(null);
        closeCircle();
        await loadCircles();
      } else {
        await api.clarionCircleRemoveMember(selectedCircle.id, confirm.member.userId);
        setConfirm(null);
        await loadSelectedCircle(selectedCircle.id);
      }
    } catch (e) {
      setConfirm(null);
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const wrap = (children: React.ReactNode) => <div className="cc-root cc" style={{ marginTop: 16 }}>{children}</div>;
  const errorBox = error ? <div className="cc-err" role="alert">{error}</div> : null;

  if (authLoading || loading) return wrap(<LoadingCircles />);

  if (!user) {
    return wrap(
      <div className="cc-card cc-center" style={{ padding: "28px 20px" }}>
        <span className="cc-ico" style={{ width: 80, height: 80, borderRadius: 28, margin: "0 auto" }} aria-hidden><UsersRound size={36} /></span>
        <div className="cc-t" style={{ fontSize: 20, marginTop: 14 }}>Sign in to see your circles</div>
      </div>,
    );
  }

  if (creating) {
    return wrap(<>
      {errorBox}
      <CreateCircleWizard covers={COVERS} busy={busy} onCancel={() => setCreating(false)} onCreate={(input) => void handleCreate(input)} />
    </>);
  }

  if (formerSelected && !selectedCircle) {
    const previous = [...formerCircles, ...formerCashCircles].find((c) => c.id === formerSelected);
    return wrap(<>
      <Heading title={previous?.name ?? "Former circle"} sub="Your statement" />
      <div className="cc-legacy cc-col">
        {formerCircles.some((c) => c.id === formerSelected) && <CircleFinanceLive key={formerSelected + ":" + user.id} circleId={formerSelected} userId={user.id} members={[]} panel={financePanel} onPanel={setFinancePanel} />}
        {formerCashCircles.some((c) => c.id === formerSelected) && <CircleCashStatement key={"cash:" + formerSelected + ":" + user.id} circleId={formerSelected} currentUserId={user.id} />}
      </div>
    </>);
  }

  if (selectedCircle) {
    const activeMeeting = meetings.find((m) => m.status === "active") ?? null;
    const upcomingMeeting = meetings.find((m) => m.status === "scheduled") ?? null;
    const archived = meetings.filter((m) => m.status === "concluded");
    const faces = members.map((m) => ({ name: m.userId === user.id ? "You" : m.displayName }));
    const memberCount = members.length || selectedCircle.memberCount;
    const vm: CircleCardVM = {
      id: selectedCircle.id, name: selectedCircle.name, cover: coverFor(selectedCircle.id), faces, memberCount,
      line: plural(memberCount, "member") + (selectedCircle.meetingCadence ? " · " + selectedCircle.meetingCadence : ""),
    };
    const meetingRoom = openMeetingId && (
      <CircleMeetingLive key={openMeetingId} circleId={selectedCircle.id} circleName={selectedCircle.name} meetingId={openMeetingId}
        currentUserId={user.id} currentUserName={user.name || "Circle Member"} members={members} open={Boolean(openMeetingId)}
        onClose={() => setOpenMeetingId(null)}
        onMeetingChanged={() => { void loadSelectedCircle(selectedCircle.id); void loadCircles(); }} />
    );
    const confirmModal = (
      <CcConfirm open={!!confirm} busy={busy}
        icon={confirm?.kind === "leave" ? LogOut : UserMinus}
        title={confirm?.kind === "leave" ? "Leave " + selectedCircle.name + "?" : "Remove " + (confirm?.kind === "remove" ? confirm.member.displayName : "") + "?"}
        body={confirm?.kind === "leave" ? "Your savings, repayments and share-out stay on your statement." : "Their money history stays on record."}
        confirmLabel={confirm?.kind === "leave" ? "Leave" : "Remove"} cancelLabel={confirm?.kind === "leave" ? "Stay" : "Cancel"}
        onCancel={() => setConfirm(null)} onConfirm={() => void confirmAction()} />
    );

    if (sub === "schedule" && admin) {
      return wrap(<ScheduleMeetingScreen busy={busy} error={error} meId={user.id}
        hosts={members.map((m) => ({ id: m.userId, name: m.displayName, role: m.role === "admin" ? "Admin" : "Member" }))}
        onSubmit={(input) => void handleSchedule(input)} />);
    }

    if (sub !== "hub") {
      const financeView = FINANCE_VIEW[sub];
      let body: React.ReactNode = null;
      if (financeView) {
        body = <div className="cc-legacy cc-col"><CircleFinanceLive key={selectedCircle.id + ":" + user.id + ":" + financeView} circleId={selectedCircle.id} userId={user.id} members={members} panel={financePanel} onPanel={setFinancePanel} view={financeView} /></div>;
      } else if (sub === "members") {
        const rows: Row[] = members.map((m) => ({
          id: m.userId,
          left: <CcAvatar name={m.displayName} />,
          title: m.userId === user.id ? m.displayName + " (you)" : m.displayName,
          end: <span className="cc-row" style={{ gap: 8 }}>
            {m.role === "admin" && <RolePill role="Admin" />}
            {admin && m.userId !== user.id && <button type="button" className="cc-iconbtn" aria-label={"Remove " + m.displayName} onClick={() => setConfirm({ kind: "remove", member: m })}><UserMinus size={20} aria-hidden /></button>}
          </span>,
        }));
        body = <>
          <List rows={rows} label="Members" />
          <CcSheet open={inviteOpen} onClose={() => setInviteOpen(false)} title="Invite members" sub={selectedCircle.name} icon={UserPlus}>
            <div className="cc-legacy cc-col"><CircleInviteManager circleId={selectedCircle.id} /></div>
          </CcSheet>
        </>;
      } else if (sub === "meetings") {
        const rows: Row[] = archived.map((m) => ({
          id: m.id,
          left: <span className="cc-ico sm" aria-hidden><TOOL_ICONS.CalendarPlus size={20} /></span>,
          title: m.title,
          sub: meetingLabel(at(m.startedAt || m.scheduledStartAt)) + durationLabel(m.durationMinutes),
          amount: plural(m.attendeeCount, "attendee"),
          onClick: () => setOpenMeetingId(m.id),
        }));
        body = <>
          {activeMeeting
            ? <LiveMeetingCard title={activeMeeting.title} inside={activeMeeting.connectedCount} onOpen={() => setOpenMeetingId(activeMeeting.id)} />
            : upcomingMeeting
              ? <NextMeetingCard kicker={"Next meeting · " + inDays(at(upcomingMeeting.scheduledStartAt))} when={meetingLabel(at(upcomingMeeting.scheduledStartAt))} onOpen={() => setOpenMeetingId(upcomingMeeting.id)} />
              : <NextMeetingCard kicker="No meeting yet" when={admin ? "Schedule a meeting" : "Waiting for the admin"} onOpen={admin ? () => go("schedule") : undefined} />}
          {!liveMeetingsEnabled && <Note>Live rooms are paused</Note>}
          <SectionTitle title="Past meetings" />
          {rows.length ? <List rows={rows} label="Past meetings" /> : <div className="cc-card cc-empty"><div className="cc-t">No past meetings</div></div>}
        </>;
      } else if (sub === "elections") {
        body = <div className="cc-legacy cc-col"><CircleElections key={selectedCircle.id + ":" + user.id} circleId={selectedCircle.id} userId={user.id} admin={!!admin} /></div>;
      } else if (sub === "cash") {
        body = <div className="cc-legacy cc-col">
          <CircleCashStatement key={"cash:" + selectedCircle.id + ":" + user.id} circleId={selectedCircle.id} currentUserId={user.id} members={members} />
          <CircleOfflineOutbox key={"offline:" + selectedCircle.id + ":" + user.id} circleId={selectedCircle.id} userId={user.id} />
          <CircleFinanceLive key={selectedCircle.id + ":" + user.id + ":offline"} circleId={selectedCircle.id} userId={user.id} members={members} panel={financePanel} onPanel={setFinancePanel} view="offline" />
        </div>;
      } else if (sub === "settings") {
        body = <>
          {shownPrefs && <PrefsBody prefs={prefs ?? shownPrefs} setPrefs={setPrefs} />}
          {admin && <><SectionTitle title="Circle rules" /><div className="cc-legacy cc-col"><CircleFinanceLive key={selectedCircle.id + ":" + user.id + ":rules"} circleId={selectedCircle.id} userId={user.id} members={members} panel={financePanel} onPanel={setFinancePanel} view="rules" /></div></>}
          <CircleOptionalFeatures key={"opt:" + selectedCircle.id + ":" + user.id} circleId={selectedCircle.id} admin={!!admin} />
          <SettingsLinks onStatement={() => go("statement")} onLeave={() => setConfirm({ kind: "leave" })} />
        </>;
      }
      return wrap(<>
        <Heading title={SUB_TITLES[sub]} count={sub === "members" ? memberCount : undefined} sub={selectedCircle.name} />
        {errorBox}
        {notice && <div className="cc-ok" role="status">{notice}</div>}
        {body}
        {meetingRoom}
        {confirmModal}
      </>);
    }

    const tools: HubTool[] = [
      { id: "money", label: "Shares & loans", icon: TOOL_ICONS.Coins, onClick: () => go("money") },
      ...(admin ? [{ id: "approvals", label: "Approvals", icon: TOOL_ICONS.ShieldCheck, onClick: () => go("approvals") }] : []),
      { id: "meetings", label: "Meetings", sub: archived.length ? plural(archived.length, "record") : undefined, icon: TOOL_ICONS.CalendarPlus, onClick: () => go("meetings") },
      { id: "fines", label: "Fines", icon: TOOL_ICONS.Gavel, onClick: () => go("fines") },
      { id: "elections", label: "Elections", icon: TOOL_ICONS.Vote, onClick: () => go("elections") },
      { id: "cash", label: "Cash records", icon: TOOL_ICONS.ClipboardList, onClick: () => go("cash") },
      { id: "shareout", label: "Share-out", icon: TOOL_ICONS.Trophy, onClick: () => go("shareout") },
      { id: "statement", label: "Statement", icon: Download, onClick: () => go("statement") },
      { id: "settings", label: "Settings", icon: TOOL_ICONS.Settings, onClick: () => go("settings") },
    ];
    return wrap(<>
      <CircleCover circle={vm} topRight={<span className="cc-pill glass">{admin ? "Admin" : "Member"}</span>} />
      {errorBox}
      {money?.circleId === selectedCircle.id && <>
        <SavingsPanel mine={money.paid} shares={money.shares} sharePrice={money.price} canBorrow={money.canBorrow} />
        <div className="cc-tiles"><Tile label="Circle balance" value={money.pool === null ? "Private" : ugx(money.pool)} /><Tile label="Loan interest" value={money.interestPct + "%"} /></div>
      </>}
      {activeMeeting
        ? <LiveMeetingCard title={activeMeeting.title} inside={activeMeeting.connectedCount} onOpen={() => setOpenMeetingId(activeMeeting.id)} />
        : upcomingMeeting
          ? <NextMeetingCard kicker={"Next meeting · " + inDays(at(upcomingMeeting.scheduledStartAt))} when={meetingLabel(at(upcomingMeeting.scheduledStartAt))} onOpen={() => setOpenMeetingId(upcomingMeeting.id)} />
          : admin ? <NextMeetingCard kicker="No meeting yet" when="Schedule a meeting" onOpen={() => go("schedule")} /> : null}
      <ToolsGrid tools={tools} />
      <MembersRow faces={faces} count={memberCount} onOpen={() => go("members")} />
      <div className="cc-legacy cc-col"><CircleOfflineOutbox key={"offline:" + selectedCircle.id + ":" + user.id} circleId={selectedCircle.id} userId={user.id} /></div>
      {meetingRoom}
      {confirmModal}
    </>);
  }

  // A previously cached Circle can retain its device outbox during a failed
  // network read without presenting cached records as server balances.
  if (selectedCircleId && !selectedCircle) {
    return wrap(<>
      <Heading title="Circle unavailable" sub="Saved requests on this phone" />
      <div className="cc-legacy cc-col"><CircleOfflineOutbox key={"offline:" + selectedCircleId + ":" + user.id} circleId={selectedCircleId} userId={user.id} /></div>
    </>);
  }

  const q = query.trim().toLowerCase();
  const visibleCircles = circles.filter((c) => !q || c.name.toLowerCase().includes(q));
  const former = [...new Map([...formerCircles, ...formerCashCircles].map((c) => [c.id, c])).values()];
  return wrap(<>
    {errorBox}
    <div className="cc-legacy cc-col">
      <CircleOfflineSaved userId={user.id} onSelect={setSelectedCircleId} />
      <CircleInvitationInbox onAccepted={(id) => { void loadCircles(); setSub("hub"); setSelectedCircleId(id); }} />
    </div>
    {reminders.map((rem) => (
      <LiveMeetingCard key={rem.id} kicker={rem.offsetMinutes + "-min reminder"} title={rem.circleName + " · " + rem.meetingTitle}
        onOpen={() => { setSub("hub"); setSelectedCircleId(rem.circleId); setOpenMeetingId(rem.meetingId); }} />
    ))}
    {!liveMeetingsEnabled && circles.length > 0 && <Note icon={Bell}>Live rooms are paused</Note>}
    {visibleCircles.length > 0 && <SectionTitle title="Your circles" />}
    {visibleCircles.length === 0
      ? <EmptyCircles invites={0} />
      : visibleCircles.map((circle) => (
        <CircleCover key={circle.id}
          circle={{ id: circle.id, name: circle.name, cover: coverFor(circle.id), faces: [], memberCount: circle.memberCount, line: plural(circle.memberCount, "member") + " · " + meetingLine(circle.nextMeeting, circle.meetingCadence) }}
          topRight={circle.myRole === "admin" ? <span className="cc-pill glass">Admin</span> : undefined}
          onOpen={() => { setSub("hub"); setSelectedCircleId(circle.id); }} />
      ))}
    {former.length > 0 && <>
      <SectionTitle title="Former circles" />
      <List label="Former circles" rows={former.map((c) => ({ id: c.id, left: <span className="cc-ico sm" aria-hidden><Download size={20} /></span>, title: c.name, sub: "Statement", onClick: () => { setFormerSelected(c.id); setFinancePanel("summary"); } }))} />
    </>}
    <ClarionLivePracticeDiscovery module="circles" compact />
  </>);
}
