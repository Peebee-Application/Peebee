"use client";

import { useClarionPracticeReview } from "./ClarionPracticeReview";
import { ChevronRight, LockKeyhole, Plus } from "lucide-react";
import { useState, type Dispatch, type FormEvent, type SetStateAction } from "react";
import { applyAction, canShareOut, loanDue, loanLimit, ME, newGroup, PRACTICE_FRIENDS, previewShareOut, ugx, type DsLaAction, type DsLaGroup, type Role } from "../../lib/dsla-practice";

const card = "space-y-3 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 shadow-sm";
const primary = "min-h-11 rounded-full bg-gold px-4 py-2 text-sm font-bold text-ink-gold disabled:opacity-60";
const secondary = "min-h-11 rounded-full border border-[var(--border-faint)] px-4 py-2 text-sm font-semibold text-ink";
const field = "block min-h-11 w-full rounded-xl border border-[var(--border-faint)] px-3 text-sm text-ink";

export function DsLaPractice({ groups, setGroups }: { groups: DsLaGroup[]; setGroups: Dispatch<SetStateAction<DsLaGroup[]>> }) {
  const [id, setId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const group = groups.find(item => item.id === id);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = String(fields.get("name") ?? "").trim();
    if (!name) return;
    const next = newGroup(crypto.randomUUID(), name, {
      sharePrice: Number(fields.get("price")), months: Number(fields.get("months")),
      loanMultiple: Number(fields.get("multiple")), interest: Number(fields.get("interest")),
    });
    setGroups(current => [...current, next]);
    setCreating(false);
    setId(next.id);
  }

  if (creating) return (
    <form onSubmit={create} className={card}>
      <h2 className="font-bold text-ink">Set up a practice circle</h2>
      <label className="block space-y-1 text-sm font-semibold text-ink">Group name<input className={field} required maxLength={45} name="name" defaultValue="Friends &amp; Neighbours Circle" /></label>
      <div className="grid grid-cols-2 gap-3">
        <Choice name="price" label="Share price" options={[[5000, "UGX 5,000"], [10000, "UGX 10,000"]]} />
        <Choice name="months" label="Cycle length" options={[[9, "9 months"], [12, "12 months"]]} />
        <Choice name="multiple" label="Loan cap" options={[[2, "2× savings"], [3, "3× savings"]]} />
        <Choice name="interest" label="Cycle loan interest" options={[[0, "0%"], [5, "5%"], [10, "10%"]]} />
      </div>
      <p className="text-sm text-ink-500">You’re the founding admin. Once members join, you can appoint other admins.</p>
      <div className="flex flex-wrap gap-2"><button type="submit" className={primary}>Create private circle</button><button type="button" className={secondary} onClick={() => setCreating(false)}>Cancel</button></div>
    </form>
  );

  if (group) return <GroupView key={group.id} group={group} back={() => setId(null)} act={(role, action) => setGroups(current => current.map(item => item.id === group.id ? applyAction(item, role, action) : item))} />;

  return (
    <section className="space-y-3" aria-labelledby="private-dslas">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="private-dslas" className="font-bold text-ink">My private circles</h2>
        <button type="button" className={`inline-flex items-center gap-1 ${primary}`} onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> Start a circle</button>
      </div>
      <p className="text-sm text-ink-500">Every circle is a Digital Saving and Loan Association (DSLA), run by its members and joined by invitation only. There’s no public directory or join button.</p>
      <ul className="space-y-3">
        {groups.filter(g => g.members.includes(ME)).map(g => (
          <li key={g.id}><button type="button" onClick={() => setId(g.id)} className={`${card} flex w-full items-center gap-3 !space-y-0 text-left`}>
            <LockKeyhole size={20} className="shrink-0 text-ink" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-ink">{g.name}</span>
              <span className="block text-xs text-ink-500">{g.members.length} members · Invite only</span>
            </span>
            <ChevronRight size={18} className="shrink-0 text-ink-500" aria-hidden />
          </button></li>
        ))}
      </ul>
    </section>
  );
}

function Choice({ name, label, options }: { name: string; label: string; options: [number, string][] }) {
  return <label className="block space-y-1 text-sm font-semibold text-ink">{label}<select name={name} className={field}>{options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select></label>;
}

function GroupView({ group: g, back, act }: { group: DsLaGroup; back: () => void; act: (role: Role, action: DsLaAction) => void }) {
  const review = useClarionPracticeReview();
  const [role, setRole] = useState<Role>("member");
  const [shares, setShares] = useState(1);
  const [preview, setPreview] = useState(false);
  const admin = role === "admin" && g.admins.includes(ME);
  const send = (action: DsLaAction) => act(role, action);
  const loan = g.loan;
  const loanAmount = g.rules.sharePrice * 2;
  const active = g.phase === "open";
  const allowed = canShareOut(g);

  return (
    <section aria-label="Private circle" className="space-y-4">
      <button type="button" className="min-h-11 text-sm font-semibold text-ink underline" onClick={back}>Back to my circles</button>
      <div className={card}>
        <h2 className="text-lg font-bold text-ink">{g.name}</h2>
        <p className="text-sm text-ink-500">{g.members.length} members · Invite only · Cycle {g.cycle}: {g.phase === "open" ? "Open" : g.phase === "ended" ? "Ended" : "Shared out"}</p>
        <p className="text-sm text-ink-500">{g.rules.months} months · {ugx(g.rules.sharePrice)} per share · Loan cap {g.rules.loanMultiple}× savings · {g.rules.interest}% example interest</p>
        <div role="group" aria-label="Practice role" className="filter-bar">
          <button type="button" aria-pressed={!admin} onClick={() => { setRole("member"); setPreview(false); }}>Member view</button>
          {g.admins.includes(ME) && <button type="button" aria-pressed={admin} onClick={() => setRole("admin")}>Simulate admin view</button>}
        </div>
      </div>

      <section className={card} aria-label="Members and invitations">
        <h3 className="font-bold text-ink">Members and invitations</h3>
        <p className="text-sm text-ink-500">Any member can invite. The invitee is not a member until an admin approves.</p>
        <ul className="space-y-2 text-sm text-ink">
          {g.members.map(name => <li key={name} className="flex flex-wrap items-center justify-between gap-2"><span>{name}{g.admins.includes(name) ? " · Admin" : " · Member"}</span>
            {admin && !g.admins.includes(name) && <button className={secondary} type="button" onClick={() => send({ type: "appoint-admin", name })}>Make {name} an admin</button>}
          </li>)}
        </ul>
        <div className="flex flex-wrap gap-2">
          {PRACTICE_FRIENDS.filter(name => !g.invites.includes(name) && !g.members.includes(name)).map(name =>
            <button key={name} type="button" className={secondary} onClick={() => send({ type: "invite", name })}>Invite {name}</button>
          )}
        </div>
        {g.invites.map(name => (
          <div key={name} className="space-y-2 rounded-xl bg-[rgb(var(--surface-muted))] p-3 text-sm text-ink">
            <p role="status">{name} · Awaiting admin approval</p>
            {admin && <div className="flex flex-wrap gap-2">
              <button type="button" className={primary} onClick={() => send({ type: "approve-invite", name })}>Approve {name}’s invite</button>
              <button type="button" className={secondary} onClick={() => send({ type: "decline-invite", name })}>Decline {name}’s invite</button>
            </div>}
          </div>
        ))}
      </section>

      <section className={card} aria-label="Group wallet and loans">
        <h3 className="font-bold text-ink">Practice group wallet</h3>
        <p className="text-sm text-ink">Group balance: {ugx(g.balance)} · Your confirmed shares: {g.holdings[ME] ?? 0}</p>
        <p className="text-sm text-ink-500">This is a simulated ledger, not a payment account. Only confirmed entries change the balance.</p>
        {!admin && active && !g.pendingShares && <>
          <div className="filter-bar" role="group" aria-label="Shares to buy this meeting">
            {[1, 2, 3].map(n => <button type="button" key={n} aria-pressed={n === shares} onClick={() => setShares(n)}>{n} {n === 1 ? "share" : "shares"}</button>)}
          </div>
          <button type="button" className={primary} onClick={() => review({ type: "payment", name: g.name, purpose: "Circle share purchase", description: `${shares} ${shares === 1 ? "share" : "shares"} at ${ugx(g.rules.sharePrice)} each · Cycle ${g.cycle}`, amount: shares * g.rules.sharePrice, onConfirm: () => send({ type: "buy-shares", shares }) })}>Pay for shares: {ugx(shares * g.rules.sharePrice)}</button>
        </>}
        {g.pendingShares > 0 && <>
          <p role="status" className="text-sm text-ink">Share purchase awaiting confirmation: {ugx(g.pendingShares * g.rules.sharePrice)}</p>
          {admin && <button type="button" className={primary} onClick={() => send({ type: "confirm-shares" })}>Confirm share purchase</button>}
        </>}
        <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
          <p className="text-sm font-bold text-ink">Loans</p>
          {active && <p className="text-sm text-ink-500">Available to request: {ugx(loanLimit(g))}</p>}
          {!admin && active && (!loan || loan.state === "settled") && <button type="button" disabled={loanAmount > loanLimit(g)} className={primary} onClick={() => send({ type: "request-loan", amount: loanAmount })}>Request {ugx(loanAmount)} practice loan</button>}
          {loan && <p role="status" className="text-sm text-ink">{({ requested: "Loan awaiting approval", approved: "Loan approved · Not yet released", issued: "Loan released", "repayment-pending": "Repayment awaiting confirmation", settled: "Loan repaid" })[loan.state]}: {ugx(loan.state === "repayment-pending" || loan.state === "settled" ? loanDue(loan.amount, g.rules) : loan.amount)}</p>}
          {admin && loan?.state === "requested" && <button type="button" className={primary} onClick={() => send({ type: "approve-loan" })}>Approve practice loan</button>}
          {admin && (loan?.state === "requested" || loan?.state === "approved") && <button type="button" className={secondary} onClick={() => send({ type: "decline-loan" })}>Decline practice loan</button>}
          {admin && loan?.state === "approved" && <button type="button" className={primary} onClick={() => send({ type: "issue-loan" })}>Confirm loan release</button>}
          {!admin && loan?.state === "issued" && <button type="button" className={secondary} onClick={() => review({ type: "payment", name: g.name, purpose: "Circle loan repayment", description: `Principal ${ugx(loan.amount)} plus ${ugx(loanDue(loan.amount, g.rules) - loan.amount)} interest`, amount: loanDue(loan.amount, g.rules), onConfirm: () => send({ type: "record-repayment" }) })}>Repay loan: {ugx(loanDue(loan.amount, g.rules))}</button>}
          {admin && loan?.state === "repayment-pending" && <button type="button" className={primary} onClick={() => send({ type: "confirm-repayment" })}>Confirm repayment</button>}
        </div>
        {!!g.ledger.length && <ol aria-label="Confirmed ledger entries" className="space-y-1 border-t border-[var(--border-faint)] pt-3 text-sm text-ink-500">{g.ledger.map((entry, i) => <li key={i}>{entry}</li>)}</ol>}
      </section>

      <section className={card} aria-label="Cycle share-out">
        <h3 className="font-bold text-ink">Cycle and share-out</h3>
        <p className="text-sm text-ink-500">At cycle end, confirmed savings and earned interest are shared in proportion to members’ shares.</p>
        {admin && active && <button type="button" className={secondary} disabled={!Object.values(g.holdings).some(count => count > 0) || loan?.state === "requested" || loan?.state === "approved"} onClick={() => send({ type: "end-cycle" })}>Simulate cycle end</button>}
        {g.phase === "ended" && !allowed && <p role="status" className="text-sm text-ink">Resolve pending shares and loans before sharing out.</p>}
        {admin && allowed && !preview && <button type="button" className={secondary} onClick={() => setPreview(true)}>Preview share-out</button>}
        {admin && allowed && preview && <>
          <ul className="space-y-1 text-sm text-ink">{previewShareOut(g).map(row => <li key={row.name}>{row.name} · {row.shares} shares · {ugx(row.amount)}</li>)}</ul>
          <button type="button" className={primary} onClick={() => { send({ type: "share-out" }); setPreview(false); }}>Confirm practice share-out</button>
        </>}
        {g.history.map(item => <p key={item.cycle} className="text-sm text-ink">Cycle {item.cycle} shared out: {ugx(item.total)}</p>)}
        {admin && g.phase === "shared" && <button type="button" className={primary} onClick={() => send({ type: "start-cycle" })}>Start next practice cycle</button>}
      </section>
    </section>
  );
}
