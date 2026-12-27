/** Small React hooks the deck's screens share: a ticking clock and the viewport's size. */
import { useEffect, useState } from "react";

/** Date.now(), refreshed every `ms` (the LIVE time, countdowns, a playing track). */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(timer);
  }, [ms]);
  return now;
}

/** The viewport's size, followed through resizes and rotation. */
export function useViewport(): { width: number; height: number } {
  const read = (): { width: number; height: number } => ({ width: window.innerWidth, height: window.innerHeight });
  const [size, setSize] = useState(read);
  useEffect(() => {
    const update = (): void =>
      setSize((old) => {
        const next = read();
        return old.width === next.width && old.height === next.height ? old : next;
      });
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return size;
}
