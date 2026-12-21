import { useState, type ReactNode } from "react";
import { api, errorMessage } from "../../lib/api";
export type Data = Record<string, unknown>;
export type Run = (action: string, data?: Data) => Promise<void>;
export const call = <T,>(action: string, id?: string, data: Data = {}) =>
  api.celebration<T>({ action, id, ...data });
export function Form({
  children,
  save,
  label,
  reset = false,
}: {
  children?: ReactNode;
  save: (f: FormData) => Promise<void>;
  label: string;
  reset?: boolean;
}) {
  const [busy, set] = useState(false),
    [error, warn] = useState("");
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        if (busy) return;
        set(true);
        warn("");
        try {
          await save(new FormData(form));
          if (reset) form.reset();
        } catch (err) {
          warn(errorMessage(err));
        } finally {
          set(false);
        }
      }}
    >
      {children}
      <button className="primary" disabled={busy}>
        {busy ? "Please wait…" : label}
      </button>
      {error && <p role="alert">{error}</p>}
    </form>
  );
}
export function Share({ id, party = false }: { id: string; party?: boolean }) {
  const url =
    window.location.origin +
    "/guest/celebration?" +
    (party ? "party" : "card") +
    "=" +
    encodeURIComponent(id);
  const text = party
    ? "You’re invited! Free entry. Verify your invited number to RSVP or show your pass. "
    : "Sign my celebration card on Peebee. ";
  return (
    <div className="actions">
      <a
        href={"https://wa.me/?text=" + encodeURIComponent(text + url)}
        target="_blank"
        rel="noreferrer"
      >
        Share {party ? "invitation" : "card"} on WhatsApp
      </a>
      <Form label="Copy link" save={() => navigator.clipboard.writeText(url)} />
    </div>
  );
}
export type Guest = {
  id: string;
  name: string;
  version: number;
  rsvp: string;
  checked?: number;
  approved?: boolean;
  revoked?: boolean;
  requestedBy?: string;
};
export type Party = {
  time: string;
  venue: string;
  guests: Guest[];
  cancelled: boolean;
};
