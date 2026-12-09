"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import type { MenuItemOption } from "@peebee/shared";
import { menuColumns, pillSummary, placeMenu } from "../../lib/dish-paper";
import { useTranslate } from "../../lib/i18n";

/**
 * The option groups of a dish as compact lines: the group name on the left and the current pick on the right as a small
 * pill. Tapping a pill opens a mini dropdown anchored to it. Single-choice groups pick one and close; multi-choice groups
 * show a toggle per option and stay open until the person taps outside. The menu is drawn above the paper so the
 * zigzag never clips it, flips upward when there is no room below, and scrolls inside itself as a last resort.
 */
export function DishOptionLines({ options, selected, onPick, openId, onOpenChange }: {
  options: MenuItemOption[];
  selected: Record<string, string[]>;
  onPick: (option: MenuItemOption, choiceId: string) => void;
  openId: string | null;
  onOpenChange: (id: string | null) => void;
}) {
  const t = useTranslate();
  const pillRefs = useRef(new Map<string, HTMLButtonElement>());
  const menuRef = useRef<HTMLDivElement | null>(null);
  const openOption = options.find((option) => option.id === openId) ?? null;
  const columns = openOption ? menuColumns(openOption.choices.length) : 1;
  // The menu is drawn in the screen root (above the paper), found once something is open, i.e. only in the browser.
  const host = openOption && typeof document !== "undefined" ? document.querySelector<HTMLElement>(".menu-item-detail-page__content") : null;

  // Placed by hand on the DOM once per opening (the menu keeps its spot while options are toggled).
  useLayoutEffect(() => {
    if (!openId || !host) return;
    const place = () => {
      const pill = pillRefs.current.get(openId);
      const menu = menuRef.current;
      if (!pill || !menu) return;
      const hostRect = host.getBoundingClientRect();
      const pillRect = pill.getBoundingClientRect();
      const nav = host.querySelector<HTMLElement>(".menu-item-deck__footer .customer-nav-shell");
      const header = host.querySelector<HTMLElement>(".menu-item-floating-controls");
      const paperRect = host.querySelector<HTMLElement>(".menu-item-detail-card")?.getBoundingClientRect();
      const bottom = (nav?.getBoundingClientRect().top ?? hostRect.bottom) - 8;
      const top = (header?.getBoundingClientRect().bottom ?? hostRect.top + 60) + 8;
      menu.style.maxHeight = "none";
      const placed = placeMenu({ pill: { top: pillRect.top, bottom: pillRect.bottom }, menuHeight: menu.scrollHeight + 2, bounds: { top, bottom } });
      if (columns === 2 && paperRect) {
        // A grid menu spans the paper (14px inside its edges) so it reads as part of the paper.
        menu.style.left = `${paperRect.left + 14 - hostRect.left}px`;
        menu.style.width = `${paperRect.width - 28}px`;
      } else {
        menu.style.width = "";
        menu.style.left = `${Math.max(20, pillRect.right - hostRect.left - menu.offsetWidth)}px`;
      }
      menu.style.top = `${placed.top - hostRect.top}px`;
      menu.style.maxHeight = `${placed.maxHeight}px`;
      menu.dataset.dir = placed.dir;
      menu.dataset.placed = "true";
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [openId, host, columns]);

  useEffect(() => {
    if (!openId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { onOpenChange(null); pillRefs.current.get(openId)?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onOpenChange, openId]);

  const pillText = (option: MenuItemOption) => {
    const summary = pillSummary(option, selected[option.id] ?? []);
    if (summary.kind === "choose") return { text: t("restaurant_choose"), empty: true };
    if (summary.kind === "none") return { text: t("restaurant_none"), empty: false };
    return { text: summary.more > 0 ? `${summary.name} +${summary.more}` : summary.name, empty: false };
  };

  return (
    <>
      <div className="dish-lines">
        {options.map((option) => {
          const open = option.id === openId;
          const { text, empty } = pillText(option);
          return (
            <div className="dish-line" key={option.id}>
              <span className="dish-line__label">{option.name}</span>
              <button
                type="button"
                className="dish-line__pill"
                data-empty={empty ? "true" : undefined}
                data-open={open ? "true" : undefined}
                aria-haspopup="listbox"
                aria-expanded={open}
                ref={(node) => { if (node) pillRefs.current.set(option.id, node); else pillRefs.current.delete(option.id); }}
                onClick={() => onOpenChange(open ? null : option.id)}
              >
                <span>{text}</span>
                <ChevronDown size={16} strokeWidth={2.4} aria-hidden />
              </button>
            </div>
          );
        })}
      </div>
      {openOption && host && createPortal(
        <>
          <div className="dish-menu-backdrop" onPointerDown={(event) => { event.stopPropagation(); onOpenChange(null); }} onWheel={(event) => event.stopPropagation()} />
          <div
            ref={menuRef}
            className="dish-menu"
            data-columns={columns}
            role="listbox"
            aria-label={openOption.name}
            aria-multiselectable={openOption.multi_select ? true : undefined}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
          >
            {openOption.choices.map((choice) => {
              const active = (selected[openOption.id] ?? []).includes(choice.id);
              return (
                <button
                  key={choice.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className="dish-menu__option"
                  data-selected={active ? "true" : undefined}
                  onClick={() => {
                    onPick(openOption, choice.id);
                    if (!openOption.multi_select) onOpenChange(null);
                  }}
                >
                  <span className="dish-menu__name">{choice.name}</span>
                  {choice.price_delta > 0 && <span className="dish-menu__price">+{choice.price_delta.toLocaleString("en-UG")}</span>}
                  {!!openOption.multi_select && <span className="dish-menu__toggle" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </>,
        host,
      )}
    </>
  );
}
