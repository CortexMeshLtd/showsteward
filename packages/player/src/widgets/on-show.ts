/**
 * What a card that comes and goes says (live-card.ts), in the theme's HTML and in a look of the streamer's own alike: what
 * it was last drawn from, at the moment it was drawn. On its way out that is the same with `.going`, and then nothing at all.
 */
import type { LookNow } from "../looks/look-now.js";

export type CardNow = Omit<LookNow, "card">;

export interface OnShow<P> {
  /** The card has been drawn from these props at this moment. `key`: another one is another card. */
  readonly drew: (props: P, now: number, key: string) => void;
  /** It has started to go. Run what this gives once it is off the page. */
  readonly left: () => () => void;
  /** Whatever is there is gone, with no way out. */
  readonly drop: () => void;
  readonly shows: () => LookNow | null;
}

/** `changed`: what `shows()` answers has changed (WidgetContext.listsChanged). `out`: the class it has on its way out. */
export function onShow<P>(changed: () => void, read: (props: P, now: number) => CardNow, out = "going"): OnShow<P> {
  let drawn: { readonly props: P; readonly now: number; readonly key: string } | null = null;
  let going = false;
  let card = 0;
  return {
    drew(props, now, key) {
      if (!drawn || going || drawn.key !== key) card++;
      drawn = { props, now, key };
      going = false;
      changed();
    },
    left() {
      if (!drawn || going) return () => undefined;
      going = true;
      changed();
      const mine = card;
      return () => {
        // Another may have come meanwhile.
        if (!going || card !== mine) return;
        drawn = null;
        changed();
      };
    },
    drop() {
      if (!drawn) return;
      drawn = null;
      going = false;
      changed();
    },
    shows() {
      if (!drawn) return null;
      const now = read(drawn.props, drawn.now);
      return { ...now, card: String(card), ...(going ? { classes: [...now.classes, out], newness: null } : {}) };
    },
  };
}

/** Numbers for the items of a list, so a look is never given what a card knows them by, such as a viewer's id. */
export function itemNumbers(): (names: readonly string[]) => string[] {
  let numbers = new Map<string, string>();
  let made = 0;
  return (names) => {
    numbers = new Map(names.map((name) => [name, numbers.get(name) ?? String(++made)]));
    return names.map((name) => numbers.get(name)!);
  };
}

/** The classes that are on, from what is so. */
export const classesOf = (are: Readonly<Record<string, boolean>>): string[] => Object.keys(are).filter((name) => are[name]);

/** `{time}`'s seconds: what the clock shows, so 0:48 is 48. */
export const secondsOf = (ms: number): number => Math.max(0, Math.ceil(ms / 1000));
