import type { Metadata } from "next";
import { Suspense } from "react";
import { CareFamily } from "../../../components/care/CareFamily";

export const metadata: Metadata = { title: "Family | Care" };

export default function CareFamilyPage() {
  return <Suspense fallback={null}><CareFamily /></Suspense>;
}
