import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZone } from "@peebee/shared/provider-host";
import "@peebee/shared/provider-host.css";
import '@peebee/shared/auth.css';
import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { AppShell } from "../components/AppShell";
import { InstallPrompt } from "../components/InstallPrompt";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { AuthProvider } from "../lib/auth-context";
import "./globals.css";
import { DataRefresh } from "@peebee/shared/data-refresh";

const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("peebee-theme");
    var mode = stored === "light" || stored === "dark" || stored === "auto" ? stored : "auto";
    var theme;
    if (mode === "auto") {
      var hour = new Date().getHours();
      theme = hour >= 6 && hour < 19 ? "light" : "dark";
    } else {
      theme = mode;
    }
    document.documentElement.setAttribute("data-theme", theme);
  } catch (e) {}
})();
`;

export const metadata: Metadata = {
  title: providerHosted ? "Peebee Provider" : "Peebee Merchant",
  description: "Accept Peebee payments and manage settlements",
  manifest: providerHosted ? "/manifest.webmanifest" : "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.svg?v=logo-6", sizes: "any", type: "image/svg+xml" },
      { url: "/icons/icon-192.png?v=logo-6", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png?v=logo-6",
  },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: providerHosted ? "Peebee Provider" : "Peebee Merchant" },
};
export const viewport: Viewport = { themeColor: "#000000", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-dvh bg-cream text-ink">
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <ServiceWorkerRegister />
        <ProviderZone service="merchant"><AuthProvider><AppShell><DataRefresh>{children}</DataRefresh></AppShell></AuthProvider></ProviderZone>
        {!providerHosted && <InstallPrompt />}
      </body>
    </html>
  );
}
