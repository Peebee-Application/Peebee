"use client";

import { createElement, useEffect, useLayoutEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

/**
 * A screen can hand the bottom nav its own right-hand content: a Group's own menu (Chat, Posts, Members…)
 * or the floating chat composer. The nav keeps its back button on the left and renders this content in
 * place of its module links. A primary action (useRegisterNavPrimaryAction) still wins over it, so sheets
 * keep their gold action button. Stacking matches the primary action: the most recently activated slot,
 * or the higher priority, wins; clearing restores the previous one.
 *
 * Two stores keep this loop-free: which slot wins changes rarely and is what the nav subscribes to; the
 * winning slot's content changes on every render of its screen and only re-renders the small outlet.
 */
type Slot = { node: ReactNode | null; seq: number; priority: number };

const slots = new Map<number, Slot>();
let nextId = 1;
let nextSeq = 1;
let winner: number | null = null;
const winnerListeners = new Set<() => void>();
const contentListeners = new Map<number, Set<() => void>>();
const outlets = new Map<number, ReactNode>();

function recompute() {
  let bestId: number | null = null;
  let best: Slot | null = null;
  for (const [id, slot] of slots) {
    if (slot.node != null && (!best || slot.priority > best.priority || (slot.priority === best.priority && slot.seq > best.seq))) {
      best = slot;
      bestId = id;
    }
  }
  if (bestId !== winner) {
    winner = bestId;
    winnerListeners.forEach((l) => l());
  }
}

function notifyContent(id: number) {
  contentListeners.get(id)?.forEach((l) => l());
}

function subscribeWinner(listener: () => void) {
  winnerListeners.add(listener);
  return () => winnerListeners.delete(listener);
}

function SlotOutlet({ id }: { id: number }) {
  const node = useSyncExternalStore(
    (listener) => {
      const set = contentListeners.get(id) ?? new Set<() => void>();
      set.add(listener);
      contentListeners.set(id, set);
      return () => {
        set.delete(listener);
        if (!set.size) contentListeners.delete(id);
      };
    },
    () => slots.get(id)?.node ?? null,
    () => null,
  );
  return node as never;
}

function outletFor(id: number): ReactNode {
  let el = outlets.get(id);
  if (!el) {
    el = createElement(SlotOutlet, { id });
    outlets.set(id, el);
  }
  return el;
}

/** The content the bottom nav should show on its right, or null for the normal menu. */
export function useNavSlot(): ReactNode | null {
  const id = useSyncExternalStore(subscribeWinner, () => winner, () => null);
  return id == null ? null : outletFor(id);
}

/** Shows `node` in the bottom nav while the calling component is mounted (pass null to clear). */
export function useRegisterNavSlot(node: ReactNode | null, priority = 0) {
  const idRef = useRef<number | null>(null);
  if (idRef.current === null) idRef.current = nextId++;

  useEffect(() => {
    const id = idRef.current!;
    return () => {
      slots.delete(id);
      outlets.delete(id);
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
    if (prev?.node !== node) notifyContent(id);
  });
}
