/** How far the dish screen lifts to uncover the cart after Add to cart, and how long it stays up. */
export const CART_REVEAL_LIFT = 380;
export const CART_REVEAL_MS = 2500;

export type RevealLine = { key: string; quantity: number };

/**
 * The line an add just touched: a new line, or the one whose quantity went up. Null when nothing changed
 * (for example the add was held back by the "switch restaurant" question).
 */
export function findAddedLine<T extends RevealLine>(before: readonly RevealLine[], after: readonly T[]): T | null {
  const previous = new Map(before.map((line) => [line.key, line.quantity]));
  return after.find((line) => !previous.has(line.key)) ?? after.find((line) => line.quantity > (previous.get(line.key) ?? 0)) ?? null;
}

/** The reveal shows the touched line first, then the rest, newest first. */
export function revealOrder<T extends RevealLine>(lines: readonly T[], addedKey: string | null): T[] {
  const rest = lines.filter((line) => line.key !== addedKey).reverse();
  const added = lines.find((line) => line.key === addedKey);
  return added ? [added, ...rest] : rest;
}

/** Concentric corners: an inner shape nested at an even inset follows the outer curve. */
export function concentricRadius(outerRadius: number, inset: number): number {
  return Math.max(0, outerRadius - inset);
}
