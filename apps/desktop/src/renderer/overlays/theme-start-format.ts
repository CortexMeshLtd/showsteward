/** What "Start from something else" offers (S-O78), in order: the words of each choice, and what its picture shows. */
import { lookPlaceKey, lookPlaceType, type LookHome, type LookSource, type LookSummary, OVERLAY_THEMES, type ThemeGame } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { inWhat, upperFirst } from "../widget-looks/arriving-format.js";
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
  /** A built-in theme's card for an alert shows that theme's own animation. */
  readonly animation?: string;
  readonly icon?: IconName;
  /** For the built-in themes' own cards: shown with the others of this kind. */
  readonly game?: ThemeGame;
}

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
      ? OVERLAY_THEMES.map(({ id: set, name, game }) => ({
          key: `built-in ${set}`,
          start: { kind: "built-in" as const, set },
          title: `${name}'s built-in card`,
          text: "In this theme's colours",
          look: "built-in" as const,
          animation: `${set}-cheer`,
          game,
        }))
      : [{ key: "built-in", start: { kind: "built-in" as const }, title: "The built-in one", text: "In this theme's colours", look: "built-in" as const }]),
    { key: "empty", start: { kind: "empty" }, title: "Almost empty", text: "Only the values, with no styling", icon: "terminal" },
    {
      key: "file",
      start: { kind: "file" },
      title: "A file…",
      text: `${upperFirst(inWhat(type))} somebody shared. You see it before it is used`,
      icon: "download",
    },
  ];
}
