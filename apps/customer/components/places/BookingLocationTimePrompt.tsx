"use client";

import type { ReactNode } from "react";
import { Modal } from "../Modal";

export function BookingLocationTimePrompt({ title = "Location and time", onClose, onDone, doneLabel = "Continue", disabled, children }: {
  title?: string;
  onClose: () => void;
  onDone: () => void;
  doneLabel?: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      <div className="space-y-4">
        {children}
        <button type="button" className="booking-time-apply w-full" disabled={disabled} onClick={onDone}>{doneLabel}</button>
      </div>
    </Modal>
  );
}
