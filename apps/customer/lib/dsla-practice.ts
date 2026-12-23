// Browser-memory walkthrough only. No real membership, transfers, credit or account data.
export type Rules = { sharePrice: number; months: number; loanMultiple: number; interest: number };
export type Role = "member" | "admin";
type Loan = { amount: number; state: "requested" | "approved" | "issued" | "repayment-pending" | "settled"; months?: number; at?: number };
export type PracticeFine = { id: string; name: string; reason: string; amount: number; paid: boolean; at: number };
export type PracticeCash = { id: string; name: string; kind: "shares" | "repayment" | "fine"; amount: number; shares?: number; at: number };
export type PracticeOffice = "chair" | "treasurer" | "secretary";
export type PracticeElection = { office: PracticeOffice; closesAt: number; candidates: string[]; votes: Record<string, string> };
export type PracticeRequest = { id: string; name: string; kind: "shares" | "loan"; amount: number; shares?: number; months?: number; approvals: number; via?: string; at: number };
export type PracticeActivity = { id: string; kind: "shares" | "loans" | "repay" | "fines" | "meetings" | "members"; title: string; sub?: string; amount?: number; sign?: "+" | "-"; at: number };
export type PracticeSettings = { meetDay: number; part: "morning" | "afternoon" | "evening"; lateFine: number; approvalsNeeded: number; membersInvite: boolean; commentsBy: "members" | "anyone" };
export type PracticeMeetingPlan = { at: number; title: string; host: string; agenda: string[] };
export type PracticeInvitation = { id: string; name: string; cover: string; members: string[]; invitedBy: string; rules: Rules; meets: string; settings: PracticeSettings };
type Payout = { name: string; shares: number; amount: number };
type ShareOut = { cycle: number; total: number; payouts: Payout[]; ledger: string[] };
export type DsLaGroup = {
  id: string; name: string; rules: Rules; members: string[]; admins: string[];
  invites: string[]; cycle: number; phase: "open" | "ended" | "shared";
  holdings: Record<string, number>; balance: number; pendingShares: number;
  loan?: Loan; history: ShareOut[]; ledger: string[];
  /** Card cover photo and meeting rhythm shown on the circle card. */
  cover?: string; meets?: string;
  /** Photo for the circle's latest update. */
  updateImage?: string;
  /** Demo governance data so Practice shows the same screens as live Circles. */
  roles?: Record<string, string>; fines?: PracticeFine[]; cash?: PracticeCash[]; elections?: PracticeElection[];
  requests?: PracticeRequest[]; activity?: PracticeActivity[]; settings?: PracticeSettings; nextMeeting?: PracticeMeetingPlan;
  /** When the current cycle started (ms). */
  cycleStart?: number;
};
export type DsLaAction =
  | { type: "invite" | "approve-invite" | "decline-invite" | "appoint-admin"; name: string }
  | { type: "buy-shares"; shares: number }
  | { type: "request-loan"; amount: number; months?: number }
  | { type: "record-fine"; name: string; reason: string; amount: number }
  | { type: "pay-fine"; id: string }
  | { type: "vote"; office: PracticeOffice; candidate: string }
  | { type: "record-cash"; name: string; kind: PracticeCash["kind"]; amount: number; shares?: number }
  | { type: "approve-request" | "decline-request"; id: string }
  | { type: "schedule-meeting"; at: number; title: string; host: string; agenda: string[] }
  | { type: "update-settings"; settings: PracticeSettings }
  | { type: "confirm-shares" | "approve-loan" | "decline-loan" | "issue-loan" | "record-repayment" | "confirm-repayment" | "end-cycle" | "share-out" | "start-cycle" };

export const ME = "Amina";
export const PRACTICE_FRIENDS = ["Nina", "Joan", "Isaac"];
/** Faces for circle avatar stacks; unknown names fall back to initials. */
export const MEMBER_FACES: Record<string, string> = {
  Amina: "/practice-people/aisha-namukasa.webp", Daniel: "/practice-people/david-ssemwogerere.webp", Grace: "/practice-people/grace-atim.webp",
  Joseph: "/practice-people/joseph-mugisha.webp", Agnes: "/practice-people/agnes-tendo.webp", Betty: "/practice-people/betty-nalwoga.webp",
  Dorothy: "/practice-people/dorothy-nankya.webp", Maria: "/practice-people/maria-nakitende.webp", Joan: "/practice-people/joan-akello.webp",
  Isaac: "/practice-people/isaac-wamala.webp", Nina: "/practice-people/maria-nakitende.webp",
};
export const MAX_PRACTICE_SHARES = 1000;
export const ugx = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
export const loanDue = (amount: number, rules: Rules) => amount + Math.round(amount * rules.interest / 100);
export const loanLimit = (group: DsLaGroup) => Math.min(group.balance, (group.holdings[ME] ?? 0) * group.rules.sharePrice * group.rules.loanMultiple);

export const DEFAULT_SETTINGS: PracticeSettings = { meetDay: 5, part: "afternoon", lateFine: 2_000, approvalsNeeded: 2, membersInvite: false, commentsBy: "members" };
export const WEEKDAY_NAMES = ["Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays", "Sundays"];
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Next given weekday (0 = Monday) at the hour, strictly after today. */
export function nextDayAt(day: number, hour: number, now = Date.now()) {
  const d = new Date(now);
  d.setHours(hour, 0, 0, 0);
  const delta = (day - ((d.getDay() + 6) % 7) + 7) % 7 || 7;
  d.setDate(d.getDate() + delta);
  return d.getTime();
}
const at = (hoursAgo: number, now: number) => now - hoursAgo * HOUR;
let seq = 0;
const uid = (prefix: string) => prefix + "-" + Date.now().toString(36) + "-" + (++seq);

export function practiceInvitations(now = Date.now()): PracticeInvitation[] {
  void now;
  return [{
    id: "nakawa", name: "Nakawa Savers Circle", cover: "/clarion/circle-new.webp", members: ["Betty", "Dorothy", "Maria", "Joan", "Isaac", "Agnes"], invitedBy: "Betty",
    rules: { sharePrice: 5_000, months: 12, loanMultiple: 2, interest: 10 }, meets: "Mondays", settings: { ...DEFAULT_SETTINGS, meetDay: 0, part: "morning" },
  }];
}

export function joinFromInvitation(invite: PracticeInvitation, now = Date.now()): DsLaGroup {
  const g = newGroup(invite.id, invite.name, invite.rules);
  return {
    ...g, members: [...invite.members, ME], admins: [invite.invitedBy], cover: invite.cover, meets: invite.meets, settings: invite.settings,
    holdings: Object.fromEntries(invite.members.map((name, i) => [name, 2 + (i % 3)])), balance: invite.members.reduce((s, _n, i) => s + (2 + (i % 3)) * invite.rules.sharePrice, 0),
    roles: { [invite.invitedBy]: "Chair" }, cycleStart: now - 30 * DAY, nextMeeting: { at: nextDayAt(invite.settings.meetDay, 9, now), title: "Monday meeting", host: invite.invitedBy, agenda: ["Welcome & attendance", "Shares & loans", "Next steps"] },
    activity: [{ id: uid("act"), kind: "members", title: "You joined", at: now }], updateImage: "/clarion/update-circle-new.webp",
  };
}

export function newGroup(id: string, name: string, rules: Rules): DsLaGroup {
  return { id, name, rules, members: [ME], admins: [ME], invites: [], cycle: 1, phase: "open", holdings: {}, balance: 0, pendingShares: 0, history: [], ledger: [] };
}

export function initialGroups(now = Date.now()): DsLaGroup[] {
  const group = newGroup("katabi", "Katabi Neighbours Circle", { sharePrice: 10_000, months: 9, loanMultiple: 2, interest: 10 });
  const market = newGroup("kitoro", "Kitoro Market Women", { sharePrice: 5_000, months: 12, loanMultiple: 3, interest: 5 });
  const agenda = ["Welcome & attendance", "Shares & loans", "Next steps"];
  return [
    { ...group, members: [ME, "Daniel", "Grace", "Joseph", "Agnes"], holdings: { [ME]: 4, Daniel: 2, Grace: 3, Joseph: 2, Agnes: 1 }, balance: 120_000, ledger: ["Opening savings: 12 confirmed shares."], cover: "/clarion/circle-katabi.webp", meets: "Saturdays", updateImage: "/clarion/update-circle-katabi.webp",
      settings: { ...DEFAULT_SETTINGS }, roles: { [ME]: "Chair", Daniel: "Treasurer", Grace: "Secretary" }, cycleStart: now - 113 * DAY,
      nextMeeting: { at: nextDayAt(5, 16, now), title: "Saturday meeting", host: ME, agenda },
      invites: ["Joan"],
      requests: [
        { id: "req-grace", name: "Grace", kind: "shares", shares: 3, amount: 30_000, approvals: 0, via: "Mobile Money", at: at(2, now) },
        { id: "req-joseph", name: "Joseph", kind: "loan", amount: 30_000, months: 2, approvals: 1, at: at(20, now) },
      ],
      fines: [
        { id: "fine-agnes", name: "Agnes", reason: "Late", amount: 2_000, paid: false, at: at(24 * 10, now) },
        { id: "fine-joseph", name: "Joseph", reason: "Absent", amount: 5_000, paid: false, at: at(24 * 10, now) },
        { id: "fine-grace", name: "Grace", reason: "Late", amount: 2_000, paid: true, at: at(24 * 17, now) },
        { id: "fine-daniel", name: "Daniel", reason: "Missed saving", amount: 3_000, paid: true, at: at(24 * 24, now) },
      ],
      elections: [
        { office: "chair", closesAt: nextDayAt(5, 18, now), candidates: [ME, "Daniel", "Grace"], votes: { Daniel: ME, Grace: ME, Joseph: "Daniel" } },
        { office: "treasurer", closesAt: nextDayAt(5, 18, now), candidates: ["Daniel", "Joseph"], votes: { Grace: "Daniel" } },
        { office: "secretary", closesAt: nextDayAt(5, 18, now), candidates: ["Grace", "Agnes"], votes: {} },
      ],
      cash: [{ id: "cash-daniel", name: "Daniel", kind: "shares", amount: 20_000, shares: 2, at: at(24 * 3 + 2, now) }],
      activity: [
        { id: "a1", kind: "repay", title: "Joseph repaid loan", sub: "Wallet", amount: 22_000, sign: "+", at: at(24 * 3, now) },
        { id: "a2", kind: "shares", title: "Daniel bought 2 shares", sub: "Cash at meeting", amount: 20_000, sign: "+", at: at(24 * 3 + 2, now) },
        { id: "a3", kind: "loans", title: "Daniel borrowed", sub: "2 months", amount: 20_000, sign: "-", at: at(24 * 10, now) },
        { id: "a4", kind: "fines", title: "Agnes · late fine", sub: "Meeting", amount: 2_000, sign: "+", at: at(24 * 10 + 1, now) },
        { id: "a5", kind: "members", title: "5 members joined", at: at(24 * 30, now) },
      ],
    },
    { ...market, members: [ME, "Betty", "Dorothy", "Maria", "Joan", "Agnes"], admins: ["Betty"], holdings: { [ME]: 6, Betty: 10, Dorothy: 8, Maria: 7, Joan: 5, Agnes: 4 }, balance: 200_000, ledger: ["Opening savings: 40 confirmed shares."], cover: "/clarion/circle-market.webp", meets: "Mondays", updateImage: "/clarion/update-circle-market.webp",
      settings: { ...DEFAULT_SETTINGS, meetDay: 0, part: "morning", lateFine: 1_000 }, roles: { Betty: "Chair", Dorothy: "Treasurer" }, cycleStart: now - 61 * DAY,
      nextMeeting: { at: nextDayAt(0, 9, now), title: "Monday meeting", host: "Betty", agenda },
      fines: [
        { id: "fine-me", name: ME, reason: "Absent", amount: 2_500, paid: false, at: at(24 * 6, now) },
        { id: "fine-maria", name: "Maria", reason: "Late", amount: 1_000, paid: true, at: at(24 * 13, now) },
      ],
      elections: [{ office: "treasurer", closesAt: nextDayAt(0, 18, now), candidates: ["Dorothy", "Joan"], votes: { Betty: "Dorothy" } }],
      cash: [], requests: [],
      activity: [
        { id: "b1", kind: "shares", title: "Betty bought 4 shares", sub: "Mobile Money", amount: 20_000, sign: "+", at: at(5, now) },
        { id: "b2", kind: "fines", title: "Maria · late fine", sub: "Meeting", amount: 1_000, sign: "+", at: at(24 * 13, now) },
        { id: "b3", kind: "members", title: "6 members joined", at: at(24 * 60, now) },
      ],
    },
  ];
}

const addActivity = (g: DsLaGroup, entry: Omit<PracticeActivity, "id" | "at">): PracticeActivity[] => [{ id: uid("act"), at: Date.now(), ...entry }, ...(g.activity ?? [])];

export function canShareOut(group: DsLaGroup) {
  return group.phase === "ended" && !group.pendingShares && (!group.loan || group.loan.state === "settled")
    && Object.values(group.holdings).some(shares => shares > 0);
}

// Whole shillings. Allocate rounding remainders by fractional entitlement, then by name.
export function previewShareOut(group: DsLaGroup): Payout[] {
  const amounts = Object.entries(group.holdings).filter(([, shares]) => shares > 0);
  const totalShares = amounts.reduce((total, [, shares]) => total + shares, 0);
  if (totalShares === 0) return [];
  const payouts = amounts.map(([name, shares]) => ({
    name, shares, amount: Math.floor(group.balance * shares / totalShares), remainder: (group.balance * shares) % totalShares,
  })).sort((a, b) => b.remainder - a.remainder || a.name.localeCompare(b.name));
  const remaining = group.balance - payouts.reduce((total, row) => total + row.amount, 0);
  return payouts.map(({ name, shares, amount }, i) => ({ name, shares, amount: amount + Number(i < remaining) }));
}

export function applyAction(g: DsLaGroup, role: Role, a: DsLaAction): DsLaGroup {
  const admin = role === "admin" && g.admins.includes(ME);
  const member = g.members.includes(ME);
  const open = g.phase === "open";
  const loan = g.loan;
  const log = (change: Partial<DsLaGroup>, entry: string) => ({ ...g, ...change, ledger: [...g.ledger, entry] });
  switch (a.type) {
    case "invite":
      return member && PRACTICE_FRIENDS.includes(a.name) && !g.members.includes(a.name) && !g.invites.includes(a.name)
        ? { ...g, invites: [...g.invites, a.name] } : g;
    case "approve-invite":
      return admin && g.invites.includes(a.name) && !g.members.includes(a.name)
        ? { ...g, invites: g.invites.filter(name => name !== a.name), members: [...g.members, a.name] } : g;
    case "decline-invite":
      return admin ? { ...g, invites: g.invites.filter(name => name !== a.name) } : g;
    case "appoint-admin":
      return admin && g.members.includes(a.name) && !g.admins.includes(a.name)
        ? { ...g, admins: [...g.admins, a.name] } : g;
    case "buy-shares":
      return member && open && !g.pendingShares && Number.isInteger(a.shares) && a.shares >= 1 && a.shares <= MAX_PRACTICE_SHARES && Number.isSafeInteger(a.shares * g.rules.sharePrice)
        ? { ...g, pendingShares: a.shares } : g;
    case "confirm-shares":
      return admin && g.phase !== "shared" && g.pendingShares > 0
        ? log({ balance: g.balance + g.pendingShares * g.rules.sharePrice, holdings: { ...g.holdings, [ME]: (g.holdings[ME] ?? 0) + g.pendingShares }, pendingShares: 0, activity: addActivity(g, { kind: "shares", title: "You bought " + g.pendingShares + (g.pendingShares === 1 ? " share" : " shares"), amount: g.pendingShares * g.rules.sharePrice, sign: "+" }) }, `Share purchase confirmed: ${ugx(g.pendingShares * g.rules.sharePrice)}.`) : g;
    case "request-loan":
      return member && open && (!loan || loan.state === "settled") && Number.isSafeInteger(a.amount) && a.amount > 0 && a.amount <= loanLimit(g)
        ? { ...g, loan: { amount: a.amount, state: "requested", months: a.months && a.months >= 1 && a.months <= 12 ? Math.round(a.months) : undefined, at: Date.now() } } : g;
    case "approve-loan":
      return admin && open && loan?.state === "requested" && loan.amount <= loanLimit(g)
        ? { ...g, loan: { ...loan, state: "approved" } } : g;
    case "decline-loan":
      return admin && (loan?.state === "requested" || loan?.state === "approved") ? { ...g, loan: undefined } : g;
    case "issue-loan":
      return admin && open && loan?.state === "approved" && loan.amount <= loanLimit(g)
        ? log({ loan: { ...loan, state: "issued" }, balance: g.balance - loan.amount, activity: addActivity(g, { kind: "loans", title: "You borrowed", sub: loan.months ? loan.months + (loan.months === 1 ? " month" : " months") : undefined, amount: loan.amount, sign: "-" }) }, `Loan release confirmed: ${ugx(loan.amount)}.`) : g;
    case "record-repayment":
      return member && loan?.state === "issued" ? { ...g, loan: { ...loan, state: "repayment-pending" } } : g;
    case "confirm-repayment":
      return admin && loan?.state === "repayment-pending"
        ? log({ loan: { ...loan, state: "settled" }, balance: g.balance + loanDue(loan.amount, g.rules), activity: addActivity(g, { kind: "repay", title: "You repaid loan", amount: loanDue(loan.amount, g.rules), sign: "+" }) }, `Repayment confirmed: ${ugx(loanDue(loan.amount, g.rules))}.`) : g;
    case "end-cycle":
      return admin && open && (!loan || loan.state === "settled" || loan.state === "issued" || loan.state === "repayment-pending")
        ? { ...g, phase: "ended" } : g;
    case "share-out": {
      if (!admin || !canShareOut(g)) return g;
      const note = `Cycle ${g.cycle} share-out confirmed: ${ugx(g.balance)}.`;
      const closed = { cycle: g.cycle, total: g.balance, payouts: previewShareOut(g), ledger: [...g.ledger, note] };
      return log({ phase: "shared", balance: 0, history: [...g.history, closed] }, note);
    }
    case "record-fine":
      return admin && g.members.includes(a.name) && a.reason.trim() && Number.isSafeInteger(a.amount) && a.amount > 0 && a.amount <= 1_000_000
        ? { ...g, fines: [{ id: uid("fine"), name: a.name, reason: a.reason.trim(), amount: a.amount, paid: false, at: Date.now() }, ...(g.fines ?? [])],
            activity: addActivity(g, { kind: "fines", title: (a.name === ME ? "You" : a.name) + " · " + a.reason.trim().toLowerCase() + " fine", amount: a.amount }) } : g;
    case "pay-fine": {
      const fine = g.fines?.find(f => f.id === a.id);
      if (!fine || fine.paid || (fine.name !== ME && !admin)) return g;
      return log({ balance: g.balance + fine.amount, fines: g.fines!.map(f => f.id === a.id ? { ...f, paid: true } : f),
        activity: addActivity(g, { kind: "fines", title: (fine.name === ME ? "You" : fine.name) + " paid a fine", sub: fine.reason, amount: fine.amount, sign: "+" }) }, `Fine paid: ${ugx(fine.amount)}.`);
    }
    case "vote": {
      const election = g.elections?.find(e => e.office === a.office);
      if (!member || !election || !election.candidates.includes(a.candidate) || election.votes[ME]) return g;
      return { ...g, elections: g.elections!.map(e => e.office === a.office ? { ...e, votes: { ...e.votes, [ME]: a.candidate } } : e) };
    }
    case "record-cash": {
      if (!admin || !open || !g.members.includes(a.name) || !Number.isSafeInteger(a.amount) || a.amount <= 0) return g;
      const shares = a.kind === "shares" ? Math.max(1, Math.round(a.shares ?? a.amount / g.rules.sharePrice)) : undefined;
      const amount = a.kind === "shares" ? shares! * g.rules.sharePrice : a.amount;
      const who = a.name === ME ? "You" : a.name;
      return log({
        balance: g.balance + amount, cash: [{ id: uid("cash"), name: a.name, kind: a.kind, amount, shares, at: Date.now() }, ...(g.cash ?? [])],
        holdings: shares ? { ...g.holdings, [a.name]: (g.holdings[a.name] ?? 0) + shares } : g.holdings,
        activity: addActivity(g, { kind: a.kind === "shares" ? "shares" : a.kind === "fine" ? "fines" : "repay", title: a.kind === "shares" ? who + " bought " + shares + (shares === 1 ? " share" : " shares") : a.kind === "fine" ? who + " paid a fine" : who + " repaid loan", sub: "Cash at meeting", amount, sign: "+" }),
      }, `Cash recorded: ${ugx(amount)} from ${a.name}.`);
    }
    case "approve-request": {
      const req = g.requests?.find(r => r.id === a.id);
      if (!admin || !open || !req) return g;
      const rest = g.requests!.filter(r => r.id !== a.id);
      if (req.kind === "shares") {
        const shares = req.shares ?? 0;
        return log({ requests: rest, balance: g.balance + req.amount, holdings: { ...g.holdings, [req.name]: (g.holdings[req.name] ?? 0) + shares },
          activity: addActivity(g, { kind: "shares", title: req.name + " bought " + shares + (shares === 1 ? " share" : " shares"), sub: req.via, amount: req.amount, sign: "+" }) }, `Share purchase confirmed: ${ugx(req.amount)}.`);
      }
      const needed = g.settings?.approvalsNeeded ?? 1;
      if (req.approvals + 1 < needed) return { ...g, requests: g.requests!.map(r => r.id === a.id ? { ...r, approvals: r.approvals + 1 } : r) };
      if (req.amount > g.balance) return g;
      return log({ requests: rest, balance: g.balance - req.amount,
        activity: addActivity(g, { kind: "loans", title: req.name + " borrowed", sub: req.months ? req.months + (req.months === 1 ? " month" : " months") : undefined, amount: req.amount, sign: "-" }) }, `Loan release confirmed: ${ugx(req.amount)}.`);
    }
    case "decline-request":
      return admin && g.requests?.some(r => r.id === a.id) ? { ...g, requests: g.requests.filter(r => r.id !== a.id) } : g;
    case "schedule-meeting":
      return admin && a.title.trim() && Number.isFinite(a.at) && a.at > Date.now() && g.members.includes(a.host)
        ? { ...g, nextMeeting: { at: a.at, title: a.title.trim(), host: a.host, agenda: a.agenda.slice(0, 20) },
            activity: addActivity(g, { kind: "meetings", title: "Meeting scheduled", sub: a.title.trim() }) } : g;
    case "update-settings":
      return admin ? { ...g, settings: { ...a.settings }, meets: WEEKDAY_NAMES[a.settings.meetDay] ?? g.meets } : g;
    case "start-cycle":
      return admin && g.phase === "shared"
        ? { ...g, cycle: g.cycle + 1, phase: "open", holdings: {}, balance: 0, pendingShares: 0, loan: undefined, ledger: [], cycleStart: Date.now(), requests: [], fines: [], cash: [] } : g;
  }
}
