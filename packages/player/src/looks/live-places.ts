/**
 * Where an element of a widget's own is, such as the video of a sound: in the streamer's own HTML while that is on show, and
 * in the theme's under it otherwise. There is one of it, and it plays on through any change of place.
 */
import { movingLive } from "./closed-frame.js";
import type { Drawing } from "./drawings.js";

export interface LivePlaces {
  /** It has the class its place says, `.ss-video`. Null takes it away. */
  set(name: string, element: HTMLElement | null): void;
  /** Another HTML is on show now. */
  again(): void;
}

export function createLivePlaces(drawing: () => Drawing | null, cover: () => { place(name: string, element: HTMLElement | null): boolean } | null): LivePlaces {
  const live = new Map<string, HTMLElement>();
  const put = (name: string, element: HTMLElement): void =>
    movingLive(element, () => {
      // Out of the theme's first, which would otherwise take it back with its next change.
      drawing()?.place(name, null);
      if (!cover()?.place(name, element)) drawing()?.place(name, element);
    });
  return {
    set(name, element) {
      const before = live.get(name);
      if (before === (element ?? undefined)) return;
      if (before) {
        drawing()?.place(name, null);
        cover()?.place(name, null);
        before.remove();
        live.delete(name);
      }
      if (!element) return;
      live.set(name, element);
      element.classList.add(`ss-${name}`);
      put(name, element);
    },
    again() {
      for (const [name, element] of live) put(name, element);
    },
  };
}
