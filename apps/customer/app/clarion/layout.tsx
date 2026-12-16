import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ClarionHome } from "../../components/clarion/ClarionHome";

export const metadata: Metadata = {
  title: "Clarion | Peebee",
  description: "Support community projects, discover campaigns and groups, sign a petition, or practise running a private savings circle.",
};

export default function ClarionLayout({ children }: { children: ReactNode }) {
  // Keep UI Practice progress in memory when switching between Clarion sections.
  return <><ClarionHome />{children}</>;
}
