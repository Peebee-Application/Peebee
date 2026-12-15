import { providerHosted } from "@peebee/shared/provider-path";
import { ProviderZone } from "@peebee/shared/provider-host";
import "@peebee/shared/provider-host.css";
import "@peebee/shared/auth.css";
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
// Header, drawer, gold-track nav and switch sheet shared with the Provider root app.
import "@peebee/shared/provider-chrome.css";
import "./globals.css";
// Inside Peebee Provider, Learn's screens follow the Provider design (Roboto, cream canvas, field-box fields, page kit).
import "@peebee/shared/provider-zone-content.css";
import "./learn-provider.css";
import { AppShell } from "../components/AppShell";
import { CallOverlay } from "../components/CallOverlay";
import { AuthProvider } from "../lib/auth-context";
import { CallsProvider } from "../lib/calls-context";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { DataRefresh } from "@peebee/shared/data-refresh";

// The customer app's Roboto variable font, the same one the Provider app uses for every heading (--font-page-title).
const roboto = localFont({ src: "../../customer/lib/fonts/roboto/Roboto.ttf", weight: "100 900", style: "normal", display: "swap", variable: "--font-page-title" });

// Inside Peebee Provider, Learn follows Provider's Appearance setting (System / Light / Dark).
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
  title: providerHosted ? "Peebee Provider" : "Peebee Learn — Educator Studio",
  description: "Create a school, run classes and masterclasses, and publish courses and lessons for every stage of learning, from kindergarten to university to everyday skills",
  manifest: providerHosted ? "/manifest.webmanifest" : "/manifest.json",
  icons: {
    icon: [
      { url: "/favicon.svg?v=logo-6", sizes: "any", type: "image/svg+xml" },
      { url: "/icons/icon-192.png?v=logo-6", sizes: "192x192", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png?v=logo-6",
  },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: providerHosted ? "Peebee Provider" : "Peebee Learn" },
};

export const viewport: Viewport = {
  themeColor: providerHosted ? [{ media: "(prefers-color-scheme: light)", color: "#F7F3EE" }, { media: "(prefers-color-scheme: dark)", color: "#0E0E0E" }] : "#000000",
  viewportFit: "cover",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: any }) {
  return (
    <html lang="en" className={providerHosted ? roboto.variable : undefined} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: providerHosted ? PROVIDER_THEME_INIT_SCRIPT : THEME_INIT_SCRIPT }} />
      </head>
      <body><ServiceWorkerRegister />
        <ProviderZone service="learn"><AuthProvider>
          <CallsProvider>
            <AppShell><DataRefresh>{children}</DataRefresh></AppShell>
            <CallOverlay />
          </CallsProvider>
        </AuthProvider></ProviderZone>
      </body>
    </html>
  );
}
