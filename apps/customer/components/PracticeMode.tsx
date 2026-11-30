"use client";

import type { PracticeRole } from "@peebee/shared";
import { FlaskConical } from "lucide-react";
import { useEffect, useState } from "react";
import { PracticePromptDialog } from "@peebee/shared/practice-ui";
import { api } from "../lib/api";
import { openCustomerPractice } from "../lib/open-customer-practice";

/** These controls live in the normal app. Practice itself imports none of them. */
export function PracticeModeCard({ role }: { role: PracticeRole }) {
  const [available, setAvailable] = useState(false);
  useEffect(() => { api.getSettings().then(({ settings }) => setAvailable(settings.practiceModeEnabled)).catch(() => undefined); }, []);
  return <section data-practice-role={role} className="home-card space-y-3">
    <div className="flex items-center gap-3"><FlaskConical className="h-5 w-5" aria-hidden /><h2 className="text-sm font-bold">Practice Mode</h2></div>
    <p className="text-xs text-ink-500">Explore Customer features with fictional people, sample money and simulated outcomes. Progress resets on refresh.</p>
    <button type="button" disabled={!available} onClick={openCustomerPractice} className="min-h-11 w-full rounded-full bg-gold px-4 text-sm font-bold text-ink-gold disabled:opacity-50">{available ? "Open customer practice" : "Practice is currently unavailable"}</button>
  </section>;
}

export function PracticeModePrompt({ role }: { role: PracticeRole }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.getPracticeStatus(role).then(({ practice }) => {
      if (!practice.shouldPrompt) return;
      setOpen(true);
      void api.markPracticePrompted(role).catch(() => undefined);
    }).catch(() => undefined);
  }, [role]);
  if (!open) return null;
  async function neverRemind() { setBusy(true); await api.dismissPracticeReminder(role).catch(() => undefined); setOpen(false); setBusy(false); }
  return <PracticePromptDialog id={`practice-prompt-${role}`} title="Practise before you get started?"
    body="Explore Customer screens with fictional people and simulated money. Your practice session disappears on refresh."
    primaryLabel="Start practice" onPrimary={openCustomerPractice}
    secondaryLabel="Maybe later" onSecondary={() => setOpen(false)}
    tertiaryLabel="Don't remind me again" onTertiary={neverRemind} tertiaryBusy={busy} />;
}
