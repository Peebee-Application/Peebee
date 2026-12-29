import type { Metadata } from "next";
import { Suspense } from "react";
import { CarePayRequest } from "../../../components/care/CarePay";

export const metadata: Metadata = { title: "Pay request | Care" };

export default function CarePayRequestPage() {
  return <Suspense fallback={null}><CarePayRequest /></Suspense>;
}
