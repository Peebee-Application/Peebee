"use client";

import { X } from "lucide-react";
import { NavAction } from "../NavAction";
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
    <Modal title={title} onClose={onClose} bottomActions={
      <div className="booking-prompt-footer">
        <div className="customer-nav-shell flex w-full items-stretch">
          <div className="customer-nav-anchor">
            <button type="button" className="customer-nav-anchor-button" aria-label="Close" onClick={onClose}>
              <X aria-hidden />
            </button>
          </div>
          <NavAction action={{ label: doneLabel, disabled, onClick: onDone }} />
        </div>
      </div>
    }>
      <div className="space-y-4">{children}</div>
    </Modal>
  );
}
