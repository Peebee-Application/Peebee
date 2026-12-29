import type { Metadata } from "next";
import { Suspense } from "react";
import { CareClinic } from "../../../components/care/CareTests";

export const metadata: Metadata = { title: "Clinic | Care" };

export default function CareClinicPage() {
  return <Suspense fallback={null}><CareClinic /></Suspense>;
}
