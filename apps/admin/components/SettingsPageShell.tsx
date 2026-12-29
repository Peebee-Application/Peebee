"use client";

import { ChevronLeft, Clock } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { ZONE_META, locate } from "../lib/admin-nav";
import { toast } from "./shell/Toaster";

/** Consistent page header: uppercase gold group eyebrow, crisp title, optional right-aligned actions. */
export function PageHeader({
  title,
  description,
  eyebrow,
  backHref = "/settings",
  actions,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  backHref?: string;
  actions?: React.ReactNode;
}) {
  const pathname = usePathname();
  const hit = locate(pathname);
  const resolvedEyebrow =
    eyebrow ??
    (hit
      ? hit.group.zone === "overview"
        ? ZONE_META.overview.eyebrow
        : hit.group.zone === "settings"
          ? ZONE_META.settings.eyebrow
          : hit.group.label
      : undefined);

  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 flex-1 items-start gap-2">
        <Link
          href={hit?.child ? hit.item.href : backHref}
          aria-label="Back"
          className="-ml-1.5 mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-ink transition active:opacity-60 lg:hidden"
        >
          <ChevronLeft className="h-5 w-5" strokeWidth={2} aria-hidden />
        </Link>
        <div className="min-w-0 flex-1">
          {resolvedEyebrow && (
            <p className="admin-eyebrow hidden lg:block">{resolvedEyebrow}</p>
          )}
          <h1 className="admin-title">{title}</h1>
          {description && (
            <p className="mt-1 max-w-2xl text-sm text-ink-500">{description}</p>
          )}
        </div>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function SettingsPageShell({
  title,
  description,
  eyebrow,
  actions,
  loading,
  children,
}: {
  title: string;
  description?: string;
  eyebrow?: string;
  actions?: React.ReactNode;
  loading: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="admin-page space-y-5 px-4 pb-8 pt-4 lg:px-8 lg:pt-6">
      <PageHeader title={title} description={description} eyebrow={eyebrow} actions={actions} />
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading">
          {[0, 1, 2].map((i) => (
            <div key={i} className="admin-skeleton h-28 rounded-[var(--radius-card)]" />
          ))}
        </div>
      ) : (
        children
      )}
    </div>
  );
}

/**
 * Obsidian sticky save bar matching all admin mockups.
 */
export function SettingsSaveBar({
  busy,
  error,
  saved,
  onDiscard,
  changeCount,
  label = "Save changes",
}: {
  busy: boolean;
  error: string | null;
  saved: boolean;
  onDiscard?: () => void;
  changeCount?: number;
  label?: string;
}) {
  const last = useRef({ saved, error });
  useEffect(() => {
    if (saved && !last.current.saved) toast("Settings saved");
    if (error && error !== last.current.error) toast(error, "error");
    last.current = { saved, error };
  }, [saved, error]);

  const statusText = saved
    ? "All changes saved"
    : changeCount && changeCount > 0
      ? `${changeCount} unsaved change${changeCount === 1 ? "" : "s"}`
      : "Unsaved changes";

  return (
    <>
      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}
      <div className="admin-savebar sticky bottom-[calc(96px+env(safe-area-inset-bottom))] z-20 lg:bottom-4">
        <span className="flex items-center gap-2 text-sm font-medium text-white/85" role="status">
          <Clock className="h-4 w-4 shrink-0 text-gold-400" strokeWidth={2} aria-hidden />
          <span>{statusText}</span>
        </span>
        <div className="flex items-center gap-2.5">
          {onDiscard && (
            <button
              type="button"
              onClick={onDiscard}
              disabled={busy}
              className="rounded-xl border border-white/15 bg-white/5 px-5 py-2.5 text-sm font-semibold text-white/90 transition hover:bg-white/10 disabled:opacity-50"
            >
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={busy}
            className="admin-btn-gold px-5 py-2.5 text-sm font-bold"
          >
            {busy ? "Saving…" : label}
          </button>
        </div>
      </div>
    </>
  );
}
