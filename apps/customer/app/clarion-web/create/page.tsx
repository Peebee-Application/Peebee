import type { Metadata } from "next";
import { PhoneClarion } from "../../../components/clarion-web/PhoneClarion";
import { WebDetailFrame } from "../../../components/clarion-web/WebDetailFrame";
import { WebPetitionCreate } from "../../../components/clarion-web/WebPetitionCreate";
import { WebCreateFlow } from "../../../components/clarion-web/WebCreateFlow";
import { createOptions } from "../../../components/clarion-web/create-options";

export const metadata: Metadata = { title: "Create | Clarion", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const selected = createOptions.find(option => option.id === type);
  const desktop = <WebDetailFrame section={selected?.section ?? "campaigns"} createHub><WebCreateFlow key={selected?.id ?? "choose"} selected={selected?.id} /></WebDetailFrame>;
  // On phones the Petitions wizard uses the app presentation with the shared bottom nav.
  if (selected?.id === "petition") return <PhoneClarion desktop={desktop}><WebPetitionCreate /></PhoneClarion>;
  return desktop;
}
