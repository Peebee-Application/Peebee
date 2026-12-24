import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZone } from "@peebee/shared/provider-host";
import "@peebee/shared/provider-host.css";
import '@peebee/shared/auth.css';
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import "@peebee/shared/provider-chrome.css";
import Script from "next/script";
import { AppShell } from "../components/AppShell";
import { CallOverlay } from "../components/CallOverlay";
import { InstallPrompt } from "../components/InstallPrompt";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { AuthProvider } from "../lib/auth-context";
import { CallsProvider } from "../lib/calls-context";
import "./globals.css";
import "@peebee/shared/provider-zone-content.css";
import "./car-provider.css";
import "@peebee/shared/rides-flow.css";
import { DataRefresh } from "@peebee/shared/data-refresh";
import { ServerPracticeFrame } from "@peebee/shared/practice-ui";

// Roboto, the Provider heading font.
const roboto = localFont({ src: "../../customer/lib/fonts/roboto/Roboto.ttf", weight: "100 900", style: "normal", display: "swap", variable: "--font-page-title" });

// Inside Peebee Provider, Car follows Provider Appearance.
const PROVIDER_THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("peebee-provider-theme");var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;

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
  title: providerHosted ? "Peebee Provider" : "Peebee Car",
  description: "Own or drive a car on Peebee",
  manifest: providerHosted ? "/manifest.webmanifest" : "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.svg?v=logo-6", sizes: "any", type: "image/svg+xml" },
      { url: "/icons/icon-192.png?v=logo-6", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png?v=logo-6",
  },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: providerHosted ? "Peebee Provider" : "Peebee Car" },
};
export const viewport: Viewport = { themeColor: "#000000", viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={providerHosted ? roboto.variable : undefined} suppressHydrationWarning>
      <body className="min-h-dvh bg-cream text-ink">
        <Script id="theme-init" strategy="beforeInteractive">
          {providerHosted ? PROVIDER_THEME_INIT_SCRIPT : THEME_INIT_SCRIPT}
        </Script>
        <ServiceWorkerRegister />
        <ServerPracticeFrame />
        <ProviderZone service="car"><AuthProvider>
          <CallsProvider>
            <AppShell><DataRefresh>{children}</DataRefresh></AppShell>
            <CallOverlay />
          </CallsProvider>
        </AuthProvider></ProviderZone>
        {!providerHosted && <InstallPrompt />}
      </body>
    </html>
  );
}
