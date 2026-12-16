import type { Metadata } from "next";
import { ClarionHome } from "../../components/clarion/ClarionHome";

export const metadata: Metadata = {
  title: "PB Clarion | Peebee",
  description: "Support community projects and discover ways to give, sign, volunteer or join.",
};

export default function ClarionPage() {
  return <ClarionHome />;
}
