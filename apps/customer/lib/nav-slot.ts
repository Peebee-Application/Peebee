"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

/**
 * A screen can hand the bottom nav its own right-hand content: a Group's own menu (Chat, Posts, Members…)
 * or the floating chat composer. The nav keeps its back button on the left and renders this content in
 * place of its module links. A primary action (useRegisterNavPrimaryAction) still wins over it, so sheets
 * keep their gold action button. Stacking matches the primary action: the most recently activated slot,
 * or the higher priority, wins; clearing restores the previous one.
 */
type Slot = { node: ReactNode | null; seq: number; priority: number };

const slots = new Map<number, Slot>();
let nextId = 1;
let nextSeq = 1;
let current: ReactNode | null = null;
const listeners = new Set<() => void>();

function recompute() {
  let best: Slot | null = null;
  for (const slot of slots.values()) {
    if (slot.node != null && (!best || slot.priority > best.priority || (slot.priority === best.priority && slot.seq > best.seq))) best = slot;
  }
  const next = best?.node ?? null;
  if (next !== current) {
    current = next;
    listeners.forEach((l) => l());
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The content the bottom nav should show on its right, or null for the normal menu. */
export function useNavSlot(): ReactNode | null {
  return useSyncExternalStore(subscribe, () => current, () => null);
}

/** Shows `node` in the bottom nav while the calling component is mounted (pass null to clear). */
export function useRegisterNavSlot(node: ReactNode | null, priority = 0) {
  const idRef = useRef<number | null>(null);
  if (idRef.current === null) idRef.current = nextId++;

  useEffect(() => {
    const id = idRef.current!;
    return () => {
      slots.delete(id);
      recompute();
    };
  }, []);

  // Runs after every render so the nav always shows the latest element (its handlers close over fresh state).
  useLayoutEffect(() => {
    const id = idRef.current!;
    const prev = slots.get(id);
    const seq = node == null ? prev?.seq ?? 0 : prev?.node != null ? prev.seq : nextSeq++;
    slots.set(id, { node, seq, priority });
    recompute();
  });
}
