"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bell, Menu, Search } from "lucide-react";
import { ZONE_META, locate } from "../lib/admin-nav";
import { useSupportAlerts } from "./SupportAlerts";

export function BrandHeader({ onMenuClick, onSearch }: { onMenuClick?: () => void; onSearch?: () => void }) {
  const pathname = usePathname();
  const hit = locate(pathname);
  const support = useSupportAlerts();

  const pageTitle = hit
    ? (hit.child?.label ?? hit.item.label)
    : pathname === "/"
      ? "Command Center"
      : "Admin";

  const zoneLabel = hit ? ZONE_META[hit.group.zone].label : "Overview";
  const subLabel =
    hit && hit.group.zone !== "overview" && hit.group.label !== zoneLabel
      ? `${zoneLabel} · ${hit.group.label}`
      : zoneLabel;

  return (
    <header className="sticky top-0 z-40 rounded-b-[20px] bg-[#0a0a0a] px-3 pb-3 pt-2.5 text-white shadow-[0_6px_20px_rgba(0,0,0,0.18)] md:hidden">
      <div className="mx-auto flex max-w-lg items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {onMenuClick && (
            <button
              type="button"
              onClick={onMenuClick}
              aria-label="Open menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white transition active:scale-95 active:bg-white/15"
            >
              <Menu className="h-5 w-5" strokeWidth={2} aria-hidden />
            </button>
          )}
          <Link
            href="/"
            aria-label="Peebee Admin Home"
            className="flex shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/brand/peebee-logo-dark.svg?v=logo-6"
              alt="Peebee"
              width={32}
              height={32}
              className="h-8 w-8 object-contain"
            />
          </Link>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-extrabold leading-tight tracking-tight text-white">
              {pageTitle}
            </p>
            <p className="truncate text-[11px] font-semibold leading-tight text-gold-400">
              {subLabel}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {onSearch && (
            <button
              type="button"
              onClick={onSearch}
              aria-label="Search admin"
              className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition active:scale-95 active:bg-white/15"
            >
              <Search className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
            </button>
          )}
          <Link
            href="/activity"
            aria-label="Activity notifications"
            className="relative flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white transition active:scale-95 active:bg-white/15"
          >
            <Bell className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden />
            {support.waiting > 0 && (
              <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-black leading-none text-white ring-2 ring-[#0a0a0a]">
                {support.waiting > 9 ? "9+" : support.waiting}
              </span>
            )}
          </Link>
        </div>
      </div>
    </header>
  );
}
