"use client";
import { Users, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { BottomDrawer } from "../../BottomDrawer";
import { GroupImage } from "../GroupPhotoPicker";
import { initial, type Member } from "./model";

export function Thumb({ cover, name, className = "" }: { cover?: string | null; name: string; className?: string }) {
  return cover ? <GroupImage src={cover} alt="" className={"gx-thumb " + className} /> : <div className={"gx-thumb gx-thumb--empty " + className} aria-hidden><Users size={28} /></div>;
}
export function Avatar({ name, size = "" }: { name?: string | null; size?: "" | "sm" | "lg" }) {
  return <span className={"gx-av" + (size ? " gx-av--" + size : "")} aria-hidden>{initial(name)}</span>;
}
export function MemberStack({ members, max = 3 }: { members: Member[]; max?: number }) {
  const active = members.filter(m => m.status === "active");
  if (!active.length) return null;
  const extra = active.length - Math.min(max, active.length);
  return <span className="gx-stack" aria-hidden>{active.slice(0, max).map(m => <span key={m.user_id}>{initial(m.member_name)}</span>)}{extra > 0 && <span className="more">+{extra > 99 ? 99 : extra}</span>}</span>;
}

/** Full-width bottom sheet above which the shared nav (and its main CTA) stays visible. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add("peebee-groups-sheet-open");
    return () => root.classList.remove("peebee-groups-sheet-open");
  }, [open]);
  return <BottomDrawer isOpen={open} onClose={onClose} title={title} className="gx-sheet">{children}</BottomDrawer>;
}

export function Status({ notice, error, onDismiss }: { notice?: string; error?: string; onDismiss?: () => void }) {
  const dismiss = onDismiss ? <button type="button" className="gx-status-dismiss" aria-label="Dismiss message" onClick={onDismiss}><X size={16} aria-hidden /></button> : null;
  return <>{notice && <div role="status" className="gx-status"><span>{notice}</span>{dismiss}</div>}{error && <div role="alert" className="gx-status"><span>{error}</span>{dismiss}</div>}</>;
}
