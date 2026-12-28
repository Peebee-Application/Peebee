"use client";

import { X } from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { drawerFont } from "./drawer-font";

const noop = () => () => {};
const onClient = () => true;
const onServer = () => false;

/** Full-width bottom sheet with a dimmed backdrop, used by the account tabs.
 *  A centred dialog is only used for the final destructive confirm. */
export function AccountSheet({
  title,
  onClose,
  children,
  centered = false,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  centered?: boolean;
}) {
  const mounted = useSyncExternalStore(noop, onClient, onServer);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!mounted) return null;
  return createPortal(
    <div className={`acct-sheet-root ${drawerFont.className} ${centered ? "is-centered" : ""}`}>
      <div className="acct-scrim" onClick={onClose} aria-hidden />
      <div className={`acct-sheet${centered ? " is-centered" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        {!centered && <div className="acct-grab" aria-hidden />}
        <div className="acct-sheet-title">
          <h2>{title}</h2>
          <button type="button" className="acct-iconbtn" onClick={onClose} aria-label="Close">
            <X size={20} strokeWidth={2} aria-hidden />
          </button>
        </div>
        <div className="acct-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
