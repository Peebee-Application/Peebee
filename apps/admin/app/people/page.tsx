"use client";
import { foodBusinessLabel } from "@peebee/shared";

import {
  hasPermission,
  type AdminCustomer,
  type AdminMerchant,
  type AdminRestaurant,
  type AdminRider,
  type Merchant,
  type RestaurantStatus,
} from "@peebee/shared";
import { ChevronRight, Clock, Filter, Search, Store, Users as UsersIcon } from "lucide-react";
import Link from "next/link";
import { adminRequest } from "../../lib/admin-request";
import { Segments } from "../../components/people/Segments";
import { TabBar } from "../../components/TabBar";
import { PersonCard } from "../../components/PersonPreview";
import { useCallback, useEffect, useMemo, useState } from "react";
import { PharmacyReviews } from "./PharmacyReviews";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";

type Tab = "riders" | "customers" | "restaurants" | "merchants";
type RiderFilter = "all" | "pending" | "verified";
type RestaurantFilter = "all" | RestaurantStatus;
type MerchantFilter = "all" | Merchant["status"];
type DateRange = "all" | "today" | "week" | "month";

const RESTAURANT_STATUS_LABEL: Record<RestaurantStatus, string> = {
  pending_approval: "Pending",
  active: "Active",
  suspended: "Suspended",
};

const MERCHANT_STATUS_LABEL: Record<Merchant["status"], string> = {
  pending_approval: "Pending",
  provisional: "Provisional",
  active: "Active",
  suspended: "Suspended",
  rejected: "Rejected",
};

const DATE_RANGE_LABEL: Record<DateRange, string> = {
  all: "All time",
  today: "Today",
  week: "This week",
  month: "This month",
};

function rangeStart(range: DateRange): Date | null {
  const now = new Date();
  if (range === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (range === "week") return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  if (range === "month") return new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return null;
}

function withinRange(createdAt: string, range: DateRange): boolean {
  const start = rangeStart(range);
  if (!start) return true;
  const created = new Date(createdAt.replace(" ", "T") + (createdAt.includes("Z") ? "" : "Z"));
  return created.getTime() >= start.getTime();
}

function cityOf(value: string | null | undefined): string {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : "Unspecified";
}

function groupByCity<T>(rows: T[], cityOf_: (row: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const city = cityOf_(row);
    const list = groups.get(city);
    if (list) list.push(row);
    else groups.set(city, [row]);
  }
  return new Map([...groups.entries()].sort((a, b) => b[1].length - a[1].length));
}

/** A single consolidated "Filters" dropdown, replacing a row of segmented
 * pill buttons — keeps the page to one filter control regardless of how
 * many secondary filters a tab has. */
function FilterDropdown<T extends string>({
  value,
  options,
  labels,
  onChange,
}: {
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
        className="flex items-center gap-1.5 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-1.5 text-xs font-semibold text-ink"
      >
        <Filter className="h-3.5 w-3.5" strokeWidth={2} aria-hidden />
        {labels[value]}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} aria-hidden />
          <div className="absolute right-0 z-20 mt-1.5 w-44 overflow-hidden rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] shadow-lg">
            {options.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => {
                  onChange(opt);
                  setOpen(false);
                }}
                className={`block w-full px-3 py-2.5 text-left text-sm font-medium ${
                  opt === value ? "bg-gold/10 text-gold" : "text-ink"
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

function DateRangeTabs({ value, onChange }: { value: DateRange; onChange: (v: DateRange) => void }) {
  return (
    <div className="filter-bar flex gap-1.5 overflow-x-auto">
      {(Object.keys(DATE_RANGE_LABEL) as DateRange[]).map((r) => (
        <button
          key={r}
          type="button"
          onClick={() => onChange(r)}
          aria-pressed={value === r}
          className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold ${
            value === r
              ? "bg-gold text-ink-gold shadow-sm"
              : "bg-[rgb(var(--surface-muted))] text-ink-500"
          }`}
        >
          {DATE_RANGE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}

function RidersTab({ dateRange }: { dateRange: DateRange }) {
  const {user}=useAuth(); const [busyId,setBusyId]=useState<string|null>(null);
  async function approve(id:string){setBusyId(id);setError(null);try{await api.adminVerifyRider(id,true);const res=await api.adminListRiders();setRiders(res.riders);}catch(err){setError(errorMessage(err));}finally{setBusyId(null);}}
  const [riders, setRiders] = useState<AdminRider[]>([]);
  const [filter, setFilter] = useState<RiderFilter>("all");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .adminListRiders()
      .then((res) => setRiders(res.riders))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(
    () =>
      riders.filter((r) => {
        if (filter === "pending" && r.verified) return false;
        if (filter === "verified" && !r.verified) return false;
        return withinRange(r.created_at, dateRange);
      }),
    [riders, filter, dateRange],
  );

  const grouped = useMemo(() => groupByCity(filtered, (r) => cityOf(r.area)), [filtered]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink-500">{filtered.length} rider{filtered.length === 1 ? "" : "s"}</p>
        <FilterDropdown
          value={filter}
          options={["all", "pending", "verified"] as const}
          labels={{ all: "All", pending: "Pending", verified: "Verified" }}
          onChange={setFilter}
        />
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {filtered.length === 0 && <p className="py-6 text-center text-sm text-ink-500">No riders here.</p>}

      <div className="space-y-5">
        {[...grouped.entries()].map(([city, cityRiders]) => (
          <div key={city} className="space-y-2.5">
            <p className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-500">
              {city} · {cityRiders.length}
            </p>
            <ul className="space-y-2.5">
              {cityRiders.map((r) => (
                <li key={r.user_id}><PersonCard kind="riders" id={r.user_id} name={r.name} description={[r.phone,r.area,r.vehicle_info].filter(Boolean).join(" · ")} status={r.status === "suspended" ? "Suspended" : "Pending"} approved={!!r.verified && r.status === "active"} canApprove={hasPermission(user?.adminRole ?? null,"riders.verify") && r.status === "active"} busy={busyId===r.user_id} onApprove={()=>void approve(r.user_id)} /></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function CustomersTab({ dateRange }: { dateRange: DateRange }) {
  const {user}=useAuth(); const [busyId,setBusyId]=useState<string|null>(null);
  async function approve(id:string){setBusyId(id);setError(null);try{await api.adminSetUserStatus(id,"active");const res=await api.adminListCustomers(q||undefined);setCustomers(res.customers);}catch(err){setError(errorMessage(err));}finally{setBusyId(null);}}
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback((query: string) => {
    api
      .adminListCustomers(query || undefined)
      .then((res) => setCustomers(res.customers))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => load(q), 250);
    return () => clearTimeout(t);
  }, [q, load]);

  const filtered = useMemo(() => customers.filter((c) => withinRange(c.created_at, dateRange)), [customers, dateRange]);
  const grouped = useMemo(() => groupByCity(filtered, (c) => cityOf(c.city)), [filtered]);

  return (
    <div className="space-y-3">
      <div className="field-box flex items-center gap-2 rounded-full border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 py-2">
        <Search className="h-4 w-4 shrink-0 text-ink-500" strokeWidth={2} aria-hidden />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name or phone"
          className="w-full text-sm outline-none"
        />
      </div>
      <p className="text-xs font-semibold text-ink-500">{filtered.length} customer{filtered.length === 1 ? "" : "s"}</p>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {filtered.length === 0 && <p className="py-6 text-center text-sm text-ink-500">No customers found.</p>}

      <div className="space-y-5">
        {[...grouped.entries()].map(([city, cityCustomers]) => (
          <div key={city} className="space-y-2.5">
            <p className="px-1 text-xs font-semibold uppercase tracking-wide text-ink-500">
              {city} · {cityCustomers.length}
            </p>
            <ul className="space-y-2.5">
              {cityCustomers.map((c) => (
                <li key={c.id}><PersonCard kind="customers" id={c.id} name={c.name} description={[c.phone,c.email].filter(Boolean).join(" · ")} status="Suspended" approved={c.status === "active"} canApprove={hasPermission(user?.adminRole ?? null,"customers.manage")} busy={busyId===c.id} onApprove={()=>void approve(c.id)} /></li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

function RestaurantsTab() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "restaurants.manage");
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [filter, setFilter] = useState<RestaurantFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .adminListRestaurants()
      .then((res) => setRestaurants(res.restaurants))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function setStatus(id: string, status: RestaurantStatus) {
    setBusyId(id);
    setError(null);
    try {
      await api.adminSetRestaurantStatus(id, status);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const filtered = restaurants.filter((r) => filter === "all" || r.status === filter);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink-500">{filtered.length} food business{filtered.length === 1 ? "" : "es"}</p>
        <FilterDropdown
          value={filter}
          options={["all", "pending_approval", "active", "suspended"] as const}
          labels={{ all: "All", ...RESTAURANT_STATUS_LABEL }}
          onChange={setFilter}
        />
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {filtered.length === 0 && <p className="py-6 text-center text-sm text-ink-500">No food businesses here.</p>}

      <ul className="space-y-2.5">
        {filtered.map((r) => (
          <li key={r.id}><PersonCard kind="restaurants" id={r.id} name={r.name} description={[r.owner_name,foodBusinessLabel(r.business_type),r.cuisine].filter(Boolean).join(" · ")} status={RESTAURANT_STATUS_LABEL[r.status]} approved={r.status === "active"} canApprove={canManage} busy={busyId===r.id} onApprove={()=>void setStatus(r.id,"active")} /></li>
        ))}
      </ul>
    </div>
  );
}

function MerchantsTab() {
  const { user } = useAuth();
  const canManage = hasPermission(user?.adminRole ?? null, "merchants.manage");
  const [merchants, setMerchants] = useState<AdminMerchant[]>([]);
  const [filter, setFilter] = useState<MerchantFilter>("all");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .adminMerchants()
      .then((res) => setMerchants(res.merchants))
      .catch((err) => setError(errorMessage(err)));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function setStatus(id: string, status: Merchant["status"]) {
    setBusyId(id);
    setError(null);
    try {
      await api.adminSetMerchantStatus(id, status);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const filtered = merchants.filter((merchant) => filter === "all" || merchant.status === filter);

  return (
    <div className="space-y-3">
      {canManage && <PharmacyReviews />}
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-ink-500">
          {filtered.length} merchant{filtered.length === 1 ? "" : "s"}
        </p>
        <FilterDropdown
          value={filter}
          options={["all", "pending_approval", "provisional", "active", "suspended", "rejected"] as const}
          labels={{ all: "All", ...MERCHANT_STATUS_LABEL }}
          onChange={setFilter}
        />
      </div>

      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
      {filtered.length === 0 && <p className="py-6 text-center text-sm text-ink-500">No merchants here.</p>}

      <ul className="space-y-2.5">
        {filtered.map((merchant) => (
          <li key={merchant.id}><PersonCard kind="merchants" id={merchant.id} name={merchant.display_name} description={`${merchant.legal_name} · ${merchant.outlet_count} outlets`} status={MERCHANT_STATUS_LABEL[merchant.status]} approved={merchant.status === "active"} canApprove={canManage} busy={busyId===merchant.id} onApprove={()=>void setStatus(merchant.id,"active")} /></li>
        ))}
      </ul>
    </div>
  );
}

function SummaryStrip() {
  const [riders, setRiders] = useState<AdminRider[]>([]);
  const [customers, setCustomers] = useState<AdminCustomer[]>([]);
  const [restaurants, setRestaurants] = useState<AdminRestaurant[]>([]);
  const [merchants, setMerchants] = useState<AdminMerchant[]>([]);

  useEffect(() => {
    api.adminListRiders().then((res) => setRiders(res.riders)).catch(() => {});
    api.adminListCustomers().then((res) => setCustomers(res.customers)).catch(() => {});
    api.adminListRestaurants().then((res) => setRestaurants(res.restaurants)).catch(() => {});
    api.adminMerchants().then((res) => setMerchants(res.merchants)).catch(() => {});
  }, []);

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <div className="home-card !py-3 text-center">
        <UsersIcon className="mx-auto h-4 w-4 text-gold" strokeWidth={1.75} aria-hidden />
        <p className="mt-1 text-lg font-bold text-ink">{riders.length}</p>
        <p className="text-[11px] text-ink-500">Riders</p>
      </div>
      <div className="home-card !py-3 text-center">
        <UsersIcon className="mx-auto h-4 w-4 text-gold" strokeWidth={1.75} aria-hidden />
        <p className="mt-1 text-lg font-bold text-ink">{customers.length}</p>
        <p className="text-[11px] text-ink-500">Customers</p>
      </div>
      <div className="home-card !py-3 text-center">
        <Store className="mx-auto h-4 w-4 text-gold" strokeWidth={1.75} aria-hidden />
        <p className="mt-1 text-lg font-bold text-ink">{restaurants.length}</p>
        <p className="text-[11px] text-ink-500">Food</p>
      </div>
      <div className="home-card !py-3 text-center">
        <Store className="mx-auto h-4 w-4 text-gold" strokeWidth={1.75} aria-hidden />
        <p className="mt-1 text-lg font-bold text-ink">{merchants.length}</p>
        <p className="text-[11px] text-ink-500">Merchants</p>
      </div>
    </div>
  );
}

/** The way into approving and suspending every kind of person, with how many are waiting. */
function ReviewEntry() {
  const [waiting, setWaiting] = useState<number | null>(null);
  useEffect(() => {
    adminRequest<{ people: { pending: number | null }[] }>("/admin/platform/people")
      .then((d) => setWaiting(d.people.reduce((n, p) => n + (p.pending ?? 0), 0)))
      .catch(() => setWaiting(null));
  }, []);
  return (
    <Link href="/people/types" className="home-card !bg-black-700 flex min-h-20 items-center gap-3 text-white dark:!bg-black">
      <UsersIcon className="h-7 w-7 shrink-0 text-gold" aria-hidden />
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-extrabold">Approve & suspend</span>
        <span className="block text-sm text-white/70">All 30 kinds of user</span>
      </span>
      {waiting != null && waiting > 0 && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-gold px-3 py-1 text-base font-extrabold text-ink-gold"><Clock className="h-4 w-4" aria-hidden />{waiting}</span>
      )}
      <ChevronRight className="h-5 w-5 shrink-0 text-white/60" aria-hidden />
    </Link>
  );
}

export default function UsersPage() {
  const [tab, setTab] = useState<Tab>("riders");
  const [dateRange, setDateRange] = useState<DateRange>("all");
  const [view, setView] = useState<"segments" | "directory">("segments");
  useEffect(() => {
    const saved = new URLSearchParams(window.location.search).get("tab");
    if (saved === "riders" || saved === "customers" || saved === "restaurants" || saved === "merchants") {
      setTab(saved);
      setView("directory");
    }
  }, []);

  return (
    <div className="space-y-5 px-4 pb-10 pt-4 lg:px-8 lg:pt-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="admin-eyebrow hidden lg:block">People &amp; Access</p>
          <h1 className="admin-title">Users</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="tablist"
            aria-label="View"
            className="filter-bar inline-flex items-center gap-0.5 rounded-xl bg-[rgb(var(--surface-muted))] p-1"
          >
            {(["segments", "directory"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={view === v}
                data-active={view === v || undefined}
                onClick={() => setView(v)}
                className={`rounded-lg px-3.5 py-1.5 text-xs capitalize transition ${
                  view === v
                    ? "bg-[rgb(var(--surface-card))] font-bold text-ink shadow-sm"
                    : "font-semibold text-ink-500 hover:text-ink"
                }`}
              >
                {v}
              </button>
            ))}
          </div>
          <Link href="/people/types" className="admin-btn-gold h-9 px-4 text-xs font-extrabold">
            <UsersIcon className="h-3.5 w-3.5" aria-hidden />
            Approvals
          </Link>
        </div>
      </div>

      {view === "segments" ? (
        <Segments />
      ) : (
        <>
          <SummaryStrip />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="filter-bar inline-flex rounded-xl bg-[rgb(var(--surface-muted))] p-1">
              {(["riders", "customers", "restaurants", "merchants"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold capitalize transition ${
                    tab === t
                      ? "bg-[rgb(var(--surface-card))] font-bold text-ink shadow-sm"
                      : "text-ink-500 hover:text-ink"
                  }`}
                  data-active={tab === t}
                >
                  {t === "restaurants" ? "Food" : t}
                </button>
              ))}
            </div>
            {(tab === "riders" || tab === "customers") && (
              <DateRangeTabs value={dateRange} onChange={setDateRange} />
            )}
          </div>

          <div className="[&_ul]:lg:grid [&_ul]:lg:grid-cols-2 [&_ul]:lg:gap-4 [&_ul]:lg:space-y-0 [&_ul]:2xl:grid-cols-3">
            {tab === "riders" ? (
              <RidersTab dateRange={dateRange} />
            ) : tab === "customers" ? (
              <CustomersTab dateRange={dateRange} />
            ) : tab === "restaurants" ? (
              <RestaurantsTab />
            ) : (
              <MerchantsTab />
            )}
          </div>
        </>
      )}
    </div>
  );
}
