"use client";

import {StorageNodes} from "../components/StorageNodes";
import { providerHosted } from "@peebee/shared/provider-path";
import type { MerchantBalance, MerchantPaymentSummary } from "@peebee/shared";
import { AlertCircle, ArrowDownToLine, Briefcase, Building2, ChevronRight, CreditCard, History, ShieldCheck, Store, Truck } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { api, errorMessage } from "../lib/api";
import { useAuth } from "../lib/auth-context";
import { filterByModule, useModules } from "../lib/modules";
import { useMerchantPlan } from "../lib/merchant-plan-context";

const ugx = (amount: number) => `UGX ${Number(amount).toLocaleString()}`;

export default function DashboardPage() {
  const { merchant } = useAuth();
  const moduleOn = useModules();
  const { plan } = useMerchantPlan();
  const [spaces,setSpaces]=useState(false);
  const [balance, setBalance] = useState<MerchantBalance | null>(null);
  const [payments, setPayments] = useState<MerchantPaymentSummary[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!merchant) return;
    api.getSettings().then(({settings})=>setSpaces(!!settings.spaces?.enabled)).catch(()=>{});
    if (merchant.member_role === "cashier") {
      api.merchantPayments(merchant.id).then((result) => setPayments(result.payments)).catch((cause) => setError(errorMessage(cause)));
    } else {
      Promise.all([api.merchantBalance(merchant.id), api.merchantPayments(merchant.id)])
        .then(([balanceResult, paymentResult]) => { setBalance(balanceResult.balance); setPayments(paymentResult.payments); })
        .catch((cause) => setError(errorMessage(cause)));
    }
  }, [merchant]);

  if (!merchant) return null;
  const pending = payments.filter((payment) => payment.status === "awaiting_confirmation");
  const cashier = merchant.member_role === "cashier";
  const tiles = filterByModule(
    [
      { href: "/payments", label: "Payments", icon: CreditCard },
      { href: "/orders", label: "Orders", icon: Store, module: "buy.marketplace" },
      { href: "/store", label: "Store", icon: Store, module: "buy.marketplace" },
      ...(plan?.pages?.services ? [{ href: "/services", label: "Services", icon: Briefcase }] : []),
      ...(plan?.pages?.outlets ? [{ href: "/outlets", label: "Outlets", icon: Building2 }] : []),
      { href: "/deliveries", label: "Deliveries", icon: Truck },
      ...(cashier ? [] : [{ href: "/activity", label: "Ledger", icon: History }]),
    ],
    moduleOn,
  );
  const statusTone = merchant.status === "active" ? "approved" : merchant.status === "suspended" || merchant.status === "rejected" ? "muted" : "pending";
  const tileSub: Record<string, string> = { "/payments": "Confirm & track", "/orders": "Accept & handoff", "/store": "Products & catalog", "/services": "Bookings", "/outlets": "Pay codes", "/deliveries": "Send & track", "/activity": "Money in & out" };
  return <div className="pv-main pv-stack mx-home" data-testid="merchant-home">
    <header className="pv-greeting">
      <h1 className="pv-title">{merchant.display_name}</h1>
      <p className="pv-summary">
        <span className={`pv-chip pv-chip--${statusTone}`}><span className="pv-dot" aria-hidden />{merchant.status === "active" ? "Active" : merchant.status.replaceAll("_", " ")}</span>
        {merchant.merchant_code && <span>Code {merchant.merchant_code}</span>}
      </p>
    </header>
    {error && <p role="alert" className="pv-alert">{error}</p>}
    {merchant.environment === "sandbox" && <p className="pv-note">Test mode · no real money moves</p>}
    {merchant.status !== "active" && <Link href={providerHosted ? "/business" : "/account"} className="pv-card pv-row"><span className="pv-well"><AlertCircle size={22} aria-hidden /></span><span className="pv-row-text"><strong>Application {merchant.status.replaceAll("_", " ")}</strong><small>Complete verification</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>}

    {!cashier ? <section className="pv-balance mx-left" aria-label="Balance">
      <p className="pv-balance-label">Available to settle</p>
      <p className="pv-balance-amount">{ugx(balance?.available ?? 0)}</p>
      <p className="pv-balance-meta">Held {ugx(balance?.held ?? 0)} · Settling {ugx(balance?.settling ?? 0)}</p>
      <Link href="/wallet" className="pv-button pv-button--primary pv-button--block"><ArrowDownToLine size={18} aria-hidden />Withdraw</Link>
    </section> : <section className="pv-balance mx-left"><p className="pv-balance-label">Cashier</p><p className="pv-balance-title">Confirm payments for your outlet</p></section>}

    {spaces && !cashier && moduleOn("buy.marketplace") && <StorageNodes/>}
    {pending.length > 0 && <Link href="/payments" className="pv-card pv-row mx-left"><span className="pv-well"><ShieldCheck size={22} aria-hidden /></span><span className="pv-row-text"><strong>{pending.length} payment{pending.length === 1 ? "" : "s"} to confirm</strong><small>Tap to review</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></Link>}

    <section aria-labelledby="mx-business" className="mx-right">
      <h2 id="mx-business" className="pv-label">Your business</h2>
      <nav aria-label="Business" className="pv-tiles">
        {tiles.map(({ href, label, icon: Icon }) => (
          <Link key={href} href={href} className="pv-tile">
            <span className="pv-well"><Icon size={20} aria-hidden /></span>
            <span className="pv-tile-text"><strong>{label}</strong><small>{tileSub[href] ?? ""}</small></span>
          </Link>
        ))}
      </nav>
    </section>

    <section aria-labelledby="mx-sales" className="mx-left">
      <div className="pv-section-head"><h2 id="mx-sales" className="pv-label">Recent sales</h2>{payments.length > 0 && <Link href="/payments" className="pv-link">See all</Link>}</div>
      {payments.length === 0 ? <p className="pv-card pv-empty-card">No sales yet. Payments show here as soon as customers pay.</p>
        : <div className="pv-card pv-rows">{payments.slice(0, 3).map((payment) => <div key={payment.id} className="pv-row"><span className="pv-row-text"><strong>{payment.outlet_name}</strong><small>{payment.status.replaceAll("_", " ")}</small></span><strong className="mx-amount">{ugx(payment.amount)}</strong></div>)}</div>}
    </section>
  </div>;
}
