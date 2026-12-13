"use client";

import { HelpSupport } from "@peebee/shared/help-support";
import Link from "next/link";
import { TOKEN_KEY } from "../../lib/api";
import { BackLink, ProviderShell } from "../components/ProviderShell";

export default function HelpPage() {
  return <ProviderShell context="Help" active="help">
    <main id="main" className="pv-main pv-narrow pv-bridge">
      <BackLink>Your services</BackLink>
      <h1 className="pv-title">Help &amp; support</h1>
      <div className="pv-embed">
        <HelpSupport app="provider" apiBase={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} getToken={() => localStorage.getItem(TOKEN_KEY)} />
      </div>
      <Link className="pv-link" href="/onboarding">Provider registration</Link>
    </main>
  </ProviderShell>;
}
