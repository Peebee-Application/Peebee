"use client";

import { HelpSupport } from "@peebee/shared/help-support";
import { providerHosted } from "@peebee/shared/provider-path";
import { getStoredToken } from "../../lib/api";

export default function HelpPage() {
  return (
    <div className={providerHosted ? "pz-page pz-narrow" : "space-y-4"}>
      <header className={providerHosted ? "pz-head" : undefined}>
        <div>
          {providerHosted && <p className="pz-kicker">Work</p>}
          <h1 className={providerHosted ? "pz-title" : "text-xl font-bold text-ink"}>Help &amp; support</h1>
          <p className="mt-1 text-sm text-ink-500">Ask the Peebee assistant, or talk to someone on the support team.</p>
        </div>
      </header>
      <HelpSupport app="work" apiBase={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} getToken={getStoredToken} />
    </div>
  );
}
