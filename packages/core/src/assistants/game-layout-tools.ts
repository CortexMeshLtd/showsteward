/**
 * The assistants' tools for layout groups and game layouts (decision 77): what S-O81 and S-O80 do, through the same
 * `layoutGroups.*` and `gameLayouts.*` methods. Making and arranging a group is "Set up" and changes nothing on stream
 * while no game picked uses it; picking a game is "Control the stream". Each change has an undo that only puts things
 * back while they are as the change left them. A change of theme that comes with a game goes through rule-guard.ts, as
 * choosing a theme does (decision 76).
 *
 * tools.ts looks these runners up by name (GAME_RUNNERS) and their undo steps (runGameUndo); nothing here uses tools.ts
 * while it loads, as the two import each other.
 */
import {
  DEFAULT_LAYOUT_GROUP_NAME,
  sameRuleData,
  type AssistantToolInput,
  type GameLayoutInfo,
  type GameLayoutRemoved,
  type GameLayoutsState,
  type LayoutGroupInfo,
  type LayoutGroupRemoved,
  type PlayerWidget,
} from "@showsteward/protocol";
import { themeNameOf, ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

type GameFields = Pick<GameLayoutInfo, "name" | "group" | "theme">;
/** What was picked, and the theme there was with it. */
interface OnStream {
  game: string | null;
  theme: string;
}

export type GameUndo =
  | { kind: "layout-group-remove"; group: string; name: string; made: unknown }
  | { kind: "layout-group-rename"; group: string; to: string; made: string }
  | { kind: "layout-group-restore"; removed: LayoutGroupRemoved }
  | { kind: "game-layout-remove"; game: string; made: GameFields }
  | { kind: "game-layout-change"; game: string; to: GameFields; made: GameFields }
  | { kind: "game-layout-restore"; removed: GameLayoutRemoved }
  | { kind: "game-layout-use"; to: OnStream; made: OnStream };

export const GAME_UNDO_KINDS: ReadonlySet<string> = new Set([
  "layout-group-remove",
  "layout-group-rename",
  "layout-group-restore",
  "game-layout-remove",
  "game-layout-change",
  "game-layout-restore",
  "game-layout-use",
]);

const quote = (name: string): string => `"${name}"`;
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
/** How the tools write Default, which has no id of its own. */
const DEFAULT_REF = "default";
const refOf = (group: string | null): string => group ?? DEFAULT_REF;

function byRef<T extends { readonly name: string }>(all: readonly T[], ref: string, idOf: (one: T) => string): T | undefined {
  const wanted = ref.trim().toLowerCase();
  return all.find((one) => idOf(one) === ref) ?? all.find((one) => one.name.trim().toLowerCase() === wanted);
}

/** A layout group by id or name; "default" is Default. */
export function layoutGroupIn(state: Pick<GameLayoutsState, "groups">, ref: string): LayoutGroupInfo {
  const found = byRef(state.groups, ref, (g) => refOf(g.id));
  if (!found) throw new ToolFailure(`There is no layout group called ${quote(ref)}. list_overlay_layouts lists them.`);
  return found;
}
/** One that can be renamed and deleted. */
function ownGroupIn(state: Pick<GameLayoutsState, "groups">, ref: string): LayoutGroupInfo & { id: string } {
  const { id, ...group } = layoutGroupIn(state, ref);
  if (id === null) throw new ToolFailure(`${DEFAULT_LAYOUT_GROUP_NAME} can't be renamed or deleted. create_layout_group can copy it.`);
  return { ...group, id };
}
function gameIn(state: Pick<GameLayoutsState, "games">, ref: string): GameLayoutInfo {
  const found = byRef(state.games, ref, (g) => g.id);
  if (!found) throw new ToolFailure(`There is no game called ${quote(ref)} in the list. list_game_layouts lists them.`);
  return found;
}
const fieldsOf = ({ name, group, theme }: GameLayoutInfo): GameFields => ({ name, group, theme });

/** Every layout group, as the tools show them. */
export const groupsView = (state: Pick<GameLayoutsState, "groups">) =>
  state.groups.map((g) => ({ id: refOf(g.id), name: g.name, inUse: g.inUse, defaultLayout: g.defaultLayout, layouts: g.layouts }));

const gameView = (state: GameLayoutsState, game: GameLayoutInfo) => ({
  id: game.id,
  name: game.name,
  group: refOf(game.group),
  groupName: state.groups.find((g) => g.id === game.group)?.name ?? null,
  theme: game.theme,
  picked: state.game === game.id,
  wrong: game.wrong,
});

/** What a widget shows as it runs, which is nobody's change to it. */
const RUNNING: Readonly<Record<string, readonly string[]>> = { countdown: ["endsAt", "startedAt"], goal: ["current"] };
const settledWidget = (w: PlayerWidget): PlayerWidget => ({
  ...w,
  props: Object.fromEntries(Object.entries(w.props).filter(([key]) => !(RUNNING[w.type] ?? []).includes(key))),
});

/** All there is in a group, to tell whether it was changed since. */
async function contentOf(call: CallCore, group: LayoutGroupInfo): Promise<unknown> {
  const layouts: unknown[] = [];
  for (const layout of group.layouts) {
    const { widgets } = await call("overlayWidgets.list", { layout: layout.id });
    layouts.push({ ...layout, widgets: widgets.map(settledWidget) });
  }
  return { name: group.name, defaultLayout: group.defaultLayout, layouts };
}

const onStreamNow = async (call: CallCore, state: GameLayoutsState): Promise<OnStream> => ({
  game: state.game,
  theme: (await call("overlayTheme.get", {})).theme,
});

export const GAME_RUNNERS = {
  async create_layout_group({ name, copyOf }: AssistantToolInput<"create_layout_group">, { call }: ToolDeps): Promise<ToolOutput> {
    const from = copyOf === undefined ? null : layoutGroupIn(await call("gameLayouts.get", {}), copyOf);
    const done = await call("layoutGroups.create", { name, ...(from ? { copyOf: from.id } : {}) });
    const made = ownGroupIn(done.state, done.id);
    return {
      data: { ...groupsView({ groups: [made] })[0], problem: done.problem },
      untrusted: true,
      title: `Created the layout group ${quote(made.name)}`,
      detail: [from ? `a copy of ${quote(from.name)}` : "one layout, with Alerts", done.problem].filter(Boolean).join("; "),
      change: true,
      undo: { kind: "layout-group-remove", group: made.id, name: made.name, made: await contentOf(call, made) },
    };
  },

  async change_layout_group({ group, name }: AssistantToolInput<"change_layout_group">, { call }: ToolDeps): Promise<ToolOutput> {
    const before = ownGroupIn(await call("gameLayouts.get", {}), group);
    const changed = name.trim() !== before.name;
    const done = changed ? await call("layoutGroups.rename", { group: before.id, name }) : null;
    const now = done ? ownGroupIn(done.state, before.id).name : before.name;
    return {
      data: { id: before.id, name: now, problem: done?.problem ?? null },
      untrusted: true,
      title: changed ? `Renamed the layout group ${quote(before.name)} to ${quote(now)}` : `The layout group ${quote(now)} had that name already`,
      detail: done?.problem ?? null,
      change: changed,
      undo: changed ? { kind: "layout-group-rename", group: before.id, to: before.name, made: now } : null,
    };
  },

  async delete_layout_group({ group }: AssistantToolInput<"delete_layout_group">, { call }: ToolDeps): Promise<ToolOutput> {
    const before = ownGroupIn(await call("gameLayouts.get", {}), group);
    const done = await call("layoutGroups.remove", { group: before.id });
    return {
      data: {
        deleted: before.name,
        layouts: before.layouts.map((l) => l.name),
        gamesWithoutTheirLayouts: done.state.games.filter((g) => g.group === before.id).map((g) => g.name),
        problem: done.problem,
      },
      untrusted: true,
      title: `Deleted the layout group ${quote(before.name)}`,
      detail: [plural(before.layouts.length, "layout"), before.inUse ? "Default's layouts are on stream now" : null, done.problem].filter(Boolean).join("; "),
      change: true,
      undo: { kind: "layout-group-restore", removed: done.removed },
    };
  },

  async list_game_layouts(_args: AssistantToolInput<"list_game_layouts">, { call }: ToolDeps): Promise<ToolOutput> {
    const state = await call("gameLayouts.get", {});
    return {
      data: {
        games: state.games.map((g) => gameView(state, g)),
        picked: state.game,
        groupInUse: refOf(state.group),
        themeWithNoGame: state.themeWithoutGame,
        groups: state.groups.map((g) => ({ id: refOf(g.id), name: g.name })),
        scenesWithManyOverlaySources: state.crowded,
      },
      untrusted: true,
      title: "Read the game layouts",
    };
  },

  async add_game_layout({ name, group, theme }: AssistantToolInput<"add_game_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const uses = layoutGroupIn(await call("gameLayouts.get", {}), group);
    const done = await call("gameLayouts.add", { name, group: uses.id, theme });
    const made = gameIn(done.state, done.id);
    return {
      data: gameView(done.state, made),
      untrusted: true,
      title: `Added the game ${quote(made.name)}`,
      detail: `with the layout group ${quote(uses.name)} and the theme ${quote(await themeNameOf(theme, call))}`,
      change: true,
      undo: { kind: "game-layout-remove", game: made.id, made: fieldsOf(made) },
    };
  },

  async change_game_layout({ game, name, group, theme }: AssistantToolInput<"change_game_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    if (name === undefined && group === undefined && theme === undefined) throw new ToolFailure("Say what to change: name, group or theme.");
    const state = await call("gameLayouts.get", {});
    const before = gameIn(state, game);
    const done = await call("gameLayouts.update", {
      id: before.id,
      ...(name !== undefined ? { name } : {}),
      ...(group !== undefined ? { group: layoutGroupIn(state, group).id } : {}),
      ...(theme !== undefined ? { theme } : {}),
    });
    const after = gameIn(done.state, before.id);
    const changed = !sameRuleData(fieldsOf(before), fieldsOf(after));
    return {
      data: { ...gameView(done.state, after), alerts: done.note },
      untrusted: true,
      title: changed ? `Changed the game ${quote(before.name)}` : `The game ${quote(before.name)} was already like that`,
      detail:
        [
          after.name !== before.name ? `called ${quote(after.name)} now` : null,
          after.group !== before.group ? `layout group ${quote(done.state.groups.find((g) => g.id === after.group)?.name ?? "")}` : null,
          after.theme !== before.theme ? `theme ${quote(after.theme)}` : null,
          done.note,
        ]
          .filter(Boolean)
          .join("; ") || null,
      change: changed,
      undo: changed ? { kind: "game-layout-change", game: before.id, to: fieldsOf(before), made: fieldsOf(after) } : null,
    };
  },

  async delete_game_layout({ game }: AssistantToolInput<"delete_game_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const before = gameIn(await call("gameLayouts.get", {}), game);
    const { removed } = await call("gameLayouts.remove", { id: before.id });
    return {
      data: { deleted: before.name },
      untrusted: true,
      title: `Deleted the game ${quote(before.name)}`,
      detail: removed.inUse ? "Default's layouts and theme are on stream now" : null,
      change: true,
      undo: { kind: "game-layout-restore", removed },
    };
  },

  async use_game_layout({ game }: AssistantToolInput<"use_game_layout">, { call }: ToolDeps): Promise<ToolOutput> {
    const state = await call("gameLayouts.get", {});
    const picked = game === null ? null : gameIn(state, game);
    const before = await onStreamNow(call, state);
    const done = await call("gameLayouts.use", { id: picked?.id ?? null });
    const after = await onStreamNow(call, done.state);
    const changed = !sameRuleData(before, after);
    return {
      data: {
        picked: picked ? gameView(done.state, picked) : null,
        groupInUse: refOf(done.state.group),
        theme: after.theme,
        alerts: done.note,
      },
      untrusted: true,
      title: picked ? `Put the game layout ${quote(picked.name)} on stream` : "Went back to the Default layouts",
      detail: done.note,
      change: changed,
      undo: changed ? { kind: "game-layout-use", to: before, made: after } : null,
    };
  },
} satisfies Record<string, (args: never, deps: ToolDeps) => Promise<ToolOutput>>;

type Runner<N extends GameToolName> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;
export type GameToolName = keyof typeof GAME_RUNNERS;
export const isGameTool = (name: string): name is GameToolName => Object.hasOwn(GAME_RUNNERS, name);
export const runGameTool = <N extends GameToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  (GAME_RUNNERS[name] as Runner<N>)(args, deps);

/** The question on the PC for the tools here that ask first. */
export async function describeGameRequest(name: string, args: Record<string, unknown>, call: CallCore): Promise<string | null> {
  if (name === "delete_layout_group") {
    const { name: group, layouts, inUse } = ownGroupIn(await call("gameLayouts.get", {}), String(args.group));
    return `Delete the layout group ${quote(group)}, with ${plural(layouts.length, "layout")}${inUse ? ". It is on stream now" : ""}`;
  }
  if (name === "delete_game_layout") {
    const state = await call("gameLayouts.get", {});
    const game = gameIn(state, String(args.game));
    return `Delete the game ${quote(game.name)} from Game layouts${state.game === game.id ? ". It is on stream now" : ""}`;
  }
  return null;
}

const CHANGED = "has been changed since then, so undoing this would lose that change.";

/** Puts a change of a group or a game back (S-26 "Undo"). Returns the toast's words. */
export async function runGameUndo(step: GameUndo, call: CallCore): Promise<string> {
  const state = await call("gameLayouts.get", {});
  switch (step.kind) {
    case "layout-group-remove": {
      const group = state.groups.find((g) => g.id === step.group);
      if (!group) return "That layout group has already been deleted.";
      const used = state.games.find((g) => g.group === step.group);
      if (used) throw new ToolFailure(`The game ${quote(used.name)} uses the layout group ${quote(group.name)} now, so it stays.`);
      if (!sameRuleData(await contentOf(call, group), step.made)) throw new ToolFailure(`The layout group ${quote(group.name)} ${CHANGED}`);
      await call("layoutGroups.remove", { group: step.group });
      return `The layout group ${quote(step.name)} was deleted.`;
    }
    case "layout-group-rename": {
      const group = state.groups.find((g) => g.id === step.group);
      if (!group) throw new ToolFailure("That layout group has been deleted since.");
      if (group.name !== step.made) throw new ToolFailure(`The layout group ${quote(group.name)} ${CHANGED}`);
      await call("layoutGroups.rename", { group: step.group, name: step.to });
      break;
    }
    case "layout-group-restore":
      await call("layoutGroups.restore", { removed: step.removed });
      return `The layout group ${quote(step.removed.group.name)} is back.`;
    case "game-layout-remove": {
      const game = state.games.find((g) => g.id === step.game);
      if (!game) return "That game has already been deleted.";
      if (state.game === game.id) throw new ToolFailure(`The game ${quote(game.name)} is on stream now, so it stays. Pick another first.`);
      if (!sameRuleData(fieldsOf(game), step.made)) throw new ToolFailure(`The game ${quote(game.name)} ${CHANGED}`);
      await call("gameLayouts.remove", { id: game.id });
      return `The game ${quote(game.name)} was deleted.`;
    }
    case "game-layout-change": {
      const game = state.games.find((g) => g.id === step.game);
      if (!game) throw new ToolFailure("That game has been deleted since.");
      if (!sameRuleData(fieldsOf(game), step.made)) throw new ToolFailure(`The game ${quote(game.name)} ${CHANGED}`);
      const { name, group, theme } = step.to;
      await call("gameLayouts.update", {
        id: game.id,
        ...(name !== step.made.name ? { name } : {}),
        ...(group !== step.made.group ? { group } : {}),
        ...(theme !== step.made.theme ? { theme } : {}),
      });
      break;
    }
    case "game-layout-restore":
      if (state.games.some((g) => g.id === step.removed.id)) return "That game is back already.";
      await call("gameLayouts.restore", { removed: step.removed });
      return `The game ${quote(step.removed.name)} is back.`;
    case "game-layout-use": {
      if (!sameRuleData(await onStreamNow(call, state), step.made))
        throw new ToolFailure("Another game or theme has been picked since then, so what is on stream was left as it is.");
      if (step.to.game !== null && !state.games.some((g) => g.id === step.to.game)) throw new ToolFailure("The game there was before has been deleted since.");
      await call("gameLayouts.use", { id: step.to.game });
      // A theme chosen on Themes after the game was picked is what was on stream, not the game's own.
      if ((await call("overlayTheme.get", {})).theme !== step.to.theme) await call("overlayTheme.use", { theme: step.to.theme });
      break;
    }
  }
  return "Put back as it was.";
}
