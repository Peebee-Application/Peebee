"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageHeader } from "../../components/SettingsPageShell";
import { useWorkPermissions } from "../../components/work/ui";
import { useAuth } from "../../lib/auth-context";

const TABS = [
  { href: "/work", label: "Overview" },
  { href: "/work/catalogue", label: "Catalogue" },
  { href: "/work/providers", label: "Providers" },
  { href: "/work/flags", label: "Flags" },
  { href: "/work/settings", label: "Settings" },
  { href: "/work/laundry", label: "Laundry" },
  { href: "/work/demo", label: "Demo" },
];

export default function WorkLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { ready } = useAuth();
  const { canView } = useWorkPermissions();

  if (!ready) return null;
  if (!canView) {
    return (
      <div className="px-6 py-8">
        <h1 className="admin-title">Peebee Work</h1>
        <p className="mt-2 text-sm text-ink-500">You don&apos;t have permission to view this.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader eyebrow="Peebee Work" title="Peebee Work" />
      <nav
        aria-label="Work sections"
        className="filter-bar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-[rgb(var(--surface-muted))] p-1"
      >
        {TABS.map((t) => {
          const active =
            t.href === "/work"
              ? pathname === "/work" || pathname.startsWith("/work/jobs")
              : pathname.startsWith(t.href);
          return (
            <Link
              key={t.href}
              href={t.href}
              aria-current={active ? "page" : undefined}
              data-active={active || undefined}
              className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs transition ${
                active
                  ? "bg-[rgb(var(--surface-card))] font-bold text-ink shadow-sm"
                  : "font-semibold text-ink-500 hover:text-ink"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
