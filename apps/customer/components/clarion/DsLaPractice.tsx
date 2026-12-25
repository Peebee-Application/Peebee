"use client";

import {
  CalendarPlus, Check, ClipboardList, Coins, Copy, Download, Gavel, HandCoins, LogOut, Mail, Plus, Search,
  Settings, Share2, Trophy, UserPlus, Vote,
} from "lucide-react";
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { setPracticeClarionPolicy, setPracticeClarionSupporter } from "../../lib/practice/clarion-engagement";
import {
  applyAction, canShareOut, joinFromInvitation, loanDue, loanLimit, MAX_PRACTICE_SHARES, ME, MEMBER_FACES, newGroup, nextDayAt,
  PRACTICE_FRIENDS, practiceInvitations, previewShareOut, WEEKDAY_NAMES,
  type DsLaAction, type DsLaGroup, type PracticeOffice, type PracticeSettings,
} from "../../lib/dsla-practice";
import { useRegisterNavBack, useRegisterNavPrimaryAction, type NavPrimaryAction } from "../../lib/nav-primary-action";
import { useRegisterClarionHeader } from "./clarion-header-context";
import { readClarionPracticeSlice, writeClarionPracticeSlice } from "../../lib/practice/clarion-session";
import { CircleMeetingPractice, initialMeeting, type PracticeMeeting } from "./CircleMeetingPractice";
import { ClarionEngagementBar } from "./ClarionEngagement";
import { ClarionUpdatesSheet, useUpdatesSheet } from "./ClarionUpdates";
import { useClarionSingleView } from "./clarion-single-view";
import { practiceUpdatesFor } from "./clarion-updates-practice";
import { CcAvatar, CcCheckbox, CcChips, CcChoices, CcConfirm, CcSegmented, CcSheet, CcStepper, scrollToTop } from "./circles/controls";
import {
  CashBody, CreateCircleWizard, DEFAULT_PREFS, ElectionBody, FinesBody, PrefsBody, RecordFineBody, ScheduleMeetingScreen,
  type CashKind, type CirclePrefs, type FineFilter, type NewCircle,
} from "./circles/flows";
import {
  activityRows, ApprovalCard, AvatarRow, BuySharesBody, CheckoutBody, CircleCover, CycleProgress, dayLabel, EmptyCircles, filterActivity,
  groupByDay, Heading, InvitationCard, KeyValues, LatestUpdate, List, LiveMeetingCard, LoanBody, meetingLabel, MembersRow, MyLoanBody,
  NextMeetingCard, Note, Notice, plural, RolePill, SavingsHero, SavingsPanel, SectionTitle, SettingsLinks, ShareOutBody, shortUgx,
  SuccessBody, Tile, ToolsGrid, ugx, inDays, type ActivityFilter, type ApprovalVM, type CircleCardVM, type HubTool, type LoanStage, type PayMethod, type Row,
} from "./circles/screens";

/* Practice runs the same Circles screens as live, on demo data kept in this browser only. */

const face = (name: string) => ({ name: name === ME ? "You" : name, face: MEMBER_FACES[name] ?? null });
const COVERS = ["/clarion/circle-katabi.webp", "/clarion/circle-market.webp", "/clarion/circle-new.webp"];
const OFFICES: Array<{ value: PracticeOffice; label: string }> = [{ value: "chair", label: "Chair" }, { value: "treasurer", label: "Treasurer" }, { value: "secretary", label: "Secretary" }];
const MONTH = 30 * 86_400_000;
const shortDate = (at: number) => new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const mySavings = (g: DsLaGroup) => (g.holdings[ME] ?? 0) * g.rules.sharePrice;
const ref = () => "CR-" + String(Math.floor(10_000 + Math.random() * 89_999));

export function circleCardProps(g: DsLaGroup) {
  return { name: g.name, cover: g.cover, members: g.members.length, faces: g.members.map(name => MEMBER_FACES[name] ?? name), saved: mySavings(g), meets: g.meets };
}

function cardVM(g: DsLaGroup): CircleCardVM {
  return { id: g.id, name: g.name, cover: g.cover ?? COVERS[2], faces: g.members.map(face), memberCount: g.members.length, line: (g.meets ? "Meets " + g.meets + " · " : "") + "You saved " + ugx(mySavings(g)) };
}

type Sub = "hub" | "checkout" | "success" | "loan" | "members" | "approvals" | "shareout" | "activity" | "settings" | "fines" | "elections" | "cash" | "schedule";
type Sheet = "buy" | "request" | "invite" | "fine" | "rules" | null;
type Pay = { kind: "shares" | "repay" | "fine"; amount: number; shares?: number; fineId?: string; title: string; lines: Array<[string, number]> };
type Done = { title: string; amount: number; status?: string; rows: Array<[string, string]> };

export function DsLaPractice({ groups, setGroups, query = "", initialId, initialCreating }: {
  groups: DsLaGroup[]; setGroups: Dispatch<SetStateAction<DsLaGroup[]>>; query?: string; initialId?: string; initialCreating?: boolean;
}) {
  const [id, setId] = useState<string | null>(initialId ?? null);
  const [creating, setCreating] = useState(!!initialCreating);
  const [openMeeting, setOpenMeeting] = useState(0);
  const saved = useMemo(() => readClarionPracticeSlice<{ meetings?: Record<string, PracticeMeeting>; invitations?: string[] }>("circles"), []);
  const [meetings, setMeetings] = useState<Record<string, PracticeMeeting>>(() => saved?.meetings ?? {});
  const [declined, setDeclined] = useState<string[]>(() => saved?.invitations ?? []);
  const [invite, setInvite] = useState<string | null>(null);
  useEffect(() => {
    const prev = readClarionPracticeSlice<Record<string, unknown>>("circles") ?? {};
    writeClarionPracticeSlice("circles", { ...prev, groups, meetings, invitations: declined });
  }, [groups, meetings, declined]);
  const meetingFor = (g: DsLaGroup) => meetings[g.id + ":" + g.cycle] ?? initialMeeting(g);
  const group = groups.find(item => item.id === id && item.members.includes(ME));
  useClarionSingleView(!!group || creating);

  const mine = groups.filter(g => g.members.includes(ME));
  const invitations = practiceInvitations().filter(inv => !declined.includes(inv.id) && !groups.some(g => g.id === inv.id));
  const pendingInvite = invitations.find(inv => inv.id === invite) ?? null;

  useRegisterClarionHeader(!group && !creating && !pendingInvite ? {
    createAction: { label: "Start a Circle", onClick: () => { setCreating(true); scrollToTop(); } },
  } : null);

  useRegisterNavPrimaryAction(!group && !creating && pendingInvite
    ? { tone: "gold", label: "Accept", icon: Check, onClick: () => { const g = joinFromInvitation(pendingInvite); setGroups(cur => [...cur, g]); setInvite(null); setId(g.id); scrollToTop(); } }
    : null, 1);

  function create(v: NewCircle) {
    const hour = v.part === "morning" ? 10 : v.part === "afternoon" ? 16 : 18;
    const next: DsLaGroup = {
      ...newGroup("c-" + Date.now().toString(36), v.name, { sharePrice: v.sharePrice, months: v.months, loanMultiple: v.loanMultiple, interest: v.interest }),
      cover: v.cover, updateImage: "/clarion/update-circle-new.webp", meets: WEEKDAY_NAMES[v.meetDay], roles: { [ME]: "Chair" }, cycleStart: Date.now(),
      settings: { meetDay: v.meetDay, part: v.part, lateFine: v.lateFine ? v.lateFineAmount : 0, approvalsNeeded: v.officersApprove ? 2 : 1, membersInvite: v.membersInvite, commentsBy: v.comments },
      nextMeeting: { at: nextDayAt(v.meetDay, hour), title: WEEKDAY_NAMES[v.meetDay].replace(/s$/, "") + " meeting", host: ME, agenda: ["Welcome & attendance", "Shares & loans", "Next steps"] },
      activity: [{ id: "start", kind: "members", title: "You started the circle", at: Date.now() }], fines: [], cash: [], requests: [], elections: [],
    };
    setGroups(cur => [...cur, next]);
    setPracticeClarionPolicy("circle", next.id, v.comments === "members" ? "supporters_only" : "public");
    setCreating(false);
    setId(next.id);
    scrollToTop();
  }

  if (creating) return <div className="cc-root cc"><CreateCircleWizard covers={COVERS} onCancel={() => setCreating(false)} onCreate={create} /></div>;

  if (group) return (
    <CircleScreens key={group.id} g={group} meeting={meetingFor(group)} openMeeting={openMeeting}
      updateMeeting={next => setMeetings(cur => ({ ...cur, [group.id + ":" + group.cycle]: next }))}
      act={action => setGroups(cur => cur.map(item => item.id === group.id ? applyAction(item, item.admins.includes(ME) ? "admin" : "member", action) : item))}
      leave={() => { setGroups(cur => cur.map(item => item.id === group.id ? { ...item, members: item.members.filter(n => n !== ME), admins: item.admins.filter(n => n !== ME) } : item)); setId(null); }}
      back={() => { setId(null); setOpenMeeting(0); scrollToTop(); }} />
  );

  const q = query.trim().toLowerCase();
  const shown = mine.filter(g => !q || g.name.toLowerCase().includes(q));
  const live = mine.find(g => meetingFor(g).status === "open");
  return (
    <div className="cc-root cc" aria-label="Your circles">
      <SavingsHero total={mine.reduce((s, g) => s + mySavings(g), 0)} circles={mine.length} shares={mine.reduce((s, g) => s + (g.holdings[ME] ?? 0), 0)} canBorrow={mine.reduce((s, g) => s + loanLimit(g), 0)} />
      {live && <LiveMeetingCard title={live.name.replace(/ Circle$/, "") + " meeting"} inside={3} onOpen={() => { setId(live.id); setOpenMeeting(Date.now()); }} />}
      {invitations[0] && <InvitationCard name={invitations[0].name} count={invitations.length} onOpen={() => setInvite(invitations[0].id)} />}
      {mine.length === 0
        ? <EmptyCircles invites={invitations.length} onInvites={invitations[0] ? () => setInvite(invitations[0].id) : undefined} />
        : <>
            <SectionTitle title="Your circles" />
            {shown.map(g => <CircleCover key={g.id} circle={cardVM(g)} onOpen={() => { setId(g.id); scrollToTop(); }} />)}
            {shown.length === 0 && <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><Search size={30} /></span><div className="cc-t">No matches</div></div>}
          </>}
      <CcSheet open={!!pendingInvite} onClose={() => setInvite(null)} title="You're invited">
        {pendingInvite && <>
          <div className="cc-row">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pendingInvite.cover} alt="" style={{ width: 72, height: 72, borderRadius: 20, objectFit: "cover" }} />
            <div className="cc-sp"><div className="cc-t" style={{ fontSize: 19 }}>{pendingInvite.name}</div>
              <div className="cc-row" style={{ gap: 8, marginTop: 6 }}><AvatarRow people={pendingInvite.members.slice(0, 3).map(face)} more={pendingInvite.members.length - 3} /><span className="cc-s">{plural(pendingInvite.members.length, "member")}</span></div>
            </div>
          </div>
          <div className="cc-tiles c3"><Tile label="Share" value={ugx(pendingInvite.rules.sharePrice)} /><Tile label="Cycle" value={plural(pendingInvite.rules.months, "month")} /><Tile label="Meets" value={pendingInvite.meets} /></div>
          <div className="cc-card cc-row" style={{ boxShadow: "none" }}>
            <CcAvatar src={MEMBER_FACES[pendingInvite.invitedBy]} name={pendingInvite.invitedBy} />
            <div className="cc-sp"><div className="cc-s">Invited by</div><div className="cc-t">{pendingInvite.invitedBy} · Admin</div></div>
          </div>
          <button type="button" className="cc-btn" onClick={() => { setDeclined(cur => [...cur, pendingInvite.id]); setInvite(null); }}>Decline</button>
        </>}
      </CcSheet>
    </div>
  );
}

function CircleScreens({ g, meeting, openMeeting, updateMeeting, act, leave, back }: {
  g: DsLaGroup; meeting: PracticeMeeting; openMeeting: number; updateMeeting: (m: PracticeMeeting) => void; act: (a: DsLaAction) => void; leave: () => void; back: () => void;
}) {
  const admin = g.admins.includes(ME);
  const settings: PracticeSettings = g.settings ?? { meetDay: 5, part: "afternoon", lateFine: 2_000, approvalsNeeded: 2, membersInvite: false, commentsBy: "members" };
  const [sub, setSub] = useState<Sub>("hub");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [meetingTrigger, setMeetingTrigger] = useState(openMeeting);
  const [notice, setNotice] = useState<string | null>(null);
  const [pay, setPay] = useState<Pay | null>(null);
  const [method, setMethod] = useState<PayMethod>("wallet");
  const [done, setDone] = useState<Done | null>(null);
  const [shares, setShares] = useState(2);
  const [loanAmount, setLoanAmount] = useState(0);
  const [loanMonths, setLoanMonths] = useState(2);
  const [membersTab, setMembersTab] = useState<"all" | "officers" | "pending">("all");
  const [picked, setPicked] = useState<string[]>([]);
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>("all");
  const [fineFilter, setFineFilter] = useState<FineFilter>("all");
  const [fineMember, setFineMember] = useState("");
  const [fineReason, setFineReason] = useState("late");
  const [fineAmount, setFineAmount] = useState(settings.lateFine || 2_000);
  const [office, setOffice] = useState<PracticeOffice>(g.elections?.[0]?.office ?? "chair");
  const [ballot, setBallot] = useState<Record<string, string>>({});
  const [cashKind, setCashKind] = useState<CashKind>("shares");
  const [cashMember, setCashMember] = useState("");
  const [cashDay, setCashDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [cashCount, setCashCount] = useState(1);
  const [cashAmount, setCashAmount] = useState(5_000);
  const [prefs, setPrefs] = useState<CirclePrefs>(DEFAULT_PREFS);
  const [draft, setDraft] = useState<PracticeSettings>(settings);
  const [confirm, setConfirm] = useState<"leave" | "end" | null>(null);
  const [now] = useState(() => Date.now());

  const go = (next: Sub) => { setSheet(null); setNotice(null); setSub(next); scrollToTop(); };
  useRegisterNavBack(true, () => {
    if (sheet) setSheet(null);
    else if (sub === "checkout" || sub === "success" || sub !== "hub") go("hub");
    else back();
  }, 5);

  const holds = (g.holdings[ME] ?? 0) > 0;
  useEffect(() => { setPracticeClarionSupporter("circle", g.id, holds); }, [g.id, holds]);

  const open = g.phase === "open";
  const limit = loanLimit(g);
  const loan = g.loan;
  const canBuy = open && !g.pendingShares;
  const canRequest = open && limit > 0 && (!loan || loan.state === "settled");
  const myShares = g.holdings[ME] ?? 0;
  const est = previewShareOut(g).find(p => p.name === ME)?.amount;
  const month = Math.min(g.rules.months, Math.max(1, Math.floor((now - (g.cycleStart ?? now)) / MONTH) + 1));
  const unpaidMine = (g.fines ?? []).filter(f => f.name === ME && !f.paid);
  const election = g.elections?.find(e => e.office === office);
  const myVote = election?.votes[ME];

  /* approvals (officers) */
  const approvals: ApprovalVM[] = [];
  if (admin) {
    if (g.pendingShares > 0) approvals.push({ id: "mine-shares", face: face(ME), title: "You · " + plural(g.pendingShares, "share"), sub: "Wallet · Today", amount: g.pendingShares * g.rules.sharePrice, primary: "Confirm", secondary: "Later", onPrimary: () => act({ type: "confirm-shares" }), onSecondary: () => go("hub") });
    if (loan?.state === "requested" || loan?.state === "approved") approvals.push({ id: "mine-loan", face: face(ME), title: "You · Loan", sub: (loan.months ? plural(loan.months, "month") + " · " : "") + (loan.state === "approved" ? "Approved · release" : "Awaiting approval"), amount: loan.amount, primary: loan.state === "approved" ? "Release" : "Approve", secondary: "Decline", onPrimary: () => { if (loan.state === "requested") act({ type: "approve-loan" }); act({ type: "issue-loan" }); }, onSecondary: () => act({ type: "decline-loan" }) });
    if (loan?.state === "repayment-pending") approvals.push({ id: "mine-repay", face: face(ME), title: "You · Repayment", sub: "Wallet", amount: loanDue(loan.amount, g.rules), primary: "Confirm", secondary: "Later", onPrimary: () => act({ type: "confirm-repayment" }), onSecondary: () => go("hub") });
    for (const r of g.requests ?? []) approvals.push(r.kind === "shares"
      ? { id: r.id, face: face(r.name), title: r.name + " · " + plural(r.shares ?? 0, "share"), sub: (r.via ?? "Wallet") + " · " + dayLabel(r.at), amount: r.amount, primary: "Confirm", secondary: "Decline", onPrimary: () => act({ type: "approve-request", id: r.id }), onSecondary: () => act({ type: "decline-request", id: r.id }) }
      : { id: r.id, face: face(r.name), title: r.name + " · Loan", sub: (r.months ? plural(r.months, "month") + " · " : "") + r.approvals + " of " + settings.approvalsNeeded + " votes", amount: r.amount, primary: "Approve", secondary: "Decline", onPrimary: () => act({ type: "approve-request", id: r.id }), onSecondary: () => act({ type: "decline-request", id: r.id }) });
    for (const name of g.invites) approvals.push({ id: "inv-" + name, face: face(name), title: name + " wants to join", sub: "Invited by a member", primary: "Approve", secondary: "Decline", onPrimary: () => act({ type: "approve-invite", name }), onSecondary: () => act({ type: "decline-invite", name }) });
  }

  /* nav action per screen */
  const startPay = (p: Pay) => { setPay(p); go("checkout"); };
  const payShares = () => startPay({ kind: "shares", amount: shares * g.rules.sharePrice, shares, title: plural(shares, "share") + " · Cycle " + g.cycle, lines: [[shares + " × " + ugx(g.rules.sharePrice), shares * g.rules.sharePrice], ["Fee", 0]] });
  const loanDueNow = loan ? loanDue(loan.amount, g.rules) : 0;
  let action: NavPrimaryAction | null = null;
  if (sheet === "buy") action = { tone: "gold", label: "Pay " + ugx(shares * g.rules.sharePrice), disabled: !canBuy, onClick: payShares };
  else if (sheet === "request") action = { tone: "gold", label: "Request " + ugx(loanAmount), disabled: !canRequest || loanAmount <= 0 || loanAmount > limit, onClick: () => { act({ type: "request-loan", amount: loanAmount, months: loanMonths }); go("loan"); } };
  else if (sheet === "invite") action = { tone: "gold", label: picked.length ? "Send " + plural(picked.length, "invite") : "Choose people", icon: Mail, disabled: !picked.length, onClick: () => { picked.forEach(name => act({ type: "invite", name })); setPicked([]); setSheet(null); setNotice(plural(picked.length, "invite") + " sent"); } };
  else if (sheet === "fine") action = { tone: "gold", label: "Record " + ugx(fineAmount), disabled: !fineMember || fineAmount <= 0, onClick: () => { act({ type: "record-fine", name: fineMember, reason: fineReasons.find(r => r.id === fineReason)?.label ?? "Other", amount: fineAmount }); setSheet(null); setNotice("Fine recorded"); } };
  else if (sheet === "rules") action = null;
  else if (sub === "hub") action = { tone: "gold", label: "Buy shares", icon: Coins, disabled: !canBuy, onClick: () => { setShares(2); setSheet("buy"); },
    companion: { label: "Request loan", disabled: !canRequest, onClick: () => { setLoanAmount(Math.min(limit, Math.max(5_000, Math.round(limit / 2 / 5_000) * 5_000))); setLoanMonths(2); setSheet("request"); } } };
  else if (sub === "checkout" && pay) action = { tone: "gold", label: "Pay", detail: ugx(pay.amount), sublabel: method === "wallet" ? "Wallet" : "Mobile Money", confirmation: true, onClick: () => {
    const paidWith = method === "wallet" ? "Wallet" : "Mobile Money";
    if (pay.kind === "shares") { act({ type: "buy-shares", shares: pay.shares ?? 1 }); setDone({ title: "Shares bought", amount: pay.amount, status: "Awaiting treasurer", rows: [["Circle", g.name.replace(/ Circle$/, "")], ["Shares bought", String(pay.shares)], ["Your shares", String(myShares + (pay.shares ?? 0))], ["Paid with", paidWith], ["Reference", ref()]] }); }
    else if (pay.kind === "repay") { act({ type: "record-repayment" }); setDone({ title: "Loan repaid", amount: pay.amount, status: "Awaiting treasurer", rows: [["Circle", g.name.replace(/ Circle$/, "")], ["Paid with", paidWith], ["Reference", ref()]] }); }
    else { act({ type: "pay-fine", id: pay.fineId ?? "" }); setDone({ title: "Fine paid", amount: pay.amount, rows: [["Circle", g.name.replace(/ Circle$/, "")], ["Paid with", paidWith], ["Reference", ref()]] }); }
    go("success");
  } };
  else if (sub === "success") action = { tone: "gold", label: "Done", icon: Check, onClick: () => go("hub") };
  else if (sub === "loan" && loan?.state === "issued") action = { tone: "gold", label: "Repay " + ugx(loanDueNow), onClick: () => startPay({ kind: "repay", amount: loanDueNow, title: "Loan repayment", lines: [["Borrowed", loan.amount], ["Interest " + g.rules.interest + "%", loanDueNow - loan.amount]] }) };
  else if (sub === "members") action = { tone: "gold", label: "Invite members", icon: UserPlus, disabled: !admin && !settings.membersInvite && !open, onClick: () => { setPicked([]); setSheet("invite"); } };
  else if (sub === "approvals" && approvals.length) action = { tone: "gold", label: approvals.length === 1 ? approvals[0].primary : "Approve all " + approvals.length, icon: Check, onClick: () => approvals.forEach(a => a.onPrimary()) };
  else if (sub === "shareout" && admin) action = open
    ? { tone: "gold", label: "End cycle", icon: Trophy, onClick: () => setConfirm("end") }
    : g.phase === "ended"
      ? canShareOut(g)
        ? { tone: "gold", label: "Confirm share-out", detail: ugx(g.balance), confirmation: true, confirmationLabel: "Slide to share out", onClick: () => { act({ type: "share-out" }); setNotice("Share-out confirmed"); } }
        : { tone: "gold", label: "Settle loans first", icon: HandCoins, disabled: true, onClick: () => undefined }
      : { tone: "gold", label: "Start next cycle", icon: Plus, onClick: () => { act({ type: "start-cycle" }); go("hub"); } };
  else if (sub === "activity") action = { tone: "gold", label: "Statement", icon: Download, onClick: () => downloadStatement(g) };
  else if (sub === "settings") action = { tone: "gold", label: "Save", icon: Check, onClick: () => { if (admin) { act({ type: "update-settings", settings: draft }); setPracticeClarionPolicy("circle", g.id, draft.commentsBy === "members" ? "supporters_only" : "public"); } go("hub"); } };
  else if (sub === "fines") action = unpaidMine[0]
    ? { tone: "gold", label: "Pay " + ugx(unpaidMine[0].amount), onClick: () => startPay({ kind: "fine", fineId: unpaidMine[0].id, amount: unpaidMine[0].amount, title: unpaidMine[0].reason + " fine", lines: [[unpaidMine[0].reason + " fine", unpaidMine[0].amount]] }) }
    : admin ? { tone: "gold", label: "Record fine", icon: Plus, onClick: () => { setFineMember(""); setFineReason("late"); setFineAmount(settings.lateFine || 2_000); setSheet("fine"); } } : null;
  else if (sub === "elections" && election) action = myVote
    ? { tone: "gold", label: "Voted for " + (myVote === ME ? "you" : myVote), icon: Check, disabled: true, onClick: () => undefined }
    : { tone: "gold", label: ballot[office] ? "Vote for " + (ballot[office] === ME ? "yourself" : ballot[office]) : "Choose a candidate", icon: Vote, disabled: !ballot[office], onClick: () => { act({ type: "vote", office, candidate: ballot[office] }); setNotice("Vote cast"); } };
  else if (sub === "cash") action = { tone: "gold", label: "Save record", icon: Check, disabled: !cashMember || !open, onClick: () => { act({ type: "record-cash", name: cashMember, kind: cashKind, amount: cashKind === "shares" ? cashCount * g.rules.sharePrice : cashAmount, shares: cashKind === "shares" ? cashCount : undefined }); go("hub"); setNotice("Cash recorded"); } };
  useRegisterNavPrimaryAction(action, 2);

  const fineReasons = [
    { id: "late", label: "Late", amount: settings.lateFine || 2_000 },
    { id: "absent", label: "Absent", amount: Math.round((settings.lateFine || 2_000) * 2.5) },
    { id: "missed", label: "Missed saving", amount: Math.round((settings.lateFine || 2_000) * 1.5) },
    { id: "other", label: "Other", amount: null },
  ];
  const people = g.members.map(name => ({ id: name, ...face(name) }));
  const role = (name: string) => g.roles?.[name] ?? (g.admins.includes(name) ? "Admin" : "Member");
  const shortName = g.name.replace(/ Circle$/, "");
  const activity = (g.activity ?? []).slice().sort((a, b) => b.at - a.at);

  /* ---------- sub-screens ---------- */
  if (sub === "checkout" && pay) return (
    <div className="cc-root cc">
      <Heading title="Checkout" />
      <CheckoutBody method={method} setMethod={setMethod} cover={g.cover ?? COVERS[2]} title={g.name} sub={pay.title} lines={pay.lines} total={pay.amount} phone="MTN · 0772 ••• 418" />
      <Note>{pay.kind === "fine" ? "Goes to the circle's fines" : "Treasurer confirms your payment"}</Note>
    </div>
  );
  if (sub === "success" && done) return <div className="cc-root cc"><SuccessBody {...done} /></div>;
  if (sub === "loan") {
    const stage: LoanStage = !loan ? 0 : loan.state === "requested" ? 1 : loan.state === "approved" ? 2 : loan.state === "settled" ? 4 : 3;
    const months = loan?.months ?? 1;
    const startAt = loan?.at ?? now;
    const per = Math.round(loanDueNow / months);
    const repayments: Row[] = loan && stage < 4 ? Array.from({ length: months }, (_, i) => ({
      id: "r" + i, left: <span className={"cc-ico sm" + (i ? " grey" : "")} aria-hidden><Coins size={20} /></span>, title: shortDate(startAt + (i + 1) * MONTH),
      sub: i === 0 ? <span style={{ color: "var(--cc-goldtx)", fontWeight: 750 }}>{loan.state === "repayment-pending" ? "Awaiting treasurer" : "Due next"}</span> : "Upcoming", amount: ugx(per),
    })) : [];
    return (
      <div className="cc-root cc">
        <Heading title="My loan" sub={g.name} />
        {!loan ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><HandCoins size={30} /></span><div className="cc-t">No loan yet</div><div className="cc-s">You can borrow up to {ugx(limit)}</div>{canRequest && <button type="button" className="cc-btn gold" onClick={() => { setLoanAmount(Math.min(limit, Math.max(5_000, Math.round(limit / 2 / 5_000) * 5_000))); go("hub"); setSheet("request"); }}>Request loan</button>}</div>
          : <MyLoanBody left={stage >= 4 ? 0 : loanDueNow} stage={stage} borrowed={loan.amount} interest={loanDueNow - loan.amount} repayments={repayments}
              nextLine={stage === 1 ? "Waiting for " + plural(settings.approvalsNeeded, "officer") : stage === 2 ? "Approved · release soon" : stage >= 4 ? "All paid" : "Next: " + ugx(per) + " by " + shortDate(startAt + MONTH)} />}
      </div>
    );
  }
  if (sub === "members") {
    const officers = g.members.filter(n => g.roles?.[n] || g.admins.includes(n));
    const list = membersTab === "officers" ? officers : g.members;
    const available = PRACTICE_FRIENDS.filter(n => !g.members.includes(n) && !g.invites.includes(n));
    return (
      <div className="cc-root cc">
        <Heading title="Members" count={g.members.length} sub={g.name} />
        {notice && <Notice>{notice}</Notice>}
        <CcSegmented label="Show" value={membersTab} onChange={setMembersTab} options={[{ value: "all", label: "All" }, { value: "officers", label: "Officers" }, { value: "pending", label: "Pending", count: g.invites.length }]} />
        {membersTab === "pending"
          ? g.invites.length === 0 ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><UserPlus size={30} /></span><div className="cc-t">No one waiting</div></div>
            : g.invites.map(name => <ApprovalCard key={name} item={{ id: name, face: face(name), title: name + " wants to join", sub: "Invited by a member", primary: "Approve", secondary: "Decline", busy: !admin, onPrimary: () => act({ type: "approve-invite", name }), onSecondary: () => act({ type: "decline-invite", name }) }} />)
          : <List label="Members" rows={list.map((name): Row => ({ id: name, left: <CcAvatar src={MEMBER_FACES[name]} name={name} />, title: name === ME ? ME + " (you)" : name,
              sub: g.roles?.[name] ? <RolePill role={g.roles[name]} /> : g.admins.includes(name) ? <RolePill role="Admin" /> : "Member",
              amount: ugx((g.holdings[name] ?? 0) * g.rules.sharePrice), amountSub: plural(g.holdings[name] ?? 0, "share") }))} />}
        <CcSheet open={sheet === "invite"} onClose={() => setSheet(null)} title="Invite members">
          <ul className="cc-list">
            {available.map(name => <li key={name}><CcCheckbox checked={picked.includes(name)} onChange={on => setPicked(cur => on ? [...cur, name] : cur.filter(n => n !== name))} label={name} sub="Peebee contact" avatar={{ src: MEMBER_FACES[name] ?? null, name }} /></li>)}
            {available.length === 0 && <li className="cc-s">Everyone you know is already here</li>}
          </ul>
          <div className="cc-pair">
            <button type="button" className="cc-btn sm" onClick={() => { void navigator.clipboard?.writeText(location.origin + "/clarion/circles?open=" + g.id).catch(() => undefined); setNotice("Link copied"); }}><Copy size={18} aria-hidden />Copy link</button>
            <button type="button" className="cc-btn sm" onClick={() => { void navigator.share?.({ title: g.name, url: location.origin + "/clarion/circles?open=" + g.id }).catch(() => undefined); }}><Share2 size={18} aria-hidden />Share</button>
          </div>
        </CcSheet>
      </div>
    );
  }
  if (sub === "approvals") return (
    <div className="cc-root cc">
      <Heading title="Approvals" count={approvals.length} sub={g.name} />
      {approvals.length === 0 ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><Check size={30} /></span><div className="cc-t">All caught up</div></div>
        : approvals.map(item => <ApprovalCard key={item.id} item={item} />)}
    </div>
  );
  if (sub === "shareout") {
    const payouts = previewShareOut(g);
    const totalShares = payouts.reduce((s, p) => s + p.shares, 0);
    const interest = Math.max(0, g.balance - totalShares * g.rules.sharePrice);
    const last = g.history[g.history.length - 1];
    return (
      <div className="cc-root cc">
        <Heading title="Share-out" sub={"Cycle " + g.cycle + " · " + shortName} />
        {notice && <Notice>{notice}</Notice>}
        {g.phase === "shared" && last
          ? <><ShareOutBody total={last.total} shares={last.payouts.reduce((s, p) => s + p.shares, 0)} savings={last.total} interest={0}
              payouts={last.payouts.map(p => ({ id: p.name, left: <CcAvatar src={MEMBER_FACES[p.name]} name={p.name} />, title: p.name, sub: plural(p.shares, "share"), amount: ugx(p.amount) }))} />
              <Notice>Cycle {last.cycle} shared out</Notice></>
          : <ShareOutBody total={g.balance} shares={totalShares} savings={Math.min(g.balance, totalShares * g.rules.sharePrice)} interest={interest}
              payouts={payouts.map(p => ({ id: p.name, left: <CcAvatar src={MEMBER_FACES[p.name]} name={p.name} />, title: p.name, sub: plural(p.shares, "share"), amount: ugx(p.amount) }))} />}
        {g.phase === "ended" && !canShareOut(g) && <Notice tone="err">Settle pending shares and loans first</Notice>}
        <CcConfirm open={confirm === "end"} icon={Trophy} tone="gold" title="End this cycle?" body="No new shares or loans after this." confirmLabel="End cycle" cancelLabel="Not yet"
          onCancel={() => setConfirm(null)} onConfirm={() => { act({ type: "end-cycle" }); setConfirm(null); }} />
      </div>
    );
  }
  if (sub === "activity") {
    const filtered = filterActivity(activity, activityFilter);
    return (
      <div className="cc-root cc">
        <Heading title="Activity" sub={g.name} />
        <CcChips label="Filter activity" value={activityFilter} onChange={setActivityFilter} options={[
          { value: "all", label: "All" }, { value: "shares", label: "Shares", icon: Coins }, { value: "loans", label: "Loans", icon: HandCoins }, { value: "fines", label: "Fines", icon: Gavel }, { value: "meetings", label: "Meetings" },
        ]} />
        {filtered.length === 0 ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><ClipboardList size={30} /></span><div className="cc-t">Nothing here yet</div></div>
          : groupByDay(filtered).map(day => <div key={day.day} className="cc-col g8"><SectionTitle title={day.day} muted /><List rows={activityRows(day.items, false)} /></div>)}
      </div>
    );
  }
  if (sub === "settings") return (
    <div className="cc-root cc">
      <Heading title="Settings" sub={g.name} />
      <PrefsBody prefs={prefs} setPrefs={setPrefs} />
      {admin && <>
        <SectionTitle title="Circle rules" />
        <CcChoices label="Meeting day" columns={7} value={String(draft.meetDay)} onChange={d => setDraft({ ...draft, meetDay: Number(d) })} options={["M", "T", "W", "T", "F", "S", "S"].map((d, i) => ({ value: String(i), label: <span aria-label={WEEKDAY_NAMES[i]}>{d}</span> }))} />
        <div className="cc-fieldwrap"><span className="cc-label">Late fine</span><div className="cc-card"><CcStepper label="Late fine" value={draft.lateFine} onChange={v => setDraft({ ...draft, lateFine: v })} min={0} max={50_000} step={500} unit="UGX" /></div></div>
        <CcChoices label="Loan approvals" columns={3} value={String(draft.approvalsNeeded)} onChange={v => setDraft({ ...draft, approvalsNeeded: Number(v) })} options={[1, 2, 3].map(n => ({ value: String(n), label: plural(n, "officer") }))} />
      </>}
      <SettingsLinks onConstitution={() => setSheet("rules")} onStatement={() => go("activity")} onLeave={() => setConfirm("leave")} />
      <CcSheet open={sheet === "rules"} onClose={() => setSheet(null)} title="Circle rules" sub={g.name}>
        <KeyValues rows={[["Share price", ugx(g.rules.sharePrice)], ["Cycle", plural(g.rules.months, "month")], ["Loan limit", g.rules.loanMultiple + "× savings"], ["Interest", g.rules.interest + "%"], ["Late fine", settings.lateFine ? ugx(settings.lateFine) : "Off"], ["Loan approvals", plural(settings.approvalsNeeded, "officer")], ["Meets", "Weekly · " + WEEKDAY_NAMES[settings.meetDay]]]} />
      </CcSheet>
      <CcConfirm open={confirm === "leave"} icon={LogOut} title="Leave this circle?" body={"Your " + ugx(mySavings(g)) + " stays on your statement."} confirmLabel="Leave" cancelLabel="Stay"
        onCancel={() => setConfirm(null)} onConfirm={() => { setConfirm(null); leave(); }} />
    </div>
  );
  if (sub === "fines") return (
    <div className="cc-root cc">
      <Heading title="Fines" sub={g.name} />
      {notice && <Notice>{notice}</Notice>}
      <FinesBody filter={fineFilter} setFilter={setFineFilter} rules={fineReasons.filter(r => r.amount !== null).map(r => ({ label: r.label, amount: r.amount ?? 0 }))}
        rows={(g.fines ?? []).map(f => ({ id: f.id, who: face(f.name), reason: f.reason, amount: f.amount, paid: f.paid }))} />
      <CcSheet open={sheet === "fine"} onClose={() => setSheet(null)} title="Record fine">
        <RecordFineBody members={people} member={fineMember} setMember={setFineMember} reasons={fineReasons} reason={fineReason}
          setReason={r => { setFineReason(r); const amt = fineReasons.find(x => x.id === r)?.amount; if (amt) setFineAmount(amt); }} amount={fineAmount} setAmount={setFineAmount} />
      </CcSheet>
    </div>
  );
  if (sub === "elections") {
    const candidates = (election?.candidates ?? []).map(name => ({ id: name, ...face(name), name: name === ME ? ME + " (you)" : name, sub: role(name) }));
    return (
      <div className="cc-root cc">
        <Heading title="Elect officers" sub={election ? "Closes " + meetingLabel(election.closesAt) : "No election open"} />
        {notice && <Notice>{notice}</Notice>}
        {(g.elections ?? []).length === 0 ? <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><Vote size={30} /></span><div className="cc-t">No election open</div></div>
          : <ElectionBody roles={OFFICES.filter(o => g.elections?.some(e => e.office === o.value))} role={office} setRole={setOffice} candidates={candidates}
              choice={myVote ?? ballot[office] ?? ""} setChoice={c => setBallot({ ...ballot, [office]: c })} cast={Object.keys(election?.votes ?? {}).length} total={g.members.length} voted={!!myVote} />}
      </div>
    );
  }
  if (sub === "cash") return (
    <div className="cc-root cc">
      <Heading title="Record cash" sub="Paid at the meeting" />
      <CashBody kind={cashKind} setKind={setCashKind} members={people} member={cashMember} setMember={setCashMember} day={cashDay} setDay={setCashDay}
        count={cashCount} setCount={setCashCount} amount={cashAmount} setAmount={setCashAmount} sharePrice={g.rules.sharePrice} />
      <Note>A second officer confirms</Note>
    </div>
  );
  if (sub === "schedule") return (
    <div className="cc-root cc">
      <ScheduleMeetingScreen hosts={g.members.map(name => ({ id: name, ...face(name), name: name === ME ? ME : name, role: role(name) }))} meId={ME} usualDay={settings.meetDay}
        onSubmit={input => { act({ type: "schedule-meeting", at: input.at.getTime(), title: input.title, host: input.hostId, agenda: input.agenda }); go("hub"); setNotice("Meeting scheduled"); }} />
    </div>
  );

  /* ---------- hub ---------- */
  const tools: HubTool[] = [
    loan && loan.state !== "settled"
      ? { id: "loan", label: "My loan", sub: ugx(loanDueNow), icon: HandCoins, onClick: () => go("loan") }
      : { id: "loan", label: "Request loan", sub: canRequest ? "Up to " + shortUgx(limit) : "Not available", icon: HandCoins, onClick: () => { if (canRequest) { setLoanAmount(Math.min(limit, Math.max(5_000, Math.round(limit / 2 / 5_000) * 5_000))); setLoanMonths(2); setSheet("request"); } else go("loan"); } },
    ...(admin ? [{ id: "approvals", label: "Approvals", sub: approvals.length ? plural(approvals.length, "request") : "None", icon: Check, badge: approvals.length, onClick: () => go("approvals") }] : []),
    { id: "fines", label: "Fines", sub: (g.fines ?? []).filter(f => !f.paid).length + " unpaid", icon: Gavel, badge: unpaidMine.length, onClick: () => go("fines") },
    { id: "elections", label: "Elections", sub: (g.elections ?? []).length ? "Open" : "None", icon: Vote, onClick: () => go("elections") },
    ...(admin ? [
      { id: "cash", label: "Record cash", sub: "At meetings", icon: Coins, onClick: () => go("cash") },
      { id: "schedule", label: "Schedule", sub: "Next meeting", icon: CalendarPlus, onClick: () => go("schedule") },
      { id: "shareout", label: "Share-out", sub: g.phase === "open" ? "End of cycle" : g.phase === "ended" ? "Ready" : "Done", icon: Trophy, onClick: () => go("shareout") },
    ] : []),
    { id: "settings", label: "Settings", icon: Settings, onClick: () => { setDraft(settings); go("settings"); } },
  ];
  const latest = activity[0];
  const updates = { mode: "practice" as const, key: "circle-" + g.id, seed: () => practiceUpdatesFor({ id: "circle-" + g.id, kind: "dsla", title: g.name, tag: "Savings", update: latest?.title ?? "Cycle " + g.cycle + " is open.", supporters: g.members.length }) };
  const live = meeting.status === "open";
  return (
    <div className="cc-root cc">
      {notice && <Notice>{notice}</Notice>}
      <CircleCover height={210} circle={{ ...cardVM(g), line: plural(g.members.length, "member") + (g.meets ? " · Meets " + g.meets : "") }}
        topRight={<span className="cc-pill glass">{"Cycle " + g.cycle + " · " + (g.phase === "open" ? "Month " + month + " of " + g.rules.months : g.phase === "ended" ? "Ended" : "Shared out")}</span>} />
      <SavingsPanel mine={mySavings(g)} shares={myShares} sharePrice={g.rules.sharePrice} canBorrow={limit} shareOutEst={est}
        pending={g.pendingShares ? plural(g.pendingShares, "share") + " awaiting treasurer" : undefined} />
      <div className="cc-tiles"><Tile label="Circle balance" value={ugx(g.balance)} /><Tile label="Loan interest" value={g.rules.interest + "%"} /></div>
      {live
        ? <NextMeetingCard live kicker="Live now · 3 inside" when={meeting.agenda.length ? "Saturday meeting" : "Circle meeting"} onOpen={() => setMeetingTrigger(Date.now())} />
        : g.nextMeeting
          ? <NextMeetingCard kicker={"Next meeting · " + inDays(g.nextMeeting.at)} when={meetingLabel(g.nextMeeting.at)} onOpen={() => setMeetingTrigger(Date.now())} />
          : admin ? <NextMeetingCard kicker="No meeting yet" when="Schedule a meeting" onOpen={() => go("schedule")} /> : null}
      <ToolsGrid tools={tools} />
      <ClarionEngagementBar type="circle" id={g.id} kind="circle" title={g.name} side hideShares onAction={canBuy ? () => setSheet("buy") : undefined}
        share={{ url: "/clarion/circles?open=" + g.id, title: g.name, text: "Join " + g.name + " on Peebee" }} />
      <CircleUpdate g={g} title={latest?.title ?? "Cycle " + g.cycle + " is open"} when={latest ? dayLabel(latest.at) : "Today"} source={updates} />
      {g.phase === "open" && <CycleProgress label={"Month " + month + " of " + g.rules.months} pct={(month / g.rules.months) * 100}
        start={"Started " + shortDate(g.cycleStart ?? now)} end={"Share-out " + shortDate((g.cycleStart ?? now) + g.rules.months * MONTH)} />}
      <MembersRow faces={g.members.map(face)} count={g.members.length} onOpen={() => go("members")} />
      <SectionTitle title="Recent activity" action="See all" onAction={() => go("activity")} />
      {activity.length ? <List rows={activityRows(activity.slice(0, 3))} label="Recent activity" />
        : <div className="cc-card cc-empty"><span className="cc-ico" aria-hidden><ClipboardList size={30} /></span><div className="cc-t">No activity yet</div></div>}
      <CircleMeetingPractice key={g.id + ":" + g.cycle} group={g} admin={admin} meeting={meeting} update={updateMeeting} trigger={meetingTrigger} />
      <CcSheet open={sheet === "buy"} onClose={() => setSheet(null)} title="Buy shares" sub={g.name}>
        <BuySharesBody shares={shares} setShares={setShares} price={g.rules.sharePrice} max={Math.min(MAX_PRACTICE_SHARES, 50)} />
      </CcSheet>
      <CcSheet open={sheet === "request"} onClose={() => setSheet(null)} title="Request a loan" sub={g.name}>
        <LoanBody amount={loanAmount} setAmount={setLoanAmount} limit={limit} months={loanMonths} setMonths={setLoanMonths} interestPct={g.rules.interest} />
      </CcSheet>
    </div>
  );
}

function CircleUpdate({ g, title, when, source }: { g: DsLaGroup; title: string; when: string; source: Parameters<typeof ClarionUpdatesSheet>[0]["source"] }) {
  const sheet = useUpdatesSheet();
  return <>
    <LatestUpdate image={g.updateImage ?? "/clarion/update-circle-new.webp"} when={when} title={title} onOpen={sheet.show} />
    <ClarionUpdatesSheet open={sheet.open} onClose={sheet.hide} title={g.name} source={source} />
  </>;
}

function downloadStatement(g: DsLaGroup) {
  const rows = [["Date", "Entry", "Amount (UGX)"], ...(g.activity ?? []).map(a => [new Date(a.at).toISOString().slice(0, 10), a.title, a.amount === undefined ? "" : (a.sign === "-" ? "-" : "") + a.amount])];
  const csv = rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url; a.download = g.name.replace(/\W+/g, "-").toLowerCase() + "-statement.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

