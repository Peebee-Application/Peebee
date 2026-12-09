import type { MenuItemOption } from "@peebee/shared";

/** Height of the header strip the lifted paper may rise up to (px). */
export const PAPER_HEADER_GAP = 72;
/** How far the paper may be pulled below its resting place (px). */
export const PAPER_PULL_DOWN = 28;

/**
 * Maps a raw drag distance to a paper lift. The paper follows the finger 1:1 for most of the
 * way, then resists more and more (a rubber band) and never goes past `max`.
 */
export function rubberBand(raw: number, max: number): number {
  if (max <= 0) return 0;
  if (raw < 0) return -PAPER_PULL_DOWN * (1 - Math.exp(raw / (PAPER_PULL_DOWN * 2.2)));
  const soft = max * 0.62;
  if (raw <= soft) return raw;
  const room = max - soft;
  return soft + room * (1 - Math.exp(-(raw - soft) / room));
}

export type PaperSpring = { lift: number; velocity: number };

/**
 * One step of the gentle spring that brings the paper back to rest (lift 0). Slightly under-damped
 * so it settles with a soft hint of bounce. `dt` is in seconds.
 */
export function springStep(state: PaperSpring, dt: number, stiffness = 150, damping = 21): PaperSpring {
  const step = Math.min(dt, 1 / 30);
  const acceleration = -stiffness * state.lift - damping * state.velocity;
  const velocity = state.velocity + acceleration * step;
  return { lift: state.lift + velocity * step, velocity };
}

export function springSettled(state: PaperSpring): boolean {
  return Math.abs(state.lift) < 0.25 && Math.abs(state.velocity) < 4;
}

/** A required-or-optional two-choice "Size" / "Portion" option the dish already has, if any. */
export function findSizeOption(options: MenuItemOption[]): MenuItemOption | null {
  return options.find((option) => !option.multi_select && option.choices.length === 2 && /\b(size|portion)\b/i.test(option.name)) ?? null;
}
