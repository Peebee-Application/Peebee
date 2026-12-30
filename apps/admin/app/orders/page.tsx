"use client";

import {
  ORDER_STAGES,
  observeNotificationSnapshot,
  type AdminOrderRow,
  type OrderDetail,
  type OrderModuleKey,
  type OrderOverview,
  type OrderType,
} from "@peebee/shared";
import {
  ArrowUpRight,
  ChevronDown,
  Download,
  MessageSquare,
  Package,
  ShoppingBag,
  Truck,
  UtensilsCrossed,
  X,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/SettingsPageShell";
import {
  AvatarBadge,
  KpiCard,
  SlideOverDrawer,
  StatusPill,
  ToolbarSearch,
  type PillTone,
} from "../../components/ui/AdminKit";
import { api, errorMessage } from "../../lib/api";
import { formatDate, formatUgx, orderTitle, stageLabel } from "../../lib/order-display";

type TypeFilter = "all" | OrderType;
type StageFilter = "all" | (typeof ORDER_STAGES)[number];

const MODULE_META: { key: OrderModuleKey; label: string; icon: typeof Package }[] = [
  { key: "parcel", label: "Parcels", icon: Package },
  { key: "shopping", label: "Shopping", icon: ShoppingBag },
  { key: "ride", label: "Rides", icon: Truck },
  { key: "food", label: "Food", icon: UtensilsCrossed },
];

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

function FilterMenu<T extends string>({
  label,
  value,
  options,
  labels,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  labels: Record<T, string>;
  onChange: (v: T) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="admin-btn-secondary h-10 px-3.5 text-xs"
      >
        <span className="text-ink-500">{label}</span>
        <span className="font-bold text-ink">{labels[value]}</span>
        <ChevronDown className="h-3.5 w-3.5 text-ink-500" aria-hidden />
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute left-0 z-20 mt-2 max-h-72 w-48 overflow-y-auto rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-1.5 shadow-xl">
            {options.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onChange(opt);
                  setOpen(false);
                }}
                className={`block w-full rounded-xl px-3 py-2 text-left text-xs ${
                  opt === value
                    ? "bg-[#f5f0df] font-bold text-ink dark:bg-gold/15"
                    : "font-medium text-ink hover:bg-black/[0.03]"
                }`}
              >
                {labels[opt]}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default function OrdersPage() {
  const [overview, setOverview] = useState<OrderOverview | null>(null);
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [stage, setStage] = useState<StageFilter>("all");
  const [type, setType] = useState<TypeFilter>("all");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.adminOrderOverview("all").then(setOverview).catch(() => {});
  }, []);

  const load = useCallback(() => {
    api
      .adminListOrders({
        stage: stage === "all" ? undefined : stage,
        type: type === "all" ? undefined : type,
        limit: 50,
      })
      .then((res) => {
        observeNotificationSnapshot(
          "admin-orders:" + stage + ":" + type,
          res.orders.map((order) => order.id)
        );
        setOrders(res.orders);
      })
      .catch((err) => setError(errorMessage(err)));
  }, [stage, type]);

  useEffect(() => {
    load();
    const interval = setInterval(load, 10000);
    return () => clearInterval(interval);
  }, [load]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    api
      .getOrder(selectedId)
      .then(setDetail)
      .catch(() => setDetail(null));
  }, [selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter((o) =>
      `${o.id} ${o.customer_name ?? ""} ${o.rider_name ?? ""} ${o.destination_area ?? ""} ${o.pickup_area ?? ""} ${o.type}`
        .toLowerCase()
        .includes(q)
    );
  }, [orders, search]);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === selectedId) ?? null,
    [orders, selectedId]
  );

  const typeLabels: Record<TypeFilter, string> = { all: "All", shopping: "Shopping", parcel: "Parcel" };
  const stageLabels: Record<StageFilter, string> = {
    all: "All",
    ...(Object.fromEntries(ORDER_STAGES.map((s) => [s, stageLabel(s)])) as Record<
      (typeof ORDER_STAGES)[number],
      string
    >),
  };

  function exportCsv() {
    const rows = [
      ["Order", "Type", "Customer", "Stage", "Rider", "Amount"],
      ...filtered.map((o) => [
        o.id,
        o.type,
        o.customer_name ?? "",
        stageLabel(o.stage, o.type),
        o.rider_name ?? "Unassigned",
        String(o.final_total ?? o.estimated_total ?? 0),
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "peebee-orders.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="px-4 pb-8 pt-4 lg:px-8 lg:pt-6">
      <div className={`grid items-start gap-5 ${selectedOrder ? "xl:grid-cols-[1fr_340px]" : ""}`}>
        {/* Main Column */}
        <div className="min-w-0 space-y-5">
          <PageHeader
            eyebrow="Operations & Support"
            title="Orders"
            actions={
              <button
                type="button"
                onClick={exportCsv}
                disabled={filtered.length === 0}
                className="admin-btn-secondary h-10 px-4 text-xs font-bold disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" aria-hidden />
                Export
              </button>
            }
          />

          {/* 4 Compact Module KPI Cards */}
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            {MODULE_META.map((m) => (
              <KpiCard
                key={m.key}
                compact
                icon={m.icon}
                label={m.label}
                value={overview ? overview.modules[m.key].orderCount : "—"}
              />
            ))}
          </div>

          {/* Search & Filter Toolbar */}
          <div className="admin-toolbar">
            <ToolbarSearch
              value={search}
              onChange={setSearch}
              placeholder="Search order, customer or rider"
            />
            <FilterMenu
              label="Type"
              value={type}
              options={["all", "shopping", "parcel"] as const}
              labels={typeLabels}
              onChange={setType}
            />
            <FilterMenu
              label="Stage"
              value={stage}
              options={["all", ...ORDER_STAGES] as const}
              labels={stageLabels}
              onChange={setStage}
            />
            <span className="ml-auto text-xs font-medium text-ink-500 tabular-nums">
              {filtered.length} order{filtered.length === 1 ? "" : "s"}
            </span>
          </div>

          {error && (
            <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </p>
          )}

          {/* Mobile Stacked Order Cards (< md) */}
          <div className="space-y-2.5 md:hidden">
            {filtered.length === 0 ? (
              <div className="admin-card py-12 text-center text-sm text-ink-500">
                No orders match.
              </div>
            ) : (
              filtered.map((order) => {
                const isSelected = order.id === selectedId;
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => setSelectedId(isSelected ? null : order.id)}
                    className={`admin-card block w-full p-4 text-left transition active:scale-[0.99] ${
                      isSelected ? "ring-2 ring-gold" : ""
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <AvatarBadge name={order.customer_name ?? orderTitle(order)} />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">
                            {order.customer_name ?? orderTitle(order)}
                          </p>
                          <p className="truncate text-xs text-ink-500">
                            {order.destination_area ?? order.pickup_area ?? "—"}
                          </p>
                        </div>
                      </div>
                      <p className="shrink-0 text-sm font-extrabold text-ink tabular-nums">
                        {formatUgx(order.final_total ?? order.estimated_total)}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-faint)] pt-2.5">
                      <span className="font-mono text-[11px] font-semibold uppercase text-ink-500">
                        {order.id.slice(0, 8).toUpperCase()} · {order.type}
                      </span>
                      <StatusPill tone={stageTone(order.stage)}>
                        {stageLabel(order.stage, order.type)}
                      </StatusPill>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Tablet & Desktop Orders Table Card (>= md) */}
          <div className="admin-table-card hidden overflow-x-auto md:block">
            {filtered.length === 0 ? (
              <p className="py-12 text-center text-sm text-ink-500">No orders match.</p>
            ) : (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Customer</th>
                    <th>Stage</th>
                    <th>Rider</th>
                    <th className="text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((order) => {
                    const isSelected = order.id === selectedId;
                    return (
                      <tr
                        key={order.id}
                        onClick={() => setSelectedId(isSelected ? null : order.id)}
                        className={`cursor-pointer ${isSelected ? "is-selected" : ""}`}
                      >
                        <td>
                          <p className="font-mono text-xs font-bold text-ink">
                            {order.id.slice(0, 8).toUpperCase()}
                          </p>
                          <p className="text-[11px] capitalize text-ink-500">
                            {order.type} · {formatDate(order.created_at)}
                          </p>
                        </td>
                        <td>
                          <div className="flex items-center gap-2.5">
                            <AvatarBadge name={order.customer_name ?? orderTitle(order)} />
                            <div className="min-w-0">
                              <p className="truncate font-bold text-ink">
                                {order.customer_name ?? orderTitle(order)}
                              </p>
                              <p className="truncate text-xs text-ink-500">
                                {order.destination_area ?? order.pickup_area ?? "—"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td>
                          <StatusPill tone={stageTone(order.stage)}>
                            {stageLabel(order.stage, order.type)}
                          </StatusPill>
                        </td>
                        <td className="text-ink-500">
                          {order.rider_name ? (
                            <span className="font-medium text-ink">{order.rider_name}</span>
                          ) : (
                            <span>Unassigned</span>
                          )}
                        </td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {formatUgx(order.final_total ?? order.estimated_total)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Desktop Inline Right Split Preview Drawer (>= xl) */}
        {selectedOrder && (
          <aside className="admin-card sticky top-6 hidden flex-col overflow-hidden p-5 xl:flex">
            <div className="flex items-start justify-between gap-2 border-b border-[var(--border-faint)] pb-4">
              <div className="min-w-0">
                <p className="admin-eyebrow">
                  {selectedOrder.id.slice(0, 8).toUpperCase()} · {selectedOrder.type}
                </p>
                <h2 className="truncate text-lg font-extrabold text-ink">
                  {selectedOrder.customer_name ?? orderTitle(selectedOrder)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="Close preview"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[var(--border-faint)] text-ink-500 hover:text-ink"
              >
                <X className="h-4 w-4" aria-hidden />
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-1.5">
              <StatusPill tone={stageTone(selectedOrder.stage)}>
                {stageLabel(selectedOrder.stage, selectedOrder.type)}
              </StatusPill>
              <StatusPill tone="muted">Escrow</StatusPill>
            </div>

            {/* Route */}
            <div className="mt-5 space-y-2.5">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">Route</p>
              <div className="space-y-3 pl-1">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink">Pickup</p>
                    <p className="truncate text-xs text-ink-500">
                      {selectedOrder.pickup_area ?? "Pickup location"}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-gold bg-[rgb(var(--surface-card))]"
                    aria-hidden
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink">Drop-off</p>
                    <p className="truncate text-xs text-ink-500">
                      {selectedOrder.destination_area ?? "Destination"}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* People */}
            <div className="mt-5 space-y-2 border-t border-[var(--border-faint)] pt-4">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                People
              </p>
              <div className="flex items-center justify-between py-1 text-xs">
                <span className="text-ink-500">Customer</span>
                <span className="font-bold text-ink">
                  {selectedOrder.customer_name ?? "—"}
                </span>
              </div>
              <div className="flex items-center justify-between py-1 text-xs">
                <span className="text-ink-500">Rider</span>
                <span className="font-bold text-ink">
                  {selectedOrder.rider_name ?? "Unassigned"}
                </span>
              </div>
            </div>

            {/* Items */}
            {detail && detail.items.length > 0 && (
              <div className="mt-4 space-y-2 border-t border-[var(--border-faint)] pt-4">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                  Items
                </p>
                <ul className="space-y-1.5 text-xs">
                  {detail.items.map((it) => (
                    <li key={it.id} className="flex items-center justify-between gap-2">
                      <span className="truncate text-ink-500">
                        {it.quantity} × {it.name}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between border-t border-[var(--border-faint)] pt-3 text-sm font-extrabold text-ink">
              <span>Total</span>
              <span className="tabular-nums">
                {formatUgx(selectedOrder.final_total ?? selectedOrder.estimated_total)}
              </span>
            </div>

            {/* Footer Buttons */}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <Link
                href="/support-chat"
                className="admin-btn-secondary h-10 text-xs font-bold"
              >
                <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                Message
              </Link>
              <Link
                href={`/orders/${selectedOrder.id}`}
                className="admin-btn-gold h-10 text-xs font-extrabold"
              >
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                Open order
              </Link>
            </div>
          </aside>
        )}
      </div>

      {/* Mobile bottom-sheet / Tablet slide-over preview drawer (< xl) */}
      <div className="xl:hidden">
        <SlideOverDrawer
          open={Boolean(selectedOrder)}
          onClose={() => setSelectedId(null)}
          eyebrow={
            selectedOrder
              ? `${selectedOrder.id.slice(0, 8).toUpperCase()} · ${selectedOrder.type}`
              : undefined
          }
          title={selectedOrder ? (selectedOrder.customer_name ?? orderTitle(selectedOrder)) : ""}
          footer={
            selectedOrder ? (
              <>
                <Link
                  href="/support-chat"
                  className="admin-btn-secondary h-11 flex-1 text-xs font-bold"
                >
                  <MessageSquare className="h-3.5 w-3.5" aria-hidden />
                  Message
                </Link>
                <Link
                  href={`/orders/${selectedOrder.id}`}
                  className="admin-btn-gold h-11 flex-1 text-xs font-extrabold"
                >
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden />
                  Open order
                </Link>
              </>
            ) : undefined
          }
        >
          {selectedOrder && (
            <div className="space-y-5">
              <div className="flex flex-wrap gap-1.5">
                <StatusPill tone={stageTone(selectedOrder.stage)}>
                  {stageLabel(selectedOrder.stage, selectedOrder.type)}
                </StatusPill>
                <StatusPill tone="muted">Escrow</StatusPill>
              </div>

              <div className="space-y-2.5">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                  Route
                </p>
                <div className="space-y-3 pl-1">
                  <div className="flex items-start gap-2.5">
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-gold" aria-hidden />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink">Pickup</p>
                      <p className="truncate text-xs text-ink-500">
                        {selectedOrder.pickup_area ?? "Pickup location"}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <span
                      className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-gold bg-[rgb(var(--surface-card))]"
                      aria-hidden
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink">Drop-off</p>
                      <p className="truncate text-xs text-ink-500">
                        {selectedOrder.destination_area ?? "Destination"}
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 border-t border-[var(--border-faint)] pt-4">
                <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                  People
                </p>
                <div className="flex items-center justify-between py-1 text-xs">
                  <span className="text-ink-500">Customer</span>
                  <span className="font-bold text-ink">
                    {selectedOrder.customer_name ?? "—"}
                  </span>
                </div>
                <div className="flex items-center justify-between py-1 text-xs">
                  <span className="text-ink-500">Rider</span>
                  <span className="font-bold text-ink">
                    {selectedOrder.rider_name ?? "Unassigned"}
                  </span>
                </div>
              </div>

              {detail && detail.items.length > 0 && (
                <div className="space-y-2 border-t border-[var(--border-faint)] pt-4">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-500">
                    Items
                  </p>
                  <ul className="space-y-1.5 text-xs">
                    {detail.items.map((it) => (
                      <li key={it.id} className="flex items-center justify-between gap-2">
                        <span className="truncate text-ink-500">
                          {it.quantity} × {it.name}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[var(--border-faint)] pt-3 text-sm font-extrabold text-ink">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatUgx(selectedOrder.final_total ?? selectedOrder.estimated_total)}
                </span>
              </div>
            </div>
          )}
        </SlideOverDrawer>
      </div>
    </div>
  );
}
