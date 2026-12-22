"use client";

import { useState, type FormEvent } from "react";
import { friendlyErrorMessage, type ApiClient } from "./api-client.js";
import type { AuthUser } from "./index.js";

const fields = [
  { key: "name", label: "Full name", inputType: "text", autoComplete: "name", maxLength: 80 },
  { key: "email", label: "Email", inputType: "email", autoComplete: "email", maxLength: 160 },
  { key: "phone", label: "Phone number", inputType: "tel", autoComplete: "tel", maxLength: 16 },
] as const;

type Field = typeof fields[number];
type Props = {
  user: AuthUser;
  api: Pick<ApiClient, "updateMyDisplayName" | "requestAccountContactChange" | "confirmAccountContactChange">;
  onUpdated: (user: AuthUser) => void;
  recoveryHref: string;
  className: string;
  inputClassName: string;
  buttonClassName: string;
};

export function AccountProfileDetails({ user, api, onUpdated, recoveryHref, className, inputClassName, buttonClassName }: Props) {
  const [editing, setEditing] = useState<Field | null>(null);
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState<{ id: string; target: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  function open(field: Field | null) {
    setEditing(field);
    setValue(field?.key === "name" ? user.name : "");
    setPassword("");
    setPending(null);
    setCode("");
    setError("");
    setNotice("");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!editing || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (editing.key === "name") {
        const { name } = await api.updateMyDisplayName(value.trim());
        onUpdated({ ...user, name });
      } else if (pending) {
        const result = await api.confirmAccountContactChange(pending.id, code);
        onUpdated(result.user);
      } else {
        const channel = editing.key === "email" ? "email" : "sms";
        setPending(await api.requestAccountContactChange(channel, value.trim(), password));
        setPassword("");
        return;
      }
      const label = editing.label;
      open(null);
      setNotice(`${label} updated.`);
    } catch (cause) {
      setError(friendlyErrorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return <section className={className}>
    <h2 className="text-sm font-semibold">Account details</h2>
    {fields.map(field => {
      const current = user[field.key]?.trim();
      const verified = field.key === "email" ? user.emailVerifiedAt : field.key === "phone" ? user.phoneVerifiedAt : null;
      const active = editing?.key === field.key;
      const needsPassword = field.key !== "name" && user.passwordSet === false;
      return <div key={field.key} className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold">{field.label}</p>
            <p className="break-words text-sm">{current || "Not added"}{current && verified && <span className="ml-2 text-xs">Verified</span>}</p>
          </div>
          {!active && <button type="button" className={buttonClassName} disabled={busy}
            aria-label={`${current ? "Edit" : "Add"} ${field.label.toLowerCase()}`}
            onClick={() => open(field)}>{current ? "Edit" : "Add"}</button>}
        </div>
        {active && (needsPassword ? <div className="space-y-2">
          <p className="text-sm">Set a password using your existing sign-in contact before changing your account details.</p>
          <div className="flex flex-wrap gap-2">
            <a className={buttonClassName} href={recoveryHref}>Set a password</a>
            <button type="button" className={buttonClassName} onClick={() => open(null)}>Cancel</button>
          </div>
        </div> : <form onSubmit={save} className="space-y-2">
          {pending ? <label className="block space-y-1 text-sm">
            <span>Enter the six-digit code sent to {pending.target}</span>
            <input className={inputClassName} value={code} onChange={event => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              autoComplete="one-time-code" inputMode="numeric" maxLength={6} required disabled={busy} />
          </label> : <>
            <label className="block space-y-1 text-sm">
              <span>{field.key === "name" ? field.label : `New ${field.label.toLowerCase()}`}</span>
              <input className={inputClassName} type={field.inputType} autoComplete={field.autoComplete}
                placeholder={field.key === "phone" ? "+256…" : undefined} maxLength={field.maxLength} required
                value={value} disabled={busy} onChange={event => setValue(event.target.value)} />
            </label>
            {field.key === "phone" && <p className="text-sm">Include the country code.</p>}
            {field.key !== "name" && <label className="block space-y-1 text-sm">
              <span>Current password</span>
              <input className={inputClassName} type="password" autoComplete="current-password" required
                value={password} disabled={busy} onChange={event => setPassword(event.target.value)} />
            </label>}
          </>}
          <div className="flex flex-wrap gap-2">
            <button className={buttonClassName} disabled={busy || (pending ? code.length !== 6 : !value.trim() || (field.key !== "name" && !password))}>
              {busy ? "Working…" : pending ? "Verify and save" : field.key === "name" ? "Save name" : "Send verification code"}
            </button>
            <button type="button" className={buttonClassName} disabled={busy} onClick={() => open(null)}>Cancel</button>
          </div>
          {error && <p role="alert" className="text-sm">{error}</p>}
        </form>)}
      </div>;
    })}
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </section>;
}
