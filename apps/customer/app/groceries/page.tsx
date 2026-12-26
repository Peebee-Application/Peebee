"use client";

import Link from "next/link";
import { Sparkles } from "lucide-react";
import { GroceryServiceCards } from "../../components/groceries/GroceryServiceCards";

/**
 * Groceries department landing page: directs customers cleanly to the three
 * independent nearby entity directories (Supermarkets, Grocery Shops, Markets)
 * with zero mixed product grid underneath.
 */
export default function GroceriesDepartmentPage() {
  return (
    <div className="mx-auto max-w-xl space-y-5 px-4 pb-28 pt-5" data-testid="groceries-hub">
      <div className="flex items-end justify-between gap-3">
        <h1 id="groceries-title" tabIndex={-1} className="page-title outline-none">Groceries</h1>
        <Link
          href="/shoplist"
          className="flex shrink-0 items-center gap-1.5 rounded-full bg-[rgb(var(--surface-muted))] px-3.5 py-2 text-xs font-semibold text-ink transition hover:text-gold"
        >
          <span>Quick List</span>
          <Sparkles className="h-3.5 w-3.5 text-gold" aria-hidden />
        </Link>
      </div>

      <GroceryServiceCards />

      <div className="space-y-2 rounded-[22px] border border-[var(--border-faint)] bg-[rgb(var(--surface-card))] p-4 text-xs text-ink-500">
        <p><strong className="text-ink">Supermarkets:</strong> Browse a verified supermarket branch with confirmed inventory and pricing.</p>
        <p><strong className="text-ink">Grocery Shops:</strong> Shop independent local grocery stores, produce stalls, and specialty sellers.</p>
        <p><strong className="text-ink">Markets:</strong> Pick a registered physical market and budget — your Peebee rider sources fresh produce on the ground and reconciles every line.</p>
      </div>
    </div>
  );
}
