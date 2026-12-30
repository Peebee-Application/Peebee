"use client";

import { Select } from "@peebee/shared/select";
import {
  detectMobileMoneyNetwork,
  mobileMoneyNetworkLabel,
  type LearnStudioEarnings,
} from "@peebee/shared";
import { LearningEarnings } from "@peebee/shared/learning-earnings";
import { providerHosted } from "@peebee/shared/provider-path";
import { ButtonLink, PageHeader, Tabs } from "@peebee/shared/provider-ui";
import { ArrowUpRight, Banknote, BookOpen, Pencil, Settings, TrendingUp, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Chip, Notice, Skeleton, cardCls } from "../../components/ui";
import { api, errorMessage } from "../../lib/api";

export default function EarningsPage() {
  const [tab, setTab] = useState<"studio" | "lms">("studio");
  const [earnings, setEarnings] = useState<LearnStudioEarnings | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState("");
  const [destType, setDestType] = useState<"mobile_money" | "bank">("mobile_money");
  const [destAccount, setDestAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.learnStudioCreatorEarnings();
      setEarnings(data);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const data = await api.learnStudioCreatorEarnings();
        if (active) {
          setEarnings(data);
          setError(null);
        }
      } catch (err) {
        if (active) setError(errorMessage(err));
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Math.round(Number(amount));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setError("Enter a valid payout amount.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.learnStudioRequestPayout({
        amount: numeric,
        destinationType: destType,
        destinationAccount: destAccount,
      });
      setAmount("");
      setNotice("Payout request submitted! Funds moved to pending settlement.");
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const detectedNet = destType === "mobile_money" && destAccount ? detectMobileMoneyNetwork(destAccount) : null;

  return (
    <div className={providerHosted ? "pz-page" : "space-y-5 pb-8"}>
      {providerHosted ? (
        <PageHeader
          kicker="Learn"
          title="Creator Earnings"
          actions={
            <ButtonLink href="/account" variant="outline" size="sm">
              <Settings className="h-4 w-4" aria-hidden /> Account &amp; Sandbox
            </ButtonLink>
          }
        />
      ) : (
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-ink sm:text-3xl">Creator Earnings</h1>
            <p className="text-sm text-ink-500">Track enrollments, course sales, net payouts, and withdrawals.</p>
          </div>
          <Link
            href="/account"
            className="inline-flex min-h-11 items-center gap-2 rounded-2xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-4 text-sm font-bold text-ink"
          >
            <Settings className="h-4 w-4 text-gold" aria-hidden />
            <span>Account &amp; Sandbox</span>
          </Link>
        </header>
      )}

      {providerHosted ? (
        <Tabs
          ariaLabel="Earnings view"
          activeId={tab}
          onSelect={(id) => setTab(id as "studio" | "lms")}
          className="pv-tabs--grid"
          tabs={[
            { id: "studio", label: "AI Course Studio" },
            { id: "lms", label: "School & LMS Sales" },
          ]}
        />
      ) : (
        <div role="tablist" aria-label="Earnings view" className="filter-bar flex gap-2 rounded-2xl bg-[rgb(var(--surface-muted))] p-1">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "studio"}
            onClick={() => setTab("studio")}
            className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-extrabold ${
              tab === "studio" ? "bg-gold text-ink-gold shadow-sm" : "text-ink-500"
            }`}
          >
            AI Course Studio
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "lms"}
            onClick={() => setTab("lms")}
            className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-extrabold ${
              tab === "lms" ? "bg-gold text-ink-gold shadow-sm" : "text-ink-500"
            }`}
          >
            School &amp; LMS Sales
          </button>
        </div>
      )}

      {error && (
        <Notice tone="error" onClose={() => setError(null)}>
          <p className="text-sm">{error}</p>
        </Notice>
      )}
      {notice && (
        <Notice tone="success" onClose={() => setNotice(null)}>
          <p className="text-sm">{notice}</p>
        </Notice>
      )}

      {tab === "lms" ? (
        <LearningEarnings api={api} studioSummary={earnings?.wallet} />
      ) : loading ? (
        <div className="space-y-4">
          <Skeleton className="h-32" />
          <Skeleton className="h-64" />
        </div>
      ) : earnings ? (
        <div className="space-y-5">
          {/* 4 KPI cards */}
          <div className="pv-kpis pv-kpis--4">
            <div className="pv-kpi pv-kpi--hero">
              <span className="pv-well"><Banknote size={20} aria-hidden /></span>
              <span className="pv-kpi-label">Available balance</span>
              <strong className="pv-kpi-value">{earnings.wallet.currency} {earnings.wallet.availableBalance.toLocaleString("en-UG")}</strong>
              <span className="pv-kpi-sub">Pending: {earnings.wallet.currency} {earnings.wallet.pendingBalance.toLocaleString("en-UG")}</span>
            </div>
            <div className="pv-kpi">
              <span className="pv-well pv-well--gold"><TrendingUp size={20} aria-hidden /></span>
              <span className="pv-kpi-label">Total earned</span>
              <strong className="pv-kpi-value">{earnings.wallet.currency} {earnings.wallet.totalEarned.toLocaleString("en-UG")}</strong>
              <span className="pv-kpi-sub pv-kpi-sub--gold">Lifetime creator earnings</span>
            </div>
            <div className="pv-kpi">
              <span className="pv-well pv-well--green"><Users size={20} aria-hidden /></span>
              <span className="pv-kpi-label">Enrollments</span>
              <strong className="pv-kpi-value">{earnings.stats.totalEnrollments}</strong>
              <span className="pv-kpi-sub pv-kpi-sub--up">Across your courses</span>
            </div>
            <div className="pv-kpi">
              <span className="pv-well pv-well--blue"><BookOpen size={20} aria-hidden /></span>
              <span className="pv-kpi-label">Completion rate</span>
              <strong className="pv-kpi-value">{earnings.stats.completionRatePct}%</strong>
              <span className="pv-kpi-sub">Average learner progress</span>
            </div>
          </div>

          {/* Payout Request */}
          <section className={`${cardCls} space-y-4 p-5`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-ink">Request Payout</h2>
                <p className="text-xs text-ink-500">
                  Pending payouts: {earnings.wallet.currency} {earnings.wallet.pendingBalance.toLocaleString("en-UG")}
                </p>
              </div>
              <Chip tone="gold">MTN MoMo · Airtel Money · Bank</Chip>
            </div>

            <form onSubmit={(e) => void handleRequestPayout(e)} className="grid gap-3 sm:grid-cols-3">
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Amount ({earnings.wallet.currency})</span>
                <input
                  type="number"
                  min={1000}
                  step={500}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="e.g. 25000"
                  className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                />
              </label>
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>Destination</span>
                <Select sizing="stretch" value={destType} onValueChange={(__val) => setDestType(__val as "mobile_money" | "bank")} className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink">
                  <option value="mobile_money">Mobile Money</option>
                  <option value="bank">Bank Account</option>
                </Select>
              </label>
              <label className="block space-y-1 text-xs font-bold text-ink-500">
                <span>
                  {destType === "mobile_money"
                    ? `Phone ${detectedNet ? `(${mobileMoneyNetworkLabel(detectedNet)})` : ""}`
                    : "Bank account"}
                </span>
                <input
                  type="text"
                  value={destAccount}
                  onChange={(e) => setDestAccount(e.target.value)}
                  placeholder={destType === "mobile_money" ? "0772123456" : "Account number"}
                  className="min-h-12 w-full rounded-xl border border-[var(--border-faint)] text-sm text-ink"
                />
              </label>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={busy || earnings.wallet.availableBalance <= 0}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-gold px-6 text-sm font-extrabold text-ink-gold disabled:opacity-50"
                >
                  <ArrowUpRight className="h-4 w-4" aria-hidden />
                  <span>{busy ? "Submitting…" : "Withdraw Earnings"}</span>
                </button>
              </div>
            </form>
          </section>

          {/* Per-course breakdown */}
          <section className={`${cardCls} space-y-3 p-5`}>
            <h2 className="text-lg font-extrabold text-ink">Per-Course Breakdown</h2>
            {earnings.perCourse.length === 0 ? (
              <p className="text-sm text-ink-500">Create and publish a course to start tracking enrollments and revenue.</p>
            ) : (
              <div className="space-y-2.5">
                {earnings.perCourse.map((row) => (
                  <div
                    key={row.courseId}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[rgb(var(--surface-muted))] p-3.5 text-sm"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="truncate font-extrabold text-ink">{row.title}</p>
                      <p className="text-xs text-ink-500">
                        {row.enrollments} enrolled · {row.completionRatePct}% completed · Gross UGX{" "}
                        {row.grossRevenue.toLocaleString("en-UG")} ·{" "}
                        <span className="font-bold text-green">
                          Net UGX {row.creatorNetRevenue.toLocaleString("en-UG")}
                        </span>
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Link
                        href={`/create?edit=${encodeURIComponent(row.courseId)}`}
                        className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-3 text-xs font-bold text-ink"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden /> Edit
                      </Link>
                      {row.visibility !== "private" && (
                        <Link
                          href={`/c/${encodeURIComponent(row.slug)}`}
                          className="inline-flex min-h-9 items-center rounded-xl bg-gold px-3 text-xs font-bold text-ink-gold"
                        >
                          Public link
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Recent Transactions */}
          <section className={`${cardCls} space-y-3 p-5`}>
            <h2 className="text-lg font-extrabold text-ink">Sales Ledger</h2>
            {earnings.transactions.length === 0 ? (
              <p className="text-sm text-ink-500">No course or certificate transactions yet.</p>
            ) : (
              <div className="space-y-2">
                {earnings.transactions.map((tx) => (
                  <div key={tx.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-faint)] pt-2.5 text-xs">
                    <div>
                      <p className="font-bold text-ink">
                        {tx.courseTitle} ({tx.purchaseKind})
                      </p>
                      <p className="text-ink-500">
                        {tx.paymentMethod} {tx.mobileNetwork ? `· ${tx.mobileNetwork}` : ""} · Ref {tx.paymentRef}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-green">
                        + {tx.currency} {tx.creatorNet.toLocaleString("en-UG")} net
                      </p>
                      <p className="text-ink-500">
                        Gross {tx.grossAmount.toLocaleString("en-UG")} · Fee {tx.platformFee.toLocaleString("en-UG")}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Payout History */}
          {earnings.payouts.length > 0 && (
            <section className={`${cardCls} space-y-3 p-5`}>
              <h2 className="text-lg font-extrabold text-ink">Payout Requests</h2>
              <div className="space-y-2">
                {earnings.payouts.map((p) => (
                  <div key={p.id} className="flex items-center justify-between border-t border-[var(--border-faint)] pt-2 text-xs">
                    <div>
                      <p className="font-bold text-ink">{p.destinationAccount}</p>
                      <p className="text-ink-500">{p.createdAt.slice(0, 16)}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-extrabold text-ink">
                        {p.currency} {p.amount.toLocaleString("en-UG")}
                      </p>
                      <Chip tone={p.status === "paid" ? "green" : "gold"}>{p.status}</Chip>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : null}
    </div>
  );
}
