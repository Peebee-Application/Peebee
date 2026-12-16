"use client";

import { Banknote, CreditCard, Smartphone, Wallet } from "lucide-react";

export const CHECKOUT_METHODS = [
  { id: "mobile_money", label: "Mobile Money", icon: Smartphone },
  { id: "card", label: "Card", icon: CreditCard },
  { id: "wallet", label: "Wallet", icon: Wallet },
  { id: "cash", label: "Cash", icon: Banknote },
] as const;
export type CheckoutMethod = (typeof CHECKOUT_METHODS)[number]["id"];

export function CheckoutMethodCards({
  methods, method, onChange, disabled = false, cashBlocked,
}: {
  methods: readonly (typeof CHECKOUT_METHODS)[number][];
  method: CheckoutMethod;
  onChange: (method: CheckoutMethod) => void;
  disabled?: boolean;
  cashBlocked?: string | null;
}) {
  return (
    <fieldset disabled={disabled} className={`grid gap-2 ${methods.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
      <legend className="sr-only">Payment method</legend>
      {methods.map(({ id, label, icon: Icon }) => (
        <label key={id} className={`select-card relative min-h-24 items-center !px-1.5 justify-center gap-2 text-center ${id === "cash" && cashBlocked ? "cursor-not-allowed opacity-50" : "cursor-pointer"} ${method === id ? "is-on" : ""}`}>
          <input type="radio" name="payment-method" value={id} checked={method === id} disabled={id === "cash" && !!cashBlocked} aria-describedby={id === "cash" && cashBlocked ? "cash-blocked" : undefined} onChange={() => onChange(id)} className="sr-only peer" />
          <Icon className="select-card__icon h-6 w-6" aria-hidden />
          <span className="select-card__title text-sm text-ink">{label}</span>
        </label>
      ))}
    </fieldset>
  );
}
