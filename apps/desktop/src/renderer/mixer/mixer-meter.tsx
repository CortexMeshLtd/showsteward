/** A level bar of the mixer, and what keeps them all going (meters.ts). Hidden from screen readers: it moves all the time and says nothing. */
import { useEffect, useRef, useState, useSyncExternalStore, type ReactElement, type RefObject } from "react";
import { useBridge } from "../bridge.js";
import { lessMotion } from "../less-motion.js";
import { createMeters, type Meters } from "./meters.js";

/** One for a page or a panel, for as long as it is on screen. */
export function useMeters(): Meters {
  const bridge = useBridge();
  const [meters] = useState(() =>
    createMeters({
      follow: (take) => bridge.subscribe("mixer.levels", take),
      now: () => performance.now(),
      frame: (draw) => {
        const id = requestAnimationFrame(draw);
        return () => cancelAnimationFrame(id);
      },
      later: (run, ms) => {
        const id = setTimeout(run, ms);
        return () => clearTimeout(id);
      },
      still: lessMotion,
    }),
  );
  useEffect(() => {
    const look = (): void => meters.shown(document.visibilityState !== "hidden");
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [meters]);
  return meters;
}

/** The streamer is talking now, as the levels say it. */
export const useTalking = (meters: Meters): boolean => useSyncExternalStore(meters.onTalking, meters.talking);

/** Follows the levels while an element is in sight: folded away or scrolled out of sight, it doesn't. */
function useInSight(meters: Meters, element: RefObject<HTMLElement | null>, id: string, draw: (el: HTMLElement, level01: number) => void): void {
  useEffect(() => {
    const el = element.current;
    if (!el) return;
    let off: (() => void) | null = null;
    const seen = new IntersectionObserver((entries) => {
      const here = entries.at(-1)!.isIntersecting;
      if (here && !off) off = meters.add(id, (level01) => draw(el, level01));
      else if (!here && off) {
        off();
        off = null;
      }
    });
    seen.observe(el);
    return () => {
      seen.disconnect();
      off?.();
    };
  }, [meters, element, id, draw]);
}

/** The colours belong to the whole length, so the bar is uncovered rather than stretched. */
const uncover = (el: HTMLElement, level01: number): void => {
  el.style.clipPath = `inset(0 ${((1 - level01) * 100).toFixed(1)}% 0 0 round 3px)`;
};
const nothing = (): void => undefined;

/** For words that follow the streamer's talking where there may be no bar (D-59's foot, on You). */
export const useTalkingInSight = (meters: Meters, element: RefObject<HTMLElement | null>): boolean => {
  useInSight(meters, element, "", nothing);
  return useTalking(meters);
};

export function Meter({ meters, id }: { meters: Meters; id: string }): ReactElement {
  const bar = useRef<HTMLElement>(null);
  useInSight(meters, bar, id, uncover);
  return (
    <span className="mx-meter" aria-hidden="true">
      <i ref={bar} />
    </span>
  );
}
