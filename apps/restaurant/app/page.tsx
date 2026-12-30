"use client";

import {
  foodOrderStatus,
  foodOrderAwaitingConfirmation,
  type FoodSellerOrder,
  type FoodSellerOrders,
} from "@peebee/shared";
import {
  Bike,
  ChevronDown,
  ClipboardList,
  Clock,
  History,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { OpenStatusCard } from "../components/OpenStatusCard";
import { providerHosted } from "@peebee/shared/provider-path";
import { PageLoading } from "../components/PageLoading";
import { TabBar } from "../components/TabBar";
import { useAuth } from "../lib/auth-context";
import { api, errorMessage } from "../lib/api";

const money = (amount: number) => `UGX ${amount.toLocaleString("en-UG")}`;
function orderTime(value: string) {
  const date = new Date(
    value.includes("T") ? value : value.replace(" ", "T") + "Z",
  );
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
}

function OrderCard({
  order,
  history,
  selected = false,
  onSelect,
  onUpdated,
  detail = false,
}: {
  order: FoodSellerOrder;
  history: boolean;
  selected?: boolean;
  onSelect?: () => void;
  onUpdated?: () => void;
  /** The desktop detail panel: always expanded. */
  detail?: boolean;
}) {
  const [acting, setActing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const funded = order.funded ?? !["Create", "Match", "Fund", "Cancelled"].includes(order.stage);
  const awaiting = foodOrderAwaitingConfirmation(order.stage, funded);
  const collection = order.fulfillmentMode === "collection";
  const sellerStatus = order.sellerStatus ?? (funded ? "pending_acceptance" : null);
  const count = order.items.reduce((sum, item) => sum + item.quantity, 0);

  async function runAction(fn: () => Promise<unknown>) {
    setActing(true);
    setActionError(null);
    try {
      await fn();
      onUpdated?.();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setActing(false);
    }
  }

  return (
    <article
      className={`home-card food-order-card space-y-3 !p-4${selected ? " is-selected" : ""}`}
      data-selected={selected || undefined}
    >
      {onSelect ? (
        <button type="button" className="flex w-full items-start justify-between gap-3 text-left"
          onClick={onSelect} aria-pressed={selected}>
          <span className="min-w-0">
            <span className="block truncate text-xl font-extrabold">{order.customerName}</span>
            <span className="block text-base text-ink-500" title={order.id}>
              #{order.id.slice(-6).toUpperCase()} · {orderTime(order.createdAt)}
            </span>
          </span>
          <span className="pv-badge pv-badge--gold max-w-[45%] whitespace-normal py-1 text-right leading-tight">
            {foodOrderStatus(order.stage, { funded, sellerStatus, fulfillmentMode: order.fulfillmentMode })}
          </span>
        </button>
      ) : (
        <div
          className="flex items-start justify-between gap-3"
        >
          <div className="min-w-0">
            <h2 className="truncate text-xl font-extrabold">{order.customerName}</h2>
            <p className="text-base text-ink-500" title={order.id}>
              #{order.id.slice(-6).toUpperCase()} · {orderTime(order.createdAt)}
            </p>
          </div>
          <span className="pv-badge pv-badge--gold max-w-[45%] whitespace-normal py-1 text-right leading-tight">
            {foodOrderStatus(order.stage, { funded, sellerStatus, fulfillmentMode: order.fulfillmentMode })}
          </span>
        </div>
      )}
      {awaiting && (
        <p className="pv-info pv-info--neutral">
          <Clock className="h-5 w-5 shrink-0" aria-hidden /> Do not prepare yet: waiting for order and payment confirmation.
        </p>
      )}
      {!history && funded && ["Shop", "Approve", "Substitute"].includes(order.stage) && (
        <div className="space-y-2 rounded-xl border border-[var(--border-faint)] p-3">
          {order.pickupCode && (
            <p className="text-base font-bold">
              {collection ? "Collection code:" : "Pickup handover code:"} <span className="tracking-widest text-gold">{order.pickupCode}</span>
            </p>
          )}
          {actionError && <p role="alert" className="text-sm text-red-600">{actionError}</p>}
          <div className="flex flex-wrap gap-2">
            {sellerStatus === "pending_acceptance" && (
              <>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => void runAction(() => api.acceptFoodOrder(order.id, 20))}
                  className="pv-button pv-button--primary pv-button--sm"
                >
                  {acting ? "Working…" : "Accept order"}
                </button>
                <button
                  type="button"
                  disabled={acting}
                  onClick={() => void runAction(() => api.rejectFoodOrder(order.id, "Unable to fulfill right now"))}
                  className="pv-button pv-button--quiet pv-button--sm"
                >
                  Decline &amp; refund
                </button>
              </>
            )}
            {sellerStatus === "accepted" && (
              <button
                type="button"
                disabled={acting}
                onClick={() => void runAction(() => api.markFoodOrderPreparing(order.id))}
                className="pv-button pv-button--primary pv-button--sm"
              >
                {acting ? "Working…" : "Start preparing"}
              </button>
            )}
            {(sellerStatus === "accepted" || sellerStatus === "preparing") && (
              <button
                type="button"
                disabled={acting}
                onClick={() => void runAction(() => api.markFoodOrderReady(order.id, 1))}
                className="pv-button pv-button--primary pv-button--sm"
              >
                {acting ? "Working…" : collection ? "Mark ready for collection" : "Mark ready for pickup"}
              </button>
            )}
            {sellerStatus === "ready" && !order.sellerConfirmedAt && (
              <button
                type="button"
                disabled={acting}
                onClick={() => void runAction(() => api.confirmFoodOrderPickup(order.id, { pickupCode: order.pickupCode ?? undefined }))}
                className="pv-button pv-button--primary pv-button--sm"
              >
                {acting ? "Working…" : collection ? "Confirm customer collection" : "Confirm pickup handover"}
              </button>
            )}
            {!collection && order.sellerConfirmedAt && !order.riderConfirmedAt && (
              <p className="text-sm text-ink-500">Pickup confirmed by kitchen · waiting for rider confirmation.</p>
            )}
          </div>
        </div>
      )}
      <details open={detail || (!history && !awaiting)}>
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-lg font-bold">
          <span>{count} item{count === 1 ? "" : "s"}</span>
          <span className="flex items-center gap-2">
            {order.itemsTotal == null ? "Pending" : money(order.itemsTotal)}
            <ChevronDown className="h-5 w-5 text-ink-500" aria-hidden />
          </span>
        </summary>
        <ul className="space-y-2 border-t border-[var(--border-faint)] pt-3">
          {order.items.map((item, index) => (
            <li key={index} className="flex items-start justify-between gap-3 text-lg">
              <span className="min-w-0 break-words">
                <strong>{item.quantity} ×</strong> {item.name}
              </span>
              <span className="shrink-0 text-base text-ink-500">
                {item.unitPrice == null ? "Pending" : money(item.quantity * item.unitPrice)}
              </span>
            </li>
          ))}
        </ul>
        {!order.items.length && <p className="text-base text-ink-500">Item details are unavailable.</p>}
      </details>
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border-faint)] pt-3">
        <p className="flex min-w-0 items-center gap-2 truncate text-base text-ink-500">
          {collection ? <ClipboardList className="h-5 w-5 shrink-0" aria-hidden /> : <Bike className="h-5 w-5 shrink-0" aria-hidden />}
          {collection ? "Customer collection" : order.riderName ?? "No rider yet"}
        </p>
        <Link
          href={`/chat/${encodeURIComponent(order.customerId)}`}
          aria-label={`Chat with ${order.customerName}`}
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
        >
          <MessageCircle className="h-6 w-6" aria-hidden />
        </Link>
      </div>
    </article>
  );
}

function OrdersInbox() {
  const [view, setView] = useState<"active" | "history">("active");
  const [feed, setFeed] = useState<FoodSellerOrders | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const request = useRef(0);
  const inFlight = useRef(false);
  const latestFeed = useRef(feed);
  latestFeed.current = feed;
  const load = useCallback(
    async (cursor?: string, quiet = false) => {
      if ((cursor || quiet) && inFlight.current) return;
      const sequence = ++request.current;
      inFlight.current = true;
      if (!quiet) setBusy(true);
      try {
        const result = await api.myFoodOrders(view, cursor);
        if (sequence !== request.current) return;
        setFeed((previous) =>
          cursor && previous
            ? {
                ...result,
                orders: [
                  ...previous.orders,
                  ...result.orders.filter(
                    (order) =>
                      !previous.orders.some(
                        (existing) => existing.id === order.id,
                      ),
                  ),
                ],
              }
            : result,
        );
        setError(null);
        setUpdated(
          new Date().toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
          }),
        );
      } catch (err) {
        if (sequence === request.current) setError(errorMessage(err));
      } finally {
        if (sequence === request.current) {
          inFlight.current = false;
          setBusy(false);
        }
      }
    },
    [view],
  );
  useEffect(() => {
    setFeed(null);
    setUpdated(null);
    setError(null);
    void load();
    const refresh = () => {
      if (document.visibilityState === "visible")
        void load(undefined, true);
    };
    const interval =
      view === "active" ? setInterval(refresh, 10000) : undefined;
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      // This ref is a request generation counter, not a captured DOM node.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      request.current++;
      inFlight.current = false;
      if (interval) clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [view, load]);
  const orders = feed?.orders ?? [];
  const selected = orders.find((order) => order.id === selectedId) ?? orders[0] ?? null;
  const awaitingCount = orders.filter((order) => foodOrderAwaitingConfirmation(order.stage, order.funded)).length;
  const withRider = orders.filter((order) => order.riderName).length;
  const value = orders.reduce((sum, order) => sum + (order.itemsTotal ?? 0), 0);
  return (
    <>
    <section className="pz-col" aria-label="Food orders">
      <TabBar
        label="Orders"
        active={view}
        onChange={setView}
        tabs={[
          { id: "active", label: "Active", icon: ClipboardList, count: feed?.counts.active },
          { id: "history", label: "History", icon: History },
        ]}
      />
      <div className="flex items-center justify-between gap-3">
        <p className="text-base text-ink-500">
          {updated ? `Updated ${updated}` : "Checking orders…"}
          {feed && feed.orders.length > 50 ? " · Viewing older orders" : ""}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void load()}
          className="pv-button pv-button--quiet pv-button--sm"
        >
          <RefreshCw size={20} className={busy ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="pv-info pv-info--error"
        >
          Orders could not refresh. {error} Use Refresh to try again.
        </p>
      )}
      {!feed && busy && <PageLoading label="Loading your orders…" inline />}
      {feed && !feed.orders.length && (
        <div className="home-card flex flex-col items-center gap-2 py-10 text-center">
          <ClipboardList size={48} className="text-ink-500" aria-hidden />
          <h2 className="text-xl font-bold text-ink-500">
            {view === "active" ? "No active orders" : "No history yet"}
          </h2>
        </div>
      )}
      {feed?.orders.map((order) => (
        <OrderCard
          key={order.id}
          order={order}
          history={view === "history"}
          selected={selected?.id === order.id}
          onSelect={() => setSelectedId(order.id)}
          onUpdated={() => void load(undefined, true)}
        />
      ))}
      {feed?.nextCursor && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void load(feed.nextCursor ?? undefined)}
          className="min-h-14 w-full rounded-full border border-gold text-lg font-bold text-gold disabled:opacity-50"
        >
          {busy ? "Loading…" : "Load more orders"}
        </button>
      )}
    </section>
    {/* Desktop and wide tablets: a summary and the selected order beside the list. */}
    <aside className="pz-detail" aria-label="Selected order">
      <div className="pv-stats pv-stats--3" role="group" aria-label={view === "active" ? "Active orders" : "Order history"}>
        <div className="pv-stat"><span>{view === "active" ? "Active" : "Shown"}</span><strong>{view === "active" ? (feed?.counts.active ?? orders.length) : orders.length}</strong></div>
        <div className="pv-stat"><span>Waiting</span><strong>{awaitingCount}</strong></div>
        <div className="pv-stat"><span>With rider</span><strong>{withRider}</strong></div>
        <div className="pv-kpi pv-kpi--hero pv-stat--wide"><span className="pv-kpi-label">Item subtotal for orders shown</span><strong className="pv-kpi-value">{money(value)}</strong></div>
      </div>
      {selected ? (
        <OrderCard order={selected} history={view === "history"} detail onUpdated={() => void load(undefined, true)} />
      ) : (
        <div className="home-card p-6 text-center text-base text-ink-500">Select an order to see its items.</div>
      )}
    </aside>
    </>
  );
}

export default function HomePage() {
  const { restaurant, restaurantReady, refreshRestaurant } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (restaurantReady && !restaurant) router.replace(providerHosted ? "/business" : "/account");
  }, [restaurantReady, restaurant, router]);
  if (!restaurantReady) return <PageLoading label="Loading your food business…" />;
  if (!restaurant) return null;
  return (
    <div className="pz-page pz-master">
      <header className="pz-head">
        <div className="min-w-0 flex-1">
          <p className="pz-kicker truncate">{restaurant.name}</p>
          <h1 className="pz-title">Orders</h1>
        </div>
        <Link
          href="/payments"
          aria-label="Confirm a rider's payment"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-gold/15 text-gold"
        >
          <ShieldCheck className="h-6 w-6" aria-hidden />
        </Link>
        {/* Inside Peebee Provider the shared Online / Offline toggle in the header replaces this switch. */}
        {providerHosted ? null : restaurant.status === "active" ? (
          <OpenStatusCard
            compact
            restaurant={restaurant}
            onUpdated={refreshRestaurant}
          />
        ) : (
          <button
            type="button"
            role="switch"
            aria-checked={false}
            aria-label={`${restaurant.name} accepting new orders`}
            disabled
            className="min-h-14 shrink-0 rounded-full border border-[var(--border-faint)] px-4 text-base font-bold text-ink-500 opacity-60"
          >
            Closed
          </button>
        )}
      </header>
      {restaurant.status !== "active" ? (
        <section
          role="status"
          className="pz-full home-card p-4"
        >
          <h2 className="text-sm font-bold">
            {restaurant.status === "pending_approval"
              ? "Awaiting admin approval"
              : "Business suspended"}
          </h2>
          <p className="mt-1 text-xs text-ink-500">
            {restaurant.status === "pending_approval"
              ? "You can prepare your menu while your business is reviewed. Customers can order after approval."
              : "New ordering is unavailable. Your existing order records remain below."}
          </p>
          <Link
            href="/menu"
            className="mt-2 inline-flex min-h-11 items-center text-sm font-bold text-gold"
          >
            Manage menu →
          </Link>
        </section>
      ) : null}
      <OrdersInbox key={restaurant.id} />
    </div>
  );
}
