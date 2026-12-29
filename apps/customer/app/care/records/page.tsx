import type { Metadata } from "next";
import { Suspense } from "react";
import { CareRecords } from "../../../components/care/CareRecords";

export const metadata: Metadata = { title: "Records | Care" };

export default function CareRecordsPage() {
  return <Suspense fallback={null}><CareRecords /></Suspense>;
}
