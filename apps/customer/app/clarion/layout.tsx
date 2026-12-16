import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ClarionHome } from "../../components/clarion/ClarionHome";
import "../../components/clarion/clarion.css";

export const metadata: Metadata = {
  title: "Clarion | Peebee",
  description: "Support community projects, discover campaigns and groups, sign a petition, or run a private savings circle.",
};

export default function ClarionLayout({ children }: { children: ReactNode }) {
  // Keep in-memory progress when switching between Clarion sections.
  return <><ClarionHome />{children}</>;
}
