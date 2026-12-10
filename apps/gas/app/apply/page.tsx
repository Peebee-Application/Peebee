"use client";

import Link from "next/link";
import { providerHosted } from "@peebee/shared/provider-path";

export default function ApplyStationPage() {
  const onboarding = providerHosted ? "/onboarding?service=gas" : "https://provider.peebee.online/onboarding?service=gas";
  return <section className="home-card space-y-4">
    <h1 className="text-xl font-bold text-ink">Register a fuel station</h1>
    <p>Peebee Support sets up new stations and can guide you through the details needed to register.</p>
    <a className="inline-flex min-h-11 items-center rounded-full bg-gold px-4 font-bold text-ink-gold" href={onboarding}>Start fuel station onboarding</a>
    <p><Link className="underline" href="/login">I already have a station code and PIN</Link></p>
  </section>;
}
