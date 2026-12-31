import localFont from "next/font/local";
import { ProviderInstall } from "@peebee/shared/provider-install";
import type { Metadata, Viewport } from "next";
import "@peebee/shared/account-auth.css";
import "@peebee/shared/provider-host.css";
import "./globals.css";
// Header, drawer, bottom nav and switch sheet shared with every provider zone; before page styles.
import "@peebee/shared/provider-chrome.css";
import "./provider-ui.css";
import { THEME_INIT_SCRIPT } from "../lib/theme";
import { UiToolkitProvider } from "@peebee/shared/ui-toolkit-provider";

// The same Roboto variable font, loader and CSS variable the customer app uses for its headings
// (apps/customer/components/home/home-font.ts), so both apps share one type voice.
const roboto = localFont({ src: "../../customer/lib/fonts/roboto/Roboto.ttf", weight: "100 900", style: "normal", display: "swap", variable: "--font-page-title" });

export const metadata: Metadata = {
  title: "Peebee Provider",
  description: "Your Peebee provider workspaces in one place.",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/favicon.svg", apple: "/icons/icon-192.png" },
  appleWebApp: { capable: true, title: "Peebee Provider", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F7F3EE" }, { media: "(prefers-color-scheme: dark)", color: "#0E0E0E" }], viewportFit: "cover" };

export default function Layout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={roboto.variable} suppressHydrationWarning><body><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /><UiToolkitProvider apiBaseUrl={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} scope="provider"><ProviderInstall />{children}</UiToolkitProvider></body></html>;
}
