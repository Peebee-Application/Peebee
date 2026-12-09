import type { MenuItemOption } from "@peebee/shared";

/** Height of the header strip the lifted paper may rise up to (px). */
export const PAPER_HEADER_GAP = 72;
/** The paper never goes below its resting place, so its bottom can never slip out under the nav bar. */

/**
 * Maps a raw drag distance to a paper lift. The paper follows the finger 1:1 for most of the
 * way, then resists more and more (a rubber band) and never goes past `max`.
 */
export function rubberBand(raw: number, max: number): number {
  if (max <= 0) return 0;
  if (raw <= 0) return 0;
  const soft = max * 0.62;
  if (raw <= soft) return raw;
  const room = max - soft;
  return soft + room * (1 - Math.exp(-(raw - soft) / room));
}

/** Gap kept below the last line of the description / ingredients / reviews when the paper is fully pulled up (px). */
export const PAPER_PULLUP_PAD = 40;

export type PullUpInput = {
  /** Bottom of the paper's content, measured at the current lift (viewport px). */
  contentBottom: number;
  /** Current lift of the paper (px). */
  lift: number;
  /** Top of the bottom nav bar (viewport px). */
  navTop: number;
  /** Top of the paper at rest, including its zigzag (viewport px). */
  paperRestTop: number;
  /** Highest the paper's top may rise: just under the header strip (viewport px). */
  topLimit: number;
  pad?: number;
};

/**
 * How far the paper may rise. The fully raised position puts the end of the content
 * PAPER_PULLUP_PAD above the nav bar. If the paper would have to rise past the header for that,
 * the paper stops at `topLimit` and the rest is covered by scrolling the content inside the paper.
 */
export function pullUpRange({ contentBottom, lift, navTop, paperRestTop, topLimit, pad = PAPER_PULLUP_PAD }: PullUpInput): { paperMax: number; innerMax: number } {
  const wanted = Math.max(0, contentBottom + lift - (navTop - pad));
  const room = Math.max(0, paperRestTop - topLimit);
  const paperMax = Math.min(wanted, room);
  return { paperMax, innerMax: wanted - paperMax };
}

/**
 * Drag distance to pull distance. 1:1 until the end stop `total`; pulling further only adds a
 * small rubber-band give (at most PAPER_OVERSHOOT) so the stop feels soft but is never passed.
 */
export const PAPER_OVERSHOOT = 2;
export function followPull(raw: number, total: number): number {
  if (raw <= 0) return 0;
  if (raw <= total) return raw;
  return total + PAPER_OVERSHOOT * (1 - Math.exp(-(raw - total) / (PAPER_OVERSHOOT * 3)));
}

/** Splits a pull into the paper's own lift (up to `paperMax`) and the content's inner scroll after that. */
export function splitPull(value: number, paperMax: number): { paper: number; inner: number } {
  const v = Math.max(0, value);
  return { paper: Math.min(v, paperMax), inner: Math.max(0, v - paperMax) };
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

/** Gap between the Quantity row and the details' dashed divider, and how much of the details peek above the nav bar (px). */
export const PAPER_QTY_GAP = 14;
export const PAPER_PEEK = 11;
/** The smallest the dish photo may shrink to when a dish has very many option groups (px). */
export const PAPER_MIN_PHOTO = 104;
const PAPER_TOOTH = 10;

export type PaperFitInput = {
  /** Top edge of the bottom nav bar, measured from the top of the screen area (px). */
  navTop: number;
  /** Where the photo stage starts when it is not nudged (px). */
  stageTop: number;
  /** Distance from the paper's top (zigzag peaks) to the bottom of the Quantity row (px). */
  quantityBottom: number;
  /** Widest the square photo may be (px). */
  stageWidth: number;
};

export type PaperFit = {
  /** Where the zigzag peaks sit (px from the top). */
  paperTop: number;
  /** The paper's resting offset: the straight part below the teeth begins here. */
  rest: number;
  /** Side of the square photo. */
  square: number;
  /** How far the photo stage is pushed down so a narrow-capped photo stays centred in the free space. */
  nudge: number;
  /** False when so many option groups need the room that the photo hit its minimum size. */
  fits: boolean;
};

/**
 * The receipt shows a "short" paper: the Quantity row is the last thing above the nav bar, with a small gap and then
 * a thin slice of the details peeking. The photo takes whatever height that frees up.
 */
export function fitPaper(input: PaperFitInput): PaperFit {
  const wanted = input.navTop - PAPER_QTY_GAP - PAPER_PEEK - input.quantityBottom;
  const maxSquare = wanted - PAPER_TOOTH - input.stageTop;
  if (maxSquare < PAPER_MIN_PHOTO) {
    const paperTop = input.stageTop + PAPER_MIN_PHOTO + PAPER_TOOTH;
    return { paperTop, rest: paperTop + PAPER_TOOTH, square: PAPER_MIN_PHOTO, nudge: 0, fits: false };
  }
  const square = Math.min(maxSquare, Math.max(PAPER_MIN_PHOTO, input.stageWidth));
  return {
    paperTop: wanted,
    rest: wanted + PAPER_TOOTH,
    square: Math.round(square),
    nudge: Math.max(0, Math.floor((maxSquare - square) / 2)),
    fits: true,
  };
}

/** Menus with more than this many options lay their options out in two columns so they stay short. */
export const MENU_GRID_FROM = 5;
export function menuColumns(optionCount: number): 1 | 2 {
  return optionCount >= MENU_GRID_FROM ? 2 : 1;
}

export type PillSummary =
  | { kind: "choose" }
  | { kind: "none" }
  | { kind: "value"; name: string; more: number };

/** What the small pill on an option line shows: the pick, "Name +n" for several, "Choose" for a missing required pick, else "None". */
export function pillSummary(option: Pick<MenuItemOption, "required" | "choices">, selectedIds: string[]): PillSummary {
  const picked = option.choices.filter((choice) => selectedIds.includes(choice.id));
  if (picked.length === 0) return option.required ? { kind: "choose" } : { kind: "none" };
  return { kind: "value", name: picked[0].name, more: picked.length - 1 };
}

export type MenuPlacementInput = {
  pill: { top: number; bottom: number };
  menuHeight: number;
  /** The area the menu may use: below the header, above the nav bar. */
  bounds: { top: number; bottom: number };
  gap?: number;
};
export type MenuPlacement = { dir: "down" | "up"; top: number; maxHeight: number };

/** Opens below the pill when it fits, flips up when it doesn't, and as a last resort caps its height so it scrolls instead of being clipped. */
export function placeMenu({ pill, menuHeight, bounds, gap = 6 }: MenuPlacementInput): MenuPlacement {
  const below = bounds.bottom - (pill.bottom + gap);
  const above = pill.top - gap - bounds.top;
  if (menuHeight <= below) return { dir: "down", top: pill.bottom + gap, maxHeight: below };
  if (menuHeight <= above) return { dir: "up", top: pill.top - gap - menuHeight, maxHeight: above };
  if (below >= above) return { dir: "down", top: pill.bottom + gap, maxHeight: Math.max(0, below) };
  const height = Math.max(0, above);
  return { dir: "up", top: pill.top - gap - height, maxHeight: height };
}
