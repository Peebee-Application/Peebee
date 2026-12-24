"use client";

import { ArrowRight, Check, ChevronDown, Minus, Plus, ShieldCheck, Smartphone, Sun, Sunrise, Sunset, Wallet, X, type LucideIcon } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

/** Building blocks for the Rides order flows. Markup and class names follow the approved mockups (rides-flow.css). */

export const ugx = (n: number | null | undefined) => `UGX ${Math.round(Number(n ?? 0)).toLocaleString("en-UG")}`;
export const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(" ");

export function Head({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return <div className="rfx-row"><h1 className="page-title rd-h1 rfx-sp">{title}</h1>{right}</div>;
}

export function Pill({ icon: Icon, children, tone }: { icon?: LucideIcon; children: ReactNode; tone?: "gold" | "green" | "glass" }) {
  return <span className={cx("rfx-pill", tone)}>{Icon && <Icon size={15} aria-hidden />}{children}</span>;
}

export function IcoChip({ icon: Icon, tone, size = 20 }: { icon: LucideIcon; tone?: "grey" | "red" | "green"; size?: number }) {
  return <span className={cx("rfx-ico sm", tone)}><Icon size={size} aria-hidden /></span>;
}

export function SecHead({ title, right }: { title: string; right?: string }) {
  return <h2 className="rfx-h2 rr-sec">{title}{right && <span className="rfx-s" style={{ fontSize: 13, fontWeight: 650 }}>{right}</span>}</h2>;
}

export function RouteBox({ a, b, right, asub = "Pick-up", bsub = "Drop-off", onChange }: { a: string; b: string; right?: ReactNode; asub?: string; bsub?: string; onChange?: () => void }) {
  return (
    <div className="rd-route">
      <div className="ln"><i /><b /><i className="sq" /></div>
      <div className="pl"><div><small>{asub}</small>{a}</div><div><small>{bsub}</small>{b}</div></div>
      {right ?? (onChange ? <button type="button" className="rd-chg" onClick={onChange}>Change</button> : null)}
    </div>
  );
}

export function Kv({ k, v, total }: { k: string; v: string; total?: boolean }) {
  return <div className={cx("rd-kv", total && "tot")}><span>{k}</span><b>{v}</b></div>;
}

export type Daypart = "Morning" | "Afternoon" | "Evening";
const DAYPARTS: Array<[Daypart, LucideIcon]> = [["Morning", Sunrise], ["Afternoon", Sun], ["Evening", Sunset]];
export function Tod({ value, onChange }: { value: Daypart; onChange: (v: Daypart) => void }) {
  return (
    <div className="rfx-grid g3" role="radiogroup" aria-label="Time of day">
      {DAYPARTS.map(([label, Icon]) => (
        <button key={label} type="button" role="radio" aria-checked={value === label} className={cx("rfx-choice tod", value === label && "on")} onClick={() => onChange(label)}>
          <Icon size={26} aria-hidden />{label}
        </button>
      ))}
    </div>
  );
}

/** Times within a daypart, Kampala clock. */
export const DAYPART_TIMES: Record<Daypart, string[]> = {
  Morning: ["06:00", "07:00", "08:00", "09:00", "10:00", "11:00"],
  Afternoon: ["12:00", "12:30", "13:00", "13:30", "14:00", "14:30"],
  Evening: ["17:00", "17:30", "18:00", "18:30", "19:00", "20:00"],
};
export function timeLabel(hhmm: string) {
  const [h, m] = hhmm.split(":").map(Number);
  const hour = h! % 12 || 12;
  return `${hour}:${String(m).padStart(2, "0")} ${h! < 12 ? "AM" : "PM"}`;
}
export function daypartOf(hhmm: string): Daypart {
  const h = Number(hhmm.slice(0, 2));
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

export function TimeChips({ times, value, onChange }: { times: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <div className={times.length === 4 ? "rr-fit" : "rr-times6"} role="radiogroup" aria-label="Time">
      {times.map((t) => <button key={t} type="button" role="radio" aria-checked={t === value} className={cx("rfx-chip", t === value && "on")} onClick={() => onChange(t)}>{timeLabel(t)}</button>)}
    </div>
  );
}

export function Chips<T extends string>({ items, value, onChange, className = "rr-fit" }: { items: Array<{ id: T; label: ReactNode; icon?: LucideIcon }>; value: T; onChange: (v: T) => void; className?: string }) {
  return (
    <div className={className} role="radiogroup">
      {items.map((c) => <button key={c.id} type="button" role="radio" aria-checked={c.id === value} className={cx("rfx-chip", c.id === value && "on")} onClick={() => onChange(c.id)}>{c.icon && <c.icon size={16} aria-hidden />}{c.label}</button>)}
    </div>
  );
}

export function Stepper({ value, label, min = 0, max = 99, onChange }: { value: number; label: string; min?: number; max?: number; onChange: (v: number) => void }) {
  return (
    <div className="rd-step">
      <button type="button" className="rfx-rbtn" aria-label={`Fewer ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Minus size={24} aria-hidden /></button>
      <div className="v" aria-live="polite">{value}<small>{label}</small></div>
      <button type="button" className="rfx-rbtn" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Plus size={24} aria-hidden /></button>
    </div>
  );
}

export function MiniStep({ value, min = 0, max = 99, onChange, label }: { value: number; min?: number; max?: number; onChange: (v: number) => void; label: string }) {
  return (
    <div className="rd-mini-step">
      <button type="button" aria-label={`Less ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}><Minus size={18} aria-hidden /></button>
      <b>{value}</b>
      <button type="button" aria-label={`More ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}><Plus size={18} aria-hidden /></button>
    </div>
  );
}

/** Thick gold track, large thumb, steppers either side. Always given a full-width card by its caller. */
export function Slider({ value, min, max, step, onChange, label }: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; label: string }) {
  const track = useRef<HTMLDivElement>(null);
  const pct = max > min ? ((value - min) / (max - min)) * 100 : 0;
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v / step) * step)));
  const fromPointer = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || r.width === 0) return;
    set(min + ((clientX - r.left) / r.width) * (max - min));
  };
  return (
    <div className="rfx-slider">
      <button type="button" className="rfx-rbtn" aria-label={`Lower ${label}`} onClick={() => set(value - step)}><Minus size={24} aria-hidden /></button>
      <div
        ref={track} className="rfx-track" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); fromPointer(e.clientX); }}
        onPointerMove={(e) => { if (e.buttons) fromPointer(e.clientX); }}
        onKeyDown={(e) => { if (e.key === "ArrowLeft") set(value - step); if (e.key === "ArrowRight") set(value + step); }}
        style={{ touchAction: "none" }}
      >
        <i style={{ width: `${pct}%` }} /><b style={{ left: `${pct}%` }} />
      </div>
      <button type="button" className="rfx-rbtn" aria-label={`Raise ${label}`} onClick={() => set(value + step)}><Plus size={24} aria-hidden /></button>
    </div>
  );
}

export type PayMethod = "momo" | "wallet";
export function PayWith({ value, onChange, phone }: { value: PayMethod; onChange: (v: PayMethod) => void; phone?: string | null }) {
  return (
    <div>
      <span className="rfx-label">Pay with</span>
      <div className="rfx-grid g2" role="radiogroup" aria-label="Pay with">
        <button type="button" role="radio" aria-checked={value === "momo"} className={cx("rd-pay", value === "momo" && "on")} onClick={() => onChange("momo")}><Smartphone size={26} aria-hidden />Mobile Money<small>{phone ? maskPhone(phone) : "MTN · Airtel"}</small></button>
        <button type="button" role="radio" aria-checked={value === "wallet"} className={cx("rd-pay", value === "wallet" && "on")} onClick={() => onChange("wallet")}><Wallet size={26} aria-hidden />Wallet<small>Peebee wallet</small></button>
      </div>
    </div>
  );
}
export function maskPhone(p: string) {
  const d = p.replace(/\D/g, "").replace(/^256/, "0");
  return d.length >= 7 ? `${d.slice(0, 4)} ••• ${d.slice(-3)}` : p;
}

export function Ok({ children = "Done" }: { children?: ReactNode }) {
  return <span className="rd-ok"><Check size={14} aria-hidden />{children}</span>;
}
export function OkTick({ on, onClick, label }: { on: boolean; onClick?: () => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}
      className={on ? "rd-ok" : "rd-ok off"} style={{ width: 30, padding: 0, justifyContent: "center" }}>
      {on && <Check size={16} aria-hidden />}
    </button>
  );
}

export function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={cx("rfx-tg", on && "on")} onClick={() => onChange(!on)} />;
}

export function BeforeYouPay({ title = "Before you pay", icon: Icon = ShieldCheck, children }: { title?: string; icon?: LucideIcon; children: ReactNode }) {
  return <div className="rd-b4"><h3><Icon size={20} style={{ color: "var(--rfx-goldtx)" }} aria-hidden />{title}</h3><ul>{children}</ul></div>;
}
export function B4Row({ icon, title, sub, right }: { icon: LucideIcon; title: string; sub?: string | null; right: ReactNode }) {
  return (
    <li>
      <IcoChip icon={icon} tone="grey" />
      <div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 15 }}>{title}</div>{sub && <div className="rfx-s" style={{ fontSize: 13 }}>{sub}</div>}</div>
      {right}
    </li>
  );
}

export function Seats({ free, total }: { free: number; total: number }) {
  return <span className="rd-seats" aria-label={`${free} of ${total} seats free`}>{Array.from({ length: total }, (_, k) => <i key={k} className={k < free ? "" : "off"} />)}</span>;
}

export function Avatar({ src, name, lg }: { src?: string | null; name: string; lg?: boolean }) {
  if (src) return <img className={cx("rfx-av", lg && "lg")} src={src} alt="" />;
  const initials = name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return <span className={cx("rfx-av", lg && "lg")} style={{ display: "grid", placeItems: "center", fontWeight: 800, fontSize: 15 }} aria-hidden>{initials}</span>;
}

export function Success({ icon: Icon, title, sub, compact }: { icon: LucideIcon; title: string; sub?: string; compact?: boolean }) {
  if (compact) return (
    <div className="rfx-card rd-succ" style={{ padding: "14px 16px", flexDirection: "row", textAlign: "left", gap: 14 }}>
      <span className="ring" style={{ width: 56, height: 56, boxShadow: "0 0 0 6px rgb(201 162 39/.16)" }}><Icon size={28} aria-hidden /></span>
      <div className="rfx-sp"><h2 style={{ margin: 0, fontSize: 21 }}>{title}</h2>{sub && <span className="rfx-s">{sub}</span>}</div>
    </div>
  );
  return <div className="rfx-card rd-succ"><span className="ring"><Icon size={40} aria-hidden /></span><h2>{title}</h2>{sub && <span className="rfx-s">{sub}</span>}</div>;
}

/** Full-width bottom sheet on a dimmed, blurred backdrop. */
export function Sheet({ title, icon: Icon, onClose, children }: { title: string; icon?: LucideIcon; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <>
      <div className="rfx-scrim" onClick={onClose} aria-hidden />
      <section className="rfx-sheet" role="dialog" aria-modal="true" aria-label={title}>
        <span className="rfx-handle" aria-hidden />
        <div className="rfx-shead">
          {Icon && <span className="rfx-ico sm"><Icon size={20} aria-hidden /></span>}
          <div><h2>{title}</h2></div>
          <button type="button" className="rfx-x" aria-label="Close" onClick={onClose}><X size={22} aria-hidden /></button>
        </div>
        {children}
      </section>
    </>
  );
}

/** A large rounded field that opens a bottom-sheet list. */
export function DropField({ label, value, icon: Icon, onOpen }: { label: string; value: string; icon: LucideIcon; onOpen: () => void }) {
  return (
    <div className="rr-fld">
      <small>{label}</small>
      <button type="button" className="rfx-field" onClick={onOpen} aria-haspopup="dialog"><Icon size={20} aria-hidden /><b>{value}</b><span className="end"><ChevronDown size={20} aria-hidden /></span></button>
    </div>
  );
}

export function PickList({ items, value, onPick }: { items: string[]; value: string; onPick: (v: string) => void }) {
  return (
    <div className="rr-list" role="listbox">
      {items.map((it) => (
        <button key={it} type="button" role="option" aria-selected={it === value} className={cx("rr-loc", it === value && "on")} onClick={() => onPick(it)}>
          <div className="rfx-sp"><div className="rfx-t" style={{ fontSize: 16 }}>{it}</div></div>
        </button>
      ))}
    </div>
  );
}

export function OD({ a, b, size = 18 }: { a: string; b: string; size?: number }) {
  return <div className="rr-od rfx-sp"><span>{a}</span><ArrowRight size={size} aria-hidden /><span>{b}</span></div>;
}

/** Stylised route map used on live-trip screens (the full live map stays on the order page). */
export function MapArt({ height, kind }: { height: number; kind: "ride" | "move" | "vip" }) {
  const h = height;
  const blocks: ReactNode[] = [], roads: ReactNode[] = [];
  for (let x = -20; x < 400; x += 78) for (let y = -10; y < h + 40; y += 70) blocks.push(<rect key={`b${x}-${y}`} x={x + 10} y={y + 10} width="58" height="50" rx="6" className="rd-map-blk" />);
  for (let x = 0; x < 400; x += 78) roads.push(<path key={`v${x}`} d={`M${x} -10V${h + 20}`} className="rd-map-road" strokeWidth="9" />);
  for (let y = 0; y < h + 40; y += 70) roads.push(<path key={`h${y}`} d={`M-10 ${y}H400`} className="rd-map-road" strokeWidth="9" />);
  const d = kind === "vip"
    ? `M60 ${h - 40} C120 ${h - 90} 150 ${h * 0.55} 220 ${h * 0.5} S300 ${h * 0.25} 320 50`
    : `M50 ${h - 36} C110 ${h - 80} 90 ${h * 0.5} 170 ${h * 0.48} S290 ${h * 0.3} 330 44`;
  return (
    <svg className="base" viewBox={`0 0 390 ${h}`} preserveAspectRatio="xMidYMid slice" aria-hidden>
      <rect width="390" height={h} className="rd-map-bg" />
      {blocks}{roads}
      <path d={`M-10 ${h * 0.2} C90 ${h * 0.12} 200 ${h * 0.3} 400 ${h * 0.18}`} className="rd-map-hwy" strokeWidth="13" fill="none" />
      <path d={d} stroke="#C9A227" strokeWidth="6" fill="none" strokeLinecap="round" />
      <g transform={`translate(${kind === "vip" ? 206 : 160} ${h * 0.47})`}><circle r="17" fill="#C9A227" stroke="#fff" strokeWidth="3" /><path d="M-8 3h16l-2-7h-12z" fill="#1c1606" /><circle cx="-5" cy="5" r="2" fill="#1c1606" /><circle cx="5" cy="5" r="2" fill="#1c1606" /></g>
      <circle cx="50" cy={h - 36} r="9" className="rd-map-bg" stroke="#C9A227" strokeWidth="4" />
      <rect x="321" y="35" width="18" height="18" rx="4" className="rd-map-end" />
    </svg>
  );
}

export function ErrorNote({ message }: { message: string | null }) {
  if (!message) return null;
  return <p role="alert" className="rfx-card rfx-s" style={{ color: "var(--rfx-red)", padding: "12px 16px" }}>{message}</p>;
}
