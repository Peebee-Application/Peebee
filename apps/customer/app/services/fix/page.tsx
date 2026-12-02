import { Suspense } from "react";
import { FixScreen } from "../../../components/fix/FixFlow";

export const metadata = { title: "Fix | Peebee" };

export default function FixPage() {
  return (
    <Suspense fallback={null}>
      <FixScreen />
    </Suspense>
  );
}
