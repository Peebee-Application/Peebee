/** Leave an empty cart out of checkout even if its venue is still on screen. */
export function foodCartCheckoutTarget(currentId: string, currentLines: number, other: { id: string; name: string; lines: readonly unknown[] } | null) {
  if (currentLines > 0) return { id: currentId, continueWith: undefined };
  if (other?.lines.length) return { id: other.id, continueWith: other.name };
  return null;
}
