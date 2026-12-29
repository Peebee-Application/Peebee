import type { Metadata } from "next";
import { Suspense } from "react";
import { CareHome } from "../../components/care/CareHome";

export const metadata: Metadata = { title: "Care | Peebee", description: "Find verified doctors, book visits and tests, keep your records, and pool family money for care." };

export default function CareHomePage() {
  return <Suspense fallback={null}><CareHome /></Suspense>;
}
