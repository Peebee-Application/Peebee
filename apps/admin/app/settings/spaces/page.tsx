"use client";

import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { SpacesReview } from "../../../components/SpacesReview";
import { StaySettingsPanel } from "../../../components/StaySettingsPanel";

export default function SpacesSettingsPage() {
  return (
    <SettingsPageShell
      title="Spaces & Stay"
      description="Verification, listing review, booking rules, support threads, and Stay short-term rental settings."
      loading={false}
    >
      <div className="space-y-5">
        <StaySettingsPanel />
        <SpacesReview />
      </div>
    </SettingsPageShell>
  );
}
