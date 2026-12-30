"use client";
import { AccountRecovery } from "@peebee/shared/account-recovery";
import { api, TOKEN_KEY } from "../../lib/api";
import { useRouter } from "next/navigation";
import { SERVICE_META, SERVICE_ORDER } from "../components/services";

export default function RecoveryPage() {
  const router = useRouter();
  return <div className="pv-auth">
    <aside className="pv-auth-art" aria-label="Peebee Provider">
      <div className="pv-auth-brand">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/peebee-logo-dark.svg?v=logo-6" width={42} height={42} alt="" />
        <span>Peebee Provider</span>
      </div>
      <h2>Back to work <em>in a minute.</em></h2>
      <p>Reset with a code sent to your phone or email.</p>
      <div className="pv-auth-cloud" aria-hidden="true">
        {SERVICE_ORDER.map(key => { const meta = SERVICE_META[key]; const Icon = meta.icon; return <span key={key}><Icon size={15} />{meta.label}</span>; })}
      </div>
    </aside>
    <div className="pv-auth-form">
      <AccountRecovery api={api} setSession={(token) => { localStorage.setItem(TOKEN_KEY, token); router.replace("/"); }} />
    </div>
  </div>;
}
