/** Making and changing shows (S-37, S-38): templates, copies, what a save may not do, and scenes renamed in OBS. No timers and no state of its own. */
import { actionTreeSchema, SHOW_LIMITS, SHOW_TEMPLATES, type Show, type ShowEntry, type ShowPart, type ShowTemplateId } from "@showsteward/protocol";
import { leavesOf, replaceLeaves } from "./kinds.js";

export interface SceneRef {
  name: string;
  uuid: string;
}

/** A fresh id for a show ("sh"), a part ("pt") or a thing ("th"). `random`: a UUID. */
export const makeId = (prefix: "sh" | "pt" | "th", random: () => string): string =>
  `${prefix}-${random()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 12)
    .padEnd(6, "0")}`;

const SHOW_NAMES: Readonly<Record<ShowTemplateId, string>> = { normal: "Normal stream", chatting: "Just chatting", break: "With a break", empty: "New show" };

/** "Normal stream", then "Normal stream 2". */
export function freeName(wanted: string, shows: readonly Show[]): string {
  const taken = new Set(shows.map((s) => s.name.toLowerCase()));
  for (let n = 1; ; n++) {
    const end = n === 1 ? "" : ` ${n}`;
    const name = `${wanted.slice(0, SHOW_LIMITS.name - end.length).trim()}${end}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** Words a scene's name may have for each of the templates' parts, the surest first. */
const SCENE_WORDS: Readonly<Record<string, readonly string[]>> = {
  "Starting soon": ["starting soon", "starting", "start", "intro", "soon"],
  Chat: ["just chatting", "chatting", "chat", "talking", "talk"],
  Gameplay: ["gameplay", "game", "gaming", "playing"],
  Break: ["be right back", "brb", "break", "back soon", "intermission"],
  Ending: ["ending", "end", "outro", "goodbye", "bye"],
};

const plain = (name: string): string =>
  ` ${name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/** The scene in OBS whose name is the part's, or has its words in it; null when none does. */
export function sceneFor(part: string, scenes: readonly string[]): string | null {
  const words = [plain(part).trim(), ...(SCENE_WORDS[part] ?? [])];
  for (const word of words) {
    const same = scenes.find((s) => plain(s) === ` ${word} `);
    if (same !== undefined) return same;
  }
  for (const word of words) {
    const has = scenes.find((s) => plain(s).includes(` ${word} `));
    if (has !== undefined) return has;
  }
  return null;
}

export function showFromTemplate(template: ShowTemplateId, shows: readonly Show[], scenes: readonly string[], random: () => string): Show {
  const parts = SHOW_TEMPLATES.find((t) => t.id === template)?.parts ?? [];
  return {
    id: makeId("sh", random),
    name: freeName(SHOW_NAMES[template], shows),
    parts: parts.map((name): ShowPart => {
      const scene = sceneFor(name, scenes);
      return {
        id: makeId("pt", random),
        name,
        things: scene === null ? [] : [{ id: makeId("th", random), action: { type: "action", action: "obs.switch-scene", params: { scene } } }],
        minutes: null,
        movesOn: false,
      };
    }),
    goLive: false,
    endStream: false,
  };
}

export function copyOfShow(show: Show, shows: readonly Show[], random: () => string): Show {
  return {
    ...structuredClone(show),
    id: makeId("sh", random),
    name: freeName(`${show.name.slice(0, SHOW_LIMITS.name - 5)} copy`, shows),
    parts: show.parts.map((p) => ({
      ...structuredClone(p),
      id: makeId("pt", random),
      things: p.things.map((t) => ({ ...structuredClone(t), id: makeId("th", random) })),
    })),
  };
}

/** Why a show can't be saved as it is, or null. */
export function showProblem(show: Show): string | null {
  for (const part of show.parts) {
    for (const thing of part.things) {
      if (!actionTreeSchema.safeParse(thing.action).success) return `Something "${part.name}" does is too long or too deep to keep.`;
      if (leavesOf(thing.action).some(({ node }) => node.action.startsWith("show."))) return "A part can't start, move or end the running order itself.";
    }
  }
  return null;
}

/** The scene one of a part's OBS actions names. */
const sceneOf = (node: { action: string; params: Record<string, unknown> }): string | null =>
  node.action.startsWith("obs.") && typeof node.params.scene === "string" ? node.params.scene : null;

/** The scenes parts switch to that OBS doesn't have. */
export function missingScenes(show: Show, scenes: readonly SceneRef[]): ShowEntry["missingScenes"] {
  const have = new Set(scenes.map((s) => s.name));
  return show.parts
    .flatMap((part) => {
      const named = leavesOf({ type: "sequence", steps: part.things.map((t) => t.action), stopOnError: false })
        .filter(({ node }) => node.action === "obs.switch-scene")
        .map(({ node }) => sceneOf(node));
      return [...new Set(named)].filter((s): s is string => s !== null && !have.has(s)).map((scene) => ({ part: part.id, scene: scene.slice(0, 256) }));
    })
    .slice(0, SHOW_LIMITS.parts * 2);
}

/**
 * The shows kept up with OBS: a scene it knows by its id, under another name now, is renamed in every
 * part. `known` is what was seen before, so a rename made while ShowSteward was closed is followed too.
 * A scene of another scene collection (its id is not in OBS now) is left as it is.
 */
export function followScenes(shows: readonly Show[], known: readonly SceneRef[], obs: readonly SceneRef[]): { shows: Show[] | null; known: SceneRef[] } {
  const nameNow = new Map(obs.map((s) => [s.uuid, s.name]));
  const renamed = new Map<string, string>();
  for (const { name, uuid } of known) {
    const now = nameNow.get(uuid);
    if (now !== undefined && now !== name) renamed.set(name, now);
  }
  let any = false;
  const next = shows.map((show) => ({
    ...show,
    parts: show.parts.map((part) => ({
      ...part,
      things: part.things.map((thing) => ({
        ...thing,
        action: replaceLeaves(thing.action, (leaf) => {
          const scene = sceneOf(leaf);
          const now = scene === null ? undefined : renamed.get(scene);
          if (now === undefined) return leaf;
          any = true;
          return { ...leaf, params: { ...leaf.params, scene: now } };
        }),
      })),
    })),
  }));
  const used = new Set(
    (any ? next : shows).flatMap((s) => s.parts.flatMap((p) => p.things.flatMap((t) => leavesOf(t.action).map(({ node }) => sceneOf(node))))),
  );
  return {
    shows: any ? next : null,
    known: [...obs.filter((s) => used.has(s.name)), ...known.filter((s) => used.has(s.name) && !nameNow.has(s.uuid))]
      .map(({ name, uuid }) => ({ name, uuid }))
      .slice(0, 3_000),
  };
}
