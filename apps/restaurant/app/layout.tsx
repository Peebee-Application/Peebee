import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZone } from "@peebee/shared/provider-host";
import "@peebee/shared/provider-host.css";
import '@peebee/shared/auth.css';
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
// Header, drawer, gold-track nav and switch sheet shared with the Provider root app.
import "@peebee/shared/provider-chrome.css";
import Script from "next/script";
import "./globals.css";
// Inside Peebee Provider, Food's screens follow the Provider design (Roboto, cream canvas, field-box fields, page kit).
import "@peebee/shared/provider-zone-content.css";
import "./restaurant-provider.css";
import "@peebee/shared/colour-scenes.css";
import { AppShell } from "../components/AppShell";
import { CallOverlay } from "../components/CallOverlay";
import { InstallPrompt } from "../components/InstallPrompt";
import { OfflineBanner } from "../components/OfflineBanner";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { AuthProvider } from "../lib/auth-context";
import { CallsProvider } from "../lib/calls-context";
import { LanguageProvider } from "../lib/i18n";
import { DataRefresh } from "@peebee/shared/data-refresh";

// The customer app's Roboto variable font, the same one the Provider app uses for every heading (--font-page-title).
const roboto = localFont({ src: "../../customer/lib/fonts/roboto/Roboto.ttf", weight: "100 900", style: "normal", display: "swap", variable: "--font-page-title" });

// Inside Peebee Provider, Food follows Provider's Appearance setting (System / Light / Dark).
const PROVIDER_THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem("peebee-provider-theme");var d=p==="dark"||(p!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-theme",d?"dark":"light");}catch(e){}})();`;

// Runs before paint so there's no flash of the wrong theme — reads the
// user's saved choice, falling back to their OS preference.
const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("peebee-theme"); // "light" | "dark" | "auto" | null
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
  title: providerHosted ? "Peebee Provider" : "Peebee Food",
  description: "Peebee Food — restaurants, kitchens, street food and bakeries",
  manifest: providerHosted ? "/manifest.webmanifest" : "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.svg?v=logo-6", sizes: "any", type: "image/svg+xml" },
      { url: "/icons/icon-192.png?v=logo-6", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png?v=logo-6",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: providerHosted ? "Peebee Provider" : "Peebee Food",
  },
};

export const viewport: Viewport = providerHosted
  ? { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F7F3EE" }, { media: "(prefers-color-scheme: dark)", color: "#0E0E0E" }], viewportFit: "cover" }
  : { themeColor: "#000000", viewportFit: "cover" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={roboto.variable} suppressHydrationWarning>
      <body className="min-h-dvh bg-cream text-ink">
        <Script id="theme-init" strategy="beforeInteractive">
          {providerHosted ? PROVIDER_THEME_INIT_SCRIPT : THEME_INIT_SCRIPT}
        </Script>
        <ServiceWorkerRegister />
        <OfflineBanner />
        <ProviderZone service="food"><AuthProvider>
          <LanguageProvider>
            <CallsProvider>
              <AppShell><DataRefresh>{children}</DataRefresh></AppShell>
              <CallOverlay />
            </CallsProvider>
          </LanguageProvider>
        </AuthProvider></ProviderZone>
        {!providerHosted && <InstallPrompt />}
      </body>
    </html>
  );
}
