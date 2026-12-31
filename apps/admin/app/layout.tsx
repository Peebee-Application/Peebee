import '@peebee/shared/auth.css';
import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import Script from "next/script";
import "./globals.css";
import "@peebee/shared/ui-toolkit.css";
import { UiToolkitProvider } from "@peebee/shared/ui-toolkit-provider";

const adminFont = localFont({
  src: "../lib/fonts/roboto/Roboto.ttf",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-admin-sans",
});
import { AppShell } from "../components/AppShell";
import { InstallPrompt } from "../components/InstallPrompt";
import { OfflineBanner } from "../components/OfflineBanner";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { AuthProvider } from "../lib/auth-context";
import { DataRefresh } from "@peebee/shared/data-refresh";

// Runs before paint so there's no flash of the wrong theme — reads the
// user's saved choice, falling back to their OS preference.
const THEME_INIT_SCRIPT = `
(function () {
  try {
    var stored = localStorage.getItem("peebee-theme");
    var theme = stored === "light" || stored === "dark"
      ? stored
      : (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    document.documentElement.setAttribute("data-theme", theme);
  } catch (e) {}
})();
`;

export const metadata: Metadata = {
  title: "Peebee Admin",
  description: "Peebee Concierge — admin dashboard",
  manifest: "/manifest.json",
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
    title: "Peebee Admin",
  },
};

export const viewport: Viewport = {
  themeColor: "#000000",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={adminFont.variable} suppressHydrationWarning>
      <body className="min-h-dvh bg-cream text-ink font-sans">
        <Script id="theme-init" strategy="beforeInteractive">
          {THEME_INIT_SCRIPT}
        </Script>
        <ServiceWorkerRegister />
        <OfflineBanner />
        <UiToolkitProvider apiBaseUrl={process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:10000"} scope="admin">
          <AuthProvider>
            <AppShell><DataRefresh>{children}</DataRefresh></AppShell>
          </AuthProvider>
        </UiToolkitProvider>
        <InstallPrompt />
      </body>
    </html>
  );
}
