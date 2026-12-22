import type { Metadata } from "next";
import { WebDetailFrame } from "../../../components/clarion-web/WebDetailFrame";
import { WebCreateFlow } from "../../../components/clarion-web/WebCreateFlow";
import { createOptions } from "../../../components/clarion-web/create-options";

export const metadata: Metadata = { title: "Create | Clarion", robots: { index: false, follow: false } };

export default async function Page({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  const { type } = await searchParams;
  const selected = createOptions.find(option => option.id === type);
  return <WebDetailFrame section={selected?.section ?? "campaigns"} createHub><WebCreateFlow key={selected?.id ?? "choose"} selected={selected?.id} /></WebDetailFrame>;
}
