"use client";

import { isSandboxDemo, isServerPractice } from "@peebee/shared";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { isCustomerUiPractice } from "../../lib/practice/mode";
import { DEMO_TEMPLATES, type DemoListing } from "../clarion/clarion-practice-data";
import { PetitionCreateWizard } from "../clarion-petitions/PetitionCreateWizard";
import { PracticePetitionDetail } from "../clarion-petitions/PracticePetitionsUi";
import type { PetitionPracticeExtra } from "../clarion/ClarionPracticeExtras";

const subscribe = () => () => {};

/**
 * Phone presentation of /clarion-web/create?type=petition. It renders the same
 * Petitions wizard as the app, whose PetitionDock puts Next, Save private draft
 * and Publish in the shared bottom nav. UI Practice stays local, like the app's
 * Practice wizard.
 */
export function WebPetitionCreate() {
  const router = useRouter();
  const uiPractice = useSyncExternalStore<boolean | null>(subscribe, isCustomerUiPractice, () => null);
  const [published, setPublished] = useState<DemoListing | null>(null);
  const [signed, setSigned] = useState(false);
  const [extra, setExtra] = useState<PetitionPracticeExtra>({});
  if (uiPractice === null) return null;

  if (uiPractice) {
    const template = DEMO_TEMPLATES.find(item => item.id === "demo-created-petition");
    const hub = "/clarion-web/petitions?practice=ui";
    if (published) return <div className="px-5 pb-10 pt-2"><PracticePetitionDetail listing={published} signed={signed} extra={extra} feedback="" onUpdate={setExtra} onSign={() => setSigned(true)} onWithdraw={() => setSigned(false)} onBack={() => router.push(hub)} /></div>;
    return <div className="px-5 pb-10 pt-2">{template
      ? <PetitionCreateWizard environment="practice" localPractice={{ template, onPublish: setPublished }} onCreated={() => {}} onCancel={() => router.push(hub)} />
      : null}</div>;
  }

  const serverPractice = isSandboxDemo() || isServerPractice();
  const suffix = serverPractice ? "?practice=server" : "";
  return <div className="px-5 pb-10 pt-2"><PetitionCreateWizard
    environment={serverPractice ? "practice" : "live"}
    onCreated={p => router.push(`/clarion-web/petitions/${encodeURIComponent(p.slug)}${suffix}`)}
    onCancel={() => router.push(`/clarion-web/petitions${suffix}`)}
  /></div>;
}
