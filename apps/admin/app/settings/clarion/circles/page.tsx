"use client";
import { SaccoLiveAuthorization } from "../../../../components/SaccoLiveAuthorization";


import { hasPermission, type CircleChannelConfig } from "@peebee/shared";
import { ShieldCheck } from "lucide-react";
import { SaccoCheckoutSettings } from "../../../../components/SaccoCheckoutSettings";
import { useEffect, useState } from "react";
import { CARD, SectionHead } from "../../../../components/channels/ui";
import { SettingsPageShell } from "../../../../components/SettingsPageShell";
import { api, errorMessage } from "../../../../lib/api";
import { useAuth } from "../../../../lib/auth-context";

export default function CirclesGovernancePage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user?.adminRole ?? null, "settings.manage");
  const [finance,setFinance]=useState<{enabled:boolean;liveEnabled:boolean;invitesEnabled:boolean;environment:"sandbox"|"live";schemaReady:boolean;governanceSchemaReady:boolean;electionsEnabled:boolean;loanPolicyEnabled:boolean;installmentSchemaReady:boolean;installmentsEnabled:boolean;portfolioEnabled:boolean;fineSchemaReady:boolean;finesEnabled:boolean}|null>(null);
  const [financeError,setFinanceError]=useState("");
  const [financeBusy,setFinanceBusy]=useState(false);
  const [channels,setChannels]=useState<CircleChannelConfig|null>(null);
  const [channelTtl,setChannelTtl]=useState("180");
  const [optional,setOptional]=useState<Awaited<ReturnType<typeof api.adminCircleOptionalConfig>>|null>(null);
  useEffect(()=>{void api.adminCircleChannelConfig().then(r=>{setChannels(r);setChannelTtl(String(r.ttlSeconds));}).catch(()=>{});void api.adminCircleOptionalConfig().then(setOptional).catch(()=>{});},[]);
  async function toggleChannel(feature:"short_menu"|"sms_preview",enabled:boolean){setFinanceBusy(true);setFinanceError("");try{const r=await api.adminCircleChannelToggle(feature,enabled,feature==="short_menu"?Number(channelTtl):undefined);setChannels(r);setChannelTtl(String(r.ttlSeconds));}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleLiveFinance(){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminSaveCircleFinanceLiveConfig(!finance.liveEnabled);setFinance(await api.adminCircleFinanceConfig());setOptional(await api.adminCircleOptionalConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleOptional(feature:"repayment_reminders"|"default_tracking"|"social_fund"|"geo_enrollment"|"offline_loan_approval"|"live_sms"|"live_ussd"){if(!optional)return;setFinanceBusy(true);setFinanceError("");try{await api.adminCircleOptionalToggle(feature,!optional.flags[feature]);setOptional(await api.adminCircleOptionalConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}

  useEffect(()=>{void api.adminCircleFinanceConfig().then(setFinance).catch(e=>setFinanceError(errorMessage(e)));},[]);
  async function toggleFinance(){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminSaveCircleFinanceConfig(!finance.enabled);setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleInvites(){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminCircleInvitesConfig(!finance.invitesEnabled);setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}
  async function toggleGovernance(feature:"elections"|"loan_policy"|"installments"|"portfolio"|"fines"){if(!finance)return;setFinanceBusy(true);setFinanceError("");try{await api.adminCircleGovernanceConfig(feature,!({elections:finance.electionsEnabled,loan_policy:finance.loanPolicyEnabled,installments:finance.installmentsEnabled,portfolio:finance.portfolioEnabled,fines:finance.finesEnabled}[feature]));setFinance(await api.adminCircleFinanceConfig());}catch(e){setFinanceError(errorMessage(e));}finally{setFinanceBusy(false);}}

  return <SettingsPageShell title="Clarion · Circles" description="SACCO invitations, financial and governance policies, and low-bandwidth previews. Calling credentials and cash records are separate." loading={false}>
      <SaccoLiveAuthorization/>
      <SaccoCheckoutSettings product="circle"/>
      <section className={CARD}>
        <SectionHead icon={<ShieldCheck className="h-5 w-5"/>} title="SACCO financial operations" hint="Independent sandbox gate for the persistent savings and loan lifecycle. Does not enable live funds or change meeting credentials."/>
        {finance?<><p className="text-sm">Environment: {finance.environment}. Finance migration 0232: {finance.schemaReady?"ready":"not applied"}. Sandbox finance: {finance.enabled?"enabled":"off"}. Live finance: {finance.liveEnabled?"enabled":"off"}.</p><div className="flex flex-wrap gap-2"><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.enabled&&(!finance.schemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleFinance()}>{finance.enabled?"Disable sandbox finance":"Enable controlled sandbox finance"}</button><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.liveEnabled&&!finance.schemaReady)} onClick={()=>void toggleLiveFinance()}>{finance.liveEnabled?"Disable Live Circle finance":"Unlock Live Circle finance (after acceptance)"}</button></div><p className="text-sm">Private account-code invitations: {finance.invitesEnabled?"enabled":"off"}. Invitations require recipient consent and do not authorize payments.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.invitesEnabled&&!finance.schemaReady)} onClick={()=>void toggleInvites()}>{finance.invitesEnabled?"Disable invitations":"Enable private invitations"}</button>
        <p className="text-sm">Optional governance migration 0267: {finance.governanceSchemaReady?"ready":"not applied"}. Election titles never grant wallet authority.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.electionsEnabled&&(!finance.governanceSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("elections")}>{finance.electionsEnabled?"Disable new officer elections":"Enable officer elections (sandbox)"}</button>
        <p className="text-sm">Disabling stops new elections. Already-open elections can conclude and the roster/history stays available.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.loanPolicyEnabled&&(!finance.governanceSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("loan_policy")}>{finance.loanPolicyEnabled?"Disable customized new-cycle loan approvals":"Enable custom loan approvals (sandbox)"}</button>
        <p className="text-sm">Disabling does not weaken previously accepted cycle rules. Independent approval, no self-approval and ledger verification always apply.</p><p className="text-sm">Installments and portfolio migration 0270: {finance.installmentSchemaReady?"ready":"not applied"}.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.installmentsEnabled&&(!finance.installmentSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("installments")}>{finance.installmentsEnabled?"Disable installments for new cycles":"Enable installments for new cycles (sandbox)"}</button><p className="text-sm">Existing agreed schedules stay intact. No automatic penalties or loan settlements.</p>
        <button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.portfolioEnabled&&(!finance.installmentSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("portfolio")}>{finance.portfolioEnabled?"Disable optional portfolio view":"Enable loan portfolio and CSV (sandbox)"}</button><p className="text-sm">Only active finance officers can view portfolio totals. Required reconciliation reports remain available.</p><p className="text-sm">Optional fine migration 0271: {finance.fineSchemaReady?"ready":"not applied"}. Fixed, consented rules only; two independent approvals and member payment confirmation.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!finance.finesEnabled&&(!finance.fineSchemaReady||finance.environment!=="sandbox"))} onClick={()=>void toggleGovernance("fines")}>{finance.finesEnabled?"Disable new fine assessments and rules":"Enable agreed fines (sandbox)"}</button><p className="text-sm">Disabling stops new policies and assessments. Existing assessments keep dispute, waiver, approved payment/refund, history and reconciliation rights. No automatic debits or real funds.</p>{channels&&<div className="space-y-2"><h3 className="font-bold">Low-bandwidth channel previews</h3><p className="text-sm">Short-menu migration 0272: {channels.schemaReady?"ready":"not applied"}. Telecom operator gateway not connected: operator short code, authenticated callback and verified account binding are required before dial-in.</p><label className="block">New menu expiry (seconds, 60–600)<input type="number" min={60} max={600} value={channelTtl} disabled={!canEdit||financeBusy} onChange={e=>setChannelTtl(e.target.value)}/></label><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!channels.shortMenuEnabled&&(!channels.schemaReady||channels.environment!=="sandbox"))} onClick={()=>void toggleChannel("short_menu",!channels.shortMenuEnabled)}>{channels.shortMenuEnabled?"Disable new short-menu steps":"Enable authenticated short-menu preview"}</button>{channels.shortMenuEnabled&&<button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy} onClick={()=>void toggleChannel("short_menu",true)}>Save expiry for new sessions</button>}<p className="text-sm">Existing SMS provider: {channels.smsProvider}; credentials detected: {channels.smsCredentialsPresent?"yes":"no"}; delivery not verified. Preview never sends a message.</p><button type="button" className="rounded-lg border border-ink-200 px-3 py-2" disabled={!canEdit||financeBusy||(!channels.smsPreviewEnabled&&channels.environment!=="sandbox")} onClick={()=>void toggleChannel("sms_preview",!channels.smsPreviewEnabled)}>{channels.smsPreviewEnabled?"Disable private SMS template preview":"Enable private SMS template preview"}</button></div>}</>:<p className="text-sm">Finance readiness unavailable.</p>}
        {financeError&&<p role="alert">{financeError}</p>}
      </section>
      {optional&&<section className={CARD}>
        <SectionHead icon={<ShieldCheck className="h-5 w-5"/>} title="Optional SACCO capabilities (all default OFF)" hint="Independent controls backed by migration 0293. Mandatory privacy, 2-officer approvals, liquidity, idempotency, and reconciliation cannot be disabled."/>
        <p className="text-sm">Migration 0293: {optional.schemaReady?"ready":"pending"}. SMS provider: {optional.smsProvider} ({optional.smsCredentialsPresent?"credentials present":"no credentials"}). USSD callback secret: {optional.ussdSecretPresent?"configured":"missing"}.</p>
        <div className="mt-3 space-y-2">
          {([
            ["repayment_reminders","Automated loan repayment reminders (scheduled privacy-safe push/SMS)"],
            ["default_tracking","Loan default marking, restructuring & bad-debt write-off (2-officer review)"],
            ["social_fund","Separate Social / Welfare / Emergency Fund pot (isolated from share savings)"],
            ["geo_enrollment","Uganda geographic & field-agent enrollment (phone-private, consent-gated)"],
            ["offline_loan_approval","Staged offline loan approval attestations (never disburses offline; online mandate re-verified)"],
            ["live_sms","Live SMS delivery transport (requires Africa's Talking / Twilio credentials)"],
            ["live_ussd","Live USSD operator callback (requires CLARION_USSD_CALLBACK_SECRET)"],
          ] as const).map(([key,label])=>(
            <label key={key} className="flex items-center gap-3 text-sm">
              <input type="checkbox" checked={optional.flags[key]} disabled={!canEdit||financeBusy||(!optional.flags[key]&&(!optional.schemaReady||(key==="live_sms"&&!optional.smsCredentialsPresent)||(key==="live_ussd"&&!optional.ussdSecretPresent)))} onChange={()=>void toggleOptional(key)} />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </section>}
      <p className="text-sm"><a className="font-semibold text-gold" href="/settings/clarion/circles-cash">Cash records &amp; offline requests</a> · <a className="font-semibold text-gold" href="/settings/clarion/circles-meetings">Circles Meetings</a></p>
    </SettingsPageShell>;
}
