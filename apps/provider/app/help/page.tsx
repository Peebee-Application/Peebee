"use client";

import { HelpSupport } from "@peebee/shared/help-support";
import { ProviderHeader } from "@peebee/shared/provider-host";
import Link from "next/link";
import { TOKEN_KEY } from "../../lib/api";

export default function HelpPage() {
  return <div className="provider-host">
    <ProviderHeader force />
    <main className="provider-bridge">
      <h1>Help &amp; support</h1>
      <HelpSupport app="provider" apiBase={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} getToken={() => localStorage.getItem(TOKEN_KEY)} />
      <Link href="/onboarding">Provider registration</Link>
    </main>
  </div>;
}
