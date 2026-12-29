import type { Metadata } from "next";
import { Suspense } from "react";
import { CareRefills } from "../../../components/care/CareRefills";

export const metadata: Metadata = { title: "Refills | Care" };

export default function CareRefillsPage() {
  return <Suspense fallback={null}><CareRefills /></Suspense>;
}
