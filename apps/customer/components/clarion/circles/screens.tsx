"use client";

import {
  Banknote, CalendarClock, CalendarDays, Check, ChevronRight, Coins, Download, FileText, Gavel, HandCoins, Hourglass,
  Link2, Lock, LogOut, Mail, PiggyBank, Radio, Settings, ShieldCheck, Trophy, UserPlus, UsersRound, Vote, Wallet,
  CalendarPlus, ClipboardList, Landmark, Smartphone, type LucideIcon,
} from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { CcAvatar, CcChoices, CcSlider, cx } from "./controls";

/* ---------------- formatting ---------------- */

export const ugx = (amount: number) => "UGX " + Math.round(amount).toLocaleString("en-UG");
export const shortUgx = (amount: number) =>
  amount >= 1_000_000 ? (Math.round(amount / 100_000) / 10) + "M" : amount >= 1_000 ? Math.round(amount / 1_000) + "K" : String(Math.round(amount));
/** "1 share", "2 shares", "1 member". */
export const plural = (n: number, one: string, many = one + "s") => n.toLocaleString("en-UG") + " " + (n === 1 ? one : many);
const DAY = 86_400_000;
export function dayLabel(at: number, now = Date.now()) {
  const d = new Date(at);
  const today = new Date(now);
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (at >= start) return "Today";
  if (at >= start - DAY) return "Yesterday";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
export const timeLabel = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
export const meetingLabel = (at: number) =>
  new Date(at).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + " · " + timeLabel(at);
export function inDays(at: number, now = Date.now()) {
  const days = Math.round((new Date(at).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / DAY);
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : "in " + days + " days";
}

/* ---------------- small building blocks ---------------- */

export type Face = { name: string; face?: string | null };

export function AvatarRow({ people, more }: { people: Face[]; more?: number }) {
  return (
    <span className="cc-stack" aria-hidden>
      {people.map((p, i) => p.face
        // eslint-disable-next-line @next/next/no-img-element
        ? <img key={p.name + i} src={p.face} alt="" />
        : <span key={p.name + i}>{p.name.slice(0, 1).toUpperCase()}</span>)}
      {more ? <span>+{more}</span> : null}
    </span>
  );
}

export function Heading({ title, count, sub, right }: { title: string; count?: number; sub?: ReactNode; right?: ReactNode }) {
  return (
    <div className="cc-row">
      <div className="cc-sp">
        <h1 className="cc-h1">{title}{count !== undefined && <span className="cc-count">{count}</span>}</h1>
        {sub && <p className="cc-sub">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function SectionTitle({ title, action, onAction, muted }: { title: string; action?: string; onAction?: () => void; muted?: boolean }) {
  return (
    <h2 className="cc-h2" style={muted ? { fontSize: 15, color: "var(--cc-mute)" } : undefined}>
      {title}
      {action && onAction && <button type="button" className="cc-link" onClick={onAction}>{action}<ChevronRight size={16} aria-hidden /></button>}
    </h2>
  );
}

export function Tile({ label, value, onClick, full }: { label: string; value: ReactNode; onClick?: () => void; full?: boolean }) {
  const body = <><small>{label}</small><b>{value}</b></>;
  return onClick
    ? <button type="button" className={cx("cc-tile tap", full && "full")} onClick={onClick}>{body}</button>
    : <div className={cx("cc-tile", full && "full")}>{body}</div>;
}

export function IconChip({ icon: Icon, tone }: { icon: LucideIcon; tone?: "grey" | "red" | "green" }) {
  return <span className={cx("cc-ico sm", tone)} aria-hidden><Icon size={20} /></span>;
}

export type Row = { id: string; left: ReactNode; title: ReactNode; sub?: ReactNode; amount?: ReactNode; amountSub?: ReactNode; onClick?: () => void; end?: ReactNode };

export function List({ rows, plain, label }: { rows: Row[]; plain?: boolean; label?: string }) {
  return (
    <ul className={cx("cc-list", !plain && "cc-card")} aria-label={label}>
      {rows.map((row) => {
        const body = (
          <>
            {row.left}
            <div className="cc-sp"><div className="cc-t">{row.title}</div>{row.sub && <div className="cc-s">{row.sub}</div>}</div>
            {row.amount !== undefined && <div className="cc-amt">{row.amount}{row.amountSub && <small>{row.amountSub}</small>}</div>}
            {row.end}
            {row.onClick && <ChevronRight size={20} aria-hidden />}
          </>
        );
        return <li key={row.id}>{row.onClick ? <button type="button" className="cc-row-btn" onClick={row.onClick}>{body}</button> : body}</li>;
      })}
    </ul>
  );
}

export function KeyValues({ rows, plain }: { rows: Array<[string, ReactNode, boolean?]>; plain?: boolean }) {
  return (
    <ul className={cx("cc-list", !plain && "cc-card")} style={plain ? undefined : { boxShadow: "none" }}>
      {rows.map(([k, v, strong]) => (
        <li key={k}>
          <span className={cx(strong ? "cc-t" : "cc-s", "cc-sp")} style={strong ? { fontSize: 18 } : undefined}>{k}</span>
          <span className="cc-amt" style={strong ? { fontSize: 20 } : { fontSize: 15 }}>{v}</span>
        </li>
      ))}
    </ul>
  );
}

export function Pill({ children, tone }: { children: ReactNode; tone?: "gold" | "glass" | "green" | "red" }) {
  return <span className={cx("cc-pill", tone === "red" ? undefined : tone)} style={tone === "red" ? { background: "rgb(217 58 63/.12)", color: "var(--cc-red)" } : undefined}>{children}</span>;
}

export const RolePill = ({ role }: { role: string }) => <span className="cc-pill gold" style={{ height: 24, fontSize: 12 }}>{role}</span>;

export function Notice({ tone = "ok", children }: { tone?: "ok" | "err"; children: ReactNode }) {
  return <div className={tone === "ok" ? "cc-ok" : "cc-err"} role={tone === "err" ? "alert" : "status"}>{children}</div>;
}

export function Note({ icon: Icon = ShieldCheck, children }: { icon?: LucideIcon; children: ReactNode }) {
  return <div className="cc-note"><Icon size={18} aria-hidden />{children}</div>;
}

export function Bar({ pct }: { pct: number }) {
  return <div className="cc-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}><i style={{ width: Math.max(0, Math.min(100, pct)) + "%" }} /></div>;
}

/* ---------------- Circles home ---------------- */

export type CircleCardVM = { id: string; name: string; cover: string; faces: Face[]; memberCount: number; line: string; live?: boolean };

export function SavingsHero({ total, circles, shares, canBorrow }: { total: number; circles: number; shares?: number; canBorrow?: number }) {
  return (
    <section className="cc-char" aria-label="Your circle savings">
      <div className="cc-row">
        <div className="cc-sp"><p className="cc-k">Your circle savings</p><p className="cc-big">{ugx(total)}</p></div>
        <span className="cc-ico" aria-hidden><PiggyBank size={24} /></span>
      </div>
      {circles > 0 && (
        <div className="cc-tiles c3" style={{ marginTop: 16 }}>
          <Tile label="Circles" value={circles} />
          <Tile label="Shares" value={shares ?? "—"} />
          <Tile label="Can borrow" value={canBorrow === undefined ? "—" : shortUgx(canBorrow)} />
        </div>
      )}
    </section>
  );
}

export function LiveMeetingCard({ title, inside, onOpen, kicker }: { title: string; inside?: number; onOpen: () => void; kicker?: string }) {
  return (
    <button type="button" className="cc-card cc-row cc-tap" onClick={onOpen}>
      <span className="cc-ico" aria-hidden><Radio size={24} /></span>
      <span className="cc-sp">
        <span className="cc-row" style={{ gap: 8 }}><span className="cc-dot red" aria-hidden /><span className="cc-s" style={{ fontWeight: 750 }}>{kicker ?? ("Live now" + (inside ? " · " + inside + " inside" : ""))}</span></span>
        <span className="cc-t" style={{ display: "block" }}>{title}</span>
      </span>
      <ChevronRight size={22} aria-hidden />
    </button>
  );
}

export function InvitationCard({ name, count, onOpen }: { name: string; count: number; onOpen: () => void }) {
  return (
    <button type="button" className="cc-card cc-row cc-tap" onClick={onOpen}>
      {count > 0 && <span className="cc-badge">{count}</span>}
      <span className="cc-ico" aria-hidden><Mail size={24} /></span>
      <span className="cc-sp"><span className="cc-s" style={{ fontWeight: 750, display: "block" }}>{count > 1 ? plural(count, "invitation") : "Invitation"}</span><span className="cc-t" style={{ display: "block" }}>{name}</span></span>
      <ChevronRight size={22} aria-hidden />
    </button>
  );
}

export function CircleCover({ circle, onOpen, height = 196, topRight }: { circle: CircleCardVM; onOpen?: () => void; height?: number; topRight?: ReactNode }) {
  const more = Math.max(0, circle.memberCount - circle.faces.slice(0, 3).length);
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={circle.cover} alt="" />
      <div className="tl"><span className="cc-pill glass"><Lock size={14} aria-hidden />Private</span>{topRight ?? (circle.faces.length > 0 && <AvatarRow people={circle.faces.slice(0, 3)} more={more} />)}</div>
      <div className="bl"><h3>{circle.name}</h3><p>{circle.line}</p></div>
    </>
  );
  return onOpen
    ? <button type="button" className="cc-cover" style={{ height }} onClick={onOpen} aria-label={"Open " + circle.name}>{body}</button>
    : <div className="cc-cover" style={{ height }}>{body}</div>;
}

export function EmptyCircles({ onInvites, onJoinLink, invites }: { onInvites?: () => void; onJoinLink?: () => void; invites: number }) {
  return (
    <>
      <div className="cc-card cc-center" style={{ padding: "28px 20px" }}>
        <span className="cc-ico" style={{ width: 80, height: 80, borderRadius: 28, margin: "0 auto" }} aria-hidden><UsersRound size={36} /></span>
        <div className="cc-t" style={{ fontSize: 20, marginTop: 14 }}>No circles yet</div>
        <div className="cc-s" style={{ marginTop: 4 }}>Save together with people you trust</div>
      </div>
      <div className="cc-grid" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
        <button type="button" className="cc-choice tall" onClick={onInvites} disabled={!onInvites}><Mail size={26} aria-hidden />Invitations<small>{invites ? plural(invites, "invite") : "None yet"}</small></button>
        <button type="button" className="cc-choice tall" onClick={onJoinLink} disabled={!onJoinLink}><Link2 size={26} aria-hidden />Join with link<small>Paste link</small></button>
      </div>
    </>
  );
}

export function LoadingCircles() {
  return (
    <div className="cc-col" role="status" aria-label="Loading your circles">
      <div className="cc-skel" style={{ height: 196, borderRadius: 28 }} />
      <div className="cc-skel" style={{ height: 80 }} />
      <div className="cc-skel" style={{ height: 24, width: "45%", borderRadius: 99 }} />
      <div className="cc-skel" style={{ height: 196, borderRadius: 28 }} />
    </div>
  );
}

/* ---------------- Circle hub (detail) ---------------- */

export type HubTool = { id: string; label: string; sub?: string; icon: LucideIcon; badge?: number; onClick: () => void };

export function SavingsPanel({ mine, shares, sharePrice, canBorrow, shareOutEst, pending }: { mine: number; shares: number; sharePrice: number; canBorrow: number; shareOutEst?: number; pending?: string }) {
  return (
    <section className="cc-char" aria-label="Your savings">
      <div className="cc-row">
        <div className="cc-sp">
          <p className="cc-k">Your savings</p>
          <p className="cc-big">{ugx(mine)}</p>
          <span className="cc-sm">{plural(shares, "share")} · {ugx(sharePrice)} each</span>
        </div>
        <span className="cc-ico" aria-hidden><PiggyBank size={24} /></span>
      </div>
      {pending && <div style={{ marginTop: 12 }}><span className="cc-pill glass"><Hourglass size={14} aria-hidden />{pending}</span></div>}
      <div className="cc-tiles" style={{ marginTop: 16 }}>
        <Tile label="You can borrow" value={ugx(canBorrow)} />
        <Tile label="Share-out est." value={shareOutEst === undefined ? "—" : ugx(shareOutEst)} />
      </div>
    </section>
  );
}

export function NextMeetingCard({ when, kicker, onOpen, live }: { when: string; kicker: string; onOpen?: () => void; live?: boolean }) {
  const body = (
    <span className="cc-row">
      <span className="cc-ico" aria-hidden>{live ? <Radio size={24} /> : <CalendarClock size={24} />}</span>
      <span className="cc-sp">
        <span className="cc-row" style={{ gap: 8 }}>{live && <span className="cc-dot red" aria-hidden />}<span className="cc-s" style={{ fontWeight: 750 }}>{kicker}</span></span>
        <span className="cc-t" style={{ fontSize: 18, display: "block" }}>{when}</span>
      </span>
      {onOpen && <ChevronRight size={22} aria-hidden />}
    </span>
  );
  return onOpen ? <button type="button" className="cc-card cc-tap" onClick={onOpen}>{body}</button> : <div className="cc-card">{body}</div>;
}

export function ToolsGrid({ tools }: { tools: HubTool[] }) {
  return (
    <div className="cc-tiles" aria-label="Circle tools">
      {tools.map((tool, index) => {
        const Icon = tool.icon;
        const full = tools.length % 2 === 1 && index === tools.length - 1;
        return (
          <button key={tool.id} type="button" aria-label={[tool.label, tool.sub, tool.badge ? plural(tool.badge, "alert") : ""].filter(Boolean).join(", ")} className={cx("cc-tile tap", full && "full")} style={{ justifyContent: "flex-start", alignItems: "flex-start", gap: 10, position: "relative", minHeight: 0, padding: 14 }} onClick={tool.onClick}>
            {tool.badge ? <span className="cc-badge">{tool.badge}</span> : null}
            <span className="cc-ico sm" aria-hidden><Icon size={20} /></span>
            <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0, maxWidth: "100%" }}>
              <b style={{ fontSize: 16, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{tool.label}</b>
              {tool.sub && <small>{tool.sub}</small>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function CycleProgress({ label, pct, start, end }: { label: string; pct: number; start: string; end: string }) {
  return (
    <div className="cc-card cc-gap8">
      <div className="cc-row"><div className="cc-sp cc-t">Cycle progress</div><Pill tone="gold">{label}</Pill></div>
      <Bar pct={pct} />
      <div className="cc-row cc-s"><span>{start}</span><span style={{ marginLeft: "auto" }}>{end}</span></div>
    </div>
  );
}

export function MembersRow({ faces, count, onOpen }: { faces: Face[]; count: number; onOpen: () => void }) {
  return (
    <button type="button" className="cc-card cc-row cc-tap" aria-label={"Members, " + count} onClick={onOpen}>
      <AvatarRow people={faces.slice(0, 4)} more={Math.max(0, count - Math.min(4, faces.length))} />
      <span className="cc-sp cc-t">Members</span>
      <span className="cc-s">{count}</span>
      <ChevronRight size={22} aria-hidden />
    </button>
  );
}

export function LatestUpdate({ image, when, title, onOpen }: { image: string; when: string; title: string; onOpen?: () => void }) {
  const body = (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image} alt="" />
      <span className="cc-sp"><span className="cc-s" style={{ fontWeight: 750, display: "block" }}>Latest update · {when}</span><span className="cc-t" style={{ display: "block" }}>{title}</span></span>
      {onOpen && <ChevronRight size={22} aria-hidden />}
    </>
  );
  return onOpen ? <button type="button" className="cc-upd cc-tap" style={{ display: "flex" }} onClick={onOpen}>{body}</button> : <div className="cc-upd">{body}</div>;
}

/* ---------------- activity ---------------- */

export type ActivityKind = "shares" | "loans" | "repay" | "fines" | "meetings" | "members";
export type ActivityItem = { id: string; kind: ActivityKind; title: string; sub?: string; amount?: number; sign?: "+" | "-"; at: number };
const ACT_ICON: Record<ActivityKind, [LucideIcon, "grey" | "red" | "green" | undefined]> = {
  shares: [Coins, undefined], loans: [Banknote, "grey"], repay: [HandCoins, "green"], fines: [Gavel, "red"], meetings: [CalendarDays, "grey"], members: [UserPlus, "grey"],
};
export function activityRows(items: ActivityItem[], withDay = true): Row[] {
  return items.map((item) => {
    const [icon, tone] = ACT_ICON[item.kind];
    return {
      id: item.id, left: <IconChip icon={icon} tone={tone} />, title: item.title,
      sub: withDay ? dayLabel(item.at) : [timeLabel(item.at), item.sub].filter(Boolean).join(" · "),
      amount: item.amount === undefined ? undefined : (item.sign === "-" ? "−" : item.sign === "+" ? "+" : "") + ugx(item.amount),
    };
  });
}

export type ActivityFilter = "all" | "shares" | "loans" | "fines" | "meetings";
export function filterActivity(items: ActivityItem[], filter: ActivityFilter) {
  if (filter === "all") return items;
  if (filter === "loans") return items.filter((i) => i.kind === "loans" || i.kind === "repay");
  return items.filter((i) => i.kind === filter);
}
export function groupByDay(items: ActivityItem[]) {
  const groups: Array<{ day: string; items: ActivityItem[] }> = [];
  for (const item of [...items].sort((a, b) => b.at - a.at)) {
    const day = dayLabel(item.at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }
  return groups;
}

/* ---------------- money screens ---------------- */

export function BuySharesBody({ shares, setShares, price, max, quick = [1, 2, 5, 10] }: { shares: number; setShares: (n: number) => void; price: number; max: number; quick?: number[] }) {
  return (
    <>
      <div className="cc-center"><p className="cc-big" style={{ color: "var(--cc-ink)", fontSize: 44, margin: 0 }}>{shares}</p><span className="cc-s">{shares === 1 ? "share" : "shares"}</span></div>
      <CcSlider value={shares} onChange={setShares} min={1} max={max} label="Shares to buy" />
      <CcChoices label="Quick pick" value={quick.includes(shares) ? String(shares) : ""} columns={4} onChange={(v) => setShares(Number(v))}
        options={quick.filter((q) => q <= max).map((q) => ({ value: String(q), label: String(q) }))} />
      <KeyValues rows={[["Price per share", ugx(price)], ["Total", ugx(shares * price), true]]} />
    </>
  );
}

export function LoanBody({ amount, setAmount, limit, months, setMonths, interestPct, step = 5_000 }: { amount: number; setAmount: (n: number) => void; limit: number; months: number; setMonths: (n: number) => void; interestPct: number; step?: number }) {
  const interest = Math.round((amount * interestPct) / 100);
  const min = Math.min(step, limit);
  return (
    <>
      <div className="cc-center"><p className="cc-big" style={{ color: "var(--cc-ink)", fontSize: 38, margin: 0 }}>{ugx(amount)}</p><span className="cc-s">Up to {ugx(limit)}</span></div>
      <CcSlider value={amount} onChange={setAmount} min={min} max={Math.max(min, limit)} step={step} label="Loan amount" format={ugx} />
      <CcChoices label="Repay in" value={String(months)} columns={3} onChange={(v) => setMonths(Number(v))}
        options={[1, 2, 3].map((m) => ({ value: String(m), label: plural(m, "month") }))} />
      <div className="cc-tiles"><Tile label={"Interest " + interestPct + "%"} value={ugx(interest)} /><Tile label="You repay" value={ugx(amount + interest)} /></div>
    </>
  );
}


export type PayMethod = "wallet" | "mobile_money";
export function CheckoutBody({ method, setMethod, cover, title, sub, lines, total, walletBalance, phone }: {
  method: PayMethod; setMethod: (m: PayMethod) => void; cover: string; title: string; sub: string; lines: Array<[string, number]>; total: number; walletBalance?: number; phone?: string;
}) {
  return (
    <>
      <CcChoices label="Pay with" value={method} columns={2} onChange={setMethod} options={[
        { value: "mobile_money", label: "Mobile Money", sub: phone ?? "MTN or Airtel", icon: Smartphone },
        { value: "wallet", label: "Wallet", sub: walletBalance === undefined ? "Peebee wallet" : ugx(walletBalance), icon: Wallet },
      ]} />
      <div className="cc-card">
        <div className="cc-row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={cover} alt="" style={{ width: 56, height: 56, borderRadius: 16, objectFit: "cover" }} />
          <div className="cc-sp"><div className="cc-t">{title}</div><div className="cc-s">{sub}</div></div>
        </div>
        <ul className="cc-list" style={{ marginTop: 14, borderTop: "1px solid var(--cc-line)", paddingTop: 12 }}>
          {lines.map(([k, v]) => <li key={k}><span className="cc-s cc-sp">{k}</span><span className="cc-amt">{ugx(v)}</span></li>)}
          <li><span className="cc-t cc-sp" style={{ fontSize: 18 }}>Total</span><span className="cc-amt" style={{ fontSize: 20 }}>{ugx(total)}</span></li>
        </ul>
      </div>
    </>
  );
}

export function SuccessBody({ title, amount, status, rows }: { title: string; amount: number; status?: string; rows: Array<[string, ReactNode]> }) {
  return (
    <>
      <div style={{ height: 18 }} />
      <div className="cc-medal" aria-hidden><Check size={56} /></div>
      <div className="cc-center" role="status">
        <h1 className="cc-h1" style={{ justifyContent: "center", marginTop: 18 }}>{title}</h1>
        <p className="cc-big" style={{ color: "var(--cc-goldtx)", fontSize: 30 }}>{ugx(amount)}</p>
        {status && <span className="cc-pill gold" style={{ marginTop: 10 }}><Hourglass size={14} aria-hidden />{status}</span>}
      </div>
      <KeyValues rows={rows.map(([k, v]) => [k, v] as [string, ReactNode])} />
    </>
  );
}

export type LoanStage = 0 | 1 | 2 | 3 | 4;
export function LoanTimeline({ stage }: { stage: LoanStage }) {
  const steps = ["Requested", "Approved", "Received", "Repaid"];
  return (
    <div style={{ marginTop: 18, ["--tl" as string]: Math.min(75, Math.max(0, (stage - 1) * 25)) + "%" } as CSSProperties} className="cc-tl">
      {steps.map((s, i) => <div key={s} className={cx(i < stage && "on")}><i>{i < stage ? <Check size={16} aria-hidden /> : i + 1}</i>{s}</div>)}
    </div>
  );
}

export function MyLoanBody({ left, nextLine, stage, repayments, borrowed, interest }: { left: number; nextLine: string; stage: LoanStage; repayments: Row[]; borrowed: number; interest: number }) {
  return (
    <>
      <section className="cc-char">
        <p className="cc-k">{stage >= 4 ? "Loan repaid" : "Left to repay"}</p>
        <p className="cc-big">{ugx(left)}</p>
        <span className="cc-sm">{nextLine}</span>
        <LoanTimeline stage={stage} />
      </section>
      {repayments.length > 0 && <><SectionTitle title="Repayments" /><List rows={repayments} /></>}
      <div className="cc-tiles"><Tile label="Borrowed" value={ugx(borrowed)} /><Tile label="Interest" value={ugx(interest)} /></div>
    </>
  );
}

export type ApprovalVM = { id: string; face: Face; title: string; sub: string; amount?: number; primary: string; secondary: string; onPrimary: () => void; onSecondary: () => void; busy?: boolean };
export function ApprovalCard({ item }: { item: ApprovalVM }) {
  return (
    <div className="cc-card cc-gap8" style={{ gap: 14 }}>
      <div className="cc-row">
        <CcAvatar src={item.face.face} name={item.face.name} />
        <div className="cc-sp"><div className="cc-t">{item.title}</div><div className="cc-s">{item.sub}</div></div>
        {item.amount !== undefined && <div className="cc-amt">{ugx(item.amount)}</div>}
      </div>
      <div className="cc-pair">
        <button type="button" className="cc-btn sm" disabled={item.busy} onClick={item.onSecondary}>{item.secondary}</button>
        <button type="button" className="cc-btn sm gold" disabled={item.busy} onClick={item.onPrimary}>{item.primary}</button>
      </div>
    </div>
  );
}

export function ShareOutBody({ total, shares, savings, interest, payouts }: { total: number; shares: number; savings: number; interest: number; payouts: Row[] }) {
  return (
    <>
      <section className="cc-char">
        <div className="cc-row">
          <div className="cc-sp"><p className="cc-k">To share</p><p className="cc-big">{ugx(total)}</p><span className="cc-sm">{plural(shares, "share")}{shares > 0 ? " · " + ugx(Math.floor(total / shares)) + " per share" : ""}</span></div>
          <span className="cc-ico" aria-hidden><Trophy size={24} /></span>
        </div>
        <div className="cc-tiles" style={{ marginTop: 16 }}><Tile label="Savings" value={ugx(savings)} /><Tile label="Loan interest" value={ugx(interest)} /></div>
      </section>
      <List rows={payouts} label="Share-out per member" />
    </>
  );
}

/* ---------------- settings ---------------- */

export function SettingsLinks({ onConstitution, onStatement, onLeave }: { onConstitution?: () => void; onStatement?: () => void; onLeave: () => void }) {
  const rows: Row[] = [];
  if (onConstitution) rows.push({ id: "c", left: <IconChip icon={FileText} tone="grey" />, title: "Circle rules", onClick: onConstitution });
  if (onStatement) rows.push({ id: "s", left: <IconChip icon={Download} tone="grey" />, title: "My statement", onClick: onStatement });
  rows.push({ id: "l", left: <IconChip icon={LogOut} tone="red" />, title: <span style={{ color: "var(--cc-red)" }}>Leave circle</span>, onClick: onLeave });
  return <List rows={rows} />;
}

export const TOOL_ICONS = { Banknote, Gavel, Vote, ClipboardList, Landmark, Settings, CalendarPlus, ShieldCheck, Trophy, Coins, UsersRound, Download, HandCoins } as const;
