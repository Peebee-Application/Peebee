"use client";

import { HelpSupport } from "@peebee/shared/help-support";
import { getStoredToken } from "../../lib/api";

export default function HelpPage() {
  return (
    <div className="space-y-4 px-5 pb-28 pt-6">
      <header>
        <h1 className="page-title">Help &amp; support</h1>
      </header>
      <HelpSupport app="customer" apiBase={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} getToken={getStoredToken} />
    </div>
  );
}
