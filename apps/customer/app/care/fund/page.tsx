import type { Metadata } from "next";
import { Suspense } from "react";
import { CareFund } from "../../../components/care/CareFund";

export const metadata: Metadata = { title: "Fund | Care" };

export default function CareFundPage() {
  return <Suspense fallback={null}><CareFund /></Suspense>;
}
