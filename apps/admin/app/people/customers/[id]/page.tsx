"use client";

import { hasPermission, type AdminCustomer, type AdminOrderRow } from "@peebee/shared";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  MessageSquare,
  Package,
  Shield,
  Star,
  UserRound,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  AvatarBadge,
  KpiCard,
  SectionCard,
  StatusPill,
} from "../../../../components/ui/AdminKit";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";
import { formatDate, formatUgx, stageLabel } from "../../../../lib/order-display";

export default function CustomerDetailPage() {
  const params = useParams<{ id: string }>();
  const customerId = params.id;
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "customers.manage");
  const canManagePayments = hasPermission(user?.adminRole ?? null, "payments.manage");
  const [customer, setCustomer] = useState<AdminCustomer | null>(null);
  const [orders, setOrders] = useState<AdminOrderRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refundedOrderId, setRefundedOrderId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await api.adminGetCustomer(customerId);
    setCustomer(res.customer);
    setOrders(res.orders);
  }, [customerId]);

  useEffect(() => {
    load().catch((err) => setError(errorMessage(err)));
  }, [load]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function refundToWallet(orderId: string) {
    setBusy(true);
    setError(null);
    setRefundedOrderId(null);
    try {
      await api.adminRefundToWallet(orderId);
      setRefundedOrderId(orderId);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!customer) {
    return (
      <div className="px-4 py-6 lg:px-8">
        {error ? (
          <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
        ) : (
          <div className="admin-skeleton h-40 rounded-[20px]" />
        )}
      </div>
    );
  }

  const suspended = customer.status === "suspended";
  const totalSpent = orders.reduce(
    (sum, o) => sum + (o.final_total ?? o.estimated_total ?? 0),
    0
  );

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <Link
        href="/people?tab=customers"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        Users
      </Link>

      {/* Profile Header Card */}
      <header className="admin-card flex flex-wrap items-center justify-between gap-4 px-6 py-5">
        <div className="flex min-w-0 items-center gap-4">
          <AvatarBadge name={customer.name} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-extrabold text-ink">{customer.name}</h1>
              <StatusPill tone={suspended ? "red" : "green"}>
                {suspended ? "Suspended" : "Active"}
              </StatusPill>
              {customer.phone_verified_at && <StatusPill tone="gold">Verified</StatusPill>}
            </div>
            <p className="mt-1 truncate text-xs text-ink-500">
              {customer.id.slice(0, 10).toUpperCase()} · {customer.phone}
              {customer.email ? ` · ${customer.email}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <Link href="/support-chat" className="admin-btn-secondary h-10 px-4 text-xs font-bold">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden />
            Message
          </Link>
          {canManage && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(() =>
                  api.adminSetUserStatus(customerId, suspended ? "active" : "suspended")
                )
              }
              className={`h-10 px-4 text-xs font-bold disabled:opacity-50 ${
                suspended ? "admin-btn-gold" : "admin-btn-dark"
              }`}
            >
              {suspended ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                  Reactivate
                </>
              ) : (
                <>
                  <Ban className="h-3.5 w-3.5" aria-hidden />
                  Suspend
                </>
              )}
            </button>
          )}
        </div>
      </header>

      {/* 4 Compact KPI Cards */}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <KpiCard compact icon={Package} label="Orders" value={orders.length} />
        <KpiCard compact icon={Wallet} label="Spent" value={formatUgx(totalSpent)} />
        <KpiCard
          compact
          icon={Shield}
          label="Matching"
          value={customer.default_matching_mode ?? "Default"}
        />
        <KpiCard
          compact
          icon={Star}
          label="Status"
          value={suspended ? "Suspended" : "Active"}
        />
      </div>

      {error && (
        <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">
          {error}
        </p>
      )}

      {/* 2-Column Split */}
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <SectionCard
            icon={Package}
            title="Recent orders"
            noPadding
            right={
              <Link
                href="/orders"
                className="text-xs font-bold text-[#9a7a16] hover:underline"
              >
                View all
              </Link>
            }
          >
            {orders.length === 0 ? (
              <p className="py-10 text-center text-sm text-ink-500">No orders yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Date</th>
                      <th>Stage</th>
                      <th className="text-right">Amount</th>
                      {canManagePayments && <th className="text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {orders.map((order) => (
                      <tr key={order.id}>
                        <td className="font-mono text-xs font-bold text-ink">
                          <Link href={`/orders/${order.id}`} className="hover:text-[#9a7a16]">
                            {order.id.slice(0, 8).toUpperCase()}
                          </Link>
                        </td>
                        <td className="text-xs text-ink-500">{formatDate(order.created_at)}</td>
                        <td>
                          <StatusPill
                            tone={
                              order.stage === "Settle"
                                ? "green"
                                : order.stage === "Deliver"
                                  ? "blue"
                                  : "amber"
                            }
                          >
                            {stageLabel(order.stage, order.type)}
                          </StatusPill>
                        </td>
                        <td className="text-right font-bold text-ink tabular-nums">
                          {formatUgx(order.final_total ?? order.estimated_total)}
                        </td>
                        {canManagePayments && (
                          <td className="text-right">
                            {refundedOrderId === order.id ? (
                              <StatusPill tone="green">Refunded</StatusPill>
                            ) : order.stage !== "Create" ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => refundToWallet(order.id)}
                                className="text-xs font-bold text-[#9a7a16] hover:underline disabled:opacity-50"
                              >
                                Refund to wallet
                              </button>
                            ) : (
                              <span className="text-xs text-ink-500">—</span>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </SectionCard>
        </div>

        <div className="space-y-5 lg:col-span-4">
          <SectionCard icon={UserRound} title="Account">
            <dl className="divide-y divide-[var(--border-faint)] text-xs">
              <div className="flex items-center justify-between py-2.5 first:pt-0">
                <dt className="text-ink-500">Phone</dt>
                <dd className="font-bold text-ink">{customer.phone}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Email</dt>
                <dd className="font-bold text-ink">{customer.email ?? "—"}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-500">Joined</dt>
                <dd className="font-bold text-ink">{formatDate(customer.created_at)}</dd>
              </div>
              <div className="flex items-center justify-between py-2.5 last:pb-0">
                <dt className="text-ink-500">Phone verified</dt>
                <dd className="font-bold text-ink">
                  {customer.phone_verified_at ? formatDate(customer.phone_verified_at) : "No"}
                </dd>
              </div>
            </dl>
          </SectionCard>
        </div>
      </div>
    </div>
  );
}
