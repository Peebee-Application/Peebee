"use client";

import type {
  ActivityLogEntry,
  AdminOrderRow,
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
  Bike,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  CreditCard,
  LayoutGrid,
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
import {
  AvatarBadge,
  HeroKpiCard,
  KpiCard,
  SectionCard,
  SegmentedControl,
  StatusPill,
  type PillTone,
} from "../components/ui/AdminKit";
import { visibleGroupsByZone } from "../lib/admin-nav";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { loadIncome } from "../lib/income";
import { formatDate, formatUgx, orderTitle, stageLabel } from "../lib/order-display";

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

function stageTone(stage: string): PillTone {
  switch (stage) {
    case "Settle":
      return "green";
    case "Deliver":
    case "Shop":
    case "Arrive":
      return "blue";
    case "Match":
    case "Fund":
    case "Handover":
    case "Create":
      return "amber";
    default:
      return "muted";
  }
}

function greetingPrefix(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formattedTodayEyebrow(): string {
  return new Date()
    .toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })
    .toUpperCase();
}

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="admin-card p-4 text-center">
      <p className="text-xs font-semibold text-ink-500">{label}</p>
      <p className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{value}</p>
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
    <SectionCard
      icon={ShoppingBag}
      title="Orders by module"
      right={
        <SegmentedControl
          label="Metric"
          value={view}
          onChange={setView}
          options={[
            { id: "revenue", label: "Revenue" },
            { id: "profit", label: "Income" },
          ]}
        />
      }
    >
      <div className="space-y-4">
        <SegmentedControl
          label="Time range"
          value={range}
          onChange={setRange}
          options={(Object.keys(RANGE_LABEL) as OrderOverviewRange[]).map((r) => ({
            id: r,
            label: RANGE_LABEL[r],
          }))}
        />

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
                <p className="text-2xl font-extrabold text-ink tabular-nums">
                  {overview.totals.orderCount}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold text-ink-500">
                  {view === "revenue" ? "Order value" : "Platform income"}
                </p>
                <p className="text-2xl font-extrabold text-ink tabular-nums">
                  {formatUgx(overview.totals[view])}
                </p>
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
                        <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-ink">
                        {MODULE_LABEL[m.key]}
                      </span>
                      <span className="text-xs text-ink-500 tabular-nums">
                        {m.orderCount} order{m.orderCount === 1 ? "" : "s"}
                      </span>
                      <span className="w-28 text-right text-sm font-extrabold text-ink tabular-nums">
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
          </>
        )}
      </div>
    </SectionCard>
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
  const [liveOrders, setLiveOrders] = useState<AdminOrderRow[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityLogEntry[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<OverviewTab>("today");
  const [allIncome, setAllIncome] = useState<{
    total: number;
    counted: number;
    streams: number;
  } | null>(null);

  const load = useCallback(() => {
    Promise.all([
      api.adminStats(),
      api.adminIntegrations(),
      api.adminListOrders({ limit: 5 }).catch(() => ({ orders: [] as AdminOrderRow[] })),
      api.adminActivityLog({ limit: 5 }).catch(() => ({ entries: [] as ActivityLogEntry[] })),
    ])
      .then(([s, i, o, a]) => {
        setError(null);
        setStats(s.stats);
        setIntegrations(i.integrations);
        setFailedPayments(i.recentFailedPayments);
        setLiveOrders(o.orders);
        setRecentActivity(a.entries);
      })
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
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
      <p className="m-6 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
        {error}
      </p>
    );
  }
  if (!stats || !integrations) {
    return (
      <div className="space-y-5 px-4 py-6 lg:px-8">
        <div className="admin-skeleton h-10 w-64 rounded-2xl" />
        <div className="grid gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="admin-skeleton h-36 rounded-[20px]" />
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
    <div className="space-y-5 px-4 pb-24 pt-4 md:px-6 md:pb-8 md:pt-5 lg:px-8 lg:pt-6">
      {/* ======================== MOBILE COMMAND CENTER (< 768px) ======================== */}
      <div className="space-y-5 md:hidden">
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="admin-eyebrow">{formattedTodayEyebrow()}</p>
            <h1 className="admin-title">
              {greetingPrefix()}, {firstName}
            </h1>
          </div>
          <Link
            href="/people/types"
            aria-label="All user types"
            className="admin-btn-secondary flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl p-0"
          >
            <UsersRound className="h-[18px] w-[18px]" strokeWidth={1.9} aria-hidden />
          </Link>
        </header>

        {simulated && (
          <section
            role="alert"
            className="flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-[#fdf3df] px-4 py-3 text-[#9a6b16] dark:bg-amber-500/15 dark:text-amber-300"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
            <p className="text-xs font-semibold">
              Simulated payments — no real money moves until mobile money is live.
            </p>
          </section>
        )}

        {/* Horizontal scrollable KPI row peeking the next card */}
        <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-1">
          <Link href="/income" className="w-[72%] shrink-0 snap-start">
            <HeroKpiCard
              icon={Wallet}
              label="Income · 30 days"
              value={allIncome ? formatUgx(allIncome.total) : "…"}
              sub={`GMV ${formatUgx(stats.settledGmv)}`}
              badge={allIncome ? `${allIncome.counted}/${allIncome.streams}` : undefined}
            />
          </Link>
          <Link href="/orders" className="w-[62%] shrink-0 snap-start">
            <KpiCard
              icon={Package}
              label="Active orders"
              value={activeOrders}
              sub={`${stats.paymentsByStatus.successful ?? 0} paid · ${stats.paymentsByStatus.pending ?? 0} pending`}
              subTone="gold"
            />
          </Link>
          <Link href="/people" className="w-[62%] shrink-0 snap-start">
            <KpiCard
              icon={Bike}
              iconTone="green"
              label="Riders online"
              value={stats.onlineRiders}
              sub={`of ${stats.verifiedRiders} verified`}
            />
          </Link>
          <Link href="/people/types" className="w-[62%] shrink-0 snap-start">
            <KpiCard
              icon={UsersRound}
              label="Customers"
              value={stats.totalCustomers.toLocaleString()}
              sub={`${stats.totalRestaurants} restaurants live`}
              subTone="green"
            />
          </Link>
        </div>

        {/* Live orders stacked white cards */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-2">
              <Package className="h-4 w-4 text-[#b58f1d] dark:text-gold-400" strokeWidth={2} aria-hidden />
              <h2 className="text-[15px] font-extrabold text-ink">Live orders</h2>
              <span className="rounded-full bg-[rgb(var(--surface-muted))] px-2 py-0.5 text-[11px] font-bold text-ink-500 tabular-nums">
                {activeOrders}
              </span>
            </div>
            <Link href="/orders" className="text-xs font-bold text-[#9a7a16] dark:text-gold-400">
              View all
            </Link>
          </div>
          {liveOrders.length === 0 ? (
            <div className="admin-card px-4 py-8 text-center text-sm text-ink-500">
              No orders recorded yet.
            </div>
          ) : (
            <div className="space-y-2.5">
              {liveOrders.map((order) => (
                <Link
                  key={order.id}
                  href={`/orders/${order.id}`}
                  className="admin-card block p-4 transition active:scale-[0.99]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <AvatarBadge name={order.customer_name ?? order.rider_name ?? "Order"} />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink">
                          {order.customer_name ?? orderTitle(order)}
                        </p>
                        <p className="truncate text-xs text-ink-500">
                          {order.destination_area ?? order.pickup_area ?? order.type}
                        </p>
                      </div>
                    </div>
                    <p className="shrink-0 text-sm font-extrabold text-ink tabular-nums">
                      {formatUgx(order.final_total ?? order.estimated_total)}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center gap-2.5 border-t border-[var(--border-faint)] pt-2.5">
                    <span className="font-mono text-[11px] font-semibold uppercase text-ink-500">
                      Order {order.id.slice(0, 8).toUpperCase()}
                    </span>
                    <StatusPill tone={stageTone(order.stage)}>
                      {stageLabel(order.stage, order.type)}
                    </StatusPill>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Secondary tabbed breakdown on mobile */}
        <TabBar
          label="Overview"
          active={tab}
          onChange={setTab}
          tabs={[
            { id: "today", label: "Modules", icon: Activity },
            { id: "money", label: "Payments", icon: Wallet },
            { id: "system", label: "System", icon: CheckCircle2, count: failedPayments.length },
          ]}
        />

        {tab === "today" && <OrdersByModule />}

        {tab === "money" && (
          <section className="grid grid-cols-3 gap-3">
            <StatCard label="Paid" value={stats.paymentsByStatus.successful ?? 0} />
            <StatCard label="Pending" value={stats.paymentsByStatus.pending ?? 0} />
            <StatCard label="Failed" value={stats.paymentsByStatus.failed ?? 0} />
          </section>
        )}

        {tab === "system" && (
          <SectionCard icon={CreditCard} title="Connections">
            <div className="space-y-3">
              {integrations.mobileMoney.providers.map((provider) => (
                <div key={provider.key} className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink">{provider.displayName}</span>
                  <StatusPill
                    tone={
                      provider.active
                        ? provider.priority === 0
                          ? "gold"
                          : "green"
                        : "muted"
                    }
                  >
                    {provider.active
                      ? provider.priority === 0
                        ? "Primary"
                        : "On"
                      : "Off"}
                  </StatusPill>
                </div>
              ))}
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-ink">Document storage</span>
                <StatusPill tone={integrations.storage.configured ? "green" : "muted"}>
                  {integrations.storage.configured ? "On" : "Off"}
                </StatusPill>
              </div>
            </div>
          </SectionCard>
        )}

        {/* Sticky bottom CTA bar above BottomNav */}
        <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 py-2.5 shadow-[0_-4px_16px_rgba(0,0,0,0.05)]">
          <Link href="/orders" className="admin-btn-gold h-12 w-full text-sm font-extrabold">
            <Package className="h-4 w-4" strokeWidth={2} aria-hidden />
            Live orders
          </Link>
        </div>
      </div>

      {/* ======================== TABLET & DESKTOP COMMAND CENTER (>= 768px) ======================== */}
      <div className="hidden space-y-5 md:block">
        {/* Greeting Header */}
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="admin-eyebrow">{formattedTodayEyebrow()}</p>
            <h1 className="admin-title">
              {greetingPrefix()}, {firstName}
            </h1>
          </div>
          <div className="flex items-center gap-2.5">
            <Link
              href="/people/types"
              className="admin-btn-secondary h-10 px-4 text-xs font-bold"
            >
              <UsersRound className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              All user types
            </Link>
            <Link
              href="/orders"
              className="admin-btn-gold h-10 px-4 text-xs font-extrabold"
            >
              <Package className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
              Live orders
            </Link>
          </div>
        </header>

        {/* 4 KPI Cards: 2x2 on tablet (md), 4-across on desktop (lg) */}
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link href="/income" className="block transition hover:opacity-95">
            <HeroKpiCard
              icon={Wallet}
              label="Income · 30 days"
              value={allIncome ? formatUgx(allIncome.total) : "…"}
              sub={`GMV ${formatUgx(stats.settledGmv)}`}
              badge={
                allIncome
                  ? `${allIncome.counted}/${allIncome.streams} streams`
                  : undefined
              }
            />
          </Link>

          <Link href="/orders" className="block transition hover:opacity-95">
            <KpiCard
              icon={Package}
              label="Active orders"
              value={activeOrders}
              sub={`${stats.paymentsByStatus.successful ?? 0} paid · ${stats.paymentsByStatus.pending ?? 0} pending`}
              subTone="gold"
            />
          </Link>

          <Link href="/people" className="block transition hover:opacity-95">
            <KpiCard
              icon={Bike}
              iconTone="green"
              label="Riders online"
              value={stats.onlineRiders}
              sub={`of ${stats.verifiedRiders} verified`}
            />
          </Link>

          <Link href="/people/types" className="block transition hover:opacity-95">
            <KpiCard
              icon={UsersRound}
              label="Customers"
              value={stats.totalCustomers.toLocaleString()}
              sub={`${stats.totalRestaurants} restaurants live`}
              subTone="green"
            />
          </Link>
        </div>

        {/* 2-Column Split on desktop (8/4), stacked on tablet (12/12) */}
        <div className="grid grid-cols-12 items-start gap-5">
          <div className="col-span-12 space-y-5 lg:col-span-8">
            {/* Live Orders Table */}
            <SectionCard
              icon={Package}
              title="Live orders"
              count={activeOrders}
              noPadding
              right={
                <Link
                  href="/orders"
                  className="text-xs font-bold text-[#9a7a16] hover:underline dark:text-gold-400"
                >
                  View all
                </Link>
              }
            >
              {liveOrders.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-ink-500">
                  No orders recorded yet.
                </p>
              ) : (
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>Stage</th>
                      <th className="text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {liveOrders.map((order) => (
                      <tr key={order.id} className="cursor-pointer">
                        <td className="font-mono text-xs font-semibold text-ink-500">
                          <Link href={`/orders/${order.id}`} className="hover:text-ink">
                            {order.id.slice(0, 8).toUpperCase()}
                          </Link>
                        </td>
                        <td>
                          <Link
                            href={`/orders/${order.id}`}
                            className="flex items-center gap-2.5"
                          >
                            <AvatarBadge name={order.customer_name ?? order.rider_name ?? "Order"} />
                            <div className="min-w-0">
                              <p className="truncate font-bold text-ink">
                                {order.customer_name ?? orderTitle(order)}
                              </p>
                              <p className="truncate text-xs text-ink-500">
                                {order.destination_area ?? order.pickup_area ?? order.type}
                              </p>
                            </div>
                          </Link>
                        </td>
                        <td>
                          <StatusPill tone={stageTone(order.stage)}>
                            {stageLabel(order.stage, order.type)}
                          </StatusPill>
                        </td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {formatUgx(order.final_total ?? order.estimated_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </SectionCard>

            {/* Product Modules */}
            <SectionCard
              icon={LayoutGrid}
              title="Product modules"
              right={
                <Link
                  href="/settings/services"
                  className="text-xs font-bold text-[#9a7a16] hover:underline dark:text-gold-400"
                >
                  Services switch
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-3">
                {moduleGroups.map((mod) => {
                  const Icon = mod.icon;
                  const firstHref = mod.items[0]?.href ?? "/settings";
                  return (
                    <Link
                      key={mod.id}
                      href={firstHref}
                      className="flex items-center gap-3 rounded-2xl border border-[var(--border-faint)] p-3.5 transition hover:border-gold/50 hover:bg-[#faf8ef]/60 dark:hover:bg-white/[0.02]"
                    >
                      <span className="pb-icon-chip h-9 w-9 shrink-0">
                        <Icon className="h-4 w-4" strokeWidth={1.9} aria-hidden />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-ink">{mod.label}</p>
                        <p className="truncate text-xs text-ink-500">
                          {mod.description ?? `${mod.items.length} views`}
                        </p>
                      </div>
                      <ChevronRight className="h-4 w-4 shrink-0 text-ink-500/60" aria-hidden />
                    </Link>
                  );
                })}
              </div>
            </SectionCard>

            <OrdersByModule />
          </div>

          {/* Right Column: Payments + Activity */}
          <div className="col-span-12 space-y-5 lg:col-span-4">
            <SectionCard
              icon={CreditCard}
              title="Payments"
              right={
                <Link
                  href="/settings/payments"
                  className="text-xs font-bold text-[#9a7a16] hover:underline dark:text-gold-400"
                >
                  Configure
                </Link>
              }
            >
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="rounded-xl bg-[#f5f3ec] px-2 py-3 dark:bg-white/[0.04]">
                    <p className="text-[11px] font-medium text-ink-500">Paid</p>
                    <p className="mt-0.5 text-lg font-extrabold text-ink tabular-nums">
                      {stats.paymentsByStatus.successful ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#f5f3ec] px-2 py-3 dark:bg-white/[0.04]">
                    <p className="text-[11px] font-medium text-ink-500">Pending</p>
                    <p className="mt-0.5 text-lg font-extrabold text-ink tabular-nums">
                      {stats.paymentsByStatus.pending ?? 0}
                    </p>
                  </div>
                  <div className="rounded-xl bg-[#f5f3ec] px-2 py-3 dark:bg-white/[0.04]">
                    <p className="text-[11px] font-medium text-ink-500">Failed</p>
                    <p className="mt-0.5 text-lg font-extrabold text-ink tabular-nums">
                      {stats.paymentsByStatus.failed ?? 0}
                    </p>
                  </div>
                </div>

                <ul className="divide-y divide-[var(--border-faint)]">
                  {integrations.mobileMoney.providers.map((provider) => (
                    <li
                      key={provider.key}
                      className="flex items-center justify-between gap-2 py-2.5 text-[13px]"
                    >
                      <span className="truncate font-medium text-ink-500">
                        {provider.displayName}
                      </span>
                      <StatusPill
                        tone={
                          provider.active
                            ? provider.priority === 0
                              ? "gold"
                              : "green"
                            : "muted"
                        }
                      >
                        {provider.active
                          ? provider.priority === 0
                            ? "Primary"
                            : "On"
                          : "Off"}
                      </StatusPill>
                    </li>
                  ))}
                  <li className="flex items-center justify-between gap-2 py-2.5 text-[13px]">
                    <span className="truncate font-medium text-ink-500">Document storage</span>
                    <StatusPill tone={integrations.storage.configured ? "green" : "muted"}>
                      {integrations.storage.configured ? "On" : "Off"}
                    </StatusPill>
                  </li>
                </ul>

                {failedPayments.length > 0 && (
                  <div className="space-y-2 border-t border-[var(--border-faint)] pt-3">
                    <p className="flex items-center gap-1.5 text-xs font-bold text-red-600 dark:text-red-400">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                      Recent failed ({failedPayments.length})
                    </p>
                    <ul className="space-y-1.5">
                      {failedPayments.slice(0, 3).map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center justify-between gap-2 text-xs text-ink-500"
                        >
                          <span className="truncate">
                            {p.type} · {formatDate(p.created_at)}
                          </span>
                          <span className="shrink-0 font-bold text-ink tabular-nums">
                            {formatUgx(p.amount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </SectionCard>

            {/* Activity Preview */}
            <SectionCard
              icon={ClipboardList}
              title="Activity"
              right={
                <Link
                  href="/activity"
                  className="text-xs font-bold text-[#9a7a16] hover:underline dark:text-gold-400"
                >
                  View all
                </Link>
              }
            >
              {recentActivity.length === 0 ? (
                <p className="text-xs text-ink-500">No recent activity.</p>
              ) : (
                <ul className="divide-y divide-[var(--border-faint)]">
                  {recentActivity.map((entry) => (
                    <li key={entry.id} className="py-2.5 first:pt-0 last:pb-0">
                      <p className="truncate text-[13px] font-semibold text-ink">
                        {entry.summary}
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-500">
                        {entry.actor_name} · {formatDate(entry.created_at)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      </div>
    </div>
  );
}
