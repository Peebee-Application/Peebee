"use client";

/**
 * Preserves in-progress form fields and scroll position across a login or
 * registration detour so a customer returns to the exact page with all of
 * their inputs intact.
 */

const DRAFT_KEY = "peebee_auth_page_draft";
const DRAFT_TTL_MS = 30 * 60 * 1000;
const RESTORE_WINDOW_MS = 2500;

const IGNORED_INPUT_TYPES = new Set(["password", "file", "hidden", "submit", "button", "image", "reset"]);
const AUTH_PATH_PREFIXES = ["/login", "/verify", "/forgot-password", "/activate"];

export interface DraftFieldEntry {
  tag: "input" | "textarea" | "select";
  type: string;
  id?: string;
  name?: string;
  draftKey?: string;
  placeholder?: string;
  ariaLabel?: string;
  radioValue?: string;
  index: number;
  value?: string;
  checked?: boolean;
}

export interface PageDraft {
  path: string;
  savedAt: number;
  scrollY: number;
  fields: DraftFieldEntry[];
}

export function isDraftablePath(path: string): boolean {
  if (!path.startsWith("/") || path.startsWith("//")) return false;
  const pathname = path.split(/[?#]/)[0] ?? path;
  return !AUTH_PATH_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

function normalizePath(path?: string): string {
  if (path) return path;
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

function isIgnoredElement(el: Element): boolean {
  if (el.closest(".account-gate, .account-blend, .account-screen")) return true;
  if ((el as HTMLInputElement).disabled) return true;
  if (el.tagName === "INPUT") {
    const type = ((el as HTMLInputElement).type || "text").toLowerCase();
    if (IGNORED_INPUT_TYPES.has(type)) return true;
  }
  return false;
}

function readControls(root: ParentNode): Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> {
  const list = root.querySelectorAll("input, textarea, select");
  const controls: Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement> = [];
  for (const el of Array.from(list)) {
    if (!isIgnoredElement(el)) {
      controls.push(el as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement);
    }
  }
  return controls;
}

export function snapshotFormControls(root: ParentNode): DraftFieldEntry[] {
  const controls = readControls(root);
  const counters = new Map<string, number>();
  const entries: DraftFieldEntry[] = [];

  for (const el of controls) {
    const tag = el.tagName.toLowerCase() as "input" | "textarea" | "select";
    const type = tag === "input" ? ((el as HTMLInputElement).type || "text").toLowerCase() : tag;
    const bucketKey = `${tag}:${type}`;
    const index = counters.get(bucketKey) ?? 0;
    counters.set(bucketKey, index + 1);

    const isCheckable = tag === "input" && (type === "checkbox" || type === "radio");
    const entry: DraftFieldEntry = {
      tag,
      type,
      index,
      ...(el.id ? { id: el.id } : {}),
      ...(el.getAttribute("name") ? { name: el.getAttribute("name") ?? undefined } : {}),
      ...(el.getAttribute("data-draft-key") ? { draftKey: el.getAttribute("data-draft-key") ?? undefined } : {}),
      ...(el.getAttribute("placeholder") ? { placeholder: el.getAttribute("placeholder") ?? undefined } : {}),
      ...(el.getAttribute("aria-label") ? { ariaLabel: el.getAttribute("aria-label") ?? undefined } : {}),
    };

    if (isCheckable) {
      const input = el as HTMLInputElement;
      entry.checked = input.checked;
      if (type === "radio") entry.radioValue = input.value;
    } else {
      entry.value = el.value;
    }
    entries.push(entry);
  }

  return entries;
}

export function capturePageDraft(path?: string): PageDraft | null {
  if (typeof window === "undefined" || typeof document === "undefined") return null;
  const targetPath = normalizePath(path);
  if (!isDraftablePath(targetPath)) return null;
  const fields = snapshotFormControls(document);
  const draft: PageDraft = {
    path: targetPath,
    savedAt: Date.now(),
    scrollY: Math.max(0, Math.round(window.scrollY || 0)),
    fields,
  };
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // ignore quota/private mode errors
  }
  return draft;
}

export function readPageDraft(path: string, now = Date.now()): PageDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PageDraft>;
    if (!parsed || typeof parsed.path !== "string" || !Array.isArray(parsed.fields)) return null;
    if (typeof parsed.savedAt !== "number" || now - parsed.savedAt > DRAFT_TTL_MS) {
      sessionStorage.removeItem(DRAFT_KEY);
      return null;
    }
    if (parsed.path !== path) return null;
    return {
      path: parsed.path,
      savedAt: parsed.savedAt,
      scrollY: typeof parsed.scrollY === "number" ? parsed.scrollY : 0,
      fields: parsed.fields as DraftFieldEntry[],
    };
  } catch {
    return null;
  }
}

export function clearPageDraft(): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  const proto =
    el.tagName === "TEXTAREA"
      ? HTMLTextAreaElement.prototype
      : el.tagName === "SELECT"
        ? HTMLSelectElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, value);
  else el.value = value;
}

function setNativeChecked(el: HTMLInputElement, checked: boolean): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "checked")?.set;
  if (setter) setter.call(el, checked);
  else el.checked = checked;
}

export function applyDraftEntry(
  el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  entry: DraftFieldEntry,
): boolean {
  const isCheckable = entry.tag === "input" && (entry.type === "checkbox" || entry.type === "radio");
  if (isCheckable) {
    const input = el as HTMLInputElement;
    if (typeof entry.checked !== "boolean") return false;
    if (input.checked === entry.checked) return true;
    setNativeChecked(input, entry.checked);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  }
  if (typeof entry.value !== "string") return false;
  if (el.value === entry.value) return true;
  setNativeValue(el, entry.value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

function findMatchingControl(
  controls: Array<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>,
  entry: DraftFieldEntry,
  used: Set<Element>,
): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null {
  const candidates = controls.filter((el) => {
    if (used.has(el)) return false;
    const tag = el.tagName.toLowerCase();
    if (tag !== entry.tag) return false;
    const type = tag === "input" ? ((el as HTMLInputElement).type || "text").toLowerCase() : tag;
    if (type !== entry.type) return false;
    if (entry.type === "radio" && entry.radioValue !== undefined && (el as HTMLInputElement).value !== entry.radioValue) {
      return false;
    }
    return true;
  });

  if (entry.draftKey) {
    const hit = candidates.find((el) => el.getAttribute("data-draft-key") === entry.draftKey);
    if (hit) return hit;
  }
  if (entry.id) {
    const hit = candidates.find((el) => el.id === entry.id);
    if (hit) return hit;
  }
  if (entry.name) {
    const hit = candidates.find((el) => el.getAttribute("name") === entry.name);
    if (hit) return hit;
  }
  if (entry.ariaLabel) {
    const hit = candidates.find((el) => el.getAttribute("aria-label") === entry.ariaLabel);
    if (hit) return hit;
  }
  if (entry.placeholder) {
    const hit = candidates.find((el) => el.getAttribute("placeholder") === entry.placeholder);
    if (hit) return hit;
  }
  return candidates[entry.index] ?? null;
}

/**
 * Restores a saved page draft for `path` (if one exists) once its controls
 * mount, updating React controlled inputs via native setters + bubbling events.
 */
export function restorePageDraft(path?: string): () => void {
  if (typeof window === "undefined" || typeof document === "undefined") return () => {};
  const targetPath = normalizePath(path);
  const draft = readPageDraft(targetPath);
  if (!draft) return () => {};

  const restoredIndices = new Set<number>();
  let scrolled = false;

  const attempt = () => {
    const controls = readControls(document);
    const used = new Set<Element>();

    draft.fields.forEach((entry, idx) => {
      if (restoredIndices.has(idx)) return;
      const match = findMatchingControl(controls, entry, used);
      if (match) {
        used.add(match);
        applyDraftEntry(match, entry);
        restoredIndices.add(idx);
      }
    });

    if (!scrolled && draft.scrollY > 0) {
      scrolled = true;
      window.scrollTo({ top: draft.scrollY, behavior: "auto" });
    }

    if (restoredIndices.size >= draft.fields.length) {
      clearPageDraft();
      cleanup();
    }
  };

  let observer: MutationObserver | null = null;
  let timer: number | null = null;
  let frame: number | null = null;

  const cleanup = () => {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (frame !== null) {
      window.cancelAnimationFrame(frame);
      frame = null;
    }
  };

  frame = window.requestAnimationFrame(() => {
    attempt();
    if (restoredIndices.size < draft.fields.length && typeof MutationObserver !== "undefined") {
      observer = new MutationObserver(() => attempt());
      observer.observe(document.body, { childList: true, subtree: true });
      timer = window.setTimeout(() => {
        clearPageDraft();
        cleanup();
      }, RESTORE_WINDOW_MS);
    }
  });

  return cleanup;
}
