/** Whether a media query holds, for a window whose parts change places and not only sizes. */
import { useEffect, useState } from "react";

const holds = (query: string): boolean => typeof matchMedia === "function" && matchMedia(query).matches;

export function useMedia(query: string): boolean {
  const [on, setOn] = useState(() => holds(query));
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const list = matchMedia(query);
    // A resize too: a window that isn't painting can be late with the media query's change event.
    const follow = (): void => setOn(holds(query));
    list.addEventListener("change", follow);
    window.addEventListener("resize", follow);
    follow();
    return () => {
      list.removeEventListener("change", follow);
      window.removeEventListener("resize", follow);
    };
  }, [query]);
  return on;
}
