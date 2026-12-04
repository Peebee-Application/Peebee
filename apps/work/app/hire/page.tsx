import { Suspense } from "react";
import { HireFlow } from "../../components/hire/HireFlow";

export const metadata = { title: "Get hired | Peebee Work" };

export default function HirePage() {
  return (
    <Suspense>
      <HireFlow />
    </Suspense>
  );
}
