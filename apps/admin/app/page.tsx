"use client";

import type {
  AdminStats,
  FailedPayment,
  IntegrationsStatus,
  OrderModuleKey,
  OrderOverview,
  OrderOverviewRange,
} from "@peebee/shared";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Bike,
  CheckCircle2,
  ChevronRight,
  Package,
  ShoppingBag,
  Store,
  Truck,
  UsersRound,
  Wallet,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { TabBar } from "../components/TabBar";
import { visibleGroupsByZone } from "../lib/admin-nav";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { loadIncome } from "../lib/income";
import { formatDate, formatUgx } from "../lib/order-display";

const RANGE_LABEL: Record<OrderOverviewRange, string> = {
  today: "Today",
  week: "This week",
  month: "This month",
  all: "All time",
};

const MODULE_LABEL: Record<OrderModuleKey, string> = {
  parcel: "Parcels",
  shopping: "Shopping",
  ride: "Rides",
  food: "Food",
};

const MODULE_ICON: Record<OrderModuleKey, typeof Package> = {
  parcel: Package,
  shopping: ShoppingBag,
  ride: Truck,
  food: Store,
};

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="home-card !p-4 text-center">
      <p className="text-sm font-semibold text-ink-500">{label}</p>
      <p className="mt-1 text-3xl font-extrabold text-ink">{value}</p>
    </div>
  );
}

function OrdersByModule() {
  const [range, setRange] = useState<OrderOverviewRange>("all");
  const [view, setView] = useState<"revenue" | "profit">("revenue");
  const [overview, setOverview] = useState<OrderOverview | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .adminOrderOverview(range)
      .then(setOverview)
      .catch((err) => setError(errorMessage(err)));
  }, [range]);

  const modules = useMemo(() => {
    if (!overview) return [];
    return (Object.keys(MODULE_LABEL) as OrderModuleKey[])
      .map((key) => ({ key, ...overview.modules[key] }))
      .sort((a, b) => b[view] - a[view]);
  }, [overview, view]);

  return (
    <section className="home-card space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold text-ink">Orders by module</h2>
          <p className="text-xs text-ink-500">
            Rides, parcels, shopping, food. Other income streams live under Finance &amp; Pricing.
          </p>
        </div>
        <div className="filter-bar flex rounded-full bg-[rgb(var(--surface-muted))] p-0.5">
          {(["revenue", "profit"] as const).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setView(v)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                view === v ? "bg-[rgb(var(--surface-card))] text-ink shadow-sm" : "text-ink-500"
              }`}
              data-active={view === v}
            >
              {v === "revenue" ? "Revenue" : "Income"}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-bar grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(Object.keys(RANGE_LABEL) as OrderOverviewRange[]).map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRange(r)}
            className={`min-h-10 rounded-full px-3.5 py-2 text-xs font-bold transition ${
              range === r
                ? "bg-gold text-ink-gold shadow-sm"
                : "bg-[rgb(var(--surface-muted))] text-ink-500 hover:text-ink"
            }`}
            data-active={range === r}
          >
            {RANGE_LABEL[r]}
          </button>
        ))}
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {overview && (
        <>
          <div className="grid grid-cols-2 gap-3 border-y border-[var(--border-faint)] py-3">
            <div>
              <p className="text-xs font-semibold text-ink-500">Total orders</p>
              <p className="text-2xl font-extrabold text-ink">{overview.totals.orderCount}</p>
            </div>
            <div>
              <p className="text-xs font-semibold text-ink-500">
                {view === "revenue" ? "Order value" : "Platform income"}
              </p>
              <p className="text-2xl font-extrabold text-ink">{formatUgx(overview.totals[view])}</p>
            </div>
          </div>

          <ul className="space-y-3">
            {modules.map((m) => {
              const Icon = MODULE_ICON[m.key];
              const shareOfTotal =
                overview.totals[view] > 0 ? (m[view] / overview.totals[view]) * 100 : 0;
              return (
                <li key={m.key} className="space-y-1.5">
                  <div className="flex items-center gap-2.5">
                    <span className="pb-icon-chip h-8 w-8 shrink-0">
                      <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">
                      {MODULE_LABEL[m.key]}
                    </span>
                    <span className="text-xs text-ink-500">
                      {m.orderCount} order{m.orderCount === 1 ? "" : "s"}
                    </span>
                    <span className="w-28 text-right text-sm font-extrabold text-ink">
                      {formatUgx(m[view])}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[rgb(var(--surface-muted))]">
                    <div
                      className="h-1.5 rounded-full bg-gold transition-all"
                      style={{ width: `${Math.min(100, shareOfTotal)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          {view === "profit" && (
            <p className="text-xs text-ink-500">
              Gross income, not profit. Cash orders&apos; cut is taken from the rider&apos;s wallet
              at settle, so it isn&apos;t counted here.
            </p>
          )}
        </>
      )}
    </section>
  );
}

type OverviewTab = "today" | "money" | "system";

export default function OverviewPage() {
  const { user } = useAuth();
  const role = user?.adminRole ?? null;
  const moduleGroups = useMemo(() => visibleGroupsByZone(role, "modules"), [role]);

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationsStatus | null>(null);
  const [failedPayments, setFailedPayments] = useState<FailedPayment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<OverviewTab>("today");
  const [allIncome, setAllIncome] = useState<{
    total: number;
    counted: number;
    streams: number;
  } | null>(null);

  const load = useCallback(() => {
    Promise.all([api.adminStats(), api.adminIntegrations()])
      .then(([s, i]) => {
        setError(null);
        setStats(s.stats);
        setIntegrations(i.integrations);
        setFailedPayments(i.recentFailedPayments);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
    // Once a minute. Both calls read whole tables, and a 15-second poll was enough to trip D1's 10-second row budget.
    const interval = setInterval(load, 60_000);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    loadIncome("month")
      .then((d) => setAllIncome({ total: d.total, counted: d.counted, streams: d.rows.length }))
      .catch(() => setAllIncome(null));
  }, []);

  if (error) {
    return (
      <p className="m-4 rounded-xl bg-red-50 px-4 py-3 text-base text-red-700 dark:bg-red-950/40 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!stats || !integrations) {
    return (
      <div className="space-y-4 p-4 lg:p-7">
        <div className="admin-skeleton h-10 w-64 rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="admin-skeleton h-32 rounded-[24px]" />
          ))}
        </div>
      </div>
    );
  }

  const activeOrders = Object.entries(stats.ordersByStage)
    .filter(([stage]) => stage !== "Settle")
    .reduce((sum, [, n]) => sum + n, 0);
  const simulated = !integrations.mobileMoney.collection.live;
  const firstName = (user?.name ?? "Admin").split(/\s+/)[0];

  return (
    <div className="space-y-5 px-4 pb-8 pt-4 lg:px-7 lg:pt-5">
      {/* Payments being mocked is the most dangerous thing to miss, so it stays a banner on every viewport. */}
      {simulated && (
        <section
          role="alert"
          className="flex items-start gap-3 rounded-[24px] border-2 border-red-500/80 bg-red-50 px-5 py-3.5 dark:bg-red-950/40"
        >
          <AlertTriangle
            className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400"
            strokeWidth={2.25}
            aria-hidden
          />
          <div className="space-y-0.5">
            <p className="text-sm font-extrabold text-red-700 dark:text-red-400">
              Simulated payments
            </p>
            <p className="text-xs leading-relaxed text-red-700 dark:text-red-300">
              No real money moves. Every figure here is test data until mobile money is live.
            </p>
          </div>
        </section>
      )}

      {/* ======================== MOBILE OVERVIEW (< 1024px) ======================== */}
      <div className="space-y-4 lg:hidden">
        <h1 className="text-2xl font-extrabold text-ink">Overview</h1>

        <TabBar
          label="Overview"
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "today", label: "People", icon: Activity },
            { id: "money", label: "Money", icon: Wallet },
            { id: "system", label: "System", icon: CheckCircle2, count: failedPayments.length },
          ]}
        />

        {tab === "today" && (
          <>
            <section className="grid grid-cols-2 gap-3">
              <StatCard label="Active orders" value={activeOrders} />
              <StatCard label="Riders online" value={stats.onlineRiders} />
              <StatCard label="Customers" value={stats.totalCustomers} />
              <StatCard label="Riders" value={stats.totalRiders} />
              <StatCard label="Verified riders" value={stats.verifiedRiders} />
              <StatCard label="Restaurants" value={stats.totalRestaurants} />
            </section>
            <Link href="/people/types" className="home-card flex min-h-16 items-center gap-3">
              <span className="pb-icon-chip h-10 w-10 shrink-0">
                <UsersRound className="h-5 w-5" aria-hidden />
              </span>
              <span className="min-w-0 flex-1 text-base font-bold text-ink">
                Every kind of user
              </span>
              <ChevronRight className="h-5 w-5 text-ink-500/60" aria-hidden />
            </Link>
            <OrdersByModule />
          </>
        )}

        {tab === "money" && (
          <>
            <Link
              href="/income"
              className="home-card block !bg-black-700 text-white dark:!bg-black"
            >
              <p className="text-sm font-semibold text-white/70">All income, last 30 days</p>
              <p className="mt-1 text-4xl font-extrabold text-gold">
                {allIncome ? formatUgx(allIncome.total) : "…"}
              </p>
              <p className="mt-1 text-sm text-white/70">
                {allIncome
                  ? `Rides, parcels, shopping, food, Learn, subscriptions and more. ${allIncome.counted} of ${allIncome.streams} streams totalled.`
                  : "Every way Peebee earns."}
              </p>
            </Link>
            <section className="home-card">
              <p className="text-sm font-semibold text-ink-500">Settled GMV, all time</p>
              <p className="mt-1 text-3xl font-extrabold text-ink">
                {formatUgx(stats.settledGmv)}
              </p>
            </section>
            <section className="grid grid-cols-3 gap-3">
              <StatCard label="Pending" value={stats.paymentsByStatus.pending ?? 0} />
              <StatCard label="Paid" value={stats.paymentsByStatus.successful ?? 0} />
              <StatCard label="Failed" value={stats.paymentsByStatus.failed ?? 0} />
            </section>
          </>
        )}

        {tab === "system" && (
          <section className="home-card space-y-4">
            <h2 className="text-lg font-extrabold text-ink">Connections</h2>
            {integrations.mobileMoney.providers.map((provider) => (
              <div key={provider.key} className="flex items-center gap-3 text-base">
                {provider.configured ? (
                  <CheckCircle2 className="h-6 w-6 shrink-0 text-green" strokeWidth={2} aria-hidden />
                ) : (
                  <span className="h-6 w-6 shrink-0 rounded-full bg-gold/70" aria-hidden />
                )}
                <span className="text-ink">
                  {provider.displayName}: {provider.configured ? "connected" : "demo"}
                  {provider.active
                    ? provider.priority === 0
                      ? " · primary"
                      : " · fallback"
                    : " · off"}
                </span>
              </div>
            ))}
            <div className="flex items-center gap-3 text-base">
              {integrations.storage.configured ? (
                <CheckCircle2 className="h-6 w-6 shrink-0 text-green" strokeWidth={2} aria-hidden />
              ) : (
                <XCircle className="h-6 w-6 shrink-0 text-red-600" strokeWidth={2} aria-hidden />
              )}
              <span className="text-ink">
                Document storage: {integrations.storage.configured ? "connected" : "not connected"}
              </span>
            </div>

            {failedPayments.length > 0 && (
              <div className="space-y-2 border-t border-[var(--border-faint)] pt-4">
                <p className="flex items-center gap-2 text-base font-bold text-red-700">
                  <AlertTriangle className="h-5 w-5" strokeWidth={2} aria-hidden />
                  Failed payments
                </p>
                <ul className="space-y-2">
                  {failedPayments.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 text-sm text-ink-500"
                    >
                      <span className="min-w-0">
                        {p.type} · {formatDate(p.created_at)}
                        {p.late === "credited" && (
                          <span className="ml-1.5 font-semibold text-green">· credited late</span>
                        )}
                        {p.late === "watching" && (
                          <span className="ml-1.5 font-semibold text-gold">· watching</span>
                        )}
                      </span>
                      <span className="shrink-0 text-base font-bold text-ink">
                        {formatUgx(p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        )}
      </div>

      {/* ======================== INDEPENDENT DESKTOP COMMAND CENTER (>= 1024px) ======================== */}
      <div className="hidden space-y-6 lg:block">
        {/* Customer-aligned Greeting Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.025em] text-ink">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1 text-sm font-medium text-ink-500">
              Live command center across all Peebee functional operations and product modules.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/people/types"
              className="flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2 text-xs font-bold text-ink transition hover:border-gold/50"
            >
              <UsersRound className="h-3.5 w-3.5 text-gold" aria-hidden />
              All user types
            </Link>
            <Link
              href="/orders"
              className="admin-btn-gold flex items-center gap-1.5 !rounded-full px-4 py-2 text-xs font-extrabold"
            >
              <Package className="h-3.5 w-3.5" aria-hidden />
              Live orders
            </Link>
          </div>
        </header>

        {/* Hero Charcoal Income Pulse + 3 Circular-Chip KPI Cards */}
        <div className="grid grid-cols-12 gap-5">
          <Link
            href="/income"
            className="col-span-5 flex flex-col justify-between gap-5 rounded-[28px] border border-gold/25 bg-[#1a1a1a] p-6 text-white shadow-lg transition hover:border-gold/50"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-gold-400">
                  ● 30-Day Income
                </span>
                <p className="mt-3 text-3xl font-extrabold tracking-tight text-white">
                  {allIncome ? formatUgx(allIncome.total) : "…"}
                </p>
                <p className="mt-1 text-xs text-white/65">
                  {allIncome
                    ? `${allIncome.counted} of ${allIncome.streams} income streams totalled`
                    : "Every way Peebee earns across all modules"}
                </p>
              </div>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/10 text-gold-400">
                <ArrowUpRight className="h-4 w-4" aria-hidden />
              </span>
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-3.5 text-xs">
              <span className="text-white/65">Settled GMV (all time)</span>
              <span className="font-extrabold text-gold-400">{formatUgx(stats.settledGmv)}</span>
            </div>
          </Link>

          <div className="col-span-7 grid grid-cols-3 gap-4">
            <Link
              href="/orders"
              className="home-card flex flex-col justify-between gap-4 transition hover:border-gold/45"
            >
              <span className="pb-icon-chip h-11 w-11">
                <Package className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <div>
                <p className="text-xs font-semibold text-ink-500">Active orders</p>
                <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-ink">
                  {activeOrders}
                </p>
                <p className="mt-1 text-[11px] font-bold text-gold">
                  {stats.paymentsByStatus.successful ?? 0} paid ·{" "}
                  {stats.paymentsByStatus.pending ?? 0} pending
                </p>
              </div>
            </Link>

            <Link
              href="/people"
              className="home-card flex flex-col justify-between gap-4 transition hover:border-gold/45"
            >
              <span className="pb-icon-chip h-11 w-11">
                <Bike className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <div>
                <p className="text-xs font-semibold text-ink-500">Riders online</p>
                <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-ink">
                  {stats.onlineRiders}
                </p>
                <p className="mt-1 text-[11px] font-bold text-gold">
                  {stats.verifiedRiders} verified of {stats.totalRiders}
                </p>
              </div>
            </Link>

            <Link
              href="/people/types"
              className="home-card flex flex-col justify-between gap-4 transition hover:border-gold/45"
            >
              <span className="pb-icon-chip h-11 w-11">
                <UsersRound className="h-5 w-5" strokeWidth={2} aria-hidden />
              </span>
              <div>
                <p className="text-xs font-semibold text-ink-500">Customers</p>
                <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-ink">
                  {stats.totalCustomers}
                </p>
                <p className="mt-1 text-[11px] font-bold text-gold">
                  {stats.totalRestaurants} restaurants live
                </p>
              </div>
            </Link>
          </div>
        </div>

        {/* 2-Column Desktop Split: Modules + Orders on Left (8 cols), System Health on Right (4 cols) */}
        <div className="grid grid-cols-12 items-start gap-6">
          <div className="col-span-8 space-y-6">
            {/* Customer-Style Product Modules Grid with Lucide Icon Chips */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-extrabold tracking-tight text-ink">Product Modules</h2>
                <Link
                  href="/settings/services"
                  className="text-xs font-bold text-gold hover:underline"
                >
                  Manage switches →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-3.5">
                {moduleGroups.map((mod) => {
                  const Icon = mod.icon;
                  const firstHref = mod.items[0]?.href ?? "/settings";
                  return (
                    <Link
                      key={mod.id}
                      href={firstHref}
                      className="home-card flex items-center gap-3.5 !p-4 transition hover:border-gold/45"
                    >
                      <span className="pb-icon-chip h-11 w-11 shrink-0">
                        <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate text-sm font-bold text-ink">{mod.label}</span>
                          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                        </div>
                        <p className="mt-0.5 truncate text-xs text-ink-500">
                          {mod.description ?? `${mod.items.length} views`}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </section>

            {/* Live Orders Breakdown */}
            <OrdersByModule />
          </div>

          {/* Right Column: System Health, Payment Status & Failed Payments */}
          <div className="col-span-4 space-y-5">
            <section className="home-card space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-ink">System &amp; Connections</h2>
                <Link href="/settings/payments" className="text-xs font-bold text-gold hover:underline">
                  Configure
                </Link>
              </div>

              <div className="space-y-2.5 text-xs">
                {integrations.mobileMoney.providers.map((provider) => (
                  <div
                    key={provider.key}
                    className="flex items-center gap-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 px-3 py-2.5"
                  >
                    {provider.configured ? (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-green" strokeWidth={2.2} aria-hidden />
                    ) : (
                      <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-gold/80" aria-hidden />
                    )}
                    <span className="min-w-0 flex-1 truncate font-semibold text-ink">
                      {provider.displayName}
                    </span>
                    <span className="shrink-0 text-[11px] font-medium text-ink-500">
                      {provider.configured ? "Connected" : "Demo"}
                      {provider.active
                        ? provider.priority === 0
                          ? " · Primary"
                          : " · Fallback"
                        : " · Off"}
                    </span>
                  </div>
                ))}

                <div className="flex items-center gap-2.5 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-muted))]/55 px-3 py-2.5">
                  {integrations.storage.configured ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-green" strokeWidth={2.2} aria-hidden />
                  ) : (
                    <XCircle className="h-4 w-4 shrink-0 text-red-600" strokeWidth={2.2} aria-hidden />
                  )}
                  <span className="min-w-0 flex-1 truncate font-semibold text-ink">
                    Document storage
                  </span>
                  <span className="shrink-0 text-[11px] font-medium text-ink-500">
                    {integrations.storage.configured ? "Connected" : "Off"}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 border-t border-[var(--border-faint)] pt-3 text-center">
                <div className="rounded-xl bg-[rgb(var(--surface-muted))]/60 p-2">
                  <p className="text-[11px] font-semibold text-ink-500">Paid</p>
                  <p className="text-base font-extrabold text-ink">
                    {stats.paymentsByStatus.successful ?? 0}
                  </p>
                </div>
                <div className="rounded-xl bg-[rgb(var(--surface-muted))]/60 p-2">
                  <p className="text-[11px] font-semibold text-ink-500">Pending</p>
                  <p className="text-base font-extrabold text-ink">
                    {stats.paymentsByStatus.pending ?? 0}
                  </p>
                </div>
                <div className="rounded-xl bg-[rgb(var(--surface-muted))]/60 p-2">
                  <p className="text-[11px] font-semibold text-ink-500">Failed</p>
                  <p className="text-base font-extrabold text-ink">
                    {stats.paymentsByStatus.failed ?? 0}
                  </p>
                </div>
              </div>

              {failedPayments.length > 0 && (
                <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                  <p className="flex items-center gap-1.5 text-xs font-extrabold text-red-600 dark:text-red-400">
                    <AlertTriangle className="h-4 w-4" strokeWidth={2.2} aria-hidden />
                    Recent failed payments ({failedPayments.length})
                  </p>
                  <ul className="space-y-2">
                    {failedPayments.slice(0, 5).map((p) => (
                      <li
                        key={p.id}
                        className="flex items-center justify-between gap-2 text-xs text-ink-500"
                      >
                        <span className="min-w-0 truncate">
                          {p.type} · {formatDate(p.created_at)}
                        </span>
                        <span className="shrink-0 font-bold text-ink">{formatUgx(p.amount)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
