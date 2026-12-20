"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useAuth } from "../../lib/auth-context";
import { rememberReturnTo } from "../../lib/return-to";

/** Dedicated Desktop & Tablet top header: Peebee logo + big "Peebee" + smaller "Clarion" below, linking to app home (/). */
export function ClarionDesktopHeader({ returnTo }: { returnTo: string }) {
  const { user, ready } = useAuth();
  return (
    <header className="sticky top-0 z-40 hidden h-[68px] border-b border-white/10 bg-[#121212] text-white md:block">
      <div className="mx-auto flex h-full max-w-[1260px] items-center justify-between gap-4 px-6">
        <Link href="/" className="flex items-center gap-3 transition hover:opacity-90" aria-label="Go to Peebee home">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1260 1260" className="h-10 w-10 shrink-0" aria-hidden="true">
            <defs>
              <linearGradient id="pb-clr-g" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor="#FFDF5E" />
                <stop offset="50%" stopColor="#E4A323" />
                <stop offset="100%" stopColor="#B96C05" />
              </linearGradient>
            </defs>
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="88"
              d="M458,92 C900,60 1160,350 1160,655 C1160,955 900,1168 600,1168 C300,1168 105,950 105,700 C105,430 320,218 580,218 C760,218 910,320 975,470"
            />
            <path
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="80"
              d="M570,352 C690,345 790,410 842,492"
            />
            <path
              fill="currentColor"
              d="M305,680 C305,540 410,435 550,435 C690,435 790,540 790,670 C790,780 720,850 600,885 C500,915 435,990 435,1060 C435,1100 465,1118 500,1124 L420,1160 L342,1050 C320,980 305,850 305,680 Z"
            />
            <circle cx="549" cy="671" r="131" fill="url(#pb-clr-g)" />
          </svg>
          <span className="flex flex-col justify-center">
            <span className="text-[24px] font-black leading-none tracking-tight text-white">Peebee</span>
            <span className="mt-0.5 text-[11px] font-extrabold uppercase leading-none tracking-[0.18em] text-[#E0B93D]">
              Clarion
            </span>
          </span>
        </Link>

        <div className="flex items-center gap-3">
          <Link
            href="/clarion"
            className="rounded-full bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/15"
          >
            Explore Clarion
          </Link>
          {ready && !user && (
            <Link
              href="/login"
              onClick={() => rememberReturnTo(returnTo)}
              className="rounded-full bg-[#C9A227] px-5 py-2 text-xs font-extrabold text-[#0A0A0A] transition hover:brightness-105"
            >
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}

/** Dedicated Desktop & Tablet footer with Google Play (# placeholder) & App Store (Coming Soon popup). */
export function ClarionDesktopFooter() {
  const [iosPopup, setIosPopup] = useState(false);

  return (
    <>
      <footer className="mt-10 hidden border-t border-[rgba(10,10,10,0.13)] dark:border-white/[0.06] md:block">
        <div className="mx-auto flex max-w-[1260px] flex-wrap items-center justify-between gap-4 px-6 py-7">
          <div className="space-y-1">
            <p className="text-sm font-extrabold text-ink">
              Peebee <span className="text-[#C9A227]">Clarion</span>
            </p>
            <p className="text-xs text-ink-500">Escrow-protected community campaigns &amp; projects · © {new Date().getFullYear()} Peebee</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Android Google Play — # placeholder for now */}
            <a
              href="#"
              onClick={(e) => e.preventDefault()}
              className="inline-flex items-center gap-2.5 rounded-2xl border border-white/10 bg-[#121212] px-4 py-2.5 text-white transition hover:bg-[#1e1e1e]"
            >
              <svg className="h-5 w-5 text-[#E0B93D]" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M3.609 1.814L13.792 12 3.61 22.186a.996.996 0 0 1-.61-.92V2.734a1 1 0 0 1 .609-.92zm10.89 10.893l2.302 2.302-10.937 6.333 8.635-8.635zm3.199-3.198l2.807 1.626a1 1 0 0 1 0 1.73l-2.808 1.626L15.206 12l2.492-2.491zM5.864 2.658L16.8 8.99l-2.302 2.302-8.634-8.634z" />
              </svg>
              <span className="text-left leading-tight">
                <small className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/65">Get it on</small>
                <b className="block text-xs font-extrabold">Google Play</b>
              </span>
            </a>

            {/* iOS App Store — opens Coming Soon popup */}
            <button
              type="button"
              onClick={() => setIosPopup(true)}
              className="inline-flex items-center gap-2.5 rounded-2xl border border-white/10 bg-[#121212] px-4 py-2.5 text-white transition hover:bg-[#1e1e1e]"
            >
              <svg className="h-5 w-5 text-white" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.32c.68-.82 1.14-1.97 1.01-3.12-.98.04-2.17.65-2.87 1.47-.62.72-1.17 1.89-1.02 3.01 1.1.09 2.2-.55 2.88-1.36z" />
              </svg>
              <span className="text-left leading-tight">
                <small className="block text-[9.5px] font-semibold uppercase tracking-wider text-white/65">Download on the</small>
                <b className="block text-xs font-extrabold">App Store</b>
              </span>
            </button>
          </div>
        </div>
      </footer>

      {iosPopup && (
        <div
          className="fixed inset-0 z-[190] flex items-center justify-center bg-black/55 p-6 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIosPopup(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="App Store Coming Soon"
            className="w-full max-w-md space-y-4 rounded-[28px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-6 text-ink shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center rounded-full bg-[#C9A227]/15 px-3 py-1 text-[11px] font-extrabold text-[#C9A227]">
                iOS App Store
              </span>
              <button
                type="button"
                onClick={() => setIosPopup(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[rgb(var(--surface-muted))] text-ink"
              >
                <X size={16} aria-hidden />
              </button>
            </div>
            <div className="space-y-2 py-2 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#121212] text-white shadow-lg">
                <svg className="h-7 w-7" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                  <path d="M18.71 19.5c-.83 1.24-1.71 2.45-3.05 2.47-1.34.03-1.77-.79-3.29-.79-1.53 0-2 .77-3.27.82-1.31.05-2.3-1.32-3.14-2.53C4.25 17 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.28-.02 2.5.87 3.29.87.78 0 2.26-1.07 3.81-.91.65.03 2.47.26 3.64 1.98-.09.06-2.17 1.28-2.15 3.81.03 3.02 2.65 4.03 2.68 4.04-.03.07-.42 1.44-1.38 2.83M15.96 6.32c.68-.82 1.14-1.97 1.01-3.12-.98.04-2.17.65-2.87 1.47-.62.72-1.17 1.89-1.02 3.01 1.1.09 2.2-.55 2.88-1.36z" />
                </svg>
              </div>
              <h3 className="text-xl font-black tracking-tight">Coming Soon</h3>
              <p className="text-sm leading-relaxed text-ink-500">
                Peebee for iOS is coming soon to the App Store. In the meantime, you can use Peebee right here on the web or on Android.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIosPopup(false)}
              className="w-full rounded-full bg-[#C9A227] py-3 text-sm font-extrabold text-[#0A0A0A]"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
