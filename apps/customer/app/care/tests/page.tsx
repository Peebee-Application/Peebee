import type { Metadata } from "next";
import { Suspense } from "react";
import { CareTests } from "../../../components/care/CareTests";

export const metadata: Metadata = { title: "Tests | Care" };

export default function CareTestsPage() {
  return <Suspense fallback={null}><CareTests /></Suspense>;
}
