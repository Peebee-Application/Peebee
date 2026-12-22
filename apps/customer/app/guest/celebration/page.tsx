import type { Metadata } from "next";
import { Suspense } from "react";
import { CelebrationGuest } from "../../../components/clarion/CelebrationGuest";
import "../../../components/clarion/clarion.css";

// Link previews reveal no event, venue, or attendee information.
export const metadata: Metadata = { title: "Private invitation | Peebee", description: "Open a private invitation after verifying the invited phone number.", robots: { index: false, follow: false } };
export default function GuestCelebrationPage() {
  return <Suspense fallback={<p role="status">Opening invitation…</p>}><CelebrationGuest /></Suspense>;
}
