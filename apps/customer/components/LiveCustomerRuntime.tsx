"use client";

import { AppShell } from "./AppShell";
import { CallOverlay } from "./CallOverlay";
import { InstallPrompt } from "./InstallPrompt";
import { PushNotifications } from "./PushNotifications";
import { ServiceWorkerRegister } from "./ServiceWorkerRegister";
import { AuthProvider } from "../lib/auth-context";
import { CallsProvider } from "../lib/calls-context";
import { LanguageProvider } from "../lib/i18n";
import { DataRefresh } from "@peebee/shared/data-refresh";

export default function LiveCustomerRuntime({ children }: { children: React.ReactNode }) {
  return <>
    <ServiceWorkerRegister />
    <AuthProvider><LanguageProvider><CallsProvider>
      <AppShell><DataRefresh>{children}</DataRefresh></AppShell>
      <PushNotifications />
      <CallOverlay />
    </CallsProvider></LanguageProvider></AuthProvider>
    <InstallPrompt />
  </>;
}
