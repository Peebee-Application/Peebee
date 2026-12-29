"use client";

import { Clock, FileText, HandCoins, Lock, Search, Send, Smartphone, Target, Wallet, XCircle, BadgeCheck } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { CareFamilyAccount, ClearanceMode, ClearanceRequest, PurposeAccount } from "@peebee/shared";
import { CcConfirm } from "../clarion/circles/controls";
import { api, errorMessage } from "../../lib/api";
import { minutesLeft, ugx } from "../../lib/care-ui";
import { careHref, CareAvatar, CareDock, CareDone, CareEmpty, CareLoading, CareOption, CareSheet, CareStatus, CareTitle } from "./CareUi";

/** "Ask someone to pay": sends a private clearance request. Medical details stay hidden from the payer. */
export function AskToPaySheet({ mode, title, amount, facility, entityType, entityId, icon: Icon, close }: {
  mode: Extract<ClearanceMode, "care_prescription" | "care_lab_test" | "care_appointment">;
  title: string;
  amount: number;
  facility: string;
  entityType: string;
  entityId: string;
  icon: typeof FileText;
  close: () => void;
}) {
  const [who, setWho] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try {
      const res = await api.createClearanceRequest({ payer_identifier: who.trim(), mode, title, note: note.trim() || undefined, amount_ugx: amount, entity_type: entityType, entity_id: entityId, merchant_or_facility_name: facility, is_medical_private: true });
      setSent(res.payer_name || who.trim());
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <CareSheet title="Ask someone to pay" close={close}>
    {sent ? <CareDone title={"Sent to " + sent} sub={<span className="care-line"><span>UGX {ugx(amount)} · {facility}</span></span>} /> : <>
      <div className="care-card care-up" style={{ padding: 12, background: "var(--cc-soft)", boxShadow: "none" }}>
        <span className="care-av"><Icon size={20} aria-hidden /></span>
        <span className="care-tx"><b style={{ fontSize: 16 }}>{title}</b><span className="care-line"><span>{facility}</span></span></span>
        <span className="care-amt">{ugx(amount)}<small>UGX</small></span>
      </div>
      <p className="care-sec">Ask</p>
      <label className="care-field"><Search size={20} aria-hidden /><input aria-label="Name, phone or Peebee ID" placeholder="Name, phone or Peebee ID" value={who} onChange={(e) => setWho(e.target.value)} /></label>
      <p className="care-sec">Note</p>
      <label className="care-field"><FileText size={20} aria-hidden /><input aria-label="Note" placeholder="Optional" value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} /></label>
      <p className="care-lock"><Lock size={14} aria-hidden />Medical details stay private</p>
      {error && <CareStatus tone="error">{error}</CareStatus>}
    </>}
    {sent ? <CareDock label="Done" onClick={close} /> : <CareDock label="Send request" sublabel={(who.trim() ? "To " + who.trim() + " · " : "") + "UGX " + ugx(amount)} icon={Send} disabled={!who.trim()} busy={busy} onClick={send} />}
  </CareSheet>;
}

type Source = "wallet" | "family_care_account" | "purpose_account" | "mtn_momo" | "airtel_money";

/** The payer's screen for a Care pay request. */
export function CarePayRequest() {
  const router = useRouter();
  const id = useSearchParams().get("id");
  const [req, setReq] = useState<ClearanceRequest | null | undefined>(undefined);
  const [funds, setFunds] = useState<CareFamilyAccount[]>([]);
  const [purpose, setPurpose] = useState<PurposeAccount[]>([]);
  const [source, setSource] = useState<Source>("wallet");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paid, setPaid] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.allSettled([api.listClearanceRequests(), api.careFamilyAccounts(), api.listPurposeAccounts()]).then(([c, f, p]) => {
      if (!live) return;
      const incoming = c.status === "fulfilled" ? c.value.incoming.filter((r) => r.mode.startsWith("care_")) : [];
      setReq(incoming.find((r) => r.id === id) ?? incoming.find((r) => r.status === "pending") ?? null);
      setFunds(f.status === "fulfilled" ? f.value.accounts.filter((a) => a.my_role !== "beneficiary" || a.can_spend) : []);
      setPurpose(p.status === "fulfilled" ? (p.value.accounts ?? []).filter((a) => a.status === "active") : []);
    });
    return () => { live = false; };
  }, [id]);
  const fund = funds[0];
  const pa = purpose[0];
  const pay = async () => {
    if (!req) return;
    setBusy(true); setError(null);
    try {
      const res = await api.payClearanceRequest(req.id, { payment_source: source, family_care_account_id: source === "family_care_account" ? fund?.id : undefined, purpose_account_id: source === "purpose_account" ? pa?.id : undefined, phone_number: source === "mtn_momo" || source === "airtel_money" ? phone.trim() : undefined });
      if (res.pending) setPaid("Approve the prompt on your phone");
      else setPaid(res.receipt_ref ?? "Paid");
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  const back = () => router.push(careHref("/care/updates"));
  if (req === undefined) return <div className="care"><CareTitle title="Pay request" /><CareLoading rows={2} /></div>;
  if (!req) return <div className="care"><CareTitle title="Pay request" /><CareEmpty icon={HandCoins} title="No pay requests" /></div>;
  const left = minutesLeft(req.expires_at);
  const sourceLabel = { wallet: "Peebee Wallet", family_care_account: "Fund", purpose_account: "Purpose Account", mtn_momo: "MTN MoMo", airtel_money: "Airtel Money" }[source];
  const needsPhone = source === "mtn_momo" || source === "airtel_money";
  return <div className="care">
    <CareTitle title="Pay request" />
    <div className="care-card">
      <div className="care-up"><CareAvatar name={req.requester_name ?? "?"} /><span className="care-tx"><b>{req.requester_name}</b><span className="care-line"><span>Asks you to pay</span></span></span><span className="care-line"><Clock size={14} aria-hidden /><span>{left >= 60 ? Math.round(left / 60) + " h left" : left + " min left"}</span></span></div>
      <div style={{ borderTop: "1px solid var(--cc-line)", margin: "12px 0", paddingTop: 12 }} className="care-up">
        <span className="care-tx"><b style={{ fontSize: 16, display: "flex", alignItems: "center", gap: 6 }}>{req.merchant_or_facility_name ?? "Care"}<BadgeCheck size={16} className="care-vb" aria-label="Verified" /></b><span className="care-line"><span>{req.title}</span></span></span>
        <span className="care-amt" style={{ fontSize: 22 }}>{ugx(req.amount_ugx)}<small>UGX</small></span>
      </div>
      {req.is_medical_private && <p className="care-line" style={{ margin: 0 }}><Lock size={14} aria-hidden /><span>Medical details are private</span></p>}
    </div>
    {paid ? <CareDone title={req.status === "paid" || paid ? "Paid" : ""} sub={<span className="care-line"><span>{paid}</span></span>} /> : req.status !== "pending" ? <CareStatus tone="ok">This request is {req.status}.</CareStatus> : <>
      <p className="care-sec">Pay with</p>
      <div className="care-grid" role="radiogroup" aria-label="Pay with">
        <CareOption on={source === "wallet"} onClick={() => setSource("wallet")} icon={Wallet} label="Peebee Wallet" />
        {fund && <CareOption on={source === "family_care_account"} onClick={() => setSource("family_care_account")} icon={HandCoins} label="Fund" sub={fund.beneficiary_label} />}
        {pa && <CareOption on={source === "purpose_account"} onClick={() => setSource("purpose_account")} icon={Target} label="Purpose Account" sub={pa.name} />}
        <CareOption on={source === "mtn_momo"} onClick={() => setSource("mtn_momo")} icon={Smartphone} label="MTN MoMo" />
        <CareOption on={source === "airtel_money"} onClick={() => setSource("airtel_money")} icon={Smartphone} label="Airtel Money" sub="Any number" className={(3 + (fund ? 1 : 0) + (pa ? 1 : 0)) % 2 === 1 ? "full" : undefined} />
      </div>
      {needsPhone && <label className="care-field"><Smartphone size={20} aria-hidden /><input type="tel" inputMode="tel" aria-label="Phone number" placeholder="07XX XXX XXX" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>}
      <button type="button" className="care-link" onClick={() => setDeclining(true)}><span className="ci"><XCircle size={20} aria-hidden /></span><span>Decline</span></button>
      {error && <CareStatus tone="error">{error}</CareStatus>}
    </>}
    {paid || req.status !== "pending" ? <CareDock label="Updates" back={back} onClick={back} /> : <CareDock label="Pay" confirm confirmLabel="Slide to pay" sublabel={"UGX " + ugx(req.amount_ugx) + " · " + sourceLabel} disabled={needsPhone && phone.replace(/\D/g, "").length < 9} busy={busy} back={back} onClick={pay} />}
    <CcConfirm open={declining} title="Decline this request?" body={(req.requester_name ?? "They") + " will be told."} confirmLabel="Decline" cancelLabel="Keep" busy={busy} icon={XCircle}
      onCancel={() => setDeclining(false)} onConfirm={async () => { setBusy(true); try { await api.declineClearanceRequest(req.id); setReq({ ...req, status: "declined" }); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); setDeclining(false); } }} />
  </div>;
}
