import { Suspense } from "react";
import Invitation from "../../../components/celebrations/Invitation";
export const metadata = { title: "Invitation | Peebee", robots: { index: false } };
export default function Page() {
  return <Suspense fallback={<p role="status">Opening invitation…</p>}><Invitation /></Suspense>;
}
