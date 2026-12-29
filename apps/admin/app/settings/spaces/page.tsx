"use client";

import { SettingsPageShell } from "../../../components/SettingsPageShell";
import { SpacesReview } from "../../../components/SpacesReview";
import { StaySettingsPanel } from "../../../components/StaySettingsPanel";

export default function SpacesSettingsPage() {
  return (
    <SettingsPageShell eyebrow="Spaces & Stay" title="Spaces & Stay" loading={false}>
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <SpacesReview />
        </div>
        <div className="lg:col-span-4">
          <StaySettingsPanel />
        </div>
      </div>
    </SettingsPageShell>
  );
}
