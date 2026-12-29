"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PageHeader } from "../../components/SettingsPageShell";
import { useTalentPermissions } from "../../components/talent/ui";
import { useAuth } from "../../lib/auth-context";

const TABS = [
  { href: "/talent", label: "Overview" },
  { href: "/talent/jobs", label: "Jobs" },
  { href: "/talent/workers", label: "Workers" },
  { href: "/talent/disputes", label: "Disputes" },
  { href: "/talent/safety", label: "Safety" },
  { href: "/talent/money", label: "Money" },
  { href: "/talent/settings", label: "Settings" },
];

export default function TalentLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { ready } = useAuth();
  const { canView } = useTalentPermissions();

  if (!ready) return null;
  if (!canView) {
    return (
      <div className="px-6 py-8">
        <h1 className="admin-title">Peebee Hire</h1>
        <p className="mt-2 text-sm text-ink-500">You don&apos;t have permission to view this.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <PageHeader eyebrow="Peebee Hire" title="Peebee Hire" />
      <nav
        aria-label="Jobs sections"
        className="filter-bar inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-[rgb(var(--surface-muted))] p-1"
      >
        {TABS.map((t) => {
          const active = t.href === "/talent" ? pathname === "/talent" : pathname.startsWith(t.href);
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
