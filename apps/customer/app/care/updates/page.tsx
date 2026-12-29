import type { Metadata } from "next";
import { Suspense } from "react";
import { CareUpdates } from "../../../components/care/CareUpdates";

export const metadata: Metadata = { title: "Updates | Care" };

export default function CareUpdatesPage() {
  return <Suspense fallback={null}><CareUpdates /></Suspense>;
}
