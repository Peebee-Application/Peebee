"use client";

import { ORDER_STAGES, type OrderDetail } from "@peebee/shared";
import {
  ArrowLeft,
  Check,
  History,
  MapPin,
  MessageSquare,
  ShoppingBasket,
  UsersRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { OrderPhotos } from "../../../components/OrderPhotos";
import {
  AvatarBadge,
  SectionCard,
  StatusPill,
  type PillTone,
} from "../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../lib/api";
import { formatDate, formatUgx, orderTitle, stageLabel } from "../../../lib/order-display";

function stageTone(stage: string): PillTone {
  switch (stage) {
    case "Settle":
      return "green";
    case "Deliver":
    case "Shop":
    case "Arrive":
      return "blue";
    default:
      return "amber";
  }
}

export default function AdminOrderDetailPage() {
  const params = useParams<{ id: string }>();
  const orderId = params.id;
  const [detail, setDetail] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.getOrder(orderId);
    setDetail(res);
  }, [orderId]);

  useEffect(() => {
    load().catch((err) => setError(errorMessage(err)));
    const interval = setInterval(() => load().catch(() => {}), 8000);
    return () => clearInterval(interval);
  }, [load]);

  if (!detail) {
    return (
      <div className="space-y-4 px-4 py-6 lg:px-8">
        {error ? (
          <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
        ) : (
          <div className="admin-skeleton h-40 rounded-[20px]" />
        )}
      </div>
    );
  }

  const { order, items, events, substitutions, payments } = detail;
  const currentStepIdx = Math.max(
    0,
    ORDER_STAGES.findIndex((s) => s === order.stage)
  );

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      {/* Back link + Title + Actions */}
      <div className="space-y-2">
        <Link
          href="/orders"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 transition hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
          Orders
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="admin-title">{orderTitle(order)}</h1>
            <StatusPill tone={stageTone(order.stage)}>
              {stageLabel(order.stage, order.type)}
            </StatusPill>
          </div>

          <div className="flex items-center gap-2">
            <Link href="/support-chat" className="admin-btn-secondary h-10 px-4 text-xs font-bold">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden />
              Message
            </Link>
            <Link
              href="/refund-reconciliation"
              className="admin-btn-dark h-10 px-4 text-xs font-bold"
            >
              Refunds
            </Link>
          </div>
        </div>
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* 8-Step Horizontal Progress Stepper */}
      <section className="admin-card overflow-x-auto px-5 py-4">
        <ol className="flex min-w-[640px] items-center justify-between gap-2">
          {ORDER_STAGES.map((s, idx) => {
            const completed = idx < currentStepIdx;
            const active = idx === currentStepIdx;
            return (
              <li key={s} className="flex flex-1 items-center gap-2 last:flex-none">
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold ${
                      completed
                        ? "bg-gold text-ink-gold"
                        : active
                          ? "border-2 border-gold bg-[#fbf6e6] text-[#9a7a16]"
                          : "border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] text-ink-500"
                    }`}
                  >
                    {completed ? <Check className="h-3.5 w-3.5" strokeWidth={2.5} /> : idx + 1}
                  </span>
                  <span
                    className={`text-xs whitespace-nowrap ${
                      completed || active ? "font-bold text-ink" : "font-medium text-ink-500"
                    }`}
                  >
                    {s}
                  </span>
                </div>
                {idx < ORDER_STAGES.length - 1 && (
                  <span
                    className={`h-px flex-1 ${
                      completed ? "bg-gold/60" : "bg-[var(--border-faint)]"
                    }`}
                    aria-hidden
                  />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {/* Main 2-Column Split */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        {/* Left: Items + Photos + Substitutions + Route */}
        <div className="space-y-5 lg:col-span-8">
          <SectionCard icon={ShoppingBasket} title="Items" count={items.length} noPadding>
            {items.length > 0 ? (
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th>Qty</th>
                    <th>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item) => (
                    <tr key={item.id}>
                      <td className="font-semibold text-ink">{item.name}</td>
                      <td className="font-bold text-ink tabular-nums">{item.quantity}</td>
                      <td className="text-ink-500">{item.note ?? "—"}</td>
                    </tr>
                  ))}
                  <tr className="bg-[#faf9f5]/70 dark:bg-white/[0.02]">
                    <td colSpan={2} className="font-extrabold text-ink">
                      Total
                    </td>
                    <td className="text-right font-extrabold text-ink tabular-nums">
                      {formatUgx(order.final_total ?? order.estimated_total)}
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <div className="flex items-center justify-between px-5 py-4 text-sm">
                <span className="text-ink-500">Order total</span>
                <span className="font-extrabold text-ink tabular-nums">
                  {formatUgx(order.final_total ?? order.estimated_total)}
                </span>
              </div>
            )}
          </SectionCard>

          <OrderPhotos
            orderId={orderId}
            itemName={(id) => items.find((it) => it.id === id)?.name}
          />

          {substitutions.length > 0 && (
            <SectionCard title="Substitutions" count={substitutions.length}>
              <ul className="divide-y divide-[var(--border-faint)]">
                {substitutions.map((sub) => (
                  <li key={sub.id} className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-ink">
                      {sub.original_name} → <b>{sub.substitute_name}</b>
                    </span>
                    <StatusPill
                      tone={
                        sub.status === "approved"
                          ? "green"
                          : sub.status === "rejected"
                            ? "red"
                            : "amber"
                      }
                    >
                      {sub.status}
                    </StatusPill>
                  </li>
                ))}
              </ul>
            </SectionCard>
          )}

          <SectionCard icon={MapPin} title="Route">
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
              <div className="space-y-4">
                <div className="flex items-start gap-2.5">
                  <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-gold" aria-hidden />
                  <div>
                    <p className="text-xs font-bold text-ink">Pickup</p>
                    <p className="text-xs text-ink-500">
                      {order.pickup_area ?? "—"}
                      {order.pickup_address ? ` · ${order.pickup_address}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-start gap-2.5">
                  <span
                    className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-gold bg-[rgb(var(--surface-card))]"
                    aria-hidden
                  />
                  <div>
                    <p className="text-xs font-bold text-ink">Drop-off</p>
                    <p className="text-xs text-ink-500">
                      {order.destination_area ?? "—"}
                      {order.destination_address ? ` · ${order.destination_address}` : ""}
                    </p>
                  </div>
                </div>
              </div>

              <div className="divide-y divide-[var(--border-faint)] text-xs">
                <div className="flex items-center justify-between py-2 first:pt-0">
                  <span className="text-ink-500">Order type</span>
                  <span className="font-bold capitalize text-ink">{order.type}</span>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span className="text-ink-500">Stage</span>
                  <span className="font-bold text-ink">{stageLabel(order.stage, order.type)}</span>
                </div>
                <div className="flex items-center justify-between py-2 last:pb-0">
                  <span className="text-ink-500">Created</span>
                  <span className="font-bold text-ink">{formatDate(order.created_at)}</span>
                </div>
              </div>
            </div>
          </SectionCard>
        </div>

        {/* Right: People + Payment + History */}
        <div className="space-y-5 lg:col-span-4">
          <SectionCard icon={UsersRound} title="People">
            <div className="space-y-3.5">
              <div className="flex items-center gap-3">
                <AvatarBadge name={order.customer_id.slice(0, 2).toUpperCase()} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-ink">Customer</p>
                  <p className="truncate font-mono text-xs text-ink-500">{order.customer_id}</p>
                </div>
              </div>
              {order.rider_id && (
                <div className="flex items-center gap-3 border-t border-[var(--border-faint)] pt-3">
                  <AvatarBadge name="RI" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-ink">Assigned Rider</p>
                    <p className="truncate font-mono text-xs text-ink-500">{order.rider_id}</p>
                  </div>
                </div>
              )}
            </div>
          </SectionCard>

          <SectionCard icon={Wallet} title="Payment">
            {payments.length === 0 ? (
              <p className="text-xs text-ink-500">No payment records yet.</p>
            ) : (
              <ul className="divide-y divide-[var(--border-faint)] text-xs">
                {payments.map((p) => (
                  <li key={p.id} className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0">
                    <div>
                      <p className="font-bold capitalize text-ink">{p.type}</p>
                      <p className="text-ink-500">{formatDate(p.created_at)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-bold text-ink tabular-nums">{formatUgx(p.amount)}</p>
                      <StatusPill
                        tone={
                          p.status === "successful"
                            ? "green"
                            : p.status === "failed"
                              ? "red"
                              : "amber"
                        }
                      >
                        {p.status}
                      </StatusPill>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </SectionCard>

          <SectionCard icon={History} title="History">
            <ul className="space-y-3">
              {events.map((event) => (
                <li key={event.id} className="flex items-start gap-2.5 text-xs">
                  <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-gold" aria-hidden />
                  <div className="min-w-0">
                    <p className="font-bold text-ink">{event.stage}</p>
                    {event.note && <p className="text-ink-500">{event.note}</p>}
                    <p className="mt-0.5 text-[11px] text-ink-500">{formatDate(event.created_at)}</p>
                  </div>
                </li>
              ))}
            </ul>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
