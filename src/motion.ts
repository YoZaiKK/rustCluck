import { useLayoutEffect, useRef } from "react";
import { flushSync } from "react-dom";

function motionAllowed() {
  return !document.hidden && window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches;
}

// React replaces pages immediately. Let CSS animate the old and new pictures
// without keeping two copies of the controls (or their timers) mounted.
export function changeView(update: () => void, type: "screen" | "form" | "notice" = "form") {
  if (
    !motionAllowed() ||
    !document.startViewTransition ||
    !CSS.supports("selector(:active-view-transition-type(screen))")
  ) {
    update();
    return;
  }
  const transition = document.startViewTransition({
    types: [type],
    update: () => flushSync(update),
  });
  // A second interaction or a window resize can skip the animation.
  void transition.ready.catch(() => {});
}

// Grid placement changes discretely when controls move below the clock.
// Measure only on layout changes, then let CSS ease from the previous centers.
export function useStageMotion() {
  const stage = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const root = stage.current;
    if (!root || !window.ResizeObserver) return;
    const previous = new WeakMap<HTMLElement, { x: number; y: number }>();
    function measure() {
      if (!root) return;
      const controls = root.querySelectorAll<HTMLElement>(
        ":scope > nav, :scope > .close-button, :scope > .clock-container, :scope > .panel:not([hidden])"
      );
      const positions = Array.from(controls, (el) => ({
        el,
        x: el.offsetLeft + (el.offsetWidth - root.offsetWidth) / 2,
        y: el.offsetTop + (el.offsetHeight - root.offsetHeight) / 2,
      }));
      const move = motionAllowed() && !document.activeViewTransition;
      for (const { el, x, y } of positions) {
        const old = previous.get(el);
        previous.set(el, { x, y });
        if (!old || !move) continue;
        const dx = old.x - x;
        const dy = old.y - y;
        if (Math.max(Math.abs(dx), Math.abs(dy)) < 16) continue;
        el.style.setProperty("--from-x", dx + "px");
        el.style.setProperty("--from-y", dy + "px");
        el.classList.add("relocating");
      }
    }
    function finish(e: AnimationEvent) {
      if (e.animationName !== "relocate" || !(e.target instanceof HTMLElement)) return;
      e.target.classList.remove("relocating");
      e.target.style.removeProperty("--from-x");
      e.target.style.removeProperty("--from-y");
    }
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    root.addEventListener("animationend", finish);
    root.addEventListener("animationcancel", finish);
    return () => {
      observer.disconnect();
      root.removeEventListener("animationend", finish);
      root.removeEventListener("animationcancel", finish);
    };
  }, []);
  return stage;
}
