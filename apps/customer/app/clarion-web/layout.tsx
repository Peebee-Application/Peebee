import type { Metadata } from "next";
import "./clarion-web.css";
import "../../components/clarion/clarion.css";

export const metadata: Metadata = {
  title: "Clarion | Peebee",
  description: "Discover community campaigns, support local projects and celebrate together. Open Clarion on the web without installing Peebee.",
  openGraph: { title: "Clarion | Peebee", description: "Find a way to help your community.", images: ["/clarion/lakeshore-cleanup.webp"] },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
