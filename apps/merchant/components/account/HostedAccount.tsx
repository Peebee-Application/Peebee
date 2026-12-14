"use client";

/* eslint-disable @next/next/no-html-link-for-pages -- Provider root pages are full navigations out of the zone. */
import type { MerchantMember } from "@peebee/shared";
import { ArrowLeftRight, Building2, ChevronRight, FileText, GraduationCap, LifeBuoy, Pencil, Settings, ShieldCheck, Store as StoreIcon, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { BottomSheet } from "../store/BottomSheet";
import { KYC_META, kycState, initials, useUserPhoto } from "./AccountUI";
import { api, errorMessage } from "../../lib/api";
import { useAuth } from "../../lib/auth-context";
import { useModules } from "../../lib/modules";
import { useMerchantPlan } from "../../lib/merchant-plan-context";

const roleLabel = (role?: string) => role ? role[0].toUpperCase() + role.slice(1) : "";
const KYC_TONE = { ok: "approved", wait: "pending", bad: "muted", none: "muted" } as const;

/**
 * Merchant's Account inside Peebee Provider. Name, photo and email belong to the one Provider profile, so this
 * screen reads them and links to Provider Account to change them; it never asks for them again. Business details
 * from the merchant application are edited in the Merchant section of that same Provider profile.
 */
export function HostedAccount() {
  const { user, merchant, merchants, selectMerchant } = useAuth();
  const moduleOn = useModules();
  const { plan } = useMerchantPlan();
  const photo = useUserPhoto(user);
  const [members, setMembers] = useState<MerchantMember[]>([]);
  const [switching, setSwitching] = useState(false);
  const [error, setError] = useState("");
  const cashier = merchant?.member_role === "cashier";

  useEffect(() => {
    if (!merchant || merchant.member_role === "cashier") return;
    api.merchantMembers(merchant.id).then((r) => setMembers(r.members)).catch((cause) => setError(errorMessage(cause)));
  }, [merchant]);

  if (!merchant) return null;
  const kyc = KYC_META[kycState(merchant)];
  const marketplace = moduleOn("buy.marketplace");
  const activeMembers = cashier ? 0 : members.filter((m) => m.status !== "revoked").length;
  const tiles = [
    ...(!cashier ? [{ href: "/account/verification", icon: ShieldCheck, title: "Verification", sub: kyc.label }] : []),
    ...(!cashier ? [{ href: "/account/team", icon: Users, title: "Team", sub: activeMembers ? `${activeMembers} active` : "Staff & roles" }] : []),
    ...(marketplace && plan?.pages?.outlets === true ? [{ href: "/outlets", icon: Building2, title: "Outlets", sub: "Pay codes" }] : []),
    ...(!cashier && marketplace ? [{ href: "/reports", icon: FileText, title: "Statements", sub: "Money reports" }] : []),
    { href: "/account/settings", icon: GraduationCap, title: "Practice", sub: "Learn without real money" },
    { href: "/help", icon: LifeBuoy, title: "Help & support", sub: "Chat with us" },
  ];

  return <div className="pv-main pv-stack mx-home mx-account" data-testid="account-home">
    <h1 className="pv-title">Account</h1>
    {error && <p role="alert" className="pv-alert">{error}</p>}

    <section aria-labelledby="mx-profile" className="mx-left">
      <h2 id="mx-profile" className="pv-label">Provider profile</h2>
      {/* Profiles never show phone numbers. */}
      <a href="/?tab=account" className="pv-card pv-row mx-profile-row" data-testid="provider-profile-link">
        {photo
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={photo} alt="" className="pv-avatar pv-avatar--lg mx-avatar-photo" />
          : <span className="pv-avatar pv-avatar--lg" aria-hidden>{initials(user?.name)}</span>}
        <span className="pv-row-text"><strong data-testid="account-name">{user?.name}</strong><small>{user?.email ?? "Your Peebee identity"}</small><small>Name, photo and sign-in are managed in Provider</small></span>
        <ChevronRight size={18} aria-hidden className="pv-chevron" />
      </a>
    </section>

    <section aria-labelledby="mx-business-details" className="mx-left">
      <h2 id="mx-business-details" className="pv-label">Merchant details</h2>
      <div className="pv-card pv-rows" data-testid="account-hero">
        <div className="pv-row">
          <span className="pv-well"><StoreIcon size={20} aria-hidden /></span>
          <span className="pv-row-text"><strong>{merchant.display_name}</strong><small>{merchant.legal_name}</small></span>
        </div>
        <div className="pv-row mx-chips">
          {merchant.member_role && <span className="pv-chip pv-chip--muted">{roleLabel(merchant.member_role)}</span>}
          {!cashier && <span className={`pv-chip pv-chip--${KYC_TONE[kyc.tone]}`} data-testid="account-kyc-pill"><span className="pv-dot" aria-hidden />{kyc.label}</span>}
          {merchant.merchant_code && <span className="pv-chip pv-chip--muted">Code {merchant.merchant_code}</span>}
        </div>
        {!cashier && <a href="/?tab=account#merchant" className="pv-row"><span className="pv-well"><Pencil size={18} aria-hidden /></span><span className="pv-row-text"><strong>Edit business details</strong><small>On your Provider profile</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>}
        {merchants.length > 1 && <button type="button" className="pv-row" onClick={() => setSwitching(true)} data-testid="switch-business"><span className="pv-well"><ArrowLeftRight size={18} aria-hidden /></span><span className="pv-row-text"><strong>Switch business</strong><small>{merchants.length} businesses</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></button>}
      </div>
    </section>

    <nav aria-label="Merchant account" className="pv-tiles mx-right" data-testid="account-tiles">
      {tiles.map(({ href, icon: Icon, title, sub }) => <Link key={href} href={href} className="pv-tile"><span className="pv-well"><Icon size={20} aria-hidden /></span><span className="pv-tile-text"><strong>{title}</strong><small>{sub}</small></span></Link>)}
    </nav>

    <a href="/settings" className="pv-card pv-row mx-left" data-testid="provider-settings-link"><span className="pv-well"><Settings size={20} aria-hidden /></span><span className="pv-row-text"><strong>Settings</strong><small>Appearance, language, notifications and sign out</small></span><ChevronRight size={18} aria-hidden className="pv-chevron" /></a>

    {switching && (
      <BottomSheet title="Switch business" subtitle="Pick one" onClose={() => setSwitching(false)} testId="switch-sheet">
        <div className="pv-choices pt-1" role="radiogroup" aria-label="Current business">
          {merchants.map((m) => {
            const on = m.id === merchant.id;
            return <button key={m.id} type="button" role="radio" aria-checked={on} data-testid={`business-${m.id}`} className="pv-choice"
              onClick={() => { selectMerchant(m.id); setSwitching(false); }}>
              <span className="pv-well"><StoreIcon size={20} aria-hidden /></span>
              <span className="pv-row-text"><strong>{m.display_name}</strong>{m.member_role && <small>{roleLabel(m.member_role)}</small>}</span>
            </button>;
          })}
        </div>
      </BottomSheet>
    )}
  </div>;
}
