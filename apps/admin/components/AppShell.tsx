"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { AuthGate } from "./AuthGate";
import { BottomNav } from "./BottomNav";
import { BrandHeader } from "./BrandHeader";
import { SettingsDrawer } from "./SettingsDrawer";
import { SupportAlertsProvider } from "./SupportAlerts";
import {
  DesktopContextDrawer,
  DesktopRail,
  DesktopTopBar,
  useDesktopShellState,
} from "./desktop/DesktopShell";
import { CommandPalette } from "./shell/CommandPalette";
import { Toaster } from "./shell/Toaster";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/login" || pathname === "/set-password";

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const desktop = useDesktopShellState();

  useEffect(() => {
    if (isAuthPage) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setMobileDrawerOpen(false);
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isAuthPage]);

  // A new page closes the overlays.
  useEffect(() => {
    setMobileDrawerOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  const openSearch = () => {
    setMobileDrawerOpen(false);
    setSearchOpen(true);
  };

  if (isAuthPage) {
    return (
      <AuthGate>
        <main className="admin-main mx-auto min-h-dvh max-w-lg">{children}</main>
      </AuthGate>
    );
  }

  return (
    <AuthGate>
      <SupportAlertsProvider>
        {/* Mobile-only top header (< 768px) */}
        <div className="md:hidden">
          <BrandHeader onMenuClick={() => setMobileDrawerOpen(true)} onSearch={openSearch} />
        </div>

        {/* Mobile-only full-screen menu drawer (< 768px) */}
        <SettingsDrawer
          open={mobileDrawerOpen}
          onClose={() => setMobileDrawerOpen(false)}
          onSearch={openSearch}
        />

        {/* Shared Command Palette (⌘K) */}
        <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} />

        {/*
          Tablet & Desktop: Independent enclosed-black application frame (>= 768px).
          The outer bezel and far-left rail are ALWAYS black; the secondary drawer
          (inline on desktop, overlay on tablet) and main content workspace sit inside as crisp rounded floating panels.
          Mobile (< 768px): Normal vertical flow with mobile chrome.
        */}
        <div className="desktop-frame md:fixed md:inset-0 md:flex md:gap-2.5 md:overflow-hidden md:p-2.5">
          {/* Far-left ALWAYS-BLACK primary icon rail with Peebee logo */}
          <DesktopRail state={desktop} onSearch={openSearch} />

          {/* Single unified rounded inner canvas encased by the black border — columns flow together with clean hairline dividers */}
          <div className="desktop-panel relative flex min-w-0 flex-1 md:flex-row md:overflow-hidden">
            {/* Column 1: Retractable secondary context sidebar (overlay on tablet, inline on desktop) */}
            <DesktopContextDrawer state={desktop} onSearch={openSearch} />

            {/* Column 2: Main content workspace */}
            <div className="flex min-w-0 flex-1 flex-col md:overflow-hidden">
              <DesktopTopBar state={desktop} onSearch={openSearch} />

              <div className="desktop-scroll min-h-0 flex-1 md:overflow-y-auto">
                <main className="admin-main mx-auto min-h-dvh max-w-lg customer-nav-content-clearance pb-[calc(88px+env(safe-area-inset-bottom))] md:min-h-0 md:max-w-[1440px] md:pb-10 md:pt-0">
                  {children}
                </main>
              </div>
            </div>
          </div>
        </div>

        {/* Mobile-only fixed white bottom navigation (< 768px) */}
        <BottomNav onSettingsClick={() => setMobileDrawerOpen(true)} />
        <Toaster />
      </SupportAlertsProvider>
    </AuthGate>
  );
}
