// Browser-memory walkthrough only. No real membership, transfers, credit or account data.
export type Rules = { sharePrice: number; months: number; loanMultiple: number; interest: number };
export type Role = "member" | "admin";
type Loan = { amount: number; state: "requested" | "approved" | "issued" | "repayment-pending" | "settled" };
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
};
export type DsLaAction =
  | { type: "invite" | "approve-invite" | "decline-invite" | "appoint-admin"; name: string }
  | { type: "buy-shares"; shares: number }
  | { type: "request-loan"; amount: number }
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

export function newGroup(id: string, name: string, rules: Rules): DsLaGroup {
  return { id, name, rules, members: [ME], admins: [ME], invites: [], cycle: 1, phase: "open", holdings: {}, balance: 0, pendingShares: 0, history: [], ledger: [] };
}

export function initialGroups(): DsLaGroup[] {
  const group = newGroup("katabi", "Katabi Neighbours Circle", { sharePrice: 10_000, months: 9, loanMultiple: 2, interest: 10 });
  const market = newGroup("kitoro", "Kitoro Market Women", { sharePrice: 5_000, months: 12, loanMultiple: 3, interest: 5 });
  return [
    { ...group, members: [ME, "Daniel", "Grace", "Joseph", "Agnes"], holdings: { [ME]: 4, Daniel: 2, Grace: 3, Joseph: 2, Agnes: 1 }, balance: 120_000, ledger: ["Opening savings: 12 confirmed shares."], cover: "/clarion/circle-katabi.webp", meets: "Saturdays", updateImage: "/clarion/update-circle-katabi.webp" },
    { ...market, members: [ME, "Betty", "Dorothy", "Maria", "Joan", "Agnes"], admins: ["Betty"], holdings: { [ME]: 6, Betty: 10, Dorothy: 8, Maria: 7, Joan: 5, Agnes: 4 }, balance: 200_000, ledger: ["Opening savings: 40 confirmed shares."], cover: "/clarion/circle-market.webp", meets: "Mondays", updateImage: "/clarion/update-circle-market.webp" },
  ];
}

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
        ? log({ balance: g.balance + g.pendingShares * g.rules.sharePrice, holdings: { ...g.holdings, [ME]: (g.holdings[ME] ?? 0) + g.pendingShares }, pendingShares: 0 }, `Share purchase confirmed: ${ugx(g.pendingShares * g.rules.sharePrice)}.`) : g;
    case "request-loan":
      return member && open && (!loan || loan.state === "settled") && Number.isSafeInteger(a.amount) && a.amount > 0 && a.amount <= loanLimit(g)
        ? { ...g, loan: { amount: a.amount, state: "requested" } } : g;
    case "approve-loan":
      return admin && open && loan?.state === "requested" && loan.amount <= loanLimit(g)
        ? { ...g, loan: { ...loan, state: "approved" } } : g;
    case "decline-loan":
      return admin && (loan?.state === "requested" || loan?.state === "approved") ? { ...g, loan: undefined } : g;
    case "issue-loan":
      return admin && open && loan?.state === "approved" && loan.amount <= loanLimit(g)
        ? log({ loan: { ...loan, state: "issued" }, balance: g.balance - loan.amount }, `Loan release confirmed: ${ugx(loan.amount)}.`) : g;
    case "record-repayment":
      return member && loan?.state === "issued" ? { ...g, loan: { ...loan, state: "repayment-pending" } } : g;
    case "confirm-repayment":
      return admin && loan?.state === "repayment-pending"
        ? log({ loan: { ...loan, state: "settled" }, balance: g.balance + loanDue(loan.amount, g.rules) }, `Repayment confirmed: ${ugx(loanDue(loan.amount, g.rules))}.`) : g;
    case "end-cycle":
      return admin && open && (!loan || loan.state === "settled" || loan.state === "issued" || loan.state === "repayment-pending")
        ? { ...g, phase: "ended" } : g;
    case "share-out": {
      if (!admin || !canShareOut(g)) return g;
      const note = `Cycle ${g.cycle} share-out confirmed: ${ugx(g.balance)}.`;
      const closed = { cycle: g.cycle, total: g.balance, payouts: previewShareOut(g), ledger: [...g.ledger, note] };
      return log({ phase: "shared", balance: 0, history: [...g.history, closed] }, note);
    }
    case "start-cycle":
      return admin && g.phase === "shared"
        ? { ...g, cycle: g.cycle + 1, phase: "open", holdings: {}, balance: 0, pendingShares: 0, loan: undefined, ledger: [] } : g;
  }
}
