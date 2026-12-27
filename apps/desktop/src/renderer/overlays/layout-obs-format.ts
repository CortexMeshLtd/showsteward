/**
 * The words of a layout's own source and address in OBS (decision record 61), pure so they are
 * tested alone: S-O02's In OBS line, S-O27's address and source dialog, the OBS part of S-O28's
 * Rename and Delete, S-O22's one-time swap and the line Overlay layouts keeps after "Not now", and
 * S-O04's Send this test to OBS.
 *
 * Every sentence says only what the state shows: a layout's `obs` is null while OBS is closed and
 * before the swap, so nothing here guesses where its source is then.
 */
import {
  SHARED_OVERLAY_SOURCE,
  type OverlayFix,
  type OverlayScene,
  type OverlaySwap,
  type OverlaySwapResult,
  type OverlaySwapRow,
} from "@showsteward/protocol";
import { andWords, count, layoutInfo, layoutName, orWords, ownScenes, possessive, some, sourceNameIn, type GroupLayoutsState } from "./layouts-format.js";
import { dateLocale } from "../language.js";

type State = GroupLayoutsState;

/** One press that puts one thing right in OBS (`overlayLayouts.fix`). */
export interface FixPress {
  fix: OverlayFix;
  /** Null for what is about the source itself (Unmute it, Reload it). */
  scene: { name: string; uuid: string } | null;
  label: string;
}

/** What a fix that was done did, for its toast. Every fix has words (a new one breaks the build). */
const FIXED: Record<OverlayFix, (scene: string) => string> = {
  show: (scene) => `Shown again in ${scene}`,
  "put-back": (scene) => `Put back in ${scene}`,
  "leave-out": (scene) => `${scene} now has no overlay`,
  unmute: () => "Unmuted in OBS",
  reload: () => "Reloaded in OBS",
  "take-out": (scene) => `Taken out of ${scene}`,
  "keep-both": (scene) => `Both layouts stay in ${scene}`,
};
export const fixedWords = (press: Pick<FixPress, "fix" | "scene">): string => FIXED[press.fix](press.scene?.name ?? "");

interface Problem {
  /** The In OBS line's chip: "Hidden in BRB". */
  chip: string;
  press: FixPress;
}

/** What needs putting right with a layout's source, the worst first. Empty when all is well or it is not known. */
export function sourceProblems(state: State, id: string): Problem[] {
  const obs = layoutInfo(state, id)?.obs;
  if (!state.perLayout || !state.obsOpen || !obs) return [];
  const at = (s: { name: string; uuid: string }) => ({ name: s.name, uuid: s.uuid });
  return [
    ...(obs.source !== null && obs.scenes.length > 0 && !obs.answering
      ? [{ chip: "Not answering", press: { fix: "reload" as const, scene: null, label: "Reload it" } }]
      : []),
    ...obs.takenOut.map((s) => ({
      chip: `${state.offStream ? "Not in" : "Taken out of"} ${s.name}`,
      press: { fix: "put-back" as const, scene: at(s), label: "Put it back" },
    })),
    ...obs.scenes.filter((s) => s.hidden).map((s) => ({ chip: `Hidden in ${s.name}`, press: { fix: "show" as const, scene: at(s), label: "Show it" } })),
    ...(obs.source !== null && obs.muted ? [{ chip: "Muted in the OBS mixer", press: { fix: "unmute" as const, scene: null, label: "Unmute it" } }] : []),
  ];
}

// ---------------------------------------------------------------- S-O02's In OBS line

export interface InObsLine {
  /** The source's name in OBS; null when there is none to name. */
  source: string | null;
  /** Muted words in place of the source: before the swap, while OBS is closed, before OBS was read. */
  note: string | null;
  status: { tone: "good" | "warn" | null; text: string } | null;
  /** The worst problem's button; the rest are in Address and source… (S-O27). */
  press: FixPress | null;
}

/** S-O02's In OBS line: the layout's source, where it is, and the one thing to put right. */
export function inObsLine(state: State, id: string): InObsLine {
  const info = layoutInfo(state, id);
  const none = { source: null, status: null, press: null };
  if (!state.perLayout) return { ...none, note: `Through the one "${SHARED_OVERLAY_SOURCE}" source, for now` };
  if (!state.obsOpen) return { ...none, note: "OBS isn't open, so where its source is can't be checked" };
  const obs = info?.obs;
  if (!obs) return { ...none, note: "Checking OBS…" };
  const problem = sourceProblems(state, id)[0];
  if (problem) return { source: obs.source, note: null, status: { tone: "warn", text: problem.chip }, press: problem.press };
  if (obs.source === null || obs.scenes.length === 0)
    return { source: obs.source, note: null, status: { tone: null, text: "Not on any scene yet" }, press: null };
  const n = obs.scenes.length;
  const given = ownScenes(state, id).filter((s) => s.inObs).length;
  const text =
    n < given ? `In ${n} of ${given} scenes` : n === 1 ? `In ${obs.scenes[0]!.name}` : n === 2 ? "In both scenes, one shared source" : `In all ${n} scenes`;
  return { source: obs.source, note: null, status: { tone: "good", text }, press: null };
}

// ---------------------------------------------------------------- S-O27 a layout's address and source

export interface SourceSceneRow {
  key: string;
  name: string;
  words: string;
  chip: { tone: "good" | "warn" | null; text: string } | null;
  presses: (FixPress & { ghost?: boolean })[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const startOfDay = (ms: number): number => new Date(new Date(ms).toDateString()).getTime();

/** " today", " yesterday", " on Saturday", " on 12 December"; "" when not known. In the computer's own time. */
export function whenWords(since: number | null, now: number): string {
  if (since === null || since > now) return "";
  const days = Math.round((startOfDay(now) - startOfDay(since)) / DAY_MS);
  if (days === 0) return " today";
  if (days === 1) return " yesterday";
  const date = new Date(since);
  if (days < 7) return ` on ${date.toLocaleDateString(dateLocale(), { weekday: "long" })}`;
  return ` on ${date.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;
}

/** S-O27's Scenes: each scene its source is in, and each it was taken out of, with what puts it right. */
export function sourceSceneRows(state: State, id: string, now: number): SourceSceneRow[] {
  const obs = layoutInfo(state, id)?.obs;
  if (!obs) return [];
  const placed = obs.scenes.map((s): SourceSceneRow => {
    const row = { key: s.uuid, name: s.name, presses: [] };
    if (s.hidden)
      return {
        ...row,
        words: "Its eye is off in OBS, so nothing it draws can be seen",
        chip: { tone: "warn", text: "Hidden" },
        presses: [{ fix: "show", scene: { name: s.name, uuid: s.uuid }, label: "Show it" }],
      };
    if (s.how === "hand")
      return { ...row, words: "You added it here yourself. ShowSteward leaves it where you put it.", chip: { tone: null, text: "Added by you" } };
    if (s.how === "nested") return { ...row, words: `Through the scene "${s.via ?? ""}" nested in it`, chip: { tone: null, text: "Nested" } };
    return { ...row, words: "Where ShowSteward put it", chip: { tone: "good", text: "In place" } };
  });
  const out = obs.takenOut.map((s): SourceSceneRow => ({
    key: `out:${s.uuid}`,
    name: s.name,
    words: state.offStream
      ? "Its source isn't in this scene in OBS. While these layouts are in use, there is no overlay here."
      : `Taken out of the scene in OBS${whenWords(s.since, now)}. While it is on air there is no overlay, and alerts are skipped.`,
    chip: null,
    presses: [
      { fix: "put-back", scene: { name: s.name, uuid: s.uuid }, label: "Put it back" },
      { fix: "leave-out", scene: { name: s.name, uuid: s.uuid }, label: "Leave it out", ghost: true },
    ],
  }));
  return [...placed, ...out];
}

const NUMBER_WORDS = ["", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];

/** The note under S-O27's Scenes; null when there is nothing to add. */
export function sourceScenesHelp(state: State, id: string): string | null {
  const n = layoutInfo(state, id)?.obs?.scenes.length ?? 0;
  const isDefault = id === state.defaultLayout;
  const parts = [
    n >= 2 && `The same source sits in ${n === 2 ? "both scenes" : `all ${NUMBER_WORDS[n] ?? n} scenes`}, so switching between them doesn't reload it.`,
    isDefault && `${layoutName(state, id)} is the default layout: a scene that loses its own layout gets this source.`,
    !isDefault && n >= 2 && "Choose scenes on the layout's line to change where it shows.",
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : null;
}

/** "Alert sounds and Read aloud aren't heard while BRB is on air." */
export function mutedWords(state: State, id: string): string {
  const names = layoutInfo(state, id)?.obs?.scenes.map((s) => s.name) ?? [];
  if (names.length === 0) return "Alert sounds and Read aloud from it aren't heard";
  return `Alert sounds and Read aloud aren't heard while ${orWords(some(names, 3))} ${names.length === 1 ? "is" : "are"} on air`;
}

/** S-O27 "Put it in a scene by hand". */
export const byHandWords = (source: string, canvas: { width: number; height: number }): string =>
  `Add a Browser source to the scene, choose "Add Existing" and pick "${source}". To make your own instead, paste the address above, set the width to ${canvas.width} and the height to ${canvas.height}, and leave "Shutdown source when not visible" off, so it is ready the moment the scene comes on. ShowSteward counts it as this layout's scene either way.`;

/** S-O27 "Not on any scene yet". */
export const noSourceWords = (state: Pick<State, "groupName">, name: string): string =>
  `So it has no source in OBS. Choose scenes and ShowSteward makes one, "${sourceNameIn(state, name)}". The address works already, if you'd rather add it by hand.`;

export const ADDRESS_HELP =
  "This layout's own address. It stays the same if you rename the layout. It only works on this computer, while ShowSteward is running.";

// ---------------------------------------------------------------- S-O28 rename and delete

/**
 * S-O28 Rename's note on its source; null before the swap, while OBS is closed, or when it has no
 * source. `typed`: the new name, or null while the box holds no name that can be used.
 */
export function renameObsWords(state: State, id: string, typed: string | null): { title: string; text: string; renames: boolean } | null {
  const info = layoutInfo(state, id);
  const source = info?.obs?.source ?? null;
  if (!state.perLayout || !state.obsOpen || !info || source === null) return null;
  // Decision 77: layouts of two groups on the same scenes have one source, named after Default's.
  if (info.obs?.shared && state.groupName !== undefined)
    return {
      title: "Its source in OBS keeps its name",
      text: `"${source}" is another of your layouts' source too, so ShowSteward leaves its name alone. Its address stays the same.`,
      renames: false,
    };
  if (!(info.obs?.named ?? source === sourceNameIn(state, info.name)))
    return {
      title: "Its source in OBS keeps your name",
      text: `You named it "${source}" in OBS, so ShowSteward leaves that alone. Its address stays the same.`,
      renames: false,
    };
  const keeps = "Its address stays the same, so a source you added by hand keeps working.";
  return {
    renames: true,
    title: "Its source in OBS is renamed too",
    text:
      typed === null || typed === info.name
        ? `"${source}" takes the layout's new name. ${keeps}`
        : `"${source}" becomes "${sourceNameIn(state, typed)}". ${keeps}`,
  };
}

export type DeleteObs =
  | { kind: "shared"; scenes: string[] }
  | { kind: "later"; text: string }
  | { kind: "now"; rows: { key: string; title: string; words: string; icon: "tv" | "trash" }[] };

/** S-O28 Delete's In OBS part: what happens to each of its scenes and to its source. */
export function deleteObs(state: State, id: string): DeleteObs {
  const name = layoutName(state, id);
  const scenes = ownScenes(state, id)
    .filter((s) => s.inObs)
    .map((s) => s.name);
  const byDefault = layoutName(state, state.defaultLayout);
  if (!state.perLayout) return { kind: "shared", scenes };
  if (!state.obsOpen) {
    const one = scenes.length === 1;
    const where = andWords(some(scenes, 4));
    return {
      kind: "later",
      text: scenes.length
        ? `${where} ${one ? "gets" : "get"} the default layout's source, and ${possessive(name)} source is deleted, when OBS next connects. Until then ${possessive(name)} address shows the default layout, ${byDefault}, so ${where} ${one ? "is" : "are"} never left showing a layout that has gone.`
        : `${possessive(name)} source is deleted when OBS next connects. Until then its address shows the default layout, ${byDefault}.`,
    };
  }
  const obs = layoutInfo(state, id)?.obs;
  const defaultSource = layoutInfo(state, state.defaultLayout)?.obs?.source ?? sourceNameIn(state, byDefault);
  // Decision 77: a source another group's layout uses too stays.
  const shared = obs?.shared === true;
  const takesItsPlace = `the default layout's, "${defaultSource}", goes in`;
  const sceneWords = shared
    ? `${possessive(name)} source stays for another of your layouts, and ${takesItsPlace} too`
    : `${possessive(name)} source comes out, and ${takesItsPlace} its place`;
  return {
    kind: "now",
    rows: [
      ...(obs?.scenes ?? [])
        .filter((s) => s.how !== "nested")
        .map((s) => ({
          key: s.uuid,
          title: s.name,
          words: sceneWords,
          icon: "tv" as const,
        })),
      ...(obs?.source
        ? [
            shared
              ? { key: "source", title: obs.source, words: "Stays in OBS, as another of your layouts uses it too", icon: "tv" as const }
              : { key: "source", title: obs.source, words: "Deleted from OBS. Its address stops working.", icon: "trash" as const },
          ]
        : []),
    ],
  };
}

// ---------------------------------------------------------------- S-O22 the one-time swap

/** S-O22's words under the title. */
export const swapIntro = (swap: Pick<OverlaySwap, "views">): string =>
  swap.views
    ? "Your views became layouts, but some of your scenes still have their old view sources. Each layout can now have its own source instead. Nothing has changed in OBS yet."
    : `Your scenes share the one "${SHARED_OVERLAY_SOURCE}" source, so while OBS fades between two scenes, both sides show the same layout. With a source for each layout, each side shows its own, and alerts play only in the scene on air. Nothing has changed in OBS yet.`;

const HAS: Record<OverlaySwapRow["has"], (names: readonly string[]) => string> = {
  shared: () => SHARED_OVERLAY_SOURCE,
  views: (names) => (names.length === 1 ? `The view source for ${names[0]}` : `The view sources for ${andWords(names)}`),
  own: (names) =>
    names.length === 1
      ? `"${names[0]}", your own browser source with the old address`
      : `${andWords(names.map((n) => `"${n}"`))}, your own browser sources with the old address`,
  none: () => "No overlay",
};

export interface SwapRowWords {
  key: string;
  scene: string;
  has: string;
  /** The layout it will show; null: no overlay. */
  layout: string | null;
  isDefault: boolean;
  note: string | null;
  change: string;
  /** Nothing changes in this scene. */
  same: boolean;
}

/** S-O22's table, a row for each scene. */
export function swapRows(state: State, rows: readonly OverlaySwapRow[]): SwapRowWords[] {
  let fellBack = false;
  return rows.map((row) => {
    const name = row.layout === null ? null : layoutName(state, row.layout);
    const base = { key: row.uuid, scene: row.name, has: HAS[row.has](row.names), layout: name, isDefault: false, note: null, same: false };
    if (row.has === "none" || name === null) return { ...base, change: row.has === "none" ? "Nothing" : "Its old source is deleted", same: row.has === "none" };
    const source = sourceNameIn(state, name);
    let note: string | null = row.joined ? "They shared a scene, so they became one layout" : null;
    if (row.byDefault) {
      note = !fellBack ? "It had no layout of its own, so it takes the default" : row.has === "shared" ? "The default, as above" : "The default";
      fellBack = true;
    }
    const isDefault = row.layout === state.defaultLayout && !row.byDefault;
    if (row.has === "own")
      return {
        ...base,
        isDefault,
        note,
        change:
          row.names.length === 1
            ? `Its address changes to ${possessive(name)}. Its name, size and place stay as you made them.`
            : `Their addresses change to ${possessive(name)}. Their names, sizes and places stay as you made them.`,
      };
    const many = row.has === "views" && row.names.length > 1 ? (row.names.length === 2 ? "Both" : `All ${row.names.length}`) : null;
    const change = row.first
      ? many
        ? `${many} swapped for one source, "${source}"`
        : `Swapped for "${source}"`
      : many
        ? `${many} swapped for the same ${name} source`
        : `Swapped for the same ${name} source`;
    return { ...base, isDefault, note, change };
  });
}

/** S-O22's "Swap them in OBS?". */
export function swapAsk(swap: Pick<OverlaySwap, "views" | "viewSources" | "rows">): string {
  if (!swap.views)
    return `In each scene, the new source goes exactly where the old one was: the same size, the same place in the scene's list, the same filters, and the same volume in the mixer. Then the old "${SHARED_OVERLAY_SOURCE}" source is deleted. Nothing else in your scenes is touched.`;
  const shared = swap.rows.some((r) => r.has === "shared");
  const views = swap.viewSources === 1 ? "the view source" : `the ${swap.viewSources} view sources`;
  return `Each new source goes where the old one was, and ${shared ? `the old ${SHARED_OVERLAY_SOURCE} and ${views} are` : `${views} ${swap.viewSources === 1 ? "is" : "are"}`} then deleted. Nothing else in your scenes is touched.`;
}

/** The line at the top of Overlay layouts after "Not now" (S-O22), or while the swap waits for OBS or failed somewhere. */
export function swapLine(state: State): { text: string; kind: "later" | "waiting" | "failed" } | null {
  const swap = state.swap;
  if (!swap) return null;
  if (swap.failed.length > 0)
    return {
      kind: "failed",
      text: `${andWords(
        some(
          swap.failed.map((f) => f.name),
          4,
        ),
      )} ${swap.failed.length === 1 ? "didn't get its" : "didn't get their"} layout's own source: ${swap.failed[0]!.problem}`,
    };
  if (state.perLayout) return null;
  if (swap.waiting)
    return {
      kind: "waiting",
      text: `Each layout gets its own source when OBS opens. Until then the one "${SHARED_OVERLAY_SOURCE}" source keeps working and follows the scene, as before.`,
    };
  if (!swap.seen || swap.lineHidden) return null;
  return {
    kind: "later",
    text: swap.views
      ? "Some of your scenes still have their old view sources. They keep working, as before."
      : `Your scenes still share the one "${SHARED_OVERLAY_SOURCE}" source. It keeps working and follows the scene, as before, so both sides of a fade show the same layout.`,
  };
}

/** S-O22 asks by itself: there is something to swap, and it has not been answered. */
export const swapAsksItself = (state: State): boolean => state.swap !== null && !state.perLayout && !state.swap.seen && !state.swap.waiting;
/** Layout options offers "Give each layout its own source…" until the swap is done. */
export const swapOffered = (state: State): boolean => state.swap !== null && !state.perLayout;

/** S-O22 Done: a row for each layout's source, and one for what was deleted. */
export function swapDoneRows(
  result: Pick<OverlaySwapResult, "layouts" | "removedShared" | "removedViews">,
): { key: string; title: string; words: string; done: boolean }[] {
  return [
    ...result.layouts.map((l) => {
      const scenes = l.scenes.join(", ");
      const own = andWords(l.own.map((o) => `your own "${o.name}" in ${o.scene}`));
      return { key: l.layout, title: l.source, words: [scenes, own].filter(Boolean).join(", and "), done: true };
    }),
    ...(result.removedShared ? [{ key: "shared", title: SHARED_OVERLAY_SOURCE, words: "The old shared source, deleted from OBS", done: false }] : []),
    ...(result.removedViews > 0
      ? [{ key: "views", title: count(result.removedViews, "view source"), words: "The old view sources, deleted from OBS", done: false }]
      : []),
  ];
}

// ---------------------------------------------------------------- S-O04 Send this test to OBS

/**
 * Where a test sent to OBS plays: the scene on air and the source that shows its layout there; before
 * the swap, the one shared source. Null while OBS is closed, or when the scene on air has no overlay.
 */
export function testTarget(state: State): { scene: string; source: string; shared: boolean } | null {
  const air = state.scenes.find((s: OverlayScene) => s.onAir);
  if (!state.obsOpen || !air || air.hasOverlay === false) return null;
  if (!state.perLayout) return { scene: air.name, source: SHARED_OVERLAY_SOURCE, shared: true };
  const info = layoutInfo(state, state.showing);
  return info ? { scene: air.name, source: info.obs?.source ?? sourceNameIn(state, info.name), shared: false } : null;
}
