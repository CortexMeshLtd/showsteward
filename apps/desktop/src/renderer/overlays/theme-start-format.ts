/** What "Start from something else" offers (S-O78), in order: the words of each choice, and what its picture shows. */
import { ALERT_LOOK_SETS, lookPlaceKey, lookPlaceType, type LookHome, type LookSource, type LookSummary } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { PreviewedLook } from "./look-preview.js";
import { typePlace } from "./theme-places.js";

/** What a dialog can start from; a file is chosen after it, and shown before it is used. */
type Start = LookSource | { readonly kind: "file" };

export interface StartCard {
  readonly key: string;
  readonly start: Start;
  readonly title: string;
  readonly text: string;
  readonly look?: PreviewedLook;
  /** An alert set's own card shows in its own animation. */
  readonly animation?: string;
  readonly icon?: IconName;
}

const SET_NAMES = { marquee: "Marquee", clean: "Clean", neon: "Neon", cosy: "Cosy" } as const satisfies Record<(typeof ALERT_LOOK_SETS)[number], string>;

/** What there is to start this place from. `looks`: every look of every theme. */
export function startCards({ theme, place }: LookHome, looks: readonly LookSummary[]): StartCard[] {
  const type = lookPlaceType(place);
  const kind = lookPlaceKey(typePlace(type));
  return [
    ...looks
      .filter((l) => l.named && !l.held && l.passes && l.home.theme !== theme && lookPlaceKey(l.home.place) === kind)
      .map((l) => ({
        key: `theme ${l.home.theme}`,
        start: { kind: "theme" as const, theme: l.home.theme },
        title: `${l.themeName}'s`,
        text: `A copy. ${l.themeName} won't change`,
        look: { id: l.id, hash: l.hash },
      })),
    ...(type === "alert"
      ? ALERT_LOOK_SETS.map((set) => ({
          key: `built-in ${set}`,
          start: { kind: "built-in" as const, set },
          title: `${SET_NAMES[set]}'s built-in card`,
          text: "In this theme's colours",
          look: "built-in" as const,
          animation: `${set}-cheer`,
        }))
      : [{ key: "built-in", start: { kind: "built-in" as const }, title: "The built-in one", text: "In this theme's colours", look: "built-in" as const }]),
    { key: "empty", start: { kind: "empty" }, title: "Almost empty", text: "Only the values, with no styling", icon: "terminal" },
    {
      key: "file",
      start: { kind: "file" },
      title: "A file…",
      text: `${type === "alert" ? "An alert" : type === "sound-alert" ? "A sound alert" : "A widget"} somebody shared. You see it before it is used`,
      icon: "download",
    },
  ];
}
