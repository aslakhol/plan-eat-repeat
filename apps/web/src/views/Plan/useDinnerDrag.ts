import { useEffect, useRef, type MouseEvent, type TouchEvent } from "react";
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

export function useDinnerDrag(
  onDrop: (drop: DinnerDrop) => void,
  disabled: boolean,
) {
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
    const lifted = button?.querySelector<HTMLElement>("[data-meal]");
    if (!lifted || !button) return;
    const liftedStyle = lifted.style;
    let cards: HTMLButtonElement[] = [];
    let from = 0;
    let snapTimer = 0;
    const controller = new AbortController();
    const options = { signal: controller.signal };
    let rows: DOMRect[] = [];
    let drop: DinnerDrop | undefined;
    let frame = 0;
    let point = startPoint;
    let scrollStart = 0;

    const timer = window.setTimeout(() => {
      cards = Array.from(grid.querySelectorAll("button"));
      from = cards.indexOf(button);
      if (from < 0) return finish(false);
      rows = cards.map((card) => card.getBoundingClientRect());
      scrollStart = window.scrollY;
      grid.dataset.dragging = "";
      button.dataset.lifted = "";
      suppressClick.current = true;
      preview();
    }, 400);

    function preview() {
      const offset = window.scrollY - scrollStart;
      const y = point.clientY + offset;
      clearTimeout(snapTimer);
      liftedStyle.translate = `0 ${y - startPoint.clientY}px`;
      const next = destination(rows, from, {
        clientX: point.clientX,
        clientY: y,
      });
      // Settle into the preview slot once the finger pauses over a gap.
      if (next.to !== from) {
        snapTimer = window.setTimeout(() => {
          liftedStyle.translate = `0 ${rows[next.to]!.top - rows[from]!.top}px`;
        }, 120);
      }
      if (next.to === drop?.to && next.mode === drop.mode) return;
      drop = next;
      reorderDays(cards, next).forEach((card, i) => {
        const original = cards.indexOf(card);
        const meal = card.querySelector<HTMLElement>("[data-meal]");
        if (meal && card !== button) {
          meal.style.translate =
            "0 " + (rows[i]!.top - rows[original]!.top) + "px";
        }
        delete card.dataset.drop;
        delete card.dataset.gap;
      });
      const target = cards[next.to]!;
      if (next.mode === "insert" && next.to !== from) {
        target.dataset.gap = next.to < from ? "before" : "after";
      }
      target.dataset.drop =
        next.to === from
          ? ""
          : next.mode === "swap" && target.querySelector("[data-meal]")
            ? "Swap"
            : "Move";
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
      if (save) preview();
      clearTimeout(snapTimer);
      delete grid.dataset.dragging;
      for (const card of cards) {
        delete card.dataset.drop;
        delete card.dataset.gap;
        delete card.dataset.lifted;
        card
          .querySelector<HTMLElement>("[data-meal]")
          ?.style.removeProperty("translate");
      }
      if (save && drop.to !== from) onDrop(drop);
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
  };
}
