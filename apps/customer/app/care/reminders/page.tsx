import type { Metadata } from "next";
import { Suspense } from "react";
import { CareReminders } from "../../../components/care/CareReminders";

export const metadata: Metadata = { title: "Reminders | Care" };

export default function CareRemindersPage() {
  return <Suspense fallback={null}><CareReminders /></Suspense>;
}
