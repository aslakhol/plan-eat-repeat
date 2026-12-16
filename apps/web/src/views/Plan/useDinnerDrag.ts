import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from "react";
import { flushSync } from "react-dom";
import { reorderDays, type DinnerDrop } from "~/lib/dinner-planning";

type Point = Pick<Touch, "clientX" | "clientY">;

function destination(rows: DOMRect[], from: number, point: Point): DinnerDrop {
  const { clientX: x, clientY: y } = point;
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  if (
    x >= first.left &&
    x <= first.right &&
    y >= first.top - 16 &&
    y <= last.bottom + 16
  ) {
    for (const [i, row] of rows.entries()) {
      if (y < row.top + 16)
        return { from, to: i > from ? i - 1 : i, mode: "insert" };
      if (y <= row.bottom - 16) return { from, to: i, mode: "swap" };
    }
    return { from, to: rows.length - 1, mode: "insert" };
  }
  return { from, to: from, mode: "swap" };
}

// The grid is keyed by date. Match each dinner's visible position to its new card.
function settleCards(
  cards: HTMLButtonElement[],
  drop: DinnerDrop,
  commit: () => void,
) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    commit();
    return;
  }

  const before = cards.map((card) => {
    const { backgroundColor, borderColor, boxShadow, rotate, scale } =
      getComputedStyle(card);
    return {
      rect: card.getBoundingClientRect(),
      backgroundColor,
      borderColor,
      boxShadow,
      rotate,
      scale,
    };
  });
  // Read both layouts before the browser can paint the unshifted week.
  flushSync(commit);
  const after = cards.map((card) => card.getBoundingClientRect());
  reorderDays(before, drop).forEach(({ rect, ...style }, i) => {
    const end = after[i]!;
    const dy = rect.top + rect.height / 2 - end.top - end.height / 2;
    const lifted = i === drop.to;
    const swapped = drop.mode === "swap" && i === drop.from;
    if (Math.abs(dy) < 2 && !lifted) return;
    const zIndex = lifted ? 3 : swapped ? 2 : 1;
    cards[i]!.animate(
      [
        { ...style, translate: `0 ${dy}px`, zIndex },
        { translate: "0 0", zIndex },
      ],
      { duration: swapped ? 400 : 320, easing: "cubic-bezier(.32,.1,.22,1)" },
    );
  });
}

export function useDinnerDrag(
  onDrop: (drop: DinnerDrop) => void,
  disabled: boolean,
) {
  const [insertion, setInsertion] = useState<DinnerDrop>();
  const cancel = useRef<() => void>(undefined);
  const suppressClick = useRef(false);
  useEffect(() => () => cancel.current?.(), []);

  function start(
    grid: HTMLElement,
    target: EventTarget,
    startPoint: Point,
    touch: boolean,
  ) {
    cancel.current?.();
    suppressClick.current = false;
    if (disabled || !(target instanceof Element)) return;
    const button = target.closest("button");
    if (!button?.querySelector("[data-meal]")) return;
    const lifted = button;
    let cards: HTMLButtonElement[] = [];
    let from = 0;
    let gap = 0;
    let snapTimer = 0;
    let snapped = false;
    let vacancy = 0;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let rows: DOMRect[] = [];
    let drop: DinnerDrop | undefined;
    let frame = 0;
    let point = startPoint;
    let scrollStart = 0;

    const timer = window.setTimeout(() => {
      cards = Array.from(grid.querySelectorAll("button"));
      from = cards.indexOf(lifted);
      if (from < 0) return finish(false);
      rows = cards.map((card) => card.getBoundingClientRect());
      vacancy = from;
      gap = rows[1]!.top - rows[0]!.bottom;
      scrollStart = window.scrollY;
      grid.style.setProperty("--pickup-row", String(from + 1));
      lifted.dataset.lifted = "";
      suppressClick.current = true;
      preview();
    }, 400);

    function moveVacancy(to: number) {
      if (to === vacancy) return;
      vacancy = to;
      grid.style.setProperty("--pickup-row", String(to + 1));
      setInsertion(to === from ? undefined : { from, to, mode: "insert" });
      const step = rows[from]!.height + gap;
      cards.forEach((card, i) => {
        if (i === from) return;
        const displacement =
          i > from && i <= to ? -step : i < from && i >= to ? step : 0;
        const translate = displacement ? `0 ${displacement}px` : "";
        if (card.style.translate !== translate)
          card.style.translate = translate;
      });
    }

    function clearMarker() {
      clearTimeout(snapTimer);
      snapped = false;
      grid.dataset.dragging = "";
      grid.style.removeProperty("--gap-top");
      if (drop) delete cards[drop.to]!.dataset.drop;
    }

    function markTarget(next: DinnerDrop) {
      clearMarker();
      drop = next;
      // Leave the hovered card in place. Only dinners already passed move.
      const direction = Math.sign(next.to - from);
      moveVacancy(next.mode === "insert" ? next.to : next.to - direction);
      if (next.to === from) return;
      if (next.mode === "swap") {
        cards[next.to]!.dataset.drop = "";
        return;
      }
      const row = rows[next.to]!;
      const edge = next.to < from ? row.top - gap / 2 : row.bottom + gap / 2;
      grid.dataset.dragging = "insert";
      grid.style.setProperty("--gap-top", `${edge - rows[0]!.top}px`);
    }

    function currentTarget() {
      return destination(rows, from, {
        clientX: point.clientX,
        clientY: point.clientY + window.scrollY - scrollStart,
      });
    }

    function preview() {
      const next = currentTarget();
      if (next.to !== drop?.to || next.mode !== drop.mode) markTarget(next);
      if (snapped) return;
      if (next.mode === "insert" && next.to !== from) {
        clearTimeout(snapTimer);
        snapTimer = window.setTimeout(() => {
          snapped = true;
          const top =
            next.to > from
              ? rows[next.to]!.bottom - rows[from]!.height
              : rows[next.to]!.top;
          lifted.style.translate = `0 ${top - rows[from]!.top}px`;
        }, 120);
      }
      // Keep the target visible under the fingertip.
      const row = rows[from]!;
      const top =
        Math.max(6, point.clientY - row.height - 34) +
        window.scrollY -
        scrollStart;
      lifted.style.translate = `0 ${top - row.top}px`;
    }

    function follow() {
      preview();
      const offset = window.scrollY - scrollStart;
      const bottom = window.innerHeight - 125;
      let speed = 0;
      if (point.clientY < 64 && rows[0]!.top < offset) speed = -7;
      if (
        point.clientY > bottom &&
        rows[rows.length - 1]!.bottom > bottom + offset
      )
        speed = 7;
      if (speed) {
        const before = window.scrollY;
        window.scrollBy(0, speed);
        if (window.scrollY !== before) frame = requestAnimationFrame(follow);
      }
    }

    function move(next: Point, event: Event) {
      if (!drop) {
        if (
          Math.hypot(
            next.clientX - startPoint.clientX,
            next.clientY - startPoint.clientY,
          ) > 8
        )
          finish(false);
        return;
      }
      event.preventDefault();
      point = next;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(follow);
    }

    function finish(save: boolean) {
      clearTimeout(timer);
      controller.abort();
      cancelAnimationFrame(frame);
      cancel.current = undefined;
      if (!drop) return;
      const result = currentTarget();
      const changed = save && result.to !== from;
      const commit = () => {
        clearMarker();
        moveVacancy(from);
        delete grid.dataset.dragging;
        grid.style.removeProperty("--pickup-row");
        delete lifted.dataset.lifted;
        lifted.style.removeProperty("translate");
        if (changed) onDrop(result);
      };
      if (save) settleCards(cards, result, commit);
      else commit();
    }
    cancel.current = () => finish(false);
    window.addEventListener("blur", cancel.current, options);
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key === "Escape") finish(false);
      },
      options,
    );
    if (touch) {
      grid.addEventListener(
        "touchmove",
        (e) => {
          if (e.touches.length !== 1 || !e.cancelable) return finish(false);
          move(e.touches[0]!, e);
        },
        { ...options, passive: false },
      );
      window.addEventListener("touchstart", cancel.current, {
        ...options,
        capture: true,
      });
      grid.addEventListener(
        "touchend",
        (e) => {
          if (drop) e.preventDefault();
          finish(true);
        },
        options,
      );
      grid.addEventListener("touchcancel", cancel.current, options);
    } else {
      window.addEventListener("mousemove", (e) => move(e, e), options);
      window.addEventListener("mouseup", () => finish(true), options);
    }
  }

  return {
    insertion,
    handlers: {
      onTouchStart(e: TouchEvent<HTMLDivElement>) {
        if (e.touches.length === 1)
          start(e.currentTarget, e.target, e.touches[0]!, true);
      },
      onMouseDown(e: MouseEvent<HTMLDivElement>) {
        if (e.button === 0) start(e.currentTarget, e.target, e, false);
      },
      onClickCapture(e: MouseEvent<HTMLDivElement>) {
        if (suppressClick.current && e.detail) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    },
  };
}
