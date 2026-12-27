"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ShoppingBag, Store, ShoppingBasket } from "lucide-react";
import { fetchGroceriesHome, type GrocerySettingsSummary } from "../../lib/groceries-api";

const SERVICE_CARDS = [
  {
    key: "supermarkets" as const,
    label: "Supermarkets",
    href: "/groceries/supermarkets",
    Icon: ShoppingBag,
    settingKey: "supermarketsEnabled" as const,
  },
  {
    key: "shops" as const,
    label: "Grocery Shops",
    href: "/groceries/shops",
    Icon: Store,
    settingKey: "shopsEnabled" as const,
  },
  {
    key: "markets" as const,
    label: "Markets",
    href: "/groceries/markets",
    Icon: ShoppingBasket,
    settingKey: "marketEnabled" as const,
  },
];

/**
 * Three equal service navigation cards matching main Peebee home Buy/Eat/Ride styling.
 * Placed directly below the Buy hero carousel and above product filters, and also
 * used on /groceries so there is one unified navigation system (never filter tabs).
 */
export function GroceryServiceCards({ heading }: { heading?: string }) {
  const [settings, setSettings] = useState<GrocerySettingsSummary | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    fetchGroceriesHome(ac.signal)
      .then((res) => setSettings(res.settings))
      .catch(() => {});
    return () => ac.abort();
  }, []);

  const visible = SERVICE_CARDS.filter((card) => (settings ? settings[card.settingKey] !== false : true));
  if (visible.length === 0) return null;

  return (
    <section className="my-3.5 px-1" aria-label="Groceries services">
      {heading && <h2 className="mb-2.5 text-base font-bold tracking-tight text-ink">{heading}</h2>}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        {visible.map(({ key, label, href, Icon }) => (
          <Link
            key={key}
            href={href}
            data-testid={`grocery-card-${key}`}
            className="flex min-h-[84px] min-w-0 flex-col items-center justify-center gap-2 rounded-[24px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] px-2.5 py-3 text-center shadow-[var(--shadow-card)] transition hover:shadow-[var(--shadow-card-hover)] focus-visible:outline focus-visible:outline-[3px] focus-visible:outline-offset-[3px] focus-visible:outline-gold active:scale-[0.98] sm:flex-row sm:justify-start sm:gap-3 sm:px-3.5 sm:text-left"
          >
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gold/15 text-ink">
              <Icon className="h-5 w-5" strokeWidth={2} aria-hidden />
            </span>
            <span className="text-[14px] font-bold leading-tight text-ink sm:text-[15px]">{label}</span>
          </Link>
        ))}
      </div>
    </section>
  );
}
