import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type TouchEvent,
} from "react";
import type { DinnerDrop } from "~/lib/dinner-planning";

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
    let shiftTimer = 0;
    let shifted = false;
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
      gap = rows[1]!.top - rows[0]!.bottom;
      scrollStart = window.scrollY;
      grid.style.setProperty("--pickup-row", String(from + 1));
      lifted.dataset.lifted = "";
      suppressClick.current = true;
      preview();
    }, 400);

    function shift(next: DinnerDrop) {
      shifted = true;
      setInsertion(next);
      const { to } = next;
      const distance = rows[from]!.height + gap;
      const down = to > from;
      for (let i = Math.min(from, to); i <= Math.max(from, to); i++) {
        if (i !== from)
          cards[i]!.style.translate = `0 ${down ? -distance : distance}px`;
      }
      const top = down ? rows[to]!.bottom - rows[from]!.height : rows[to]!.top;
      lifted.style.translate = `0 ${top - rows[from]!.top}px`;
    }

    function resetPreview() {
      clearTimeout(shiftTimer);
      grid.dataset.dragging = "";
      grid.style.removeProperty("--gap-top");
      if (shifted) {
        setInsertion(undefined);
        shifted = false;
        for (const card of cards) card.style.removeProperty("translate");
      }
      if (drop) delete cards[drop.to]!.dataset.drop;
    }

    function markTarget(next: DinnerDrop) {
      resetPreview();
      drop = next;
      if (next.to === from) return;
      if (next.mode === "swap") {
        const target = cards[next.to]!;
        target.dataset.drop = target.querySelector("[data-meal]")
          ? "Swap"
          : "Move";
        return;
      }
      const row = rows[next.to]!;
      const edge = next.to < from ? row.top - gap / 2 : row.bottom + gap / 2;
      grid.dataset.dragging = "insert";
      grid.style.setProperty("--gap-top", `${edge - rows[0]!.top}px`);
    }

    function preview() {
      const offset = window.scrollY - scrollStart;
      const y = point.clientY + offset;
      const next = destination(rows, from, {
        clientX: point.clientX,
        clientY: y,
      });
      if (next.to !== drop?.to || next.mode !== drop.mode) markTarget(next);
      if (shifted) return;

      // Mark a gap immediately, but only shift the cards once the finger settles.
      if (next.mode === "insert" && next.to !== from) {
        clearTimeout(shiftTimer);
        shiftTimer = window.setTimeout(() => shift(next), 150);
      }

      // Keep the target visible under the fingertip.
      const row = rows[from]!;
      const top = Math.max(offset + 6, y - row.height - 34);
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
      if (save) preview();
      resetPreview();
      delete grid.dataset.dragging;
      grid.style.removeProperty("--pickup-row");
      delete lifted.dataset.lifted;
      lifted.style.removeProperty("translate");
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
