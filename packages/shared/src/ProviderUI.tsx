"use client";

/**
 * Peebee Provider UI kit — the React side of packages/shared/provider-ui.css. Every provider module (hub, Merchant,
 * Food, Work, and next Learn, Car/Partner, Rider, Pharmacy, Gas) builds its screens from these so buttons, tabs, the
 * filter-search bar, info boxes, cards, badges, rows, fields, toggles, skeletons and headers look the same everywhere.
 * Values follow the customer app. Layouts may differ per module; these elements may not. No phone numbers.
 */
import Link from "next/link";
import { ChevronRight, CircleAlert, CircleCheck, Info, Search, X } from "lucide-react";
import { type ButtonHTMLAttributes, type ComponentProps, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

/* ---------- Buttons ---------- */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ink" | "quiet" | "outline";
export type ButtonSize = "sm" | "md" | "lg";
/** Class names for a kit button, for links and other elements that should look like one. */
export function buttonClass({ variant = "outline", size = "md", block = false, className }: { variant?: ButtonVariant; size?: ButtonSize; block?: boolean; className?: string } = {}) {
  return cx("pv-button", variant !== "outline" && `pv-button--${variant}`, size !== "md" && `pv-button--${size}`, block && "pv-button--block", className);
}
export function Button({ variant, size, block, className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize; block?: boolean }) {
  return <button type={type} className={buttonClass({ variant, size, block, className })} {...rest} />;
}
export function ButtonLink({ variant, size, block, className, ...rest }: ComponentProps<typeof Link> & { variant?: ButtonVariant; size?: ButtonSize; block?: boolean }) {
  return <Link className={buttonClass({ variant, size, block, className })} {...rest} />;
}
export function IconButton({ label, className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type={type} aria-label={label} title={label} className={cx("pv-icon-button", className)} {...rest} />;
}

/* ---------- Tabs (segmented, the customer filter bar) ---------- */
export interface TabOption { id: string; label: string; icon?: ReactNode; count?: number }
export function Tabs({ tabs, activeId, onSelect, ariaLabel, className }: { tabs: TabOption[]; activeId: string; onSelect: (id: string) => void; ariaLabel: string; className?: string }) {
  return (
    <div role="tablist" aria-label={ariaLabel} className={cx("filter-bar pv-tabs", className)}>
      {tabs.map((tab) => (
        <button key={tab.id} type="button" role="tab" aria-selected={tab.id === activeId} onClick={() => onSelect(tab.id)}>
          {tab.icon}{tab.label}{tab.count != null && <span aria-hidden> · {tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ---------- Info boxes ---------- */
export type InfoTone = "note" | "error" | "success" | "neutral";
const INFO_ICON = { note: Info, error: CircleAlert, success: CircleCheck, neutral: Info } as const;
export function InfoBox({ tone = "note", title, children, action, className, icon = true }: { tone?: InfoTone; title?: ReactNode; children?: ReactNode; action?: ReactNode; className?: string; icon?: boolean }) {
  const Icon = INFO_ICON[tone];
  return (
    <div role={tone === "error" ? "alert" : "status"} className={cx("pv-info", `pv-info--${tone}`, className)}>
      {icon && <Icon aria-hidden />}
      <div>{title && <strong className="block font-bold">{title}</strong>}{children}</div>
      {action}
    </div>
  );
}

/* ---------- Cards, stats ---------- */
export function Card({ pad = true, selected, className, children, ...rest }: React.HTMLAttributes<HTMLDivElement> & { pad?: boolean; selected?: boolean }) {
  return <div className={cx("pv-card", pad && "pv-card--pad", selected && "pv-card--selected", className)} {...rest}>{children}</div>;
}
export function Stat({ label, value, wide, ink }: { label: ReactNode; value: ReactNode; wide?: boolean; ink?: boolean }) {
  return <div className={cx("pv-stat", wide && "pv-stat--wide", ink && "pv-stat--ink")}><span>{label}</span><strong>{value}</strong></div>;
}
export function Stats({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("pv-stats", className)}>{children}</div>;
}

/* ---------- Badges and chips ---------- */
export type BadgeTone = "gold" | "green" | "red" | "neutral" | "ink" | "solid";
export function Badge({ tone = "neutral", dot, children, className }: { tone?: BadgeTone; dot?: boolean; children: ReactNode; className?: string }) {
  return <span className={cx("pv-badge", `pv-badge--${tone}`, className)}>{dot && <span className="pv-dot" aria-hidden />}{children}</span>;
}
export function Chip({ selected, size, className, type = "button", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean; size?: "sm" | "md" }) {
  return <button type={type} aria-pressed={selected} className={cx("pv-pill", size === "sm" && "pv-pill--sm", className)} {...rest} />;
}

/* ---------- List rows (customer ListRow) ---------- */
export function ListRows({ children, card = true, className }: { children: ReactNode; card?: boolean; className?: string }) {
  return <ul className={cx("pv-rows", card && "pv-card", className)}>{children}</ul>;
}
export function ListRow({ icon, leading, title, subtitle, trailing, href, onClick, chevron, selected, external }: {
  icon?: ReactNode; leading?: ReactNode; title: ReactNode; subtitle?: ReactNode; trailing?: ReactNode;
  href?: string; onClick?: () => void; chevron?: boolean; selected?: boolean;
  /** A full navigation out of the current zone (for example to the Provider root). */
  external?: boolean;
}) {
  const body = (
    <>
      {leading ?? (icon ? <span className="pv-well">{icon}</span> : null)}
      <span className="pv-row-text"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
      {trailing}
      {(chevron ?? !!href) && <ChevronRight size={18} aria-hidden className="pv-chevron" />}
    </>
  );
  const sel = selected ? { "aria-current": true as const } : {};
  if (href && external) return <li><a href={href} className="pv-row" {...sel}>{body}</a></li>;
  if (href) return <li><Link href={href} className="pv-row" {...sel}>{body}</Link></li>;
  if (onClick) return <li><button type="button" onClick={onClick} className="pv-row" aria-pressed={selected}>{body}</button></li>;
  return <li><div className="pv-row">{body}</div></li>;
}

/* ---------- Fields ---------- */
export function Field({ label, hint, error, children, className }: { label: ReactNode; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cx("pv-field", className)} data-invalid={error ? true : undefined}>
      <span>{label}</span>
      {children}
      {error ? <span className="pv-field-error">{error}</span> : hint ? <small>{hint}</small> : null}
    </label>
  );
}

/* ---------- Toggle ---------- */
export function Toggle({ checked, onChange, label, disabled, showLabel = false }: { checked: boolean; onChange: (next: boolean) => void; label: string; disabled?: boolean; showLabel?: boolean }) {
  const id = useId();
  const sw = <button id={id} type="button" role="switch" aria-checked={checked} aria-label={showLabel ? undefined : label} disabled={disabled} onClick={() => onChange(!checked)} className="pv-toggle" />;
  return showLabel ? <span className="pv-toggle-row">{sw}<label htmlFor={id}>{label}</label></span> : sw;
}

/* ---------- Choice cards (no checkmarks) ---------- */
export function ChoiceCard({ selected, icon, title, subtitle, onSelect, role = "radio", disabled }: { selected: boolean; icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; onSelect: () => void; role?: "radio" | "checkbox"; disabled?: boolean }) {
  return (
    <button type="button" role={role} aria-checked={selected} disabled={disabled} onClick={onSelect} className="pv-choice">
      {icon && <span className="pv-well">{icon}</span>}
      <span className="pv-row-text"><strong>{title}</strong>{subtitle && <small>{subtitle}</small>}</span>
    </button>
  );
}

/* ---------- Empty and loading ---------- */
export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return <div className="pv-empty-state">{icon && <span className="pv-well">{icon}</span>}<strong>{title}</strong>{children}{action}</div>;
}
export function Skeleton({ kind = "line", className }: { kind?: "line" | "short" | "title" | "icon" | "card"; className?: string }) {
  return <span aria-hidden className={cx("pv-skel", `pv-skel--${kind}`, className)} />;
}
/** Placeholder rows while a list loads. */
export function SkeletonRows({ rows = 3, label = "Loading…" }: { rows?: number; label?: string }) {
  return (
    <div role="status" className="pv-card pv-skeleton-card">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, i) => <div key={i} className="pv-skeleton-row"><Skeleton kind="icon" /><span className="pv-skel-lines"><Skeleton /><Skeleton kind="short" /></span></div>)}
    </div>
  );
}
/** Placeholder cards while a grid or feed loads. */
export function SkeletonCards({ count = 3, label = "Loading…" }: { count?: number; label?: string }) {
  return <div role="status" className="grid gap-3"><span className="sr-only">{label}</span>{Array.from({ length: count }, (_, i) => <Skeleton key={i} kind="card" />)}</div>;
}

/* ---------- Headers ---------- */
export function PageHeader({ title, kicker, actions, back }: { title: ReactNode; kicker?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className="pv-page-head pz-head">
      <div>{back}{kicker && <p className="pv-kicker">{kicker}</p>}<h1 className="pv-title">{title}</h1></div>
      {actions && <div className="pv-actions">{actions}</div>}
    </header>
  );
}
export function SectionTitle({ title, action, id }: { title: ReactNode; action?: ReactNode; id?: string }) {
  return <div className="pv-section-head"><h2 id={id} className="pv-section-title">{title}</h2>{action}</div>;
}

/* ---------- Filter + search bar (customer app) ---------- */
// The customer app's bar (apps/customer/components/FilterSearchBar.tsx) on the shared .filter-search styles from
// filter-bar.css: filter tabs with search folded in at the right end. Provider modules import it from here.
export interface FilterTabOption {
  id: string;
  label: string;
  icon?: ReactNode;
}

export function FilterSearchBar({
  tabs,
  activeId,
  onSelect,
  query,
  onQueryChange,
  placeholder = "Search…",
  ariaLabel = "Filter",
  searchAriaLabel = "Search",
  className,
}: {
  tabs: FilterTabOption[];
  activeId: string;
  onSelect: (id: string) => void;
  query: string;
  onQueryChange: (next: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  searchAriaLabel?: string;
  className?: string;
}) {
  const [isOpen, setOpen] = useState(() => query.trim().length > 0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const alwaysOpen = tabs.length === 0;
  const expanded = alwaysOpen || isOpen || query.length > 0;
  const openSearch = useCallback(() => setOpen(true), []);

  useEffect(() => {
    if (!isOpen) return;
    const id = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  // Retract back to the right-end icon when the user taps outside without typing.
  useEffect(() => {
    if (!isOpen || alwaysOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (query.trim() === "") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [isOpen, alwaysOpen, query]);

  return (
    <div ref={rootRef} className={`filter-search ${expanded ? "is-open" : ""}${className ? ` ${className}` : ""}`}>
      {tabs.length > 0 && (
        <div role="tablist" aria-label={ariaLabel} className="filter-search-tabs">
          {tabs.map((tab) => {
            const active = tab.id === activeId;
            return (
              <button
                key={tab.id || "__all"}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelect(tab.id)}
                className={`filter-search-tab ${active ? "is-on" : ""}`}
              >
                {tab.icon}
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      <div className={`filter-search-drawer ${expanded ? "field-box" : ""}`}>
        <button
          type="button"
          aria-label={expanded ? searchAriaLabel : `Open ${searchAriaLabel.toLowerCase()}`}
          aria-expanded={expanded}
          onClick={() => {
            if (!expanded) openSearch();
            else inputRef.current?.focus();
          }}
          className="filter-search-trigger"
        >
          <Search size={21} strokeWidth={2.2} aria-hidden />
        </button>

        {expanded && (
          <>
            <input
              ref={inputRef}
              type="search"
              value={query}
              onChange={(e) => onQueryChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  onQueryChange("");
                  if (!alwaysOpen) setOpen(false);
                }
              }}
              aria-label={searchAriaLabel}
              placeholder={placeholder}
              className="filter-search-input"
            />
            {query.length > 0 && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  onQueryChange("");
                  inputRef.current?.focus();
                }}
                className="filter-search-clear"
              >
                <X size={17} aria-hidden />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}


/* ---------- Availability (online / offline) ---------- */
/**
 * Every provider zone plugs its own availability into the one toggle in the Provider header through this adapter:
 * Merchant (store accepting orders), Food (restaurant open), Work (provider online), and next Rider, Car/Partner,
 * Pharmacy and Gas. The toggle always reads "Online" / "Offline" and sits in the same place in every zone.
 */
export type AvailabilityAdapter = {
  /** Current state; null while it is still loading. */
  online: boolean | null;
  /** Saves the new state through the zone's own endpoint and refreshes the zone's data. */
  setOnline: (next: boolean) => Promise<void>;
  /** When set, the toggle is locked and this explains why (not approved yet, no permission, no store yet…). */
  lockedReason?: string | null;
  /** What being offline means in this zone, shown in the offline note. */
  offlineNote?: ReactNode;
};

/** State for the shared toggle: busy while saving, and the last error message. */
export function useAvailabilityControl(adapter?: AvailabilityAdapter | null) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const toggle = useCallback(async (next: boolean) => {
    if (!adapter || busy || adapter.lockedReason) return;
    setBusy(true); setError("");
    try { await adapter.setOnline(next); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not change your availability. Please try again."); }
    finally { setBusy(false); }
  }, [adapter, busy]);
  return { busy, error, toggle, clearError: () => setError("") };
}

export function AvailabilityToggle({ online, busy, lockedReason, onToggle, className }: { online: boolean | null; busy?: boolean; lockedReason?: string | null; onToggle: (next: boolean) => void; className?: string }) {
  const on = online === true;
  const label = online === null ? "Checking…" : on ? "Online" : "Offline";
  return <button type="button" role="switch" aria-checked={on} aria-busy={busy || undefined}
    aria-label={online === null ? "Checking availability" : on ? "Online, available for orders and jobs. Turn off to go offline" : "Offline. Turn on to go online"}
    title={lockedReason ?? undefined} disabled={busy || online === null || !!lockedReason}
    onClick={() => onToggle(!on)} className={cx("pv-availability", on && "is-on", className)}>
    <span className="pv-availability-dot" aria-hidden />
    <span className="pv-availability-label">{busy ? (on ? "Going offline…" : "Going online…") : label}</span>
    <span className={cx("pv-toggle", on && "is-on")} aria-hidden />
  </button>;
}

/* ---------- Breadcrumbs ---------- */
export function Breadcrumbs({ items, className }: { items: { label: string; href?: string }[]; className?: string }) {
  return (
    <nav aria-label="Breadcrumb" className={cx("pv-breadcrumbs", className)}>
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`} className="inline-flex items-center gap-1.5 min-w-0">
          {index > 0 && <span className="pv-breadcrumbs-sep" aria-hidden>›</span>}
          {item.href ? <Link href={item.href}>{item.label}</Link> : <span aria-current="page">{item.label}</span>}
        </span>
      ))}
    </nav>
  );
}

/* ---------- Contained data table wrapper ---------- */
export function DataTableWrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("pv-table-wrap", className)}>{children}</div>;
}

/* ---------- Modal / Sheet dialog ---------- */
export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  size = "md",
  sheetOnMobile = true,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg";
  sheetOnMobile?: boolean;
}) {
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className={cx("pv-backdrop", sheetOnMobile && "pv-backdrop--sheet")}
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={cx("pv-modal", size === "lg" && "pv-modal--lg")}
      >
        <div className="pv-modal-head">
          <h2 id={titleId}>{title}</h2>
          <IconButton label="Close dialog" onClick={onClose}><X size={18} aria-hidden /></IconButton>
        </div>
        <div className="pv-modal-body">{children}</div>
        {footer && <div className="pv-modal-foot">{footer}</div>}
      </div>
    </div>
  );
}
