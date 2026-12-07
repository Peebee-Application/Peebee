"use client";

import { ChevronLeft, CircleAlert, CircleCheck } from "lucide-react";
import { useEffect, type ReactNode } from "react";

/* Shared homepage-style building blocks for the Work screens. Styles live in app/work-ui.css. */

/** Pinned bottom bar: an optional Back anchor and the screen's one main action. Hides the tab bar while shown. */
export function ActionBar({ onBack, backDisabled, children }: { onBack?: () => void; backDisabled?: boolean; children: ReactNode }) {
  useEffect(() => {
    document.body.classList.add("wk-has-actionbar");
    return () => document.body.classList.remove("wk-has-actionbar");
  }, []);
  return (
    <>
      <div className="wk-actionbar-space" aria-hidden />
      <div className="wk-actionbar">
        <div className="wk-actionbar-in">
          {onBack ? (
            <button type="button" className="wk-actionbar-back" onClick={onBack} disabled={backDisabled} aria-label="Back">
              <ChevronLeft className="h-[26px] w-[26px]" strokeWidth={2.5} aria-hidden />
              <span>BACK</span>
            </button>
          ) : null}
          {children}
        </div>
      </div>
    </>
  );
}

/** Solid one-fill field with a small label on top (field-box). */
export function Field({ label, error, textarea, className = "", children }: { label: ReactNode; error?: boolean; textarea?: boolean; className?: string; children: ReactNode }) {
  return (
    <label className={`wk-field field-box ${textarea ? "ta" : ""} ${error ? "is-error" : ""} ${className}`}>
      <span className="wk-field-t">
        <span>{label}</span>
        {children}
      </span>
    </label>
  );
}

export function Banner({ tone, children, role }: { tone: "err" | "ok" | "good"; children: ReactNode; role?: "alert" | "status" }) {
  const Icon = tone === "err" ? CircleAlert : CircleCheck;
  return (
    <div className={`wk-ban ${tone}`} role={role ?? (tone === "err" ? "alert" : "status")}>
      <Icon className="h-[22px] w-[22px]" strokeWidth={2.2} aria-hidden />
      <span>{children}</span>
    </div>
  );
}

/** Gold line icon in a gold circle. */
export function IconCircle({ children, small }: { children: ReactNode; small?: boolean }) {
  return <span className={`wk-icon ${small ? "sm" : ""}`} aria-hidden>{children}</span>;
}

/** Card heading: icon circle, title and an optional caption. */
export function CardHead({ icon, title, caption, aside }: { icon?: ReactNode; title: ReactNode; caption?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="wk-card-head">
      {icon ? <IconCircle small>{icon}</IconCircle> : null}
      <div className="min-w-0 flex-1">
        <h3>{title}</h3>
        {caption ? <p className="wk-cap mt-0.5">{caption}</p> : null}
      </div>
      {aside}
    </div>
  );
}
