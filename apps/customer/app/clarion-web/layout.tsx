import type { Metadata } from "next";
import { CLARION_WEB_ORIGIN } from "../../lib/clarion-web-origin";
import "./clarion-web.css";
import "../../components/clarion/clarion.css";

export const metadata: Metadata = {
  metadataBase: new URL(CLARION_WEB_ORIGIN),
  title: "Clarion | Peebee",
  description: "Discover community campaigns, support local projects and celebrate together. Open Clarion on the web without installing Peebee.",
  openGraph: { title: "Clarion | Peebee", description: "Find a way to help your community.", images: ["/clarion/lakeshore-cleanup.webp"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
