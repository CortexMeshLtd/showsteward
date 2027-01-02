/**
 * Decision 77, layout groups and game layouts (S-O81, S-O80, D-58): the `layoutGroups.*` and `gameLayouts.*` methods and
 * the `gameLayouts.state` topic.
 *
 * - A game is a name, a layout group and a theme. Picking one puts both on stream at once: the pages are held as they
 *   are (Overlay.hold) until the group's layouts are in use and the theme is changed, so no page ever has the new
 *   layouts with the old theme. If the theme can't be changed, nothing is. OBS is asked for nothing: it holds every
 *   group's sources all the time (scene-layouts.ts).
 * - Which group is in use follows from the game in use, as the overlay is saved (groups.ts, `settled`). So deleting a
 *   group whose game is picked puts Default's layouts on stream, and Undo its own again.
 * - Picking the first game notes the theme there was, for when none is picked again. A game whose group or theme has been
 *   deleted uses Default's, and `wrong` says so.
 *
 * One change at a time. A layout, a group or a theme knows nothing about games.
 */
import {
  createPlaces,
  DEFAULT_LAYOUT_GROUP,
  GAME_LAYOUT_LIMITS,
  gameLayoutNameProblem,
  OVERLAY_THEME_IDS,
  putBack,
  type AppMethodHandlers,
  type GameLayoutsState,
  type OwnTheme,
  type SavedGameLayout,
} from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { overlayLayoutArea, type OverlaySettings } from "./area.js";
import { OverlayError } from "./errors.js";
import {
  allGroups,
  copyGroup,
  copyNameOf,
  createGroup,
  groupIdOf,
  groupInUse,
  groupOf,
  groupRef,
  removeGroup,
  renameGroup,
  restoreGroup,
  swapTo,
} from "./groups.js";
import type { GameFilesMethod } from "./game-files.js";
import { windowChange } from "./layout-ipc.js";
import { sceneRows } from "./layouts.js";
import type { Overlay } from "./overlay.js";
import type { SceneLayouts } from "./scene-layouts.js";
import { overlayThemeArea, type OverlayTheme } from "./theme.js";

type GameLayoutsMethod = Exclude<Extract<keyof AppMethodHandlers, `layoutGroups.${string}` | `gameLayouts.${string}`>, GameFilesMethod>;

export interface GameLayoutsDeps {
  overlay: Pick<Overlay, "saved" | "edit" | "hold">;
  scenes: Pick<SceneLayouts, "editScenes" | "scenes" | "crowded" | "swapped" | "redrawn">;
  theme: Pick<OverlayTheme, "get" | "use">;
  /** The streamer's own themes. */
  ownThemes: () => readonly Pick<OwnTheme, "id">[];
  /** Called with every change of `gameLayouts.state`. */
  publish: (state: GameLayoutsState) => void;
  newId: () => string;
  logger: Logger;
}

export interface GameLayouts {
  state(): GameLayoutsState;
  /** Once the settings are open. */
  start(): void;
  /** Something it tells of may have changed (a layout, a scene, a theme, what OBS holds): publishes the state if it has. */
  refresh(): void;
  /**
   * These parts of the settings were replaced from outside (Settings.onReplaced). An earlier overlay put back by itself (X-14)
   * may have another game in use: its layouts are on stream already, and its theme follows here. One that comes with its theme needs nothing.
   */
  replaced(areas: readonly string[]): Promise<void>;
  /** Runs a change made elsewhere (game-files.ts) in the same line as these, with the same answers when it can't be made. */
  change<T>(run: () => Promise<T>): Promise<T>;
  readonly handlers: Pick<AppMethodHandlers, GameLayoutsMethod>;
}

/** An id for something new: "g-1f3a…". `random` is any new text. */
export const idOf = (kind: string, random: string): string =>
  `${kind}-${random
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 12)}`;

type Edit = (saved: OverlaySettings) => OverlaySettings;

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, "en-GB", { sensitivity: "base", numeric: true });
/** Default by its id, as an assistant may give it, is Default. */
const refIn = (group: string | null): string | null => (group === DEFAULT_LAYOUT_GROUP ? null : group);

export function createGameLayouts(deps: GameLayoutsDeps): GameLayouts {
  const { overlay, scenes, theme } = deps;
  const log = deps.logger.child("game-layouts");
  let sent = "";
  /** While a change is being put on stream: nobody is told of half of it. */
  let busy = false;

  const newId = (kind: string): string => idOf(kind, deps.newId());
  /** Ids for new layouts, the same ones each time a change is made again. */
  const layoutIds = (): (() => () => string) => {
    const ids: string[] = [];
    return () => {
      let n = 0;
      return () => (ids[n++] ??= newId("l"));
    };
  };
  const hasTheme = (id: string): boolean => (OVERLAY_THEME_IDS as readonly string[]).includes(id) || deps.ownThemes().some((t) => t.id === id);
  const gamesOf = (saved: OverlaySettings): readonly SavedGameLayout[] => saved.games ?? [];
  /** The games' order with the deleted ones still in it, so Undo puts one back between the same neighbours. */
  const places = createPlaces();
  const orderOf = (saved: OverlaySettings): readonly string[] => places.order(gamesOf(saved).map((g) => g.id));
  const gameOf = (saved: OverlaySettings, id: string): SavedGameLayout => {
    const game = gamesOf(saved).find((g) => g.id === id);
    if (!game) throw new OverlayError("invalid", "That game is not in the list any more. It may have been deleted in another window.");
    return game;
  };
  /** The theme when no game is picked: the one in use, or while a game is, the one noted then. */
  const themeWithout = (saved: OverlaySettings): string => (saved.game === undefined ? undefined : saved.themeWithoutGame) ?? theme.get().theme;
  /** That one, or the usual one when it has been deleted. */
  const themeToGoTo = (saved: OverlaySettings): string => {
    const wanted = themeWithout(saved);
    return hasTheme(wanted) ? wanted : overlayThemeArea.defaults.theme;
  };

  /** The game last put on stream here, with its theme and the one there was before it: what an overlay put back from outside is compared with. */
  const onStreamNow = () => {
    const { game, games, themeWithoutGame } = overlay.saved();
    return { game, theme: games?.find((g) => g.id === game)?.theme, themeWithoutGame };
  };
  let onStream: ReturnType<typeof onStreamNow> = { game: undefined, theme: undefined, themeWithoutGame: undefined };

  async function followTheme(was: ReturnType<typeof onStreamNow>): Promise<void> {
    const now = onStreamNow();
    if (now.game === was.game && now.theme === was.theme) return;
    // A game picked by the restore: the theme there is now is the one to go back to.
    if (was.game === undefined) await overlay.edit((saved) => (saved.game === undefined ? saved : { ...saved, themeWithoutGame: theme.get().theme }));
    const wanted = now.theme ?? was.themeWithoutGame;
    if (wanted !== undefined && hasTheme(wanted) && wanted !== theme.get().theme) await theme.use(wanted);
  }

  function state(): GameLayoutsState {
    const saved = overlay.saved();
    const here = scenes.scenes();
    const inUse = groupInUse(saved);
    const [first, ...rest] = allGroups(saved);
    const ids = new Set(allGroups(saved).map((g) => g.id));
    return {
      groups: [first!, ...rest.sort(byName)].map((group) => {
        const rows = sceneRows(swapTo(saved, group.id), here);
        return {
          id: groupRef(group.id),
          name: group.name,
          layouts: group.layouts.map((l) => ({
            id: l.id,
            name: l.name,
            scenes: rows.flatMap((row) => (row.given?.layout === l.id ? [row.name] : [])).slice(0, 1000),
          })),
          defaultLayout: group.defaultLayout,
          inUse: group.id === inUse,
        };
      }),
      games: gamesOf(saved).map((game) => ({
        ...game,
        wrong: [
          ...(ids.has(game.group ?? DEFAULT_LAYOUT_GROUP) ? [] : (["layouts-gone"] as const)),
          ...(hasTheme(game.theme) ? [] : (["theme-gone"] as const)),
        ],
      })),
      group: groupRef(inUse),
      game: saved.game ?? null,
      themeWithoutGame: themeToGoTo(saved),
      crowded: scenes.crowded().slice(0, 1000),
    };
  }

  function refresh(): void {
    if (busy) return;
    const next = state();
    const text = JSON.stringify(next);
    if (text === sent) return;
    sent = text;
    deps.publish(next);
  }

  const oneAtATime = (() => {
    let queue: Promise<unknown> = Promise.resolve();
    return <T>(run: () => Promise<T>): Promise<T> => {
      const next = queue.then(run, run);
      queue = next.catch(() => undefined);
      return next;
    };
  })();
  const change = <T>(run: () => Promise<T>): Promise<T> => windowChange(() => oneAtATime(run), deps.logger);

  const withoutGames = ({ games: _games, game: _game, themeWithoutGame: _theme, ...rest }: OverlaySettings): OverlaySettings => rest;
  /** The overlay with these games, and this one in use (undefined: none). The theme there was is noted with the first one picked. */
  const withGames = (saved: OverlaySettings, games: readonly SavedGameLayout[], game: string | undefined): OverlaySettings => ({
    ...withoutGames(saved),
    ...(games.length > 0 ? { games: [...games] } : {}),
    ...(game !== undefined ? { game, themeWithoutGame: themeWithout(saved) } : {}),
  });

  /**
   * Puts a change of the games on stream: the layouts of the game in use after it and, unless `keepTheme`, its theme, in
   * one go. Gives back what to know about alerts after the theme changed; null for nothing.
   */
  async function putOnStream(edit: Edit, keepTheme = false): Promise<string | null> {
    const before = overlay.saved();
    const themeBefore = theme.get().theme;
    const usual = themeToGoTo(before);
    busy = true;
    const release = overlay.hold();
    try {
      await overlay.edit(edit);
      const after = overlay.saved();
      const game = gamesOf(after).find((g) => g.id === after.game);
      const wanted = game && hasTheme(game.theme) ? game.theme : usual;
      let note: string | null = null;
      try {
        if (!keepTheme && wanted !== themeBefore) ({ note } = (await theme.use(wanted)).alerts);
      } catch (err) {
        log.warn("the theme could not be changed, so the layouts go back", { theme: wanted, error: err });
        const { games, game: was, themeWithoutGame } = before;
        await overlay.edit((saved) => ({
          ...withoutGames(saved),
          ...(games ? { games } : {}),
          ...(was !== undefined ? { game: was } : {}),
          ...(themeWithoutGame !== undefined ? { themeWithoutGame } : {}),
        }));
        // One that couldn't be saved is drawn all the same, until it can be.
        if (theme.get().theme !== themeBefore) await theme.use(themeBefore).catch(() => undefined);
        const isFull = err instanceof Error && (err.cause as NodeJS.ErrnoException | undefined)?.code === "ENOSPC";
        const why = isFull ? "The disk is full." : err instanceof Error ? err.message : String(err);
        throw new OverlayError("invalid", `Nothing was changed on stream, because the theme could not be: ${why}`);
      }
      // The pages of the layouts that come are empty until the release: nobody sees their sources being shown.
      await scenes.redrawn();
      return note;
    } finally {
      onStream = onStreamNow();
      scenes.swapped();
      release();
      busy = false;
      refresh();
    }
  }

  function check(saved: OverlaySettings, wanted: { name?: string; group?: string | null; theme?: string }, self?: string): void {
    const problem = wanted.name === undefined ? null : gameLayoutNameProblem(wanted.name, gamesOf(saved), self);
    if (problem) throw new OverlayError("invalid", problem);
    if (wanted.group !== undefined) groupOf(saved, groupIdOf(saved, wanted.group));
    if (wanted.theme !== undefined && !hasTheme(wanted.theme)) throw new OverlayError("invalid", "That theme is not there any more. Pick another.");
  }
  function room(saved: OverlaySettings): void {
    if (gamesOf(saved).length >= GAME_LAYOUT_LIMITS.games)
      throw new OverlayError("invalid", `You can have up to ${GAME_LAYOUT_LIMITS.games} games. Delete one you don't play first.`);
  }

  /** A new group: `made` puts it in, with this id. */
  const makeGroup = (made: (saved: OverlaySettings, id: string, newLayout: () => string) => OverlaySettings) =>
    change(async () => {
      const id = newId("g");
      const ids = layoutIds();
      const { problem } = await scenes.editScenes((saved) => made(saved, id, ids()));
      return { id, state: state(), problem };
    });

  const handlers: GameLayouts["handlers"] = {
    "layoutGroups.create": ({ name, copyOf }) =>
      makeGroup((saved, id, newLayout) =>
        copyOf === undefined ? createGroup(saved, id, name, newLayout()) : copyGroup(saved, groupIdOf(saved, copyOf), id, newLayout, name),
      ),

    "layoutGroups.duplicate": ({ group }) => makeGroup((saved, id, newLayout) => copyGroup(saved, groupIdOf(saved, group), id, newLayout)),

    "layoutGroups.rename": ({ group, name }) =>
      change(async () => {
        const { problem } = await scenes.editScenes((saved) => renameGroup(saved, group, name));
        return { state: state(), problem };
      }),

    "layoutGroups.remove": ({ group }) =>
      change(async () => {
        const before = overlay.saved();
        let removed: ReturnType<typeof removeGroup>["removed"] | undefined;
        const { problem, later } = await scenes.editScenes((saved) => {
          const done = removeGroup(saved, group);
          removed = done.removed;
          return done.state;
        });
        return { removed: { group: removed!, game: groupInUse(before) === group ? (before.game ?? null) : null }, state: state(), later, problem };
      }),

    "layoutGroups.restore": ({ removed }) =>
      change(async () => {
        await scenes.editScenes((saved) => restoreGroup(saved, removed.group));
        return { state: state() };
      }),

    "gameLayouts.get": () => state(),

    "gameLayouts.add": ({ name, group, theme: wanted }) =>
      change(async () => {
        const id = newId("game");
        await overlay.edit((saved) => {
          room(saved);
          check(saved, { name, group: refIn(group), theme: wanted });
          return { ...saved, games: [...gamesOf(saved), { id, name: name.trim(), group: refIn(group), theme: wanted }] };
        });
        return { id, state: state() };
      }),

    "gameLayouts.update": ({ id, name, group, theme: wanted }) =>
      change(async () => {
        const next = {
          ...(name !== undefined ? { name: name.trim() } : {}),
          ...(group !== undefined ? { group: refIn(group) } : {}),
          ...(wanted !== undefined ? { theme: wanted } : {}),
        };
        const edit: Edit = (saved) => {
          const was = gameOf(saved, id);
          check(saved, next, id);
          return { ...saved, games: gamesOf(saved).map((g) => (g === was ? { ...was, ...next } : g)) };
        };
        const shows = overlay.saved().game === id && (group !== undefined || wanted !== undefined);
        if (!shows) await overlay.edit(edit);
        // With only new layouts, a theme chosen on Themes since the game was picked stays.
        const note = shows ? await putOnStream(edit, wanted === undefined) : null;
        return { state: state(), note };
      }),

    "gameLayouts.remove": ({ id }) =>
      change(async () => {
        const saved = overlay.saved();
        const game = gameOf(saved, id);
        const inUse = saved.game === id;
        orderOf(saved);
        const without: Edit = (now) => {
          const left = gamesOf(now).filter((g) => g.id !== id);
          return withGames(now, left, inUse ? undefined : now.game);
        };
        if (inUse) await putOnStream(without);
        else await overlay.edit(without);
        return { removed: { ...game, index: gamesOf(saved).indexOf(game), inUse }, state: state() };
      }),

    "gameLayouts.restore": ({ removed: { index, inUse, ...game } }) =>
      change(async () => {
        if (gamesOf(overlay.saved()).some((g) => g.id === game.id)) return { state: state() };
        const again = inUse && overlay.saved().game === undefined;
        const back: Edit = (saved) => {
          room(saved);
          const games = gamesOf(saved);
          const order = orderOf(saved);
          const names = games.map((g) => g.name);
          const name = gameLayoutNameProblem(game.name, games) ? copyNameOf(game.name, names, GAME_LAYOUT_LIMITS.name) : game.name;
          // One deleted before a restart has only the place it had.
          const its = { ...game, name };
          const all = order.includes(game.id) ? putBack(games, its, order) : games.toSpliced(index, 0, its);
          return withGames(saved, all, again ? game.id : saved.game);
        };
        if (again) await putOnStream(back);
        else await overlay.edit(back);
        return { state: state() };
      }),

    "gameLayouts.use": ({ id }) =>
      change(async () => {
        const saved = overlay.saved();
        if (id !== null) gameOf(saved, id);
        else if (saved.game === undefined) return { state: state(), note: null };
        const note = await putOnStream((now) => withGames(now, gamesOf(now), id ?? undefined));
        log.info("game layout used", { game: id });
        return { state: state(), note };
      }),
  };

  const replaced = async (areas: readonly string[]): Promise<void> => {
    if (!areas.includes(overlayLayoutArea.name)) return;
    const was = onStream;
    onStream = onStreamNow();
    if (areas.includes(overlayThemeArea.name)) return;
    try {
      await oneAtATime(() => followTheme(was));
    } catch (err) {
      log.warn("the theme could not follow the overlay that was put back", { error: err });
    }
  };

  return {
    state,
    start() {
      onStream = onStreamNow();
      refresh();
    },
    refresh,
    replaced,
    change,
    handlers,
  };
}
