"use client";

import type { LucideIcon } from "lucide-react";
import { Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { Switch } from "./Switch";

/** Standard KPI metric card matching all admin mockups (squircle icon chip, label, bold number, optional subtext). */
export function KpiCard({
  icon: Icon,
  label,
  value,
  sub,
  subTone = "muted",
  iconTone = "gold",
  compact = false,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  subTone?: "muted" | "gold" | "green" | "red";
  iconTone?: "gold" | "green" | "red";
  compact?: boolean;
}) {
  const chipClass =
    iconTone === "green"
      ? "pb-icon-chip pb-icon-chip--green"
      : iconTone === "red"
        ? "pb-icon-chip pb-icon-chip--red"
        : "pb-icon-chip";
  const subColor =
    subTone === "gold"
      ? "text-[#9a7a16] dark:text-gold-400 font-semibold"
      : subTone === "green"
        ? "text-emerald-700 dark:text-emerald-400 font-semibold"
        : subTone === "red"
          ? "text-red-600 dark:text-red-400 font-semibold"
          : "text-ink-500";

  if (compact) {
    return (
      <div className="admin-card flex items-center gap-3.5 px-4 py-3.5">
        <span className={`${chipClass} h-10 w-10 shrink-0`}>
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink-500">{label}</p>
          <p className="mt-0.5 text-xl font-extrabold tracking-tight text-ink tabular-nums">
            {value}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-card flex flex-col justify-between p-5">
      <span className={`${chipClass} h-9 w-9`}>
        <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
      </span>
      <div className="mt-4">
        <p className="text-xs font-medium text-ink-500">{label}</p>
        <p className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-ink tabular-nums">
          {value}
        </p>
        {sub != null && <p className={`mt-1 text-xs ${subColor}`}>{sub}</p>}
      </div>
    </div>
  );
}

/** Dark obsidian hero KPI card (used on Command Center & Income streams). */
export function HeroKpiCard({
  icon: Icon,
  label,
  value,
  sub,
  badge,
}: {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  badge?: ReactNode;
}) {
  return (
    <div className="admin-hero-card flex flex-col justify-between">
      <div className="flex items-start justify-between gap-2">
        <span className="pb-icon-chip pb-icon-chip--dark h-9 w-9">
          <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
        </span>
        {badge != null && (
          <span className="rounded-full bg-gold/20 px-2.5 py-0.5 text-[11px] font-bold text-gold-400">
            {badge}
          </span>
        )}
      </div>
      <div className="mt-4">
        <p className="text-xs font-medium text-white/60">{label}</p>
        <p className="mt-1 text-[26px] font-extrabold leading-tight tracking-tight text-gold-400 tabular-nums">
          {value}
        </p>
        {sub != null && <p className="mt-1 text-xs text-white/55">{sub}</p>}
      </div>
    </div>
  );
}

export type PillTone = "gold" | "green" | "blue" | "amber" | "red" | "muted" | "dark";

const PILL_STYLES: Record<PillTone, string> = {
  gold: "bg-[#f6f0d8] text-[#8f6e13] dark:bg-gold/15 dark:text-gold-400",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400",
  blue: "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-400",
  amber: "bg-[#fdf3df] text-[#9a6b16] dark:bg-amber-500/15 dark:text-amber-300",
  red: "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400",
  muted: "bg-black/[0.05] text-ink-500 dark:bg-white/[0.08] dark:text-ink-500",
  dark: "bg-[#111111] text-gold-400 dark:bg-gold dark:text-ink-gold",
};

export function StatusPill({
  children,
  tone = "muted",
  className = "",
}: {
  children: ReactNode;
  tone?: PillTone;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold leading-5 whitespace-nowrap ${PILL_STYLES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

/** Warm cream-gold circular initials avatar used in tables and detail cards. */
export function AvatarBadge({
  name,
  size = "sm",
  dark = false,
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  dark?: boolean;
}) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? "")
      .join("") || "?";

  const sizeClass =
    size === "lg"
      ? "h-14 w-14 text-lg"
      : size === "md"
        ? "h-11 w-11 text-sm"
        : "h-8 w-8 text-[11px]";

  return (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full font-extrabold ${sizeClass} ${
        dark
          ? "bg-[#111111] text-gold-400"
          : "bg-[#efead9] text-[#5c4e24] dark:bg-gold/15 dark:text-gold-400"
      }`}
    >
      {initials}
    </span>
  );
}

/** Warm muted-track segmented control (honors shared .filter-bar standard). */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  label?: string;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`filter-bar inline-flex items-center gap-0.5 rounded-xl bg-[rgb(var(--surface-muted))] p-1 ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            role="tab"
            aria-selected={active}
            data-active={active || undefined}
            onClick={() => onChange(opt.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition whitespace-nowrap ${
              active
                ? "bg-[rgb(var(--surface-card))] font-bold text-ink shadow-sm"
                : "text-ink-500 hover:text-ink"
            }`}
          >
            {opt.label}
            {opt.count != null && (
              <span className="ml-1 text-[11px] opacity-65 tabular-nums">{opt.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Search input styled for inside .admin-toolbar (warm #F5F3EC field-box). */
export function ToolbarSearch({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <div className="admin-search-field field-box min-w-[200px] flex-1">
      <Search className="h-4 w-4 shrink-0 text-ink-500" aria-hidden />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
    </div>
  );
}

/** Section navigation: horizontal pill buttons on mobile (< md), sticky left card on tablet/desktop (>= md). */
export function SectionNav({
  items,
  activeId,
  onSelect,
}: {
  items: { id: string; label: string }[];
  activeId: string;
  onSelect: (id: string) => void;
}) {
  return (
    <>
      <nav
        aria-label="Page sections"
        className="flex gap-2 overflow-x-auto pb-1 md:hidden"
      >
        {items.map((item) => {
          const active = item.id === activeId;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              aria-pressed={active}
              className={`shrink-0 rounded-full px-4 py-2 text-[13px] font-bold transition whitespace-nowrap ${
                active
                  ? "bg-[#111111] text-white dark:bg-gold dark:text-ink-gold"
                  : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500 hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
      <nav
        aria-label="Page sections"
        className="admin-card hidden w-44 shrink-0 self-start p-2 md:sticky md:top-6 md:block lg:w-48"
      >
        <ul className="space-y-0.5">
          {items.map((item) => {
            const active = item.id === activeId;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => onSelect(item.id)}
                  className={`relative flex w-full items-center rounded-xl px-3 py-2 text-left text-[13px] transition ${
                    active
                      ? "bg-[#f5f0df] font-bold text-ink dark:bg-gold/15 dark:text-gold-400"
                      : "font-medium text-ink-500 hover:bg-black/[0.03] hover:text-ink"
                  }`}
                >
                  {active && (
                    <span
                      className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r bg-gold"
                      aria-hidden
                    />
                  )}
                  {item.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

/** White card with icon + title header and optional right-side badge/action. */
export function SectionCard({
  id,
  icon: Icon,
  title,
  count,
  right,
  children,
  className = "",
  noPadding = false,
}: {
  id?: string;
  icon?: LucideIcon;
  title: string;
  count?: number | string;
  right?: ReactNode;
  children: ReactNode;
  className?: string;
  noPadding?: boolean;
}) {
  return (
    <section id={id} className={`admin-card overflow-hidden ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-faint)] px-5 py-4">
        <div className="flex items-center gap-2.5">
          {Icon && <Icon className="h-4 w-4 text-[#b58f1d] dark:text-gold-400" strokeWidth={2} aria-hidden />}
          <h2 className="text-[15px] font-extrabold text-ink">{title}</h2>
          {count != null && (
            <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold text-ink-500 tabular-nums">
              {count}
            </span>
          )}
        </div>
        {right}
      </div>
      <div className={noPadding ? "" : "p-5"}>{children}</div>
    </section>
  );
}

/** Top-right "Module [switch]" pill card shown on module pages (Peebee Car, Marketplace, Work, Hire, Channels, Clarion, Spaces). */
export function ModuleTogglePill({
  checked,
  onChange,
  disabled,
  label = "Module",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <label className="admin-card inline-flex cursor-pointer items-center gap-3 !rounded-2xl px-4 py-2">
      <Switch
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        disabled={disabled}
      />
      <span className="text-xs font-bold text-ink">{label}</span>
    </label>
  );
}

/** Responsive drawer: bottom sheet with drag handle on mobile (< md), right-hand slide-over on tablet/desktop (>= md). */
export function SlideOverDrawer({
  open,
  onClose,
  eyebrow,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  eyebrow?: string;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[2px] md:items-stretch md:justify-end">
      <div className="fixed inset-0" onClick={onClose} aria-hidden />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-2xl md:m-3 md:max-h-none md:max-w-[420px] md:rounded-[22px]"
      >
        <div className="flex justify-center pt-2.5 md:hidden" aria-hidden>
          <span className="h-1 w-10 rounded-full bg-black/15 dark:bg-white/20" />
        </div>
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border-faint)] px-5 py-4 md:px-6 md:py-5">
          <div>
            {eyebrow && <p className="admin-eyebrow">{eyebrow}</p>}
            <h2 className="text-xl font-extrabold text-ink">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500 transition hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        <div className="desktop-scroll flex-1 overflow-y-auto px-5 py-4 md:px-6 md:py-5">{children}</div>
        {footer && (
          <div className="flex items-center gap-3 border-t border-[var(--border-faint)] px-5 py-4 pb-[calc(1rem+env(safe-area-inset-bottom))] md:px-6 md:pb-4">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
}
