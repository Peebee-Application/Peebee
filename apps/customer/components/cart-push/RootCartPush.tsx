"use client";

import type { ReactNode } from "react";
import { useCart } from "../../lib/cart";
import { CartPushProvider } from "./CartPushReveal";

/** App-wide add-to-cart push for every Buy-cart surface. Eat screens mount their own provider over the food cart. */
export function RootCartPush({ children }: { children: ReactNode }) {
  const cart = useCart();
  return (
    <CartPushProvider lines={cart.items.map((row) => ({ key: row.id, name: row.title, unitPrice: row.price, quantity: row.quantity, choiceNames: row.variantTitle ? [row.variantTitle] : [], imageUrl: row.imageUrl }))}>
      {children}
    </CartPushProvider>
  );
}
