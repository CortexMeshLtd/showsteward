/**
 * The words of layout groups and game layouts (decision 77), pure so they are tested alone: the
 * drop-down at the top of Overlay layouts (S-O81), the Game layouts page (S-O80) and the Dashboard's
 * drop-down (D-58).
 */
import {
  DEFAULT_LAYOUT_GROUP_NAME,
  OVERLAY_THEMES,
  type GameLayoutInfo,
  type GameLayoutProblem,
  type GameLayoutsState,
  type LayoutGroupInfo,
  type OwnTheme,
} from "@showsteward/protocol";
import { andWords, count, some } from "./layouts-format.js";
import { newestFirst, themeNameOf } from "./own-themes-format.js";

type NamedTheme = Pick<OwnTheme, "id" | "name">;

/** A group in the drop-down: "3 layouts", "On stream · 3 layouts". */
export const groupHint = (group: Pick<LayoutGroupInfo, "layouts" | "inUse">): string =>
  `${group.inUse ? "On stream · " : ""}${count(group.layouts.length, "layout")}`;

/** "This deletes 3 layouts: Building, Chatting, Breaks. You can undo it." */
export const deleteGroupWords = (group: Pick<LayoutGroupInfo, "layouts">): string =>
  `This deletes ${count(group.layouts.length, "layout")}: ${some(
    group.layouts.map((l) => l.name),
    8,
  ).join(", ")}. You can undo it.`;

/** Under the scenes of the open layout: the ones holding more than three overlay sources, each a page OBS keeps loaded. Null when there are none. */
export function crowdedWords(crowded: GameLayoutsState["crowded"], scenes: readonly string[]): string | null {
  const here = crowded.filter((c) => scenes.includes(c.scene));
  if (here.length === 0) return null;
  return `${andWords(here.map((c) => `${c.scene} holds ${c.sources} overlay sources`))}. OBS keeps a page loaded for each.`;
}

/** What a game was given that has gone: under its row on Game layouts. */
export const WRONG_WORDS: Readonly<Record<GameLayoutProblem, string>> = {
  "layouts-gone": "Its layouts were deleted, so it uses Default's. Choose others.",
  "theme-gone": "Its theme was deleted, so it uses Default's. Choose another.",
};

/** Every theme a game can have: the streamer's own above the built-in ones, as on Overlay themes. */
export const themeChoices = (own: readonly OwnTheme[]): NamedTheme[] => [...newestFirst(own), ...OVERLAY_THEMES].map(({ id, name }) => ({ id, name }));

/** A game in the Dashboard's drop-down: "Minecraft layouts · Creeper Cosy". What has gone is Default's. */
export function gameLine(game: GameLayoutInfo, state: Pick<GameLayoutsState, "groups" | "themeWithoutGame">, own: readonly NamedTheme[]): string {
  const group = game.wrong.includes("layouts-gone") ? null : game.group;
  const layouts = state.groups.find((g) => g.id === group)?.name ?? DEFAULT_LAYOUT_GROUP_NAME;
  const theme = themeNameOf(game.wrong.includes("theme-gone") ? state.themeWithoutGame : game.theme, own);
  return [`${layouts} layouts`, theme].filter(Boolean).join(" · ");
}

/** What is picked at the top of the Dashboard. */
export const gameNow = (state: Pick<GameLayoutsState, "games" | "game">): string =>
  state.games.find((g) => g.id === state.game)?.name ?? DEFAULT_LAYOUT_GROUP_NAME;

/** What Add a game starts with: the first layouts no game uses yet, else Default's. */
export const layoutsToOffer = (state: Pick<GameLayoutsState, "groups" | "games">): string | null =>
  state.groups.find((g) => g.id !== null && !state.games.some((game) => game.group === g.id))?.id ?? null;
