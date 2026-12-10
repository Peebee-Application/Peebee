import localFont from "next/font/local";
import { ProviderInstall } from "@peebee/shared/provider-install";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import "@peebee/shared/account-auth.css";
import "@peebee/shared/provider-host.css";

const sans = localFont({ src: "../../web/fonts/inter/inter-latin.woff2", weight: "100 900", variable: "--provider-site-sans", display: "swap" });
const display = localFont({ src: "../../web/fonts/instrument-serif/instrument-serif-latin-400.woff2", weight: "400", variable: "--provider-site-display", display: "swap" });

export const metadata: Metadata = {
  title: "Peebee Provider",
  description: "Your Peebee provider workspaces in one place.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "Peebee Provider", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#c9a227", viewportFit: "cover" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={`${sans.variable} ${display.variable}`}><body><ProviderInstall />{children}</body></html>;
}
