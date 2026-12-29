"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ZONE_META, locate } from "../../lib/admin-nav";

const DETAIL: Record<string, string> = {
  customers: "Customer",
  riders: "Rider",
  merchants: "Merchant",
  restaurants: "Restaurant",
  orders: "Order",
  stages: "Stage",
};

/**
 * Zone-aware breadcrumbs: e.g. [Modules] › Mobility & Rides › Peebee Car.
 * When `inline` is true, renders inside the desktop top workspace bar (including on `/`).
 */
export function Breadcrumbs({ inline = false }: { inline?: boolean }) {
  const pathname = usePathname();
  if (pathname === "/login" || pathname === "/set-password") return null;
  if (!inline && pathname === "/") return null;

  const hit = locate(pathname);
  const zoneLabel = hit ? ZONE_META[hit.group.zone].label : "Admin";
  const crumbs: { label: string; href?: string }[] = [];

  if (hit) {
    if (hit.group.zone !== "overview") {
      crumbs.push({ label: hit.group.label });
    }
    crumbs.push({
      label: hit.item.label,
      href: hit.child || pathname !== hit.item.href ? hit.item.href : undefined,
    });
    if (hit.child) {
      crumbs.push({
        label: hit.child.label,
        href: pathname !== hit.child.href ? hit.child.href : undefined,
      });
    }
    const rest = pathname
      .slice((hit.child ?? hit.item).href.length)
      .split("/")
      .filter(Boolean);
    if (rest.length) crumbs.push({ label: "Details" });
  } else if (pathname.startsWith("/settings")) {
    crumbs.push({ label: "Control center" });
  } else {
    const parts = pathname.split("/").filter(Boolean);
    crumbs.push({ label: parts[0] ? parts[0][0]!.toUpperCase() + parts[0].slice(1) : "Dashboard" });
    const kind = parts[1];
    if (kind && DETAIL[kind]) crumbs.push({ label: DETAIL[kind]! });
  }

  return (
    <nav
      aria-label="Breadcrumb"
      className={
        inline
          ? "admin-crumbs min-w-0"
          : "admin-crumbs hidden px-4 pt-4 lg:block lg:px-8 lg:pt-6"
      }
    >
      <ol className="flex flex-wrap items-center gap-1.5 text-[12.5px] font-medium text-ink-500">
        <li>
          <span className="rounded-md bg-gold/15 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#9a7a16] dark:text-gold-400">
            {zoneLabel}
          </span>
        </li>
        {crumbs.map((c, i) => (
          <li key={i} className="flex min-w-0 items-center gap-1.5">
            <ChevronRight className="h-3 w-3 shrink-0 opacity-45" aria-hidden />
            {c.href ? (
              <Link href={c.href} className="truncate hover:text-ink">
                {c.label}
              </Link>
            ) : (
              <span
                aria-current={i === crumbs.length - 1 ? "page" : undefined}
                className={`truncate ${i === crumbs.length - 1 ? "font-bold text-ink" : ""}`}
              >
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
