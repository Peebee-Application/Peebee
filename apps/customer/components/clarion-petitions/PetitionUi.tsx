"use client";
/* eslint-disable @next/next/no-img-element */
import { CheckCircle2, Flag, MapPin, Search, Target, X, type LucideIcon } from "lucide-react";
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { PublicPetitionView } from "@peebee/shared";
import { CcSheet, CcSegmented, cx } from "../clarion/circles/controls";
import { useRegisterNavBack, useRegisterNavPrimaryAction } from "../../lib/nav-primary-action";

/** Sheets raise the nav registration above the screen behind them, and the nav back closes them. */
const SheetLayer = createContext<{ close: () => void; depth: number } | null>(null);

/**
 * The screen's main action. It renders nothing in the page: the label goes in the
 * shared bottom nav's right button and `back` turns the nav's left button into a
 * one-step back chevron. Inside a PetitionSheet the back closes the sheet.
 */
export function PetitionDock({ back, action, label, disabled = false, busy = false, icon, sublabel, confirm = false }: {
  back?: () => void;
  action: () => void;
  label: string;
  disabled?: boolean;
  busy?: boolean;
  icon?: LucideIcon;
  sublabel?: string;
  /** Final commitment: the nav asks for a deliberate slide. */
  confirm?: boolean;
}) {
  const layer = useContext(SheetLayer);
  const priority = 6 + (layer?.depth ?? 0) * 6;
  const onBack = back ?? layer?.close;
  useRegisterNavBack(!!onBack, () => onBack?.(), priority);
  useRegisterNavPrimaryAction({ tone: "gold", label, sublabel, disabled, busy, icon, confirmation: confirm || undefined, onClick: action }, priority);
  return null;
}

/** Registers only the nav back chevron (for screens whose action lives elsewhere). */
export function PetitionBack({ onBack }: { onBack?: () => void }) {
  const layer = useContext(SheetLayer);
  useRegisterNavBack(!!onBack, () => onBack?.(), 6 + (layer?.depth ?? 0) * 6);
  return null;
}

export function PetitionSteps({ kind, step, total }: { kind: string; step: number; total: number }) {
  return <div className="cp-pet-steps" aria-label={kind + " step " + step + " of " + total}><div><span>{kind}</span><span>{step} / {total}</span></div><div className="cp-pet-step-track">{Array.from({ length: total }, (_, i) => <span key={i} data-active={i < step} />)}</div></div>;
}

/** Full-width bottom sheet. Its PetitionDock drives the nav; the nav back closes it. */
export function PetitionSheet({ title, close, children, drawer = false, sub, icon }: { title: string; close: () => void; children: ReactNode; drawer?: boolean; sub?: ReactNode; icon?: LucideIcon }) {
  const parent = useContext(SheetLayer);
  const value = { close, depth: (parent?.depth ?? 0) + 1 };
  if (drawer) return <SheetLayer.Provider value={value}><PetitionDrawer title={title} close={close}>{children}</PetitionDrawer></SheetLayer.Provider>;
  return <SheetLayer.Provider value={value}><CcSheet open onClose={close} title={title} sub={sub} icon={icon} className="cp-pet-ccsheet">{children}</CcSheet></SheetLayer.Provider>;
}

/** Side drawer that slides in from the right, like the dish reviews drawer. */
export function PetitionDrawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const id = useId();
  const [mounted, setMounted] = useState(false);
  useEffect(() => { const t = setTimeout(() => setMounted(true), 0); return () => clearTimeout(t); }, []);
  useEffect(() => { const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [close]);
  if (!mounted) return null;
  const host = document.querySelector(".customer-chrome-surface") ?? document.body;
  return createPortal(<div className="cc-root cp-pet-drawer-layer"><div className="cc-scrim" onClick={close} aria-hidden /><aside className="cp-pet-side" role="dialog" aria-modal="true" aria-labelledby={id}><div className="cp-pet-side-head"><h2 id={id}>{title}</h2><button type="button" className="cc-x" onClick={close} aria-label="Close"><X size={20} aria-hidden /></button></div><div className="cp-pet-side-body">{children}</div></aside></div>, host);
}

export function PetitionSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return <label className="cp-pet-search field-box"><Search size={19} /><input type="search" aria-label="Search petitions" placeholder="Search petitions" value={value} onChange={e => onChange(e.target.value)} /></label>;
}

/** Segmented tabs (Circles control) with Petitions naming. */
export function PetitionTabs<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string; count?: number }[]; onChange: (v: T) => void; label: string }) {
  return <CcSegmented value={value} options={options} onChange={onChange} label={label} />;
}

/** Six code boxes over one real input, so paste and SMS autofill still work. */
export function PetitionCodeInput({ id, value, onChange, length = 6, label = "Verification code" }: { id?: string; value: string; onChange: (v: string) => void; length?: number; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState(false);
  return <div className="cp-pet-code-input" onClick={() => ref.current?.focus()}>
    <input ref={ref} id={id} aria-label={label} inputMode="numeric" autoComplete="one-time-code" maxLength={length} value={value}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} onChange={e => onChange(e.target.value.replace(/\D/g, "").slice(0, length))} />
    {Array.from({ length }, (_, i) => <span key={i} aria-hidden className={cx("cp-pet-code-box", focus && i === Math.min(value.length, length - 1) && "on", value[i] && "full")}>{value[i] ?? ""}</span>)}
  </div>;
}

/** Round icon tile with an overhanging count badge. */
export function PetitionIconTile({ label, icon: Icon, onClick, count, active }: { label: string; icon: LucideIcon; onClick: () => void; count?: number; active?: boolean }) {
  return <button type="button" className={cx("cp-pet-tile-btn", active && "on")} onClick={onClick}><span className="cp-pet-tile-ico"><Icon size={22} aria-hidden />{count ? <span className="cp-pet-badge">{count > 99 ? "99+" : count}</span> : null}</span><span>{label}</span></button>;
}

/** Gold ring showing percent to goal. */
export function PetitionRing({ pct }: { pct: number }) {
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  return <div className="cp-pet-ring" role="img" aria-label={p + "% of goal"} style={{ background: "conic-gradient(var(--cc-gold) " + p + "%, var(--cc-line) 0)" }}><span>{p}%</span></div>;
}

/** Small status line (success or error) that replaces long helper paragraphs. */
export function PetitionStatus({ tone, children }: { tone: "ok" | "error"; children: ReactNode }) {
  return <p className={"cp-pet-alert cp-pet-alert--" + tone} role={tone === "error" ? "alert" : "status"}>{children}</p>;
}

export function goals(target: number | null) { return target ? Array.from(new Set([.1, .2, .4, .7, 1].map(x => Math.max(1, Math.round(target * x))))) : []; }
type PetitionProgressData = Pick<PublicPetitionView, "targetSignatures"> & { counts: Pick<PublicPetitionView["counts"], "eligible"> };
type PetitionTileData = PetitionProgressData & Pick<PublicPetitionView, "coverUrl" | "category" | "title" | "affectedAreaLabel" | "statusLabel">;
export function PetitionProgress({ petition, markers = false }: { petition: PetitionProgressData; markers?: boolean }) {
  const target = petition.targetSignatures, count = petition.counts.eligible, pct = target ? Math.min(100, 100 * count / target) : 0;
  return <div className="cp-pet-progress"><div className="cp-pet-progress-label"><span><strong>{count.toLocaleString("en-UG")}</strong> eligible signatures</span>{target && <span>Goal {target.toLocaleString("en-UG")}</span>}</div>{target && <div role="progressbar" aria-label="Eligible signatures progress" aria-valuenow={Math.min(count, target)} aria-valuemax={target} aria-valuemin={0} className="cp-pet-progress-track"><span style={{ width: pct + "%" }} /></div>}{markers && target && <div className="cp-pet-markers">{goals(target).map(goal => <span key={goal} data-reached={count >= goal}>{count >= goal ? <CheckCircle2 size={16} /> : goal === target ? <Flag size={16} /> : <Target size={16} />}<small>{goal}</small></span>)}</div>}</div>;
}
export function PetitionTile({ petition, onOpen, compact = false }: { petition: PetitionTileData; onOpen: () => void; compact?: boolean }) {
  return <button type="button" className={"cp-pet-tile " + (compact ? "cp-pet-tile-compact" : "")} onClick={onOpen}><div className="cp-pet-tile-photo"><img src={petition.coverUrl} alt="" />{!compact && <span className="cp-pet-pill">{petition.category}</span>}</div><div className="cp-pet-tile-content"><strong>{petition.title}</strong><small><MapPin size={13} />{petition.affectedAreaLabel}</small><PetitionProgress petition={petition} /><small>{petition.statusLabel}</small></div></button>;
}
