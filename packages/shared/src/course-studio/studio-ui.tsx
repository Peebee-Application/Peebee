"use client";

import type { ReactNode } from "react";

/**
 * Shared formatting and theme helpers for Peebee Learn Course Studio.
 * Keeps Provider and Admin studio surfaces pixel-identical across light and dark modes.
 */

export function formatMMSS(totalSeconds: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

export function formatUGX(amount: number | null | undefined): string {
  const n = Math.max(0, Math.round(Number(amount) || 0));
  return `UGX ${n.toLocaleString("en-UG")}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function studioStatusChipClass(status: string): string {
  const s = status.toLowerCase();
  if (s === "ready" || s === "completed") {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20";
  }
  if (s === "generating" || s === "running" || s === "processing") {
    return "bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/20";
  }
  if (s === "published") {
    return "bg-gold/20 text-[#7A5E08] dark:text-[#F0CF65] border border-gold/30";
  }
  if (s === "failed" || s === "error") {
    return "bg-red-500/15 text-red-700 dark:text-red-300 border border-red-500/20";
  }
  if (s === "uploading" || s === "queued") {
    return "bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/25";
  }
  return "bg-[rgb(var(--surface-muted))] text-ink-500 border border-[var(--border-faint)]";
}

export function StudioCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-sm ${className}`}
    >
      {children}
    </div>
  );
}

/**
 * High-contrast obsidian anchor surface used in both Light & Dark themes
 * (matching Generation progress hero, Chapter length bar, Course draft bar, Certificate preview).
 */
export function StudioObsidianSurface({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-white/10 bg-[#0A0A0A] text-[#F5F5F5] shadow-md ${className}`}
    >
      {children}
    </div>
  );
}

export function StudioToggle({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
          ? "border-gold bg-gold"
          : "border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]"
      }`}
    >
      <span
        className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
          checked ? "translate-x-6" : "translate-x-1"
        }`}
      />
    </button>
  );
}
