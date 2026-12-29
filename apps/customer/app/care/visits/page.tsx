import type { Metadata } from "next";
import { Suspense } from "react";
import { CareVisits } from "../../../components/care/CareVisits";

export const metadata: Metadata = { title: "Visits | Care" };

export default function CareVisitsPage() {
  return <Suspense fallback={null}><CareVisits /></Suspense>;
}
