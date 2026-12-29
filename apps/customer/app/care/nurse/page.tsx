import type { Metadata } from "next";
import { Suspense } from "react";
import { CareNurse } from "../../../components/care/CareNurse";

export const metadata: Metadata = { title: "Nurse at home | Care" };

export default function CareNursePage() {
  return <Suspense fallback={null}><CareNurse /></Suspense>;
}
