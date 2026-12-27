/**
 * The streamer's own alert sets (mock-ups S-A01 "Your sets", S-A15, S-A16; protocol
 * animation-sets.ts), and deleting and renaming the streamer's own animations so that nothing is
 * left playing an animation that is gone.
 *
 * Sets are kept in one small file (`animation-sets.json`, beside the animation library's folder),
 * written atomically and checked with the protocol's set schema on the way in and on every read. A
 * set only names its animations; they are ordinary documents of the streamer's own in the library.
 * A file that can't be read just now, or that a newer ShowSteward saved, is left as it is and
 * nothing is saved over it; a set in it that can't be read is written back as it was.
 *
 * Deleting an animation (S-A01 "Delete"), in this order, so an alert never names a missing one:
 * 1. every alert the Alerts screen's form can show goes back to the animation ShowSteward gave its
 *    type, and a variation that played it plays its alert's main animation (alerts.forgetAnimation);
 * 2. every other rule that plays it (a command, a reward, a timed message, a rule of the streamer's
 *    own, an alert changed in the rule editor) loses those animation steps and keeps the rest;
 * 3. a set of the streamer's own that had it leaves that alert empty;
 * 4. the document's file goes.
 */
import {
  ALERT_SET_SLOT_LABELS,
  ALERT_SETS,
  ANIMATION_SET_LIMITS,
  BUILT_IN_ANIMATIONS,
  alertSetStarterDocument,
  animationKeptForProfiles,
  animationSetCreateParamsSchema,
  animationSetSchema,
  animationSetUpdateParamsSchema,
  builtInAnimation,
  parseAnimationDocument,
  SET_PALETTES,
  type ActionNode,
  type AlertSetSlot,
  type AnimationDocument,
  type AnimationRemoveChange,
  type AnimationRemoveResult,
  type AnimationSet,
  type AnimationSetCreateParams,
  type AnimationSetLook,
  type AnimationSetRemoveResult,
  type AnimationSetsList,
} from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";
import type { AnimationLibrary } from "../animations/index.js";
import type { RuleStore } from "../engine/index.js";
import { ANIMATION_ACTION_NAME } from "../overlay/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { READ_RETRY_MS, retryWait, type SettingsFileSystem } from "../settings/index.js";

export type AnimationSetsErrorCode = "invalid" | "not-found" | "built-in" | "full" | "in-use" | "unreadable" | "write-failed";

/** Every message is plain words a streamer can read. */
export class AnimationSetsError extends Error {
  readonly code: AnimationSetsErrorCode;
  constructor(code: AnimationSetsErrorCode, message: string) {
    super(message);
    this.name = "AnimationSetsError";
    this.code = code;
  }
}

export interface AnimationSetsDeps {
  /** The sets' file (`<data>/animation-sets.json`). */
  file: string;
  fs: SettingsFileSystem;
  library: Pick<AnimationLibrary, "list" | "get" | "addAll" | "rename" | "remove" | "has" | "isHeld" | "isRead" | "profilesUsing">;
  /** Alerts the Alerts screen's form can show move off a deleted animation through it. */
  alerts: Pick<Alerts, "forgetAnimation">;
  rules: Pick<RuleStore, "list" | "update">;
  clock: Clock;
  logger: Logger;
  /** When a file that could not be read is tried again. Default: setTimeout, unref'd. */
  schedule?: Schedule;
}

export interface AnimationSets {
  /** Reads the file. Call once, after the library has opened. */
  open(): Promise<void>;
  /** Oldest first. */
  list(): AnimationSetsList;
  get(id: string): AnimationSet;
  /** Without throwing: the set, or undefined. */
  find(id: string): AnimationSet | undefined;
  /** The first (oldest) own set that has this animation, if any (S-09's "Alert set" line). */
  setOf(animation: string): string | null;
  /** S-A15: a new set with a new animation for each alert it covers. */
  create(params: AnimationSetCreateParams): Promise<AnimationSet>;
  /** S-A16: a new name or look, or other animations for some of its alerts. */
  update(params: unknown): Promise<AnimationSet>;
  /** S-A01 "Copy to Mine": every animation of a built-in set, as one set of the streamer's own. `sources` are its built-in documents. */
  copyBuiltIn(set: string, sources: readonly unknown[], options?: CopyOptions): Promise<AnimationSet>;
  /** S-A16 "Delete set": the set goes; with `withAnimations`, its own animations too (each as removeAnimation). */
  remove(id: string, withAnimations: boolean): Promise<AnimationSetRemoveResult>;
  /** Undo for remove (an assistant's, S-26): the set back with its id and place, once its animations are back in the library. */
  restore(set: AnimationSet): Promise<AnimationSet>;
  /** S-A01 "Delete": moves everything off one of the streamer's own animations, then deletes it. */
  removeAnimation(id: string): Promise<AnimationRemoveResult>;
  /** S-A01 "Rename". */
  renameAnimation(id: string, name: string): ReturnType<AnimationLibrary["rename"]>;
  /** Called after every change to the sets, whoever asked for it. Gives back the way to stop. */
  subscribe(listener: () => void): () => void;
  /** What Diagnostics says about a file that could not be read. */
  problems(): string[];
  /** Waits for every write this module started. */
  stop(): Promise<void>;
}

/** A copy with a name of its own (decision record 59's "Intermission"): the set takes it, and each animation is "<name> · Follow". */
export interface CopyOptions {
  name?: string;
}

const FILE_FORMAT = "showsteward-animation-sets";
const FILE_VERSION = 1;

/** "Marquee Lights (mine)" -> "marquee-lights-mine". */
function slug(name: string, max: number, fallback: string): string {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/, "");
  return /^[a-z]/.test(base) ? base : `${fallback}${base ? `-${base}` : ""}`.slice(0, max);
}

const isPlay = (node: ActionNode, id: string): boolean => node.type === "action" && node.action === ANIMATION_ACTION_NAME && node.params.animation === id;

/** Whether a tree plays the animation anywhere. */
export function playsAnimation(node: ActionNode, id: string): boolean {
  if (isPlay(node, id)) return true;
  switch (node.type) {
    case "sequence":
      return node.steps.some((s) => playsAnimation(s, id));
    case "parallel":
      return node.branches.some((b) => playsAnimation(b, id));
    case "random":
      return node.choices.some((c) => playsAnimation(c.action, id));
    case "first":
      return node.cases.some((c) => playsAnimation(c.action, id)) || (node.otherwise !== null && playsAnimation(node.otherwise, id));
    default:
      return false;
  }
}

const EMPTY: ActionNode = { type: "sequence", steps: [], stopOnError: false };

/** The tree without the steps that play this animation; null when nothing is left of a node. Everything else stays as it is. */
export function withoutAnimation(node: ActionNode, id: string): ActionNode | null {
  if (isPlay(node, id)) return null;
  switch (node.type) {
    case "sequence":
      return { ...node, steps: node.steps.map((s) => withoutAnimation(s, id)).filter((s): s is ActionNode => s !== null) };
    case "parallel":
      return { ...node, branches: node.branches.map((b) => withoutAnimation(b, id)).filter((b): b is ActionNode => b !== null) };
    case "random": {
      const choices = node.choices.flatMap((c) => {
        const action = withoutAnimation(c.action, id);
        return action ? [{ ...c, action }] : [];
      });
      return choices.length > 0 ? { ...node, choices } : null;
    }
    case "first":
      // A case keeps its place (its conditions still decide that nothing else runs), now doing nothing.
      return {
        ...node,
        cases: node.cases.map((c) => ({ ...c, action: withoutAnimation(c.action, id) ?? EMPTY })),
        otherwise: node.otherwise ? withoutAnimation(node.otherwise, id) : null,
      };
    default:
      return node;
  }
}

/** The first animation a tree still plays, if any. */
function firstPlay(node: ActionNode): string | null {
  if (node.type === "action") return node.action === ANIMATION_ACTION_NAME && typeof node.params.animation === "string" ? node.params.animation : null;
  const children =
    node.type === "sequence"
      ? node.steps
      : node.type === "parallel"
        ? node.branches
        : node.type === "random"
          ? node.choices.map((c) => c.action)
          : node.type === "first"
            ? [...(node.otherwise ? [node.otherwise] : []), ...node.cases.map((c) => c.action)]
            : [];
  for (const child of children) {
    const found = firstPlay(child);
    if (found) return found;
  }
  return null;
}

/** The look a copy of a built-in set starts with: its theme's colours, and the fonts it is drawn in. */
function builtInLook(set: string): AnimationSetLook {
  const colours = SET_PALETTES.find((p) => p.id === set)?.colours ?? null;
  const clean = set === "clean" || set === "cosy";
  return { colours: colours ? { ...colours } : null, headingFont: clean ? "nunito" : "bungee", textFont: "nunito" };
}

/** The file's sets; "newer" when a newer ShowSteward saved it; null when it is not a sets file. */
function fileSets(text: string): unknown[] | "newer" | null {
  try {
    const raw = JSON.parse(text) as Record<string, unknown> | null;
    if (raw && raw.format === FILE_FORMAT && typeof raw.version === "number" && raw.version > FILE_VERSION) return "newer";
    return raw && raw.format === FILE_FORMAT && raw.version === FILE_VERSION && Array.isArray(raw.sets) ? (raw.sets as unknown[]) : null;
  } catch {
    return null;
  }
}
/** The members without those `drop` picks. */
function withoutMembers(members: AnimationSet["members"], drop: (id: string) => boolean): AnimationSet["members"] {
  const out: AnimationSet["members"] = {};
  for (const [slot, id] of Object.entries(members) as [AlertSetSlot, string | undefined][]) if (id !== undefined && !drop(id)) out[slot] = id;
  return out;
}

const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createAnimationSets(deps: AnimationSetsDeps): AnimationSets {
  const log = deps.logger.child("animation-sets");
  const schedule = deps.schedule ?? systemSchedule;
  let sets: AnimationSet[] = [];
  /** Entries in the file that this version can't read: written back as they were with every save. */
  let keptAsIs: unknown[] = [];
  /** The file is left as it is: "locked" is tried again, "newer" is from a newer ShowSteward. */
  let held: "locked" | "newer" | null = null;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;
  let writing: Promise<unknown> = Promise.resolve();
  const now = (): number => deps.clock.now().getTime();

  function queued<T>(run: () => Promise<T>): Promise<T> {
    const next = writing.then(run, run);
    writing = next.catch(() => undefined);
    return next;
  }

  /** Runs changes one at a time, in the order asked, and none while the file can't be read: what is in it isn't known. */
  function serial<T>(run: () => Promise<T>): Promise<T> {
    return queued(async () => {
      if (held === "locked") await lookAgain();
      if (held)
        throw new AnimationSetsError(
          "unreadable",
          held === "newer"
            ? "Your alert sets were saved by a newer ShowSteward, so they can't be changed here. Update ShowSteward to change them."
            : "ShowSteward couldn't read your alert sets yet, so nothing was changed. It keeps trying: try again in a moment.",
        );
      return run();
    });
  }

  async function load(): Promise<void> {
    held = null;
    let text: string | null;
    try {
      text = await deps.fs.readText(deps.file);
    } catch (err) {
      log.error("The alert sets file could not be read; it is left as it is and tried again", { error: err });
      held = "locked";
      return;
    }
    if (text === null) return;
    const items = fileSets(text);
    if (items === "newer") {
      log.warn("The alert sets file is from a newer ShowSteward; it is left as it is");
      held = "newer";
      return;
    }
    if (!items) {
      log.warn("The alert sets file is damaged; it is kept aside");
      try {
        await deps.fs.rename(deps.file, `${deps.file}.unreadable`);
      } catch (err) {
        log.error("The damaged alert sets file could not be moved aside, so it is left as it is", { error: err });
        held = "locked";
      }
      return;
    }
    const read: AnimationSet[] = [];
    keptAsIs = [];
    for (const item of items) {
      const parsed = animationSetSchema.safeParse(item);
      if (parsed.success && !read.some((s) => s.id === parsed.data.id) && read.length < ANIMATION_SET_LIMITS.maxOwnSets) read.push(parsed.data);
      else {
        log.warn("An alert set could not be read; it is kept in the file as it is");
        keptAsIs.push(item);
      }
    }
    // A member whose animation has gone (removed outside ShowSteward) is left empty; not while the library itself can't be read.
    sets = deps.library.isRead() ? read.map((s) => ({ ...s, members: withoutMembers(s.members, (m) => !deps.library.has(m)) })) : read;
  }

  function retryLater(): void {
    cancelRetry?.();
    cancelRetry = null;
    if (held !== "locked") {
      failures = 0;
      return;
    }
    cancelRetry = schedule(
      () => {
        cancelRetry = null;
        void queued(lookAgain);
      },
      retryWait(READ_RETRY_MS, failures++),
    );
  }

  async function lookAgain(): Promise<void> {
    if (held !== "locked") return;
    await load();
    retryLater();
    if (held === null) {
      log.info("the alert sets could be read again", { sets: sets.length });
      notify();
    }
  }

  const listeners = new Set<() => void>();
  function notify(): void {
    for (const listener of listeners) {
      try {
        listener();
      } catch (err) {
        log.warn("A set change listener failed", { error: err });
      }
    }
  }

  async function save(next: AnimationSet[]): Promise<void> {
    const text = `${JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, sets: [...next, ...keptAsIs] }, null, 2)}\n`;
    try {
      await deps.fs.writeAtomic(deps.file, text);
    } catch (err) {
      log.error("The alert sets could not be saved", { error: err });
      throw new AnimationSetsError("write-failed", "ShowSteward could not save your alert sets to disk. Check there is free space, then try again.");
    }
    sets = next;
    notify();
  }

  function own(id: string): AnimationSet {
    const set = sets.find((s) => s.id === id);
    if (!set) {
      if (ALERT_SETS.some((s) => s.id === id))
        throw new AnimationSetsError("built-in", 'That is a built-in set, which cannot be changed. Use "Copy to Mine" to make a set of your own from it.');
      throw new AnimationSetsError("not-found", "That alert set is not in your library any more.");
    }
    return set;
  }

  function roomForOneMore(): void {
    if (sets.length >= ANIMATION_SET_LIMITS.maxOwnSets) {
      throw new AnimationSetsError(
        "full",
        `You have ${ANIMATION_SET_LIMITS.maxOwnSets} alert sets of your own, the most there can be. Delete one you no longer use first.`,
      );
    }
  }

  /** A free set id from its name. */
  function freeSetId(name: string): string {
    const base = slug(name, 28, "set");
    const kept = new Set(keptAsIs.map((k) => (k as { id?: unknown } | null)?.id));
    const taken = (id: string): boolean => sets.some((s) => s.id === id) || kept.has(id) || ALERT_SETS.some((s) => s.id === id);
    for (let n = 1; ; n++) {
      const id = n === 1 ? base : `${base}-${n}`;
      if (!taken(id)) return id;
    }
  }

  /** "Marquee Lights (mine)", then " (mine 2)", when a set already has the name. */
  function freeSetName(name: string): string {
    const names = new Set(sets.map((s) => s.name));
    if (!names.has(name)) return name;
    for (let n = 2; ; n++) {
      const words = ` ${n}`;
      const next = `${name.slice(0, ANIMATION_SET_LIMITS.maxNameLength - words.length)}${words}`;
      if (!names.has(next)) return next;
    }
  }

  /** Free animation ids and names for new documents: never a built-in's, one of the streamer's own, or one given out in this call. */
  function freeAnimation(idBase: string, name: string, given: Set<string>, names: Set<string>): { id: string; name: string } {
    const base = slug(idBase, 56, "animation");
    let id = base;
    for (let n = 2; deps.library.has(id) || given.has(id); n++) id = `${base}-${n}`;
    given.add(id);
    let free = name.slice(0, 80);
    for (let n = 2; names.has(free); n++) {
      const words = ` ${n}`;
      free = `${name.slice(0, 80 - words.length)}${words}`;
    }
    names.add(free);
    return { id, name: free };
  }

  const ownNames = (): Set<string> =>
    new Set(
      deps.library
        .list()
        .animations.filter((a) => !a.builtIn)
        .map((a) => a.name),
    );

  function invalidSet(raw: unknown): AnimationSet {
    const parsed = animationSetSchema.safeParse(raw);
    if (!parsed.success) throw new AnimationSetsError("invalid", `This alert set cannot be saved: ${parsed.error.issues[0]?.message ?? "it is not a set"}.`);
    return parsed.data;
  }

  /** Moves every rule off an animation; what changed, in rule order (alerts first). */
  async function forget(id: string): Promise<AnimationRemoveChange[]> {
    const nameOf = (animation: string | null): string | null =>
      animation ? (deps.library.list().animations.find((a) => a.id === animation)?.name ?? animation).slice(0, 80) : null;
    const changes: AnimationRemoveChange[] = [];
    try {
      for (const c of await deps.alerts.forgetAnimation(id))
        changes.push({ kind: "alert", name: c.name.slice(0, 120), now: c.now ? c.now.slice(0, 80) : null });
      for (const rule of deps.rules.list()) {
        if (!playsAnimation(rule.actions, id)) continue;
        const saved = await deps.rules.update(rule.id, { actions: withoutAnimation(rule.actions, id) ?? EMPTY });
        log.info("rule moved off a deleted animation", { id: rule.id, animation: id });
        changes.push({ kind: rule.kind, name: rule.name.slice(0, 120), now: nameOf(firstPlay(saved.actions)) });
      }
    } catch (err) {
      log.error("A rule could not be moved off an animation", { animation: id, error: err });
      throw new AnimationSetsError("write-failed", `The animation was not deleted, because something that plays it could not be changed: ${messageOf(err)}`);
    }
    return changes;
  }

  async function removeAnimation(id: string): Promise<AnimationRemoveResult> {
    if (builtInAnimation(id)) throw new AnimationSetsError("built-in", "Built-in animations cannot be deleted.");
    deps.library.get(id); // not-found, in the library's words
    // A profile not in use plays it: nothing here can move its alerts, commands or rules off it (lesson 25). Refused
    // before anything changes.
    const profiles = deps.library.profilesUsing(id);
    if (profiles.length > 0) throw new AnimationSetsError("in-use", animationKeptForProfiles(profiles));
    const changed = await forget(id);
    const touched = sets.filter((s) => Object.values(s.members).includes(id));
    if (touched.length > 0) {
      const at = now();
      await save(sets.map((s) => (touched.includes(s) ? { ...s, members: withoutMembers(s.members, (m) => m === id), updatedAt: at } : s)));
    }
    await deps.library.remove(id);
    log.info("animation deleted", { id, changed: changed.length, sets: touched.length });
    return { id, changed: changed.slice(0, 200), sets: touched.map((s) => s.name) };
  }

  return {
    async open() {
      await queued(load);
      retryLater();
    },

    list() {
      return { sets: [...sets], limits: { maxOwnSets: ANIMATION_SET_LIMITS.maxOwnSets } };
    },

    get: own,
    find: (id) => sets.find((s) => s.id === id),

    setOf(animation) {
      return sets.find((s) => Object.values(s.members).includes(animation))?.id ?? null;
    },

    create(input) {
      const parsed = animationSetCreateParamsSchema.safeParse(input);
      if (!parsed.success)
        return Promise.reject(
          new AnimationSetsError("invalid", `This alert set cannot be made: ${parsed.error.issues[0]?.message ?? "the details are not right"}.`),
        );
      const params = parsed.data;
      return serial(async () => {
        roomForOneMore();
        const name = freeSetName(params.name);
        const given = new Set<string>();
        const names = ownNames();
        const drafts = params.alerts.map((alert) => {
          const free = freeAnimation(`${name}-${alert}`, `${name} · ${ALERT_SET_SLOT_LABELS[alert]}`, given, names);
          return { alert, document: alertSetStarterDocument(alert, params.start, { ...free, look: params.look, stage: params.stage }) };
        });
        await deps.library.addAll(drafts.map((d) => ({ document: d.document, basedOn: null })));
        const at = now();
        const set = invalidSet({
          id: freeSetId(name),
          name,
          look: params.look,
          members: Object.fromEntries(drafts.map((d) => [d.alert, d.document.id])),
          basedOn: null,
          createdAt: at,
          updatedAt: at,
        });
        await save([...sets, set]);
        log.info("alert set made", { id: set.id, animations: drafts.length, start: params.start });
        return set;
      });
    },

    update(input) {
      const parsed = animationSetUpdateParamsSchema.safeParse(input);
      if (!parsed.success)
        return Promise.reject(
          new AnimationSetsError("invalid", `This alert set cannot be changed: ${parsed.error.issues[0]?.message ?? "the details are not right"}.`),
        );
      const params = parsed.data;
      return serial(async () => {
        const before = own(params.id);
        const members: Partial<Record<AlertSetSlot, string>> = { ...before.members };
        for (const [slot, id] of Object.entries(params.members ?? {}) as [AlertSetSlot, string | null][]) {
          if (id === null) delete members[slot];
          else if (!deps.library.has(id)) throw new AnimationSetsError("invalid", `There is no animation called "${id.slice(0, 64)}" in your library.`);
          else members[slot] = id;
        }
        const name = params.name !== undefined && params.name !== before.name ? freeSetName(params.name) : before.name;
        const set = invalidSet({ ...before, name, look: params.look ?? before.look, members, updatedAt: now() });
        await save(sets.map((s) => (s.id === set.id ? set : s)));
        log.info("alert set changed", { id: set.id });
        return set;
      });
    },

    copyBuiltIn(setId, sources, options = {}) {
      return serial(async () => {
        const builtIn = ALERT_SETS.find((s) => s.id === setId);
        if (!builtIn) throw new AnimationSetsError("not-found", `There is no built-in set called "${setId.slice(0, 32)}".`);
        const members = BUILT_IN_ANIMATIONS.filter((a) => a.set === setId);
        if (members.length === 0) throw new AnimationSetsError("invalid", `The ${builtIn.title} set has no animations in this copy of ShowSteward yet.`);
        roomForOneMore();
        const docs = new Map<string, AnimationDocument>();
        for (const raw of sources) {
          const parsed = parseAnimationDocument(raw);
          if (!parsed.ok) throw new AnimationSetsError("invalid", parsed.error);
          if (!members.some((m) => m.id === parsed.value.id))
            throw new AnimationSetsError("invalid", `"${parsed.value.id}" is not one of the ${builtIn.title} set's animations.`);
          docs.set(parsed.value.id, parsed.value);
        }
        const missing = members.filter((m) => !docs.has(m.id));
        if (missing.length > 0)
          throw new AnimationSetsError(
            "invalid",
            `The set's animations were not all sent: ${missing.map((m) => m.name).join(", ")} ${missing.length === 1 ? "is" : "are"} missing.`,
          );
        const own = options.name?.trim().slice(0, ANIMATION_SET_LIMITS.maxNameLength);
        const name = freeSetName(own || `${builtIn.title} (mine)`.slice(0, ANIMATION_SET_LIMITS.maxNameLength));
        const given = new Set<string>();
        const names = ownNames();
        const slots: [AlertSetSlot, string][] = [];
        const drafts = members.map((m) => {
          const { set: _set, credit: _credit, ...rest } = docs.get(m.id)!;
          const slot = m.variant ?? m.forAlert;
          // "Marquee · Subscriber" becomes "Intermission · Subscriber".
          const label = m.name.includes("·") ? m.name.slice(m.name.indexOf("·") + 1).trim() : m.name;
          const free = own
            ? freeAnimation(`${name}-${slot}`, `${name} · ${label}`, given, names)
            : freeAnimation(`${m.id}-mine`, `${m.name} (mine)`, given, names);
          slots.push([slot as AlertSetSlot, free.id]);
          return { document: { ...rest, ...free, group: "mine" }, basedOn: m.id };
        });
        await deps.library.addAll(drafts);
        const at = now();
        const set = invalidSet({
          id: freeSetId(name),
          name,
          look: builtInLook(setId),
          members: Object.fromEntries(slots),
          basedOn: setId,
          createdAt: at,
          updatedAt: at,
        });
        await save([...sets, set]);
        log.info("built-in alert set copied", { from: setId, id: set.id, animations: drafts.length });
        return set;
      });
    },

    remove(id, withAnimations) {
      return serial(async () => {
        const set = own(id);
        await save(sets.filter((s) => s.id !== id));
        const animations: AnimationRemoveResult[] = [];
        if (withAnimations) {
          for (const member of new Set(Object.values(set.members))) {
            // One whose file can't be read stays in the library with its file, and so does one a profile not in use plays.
            if (!member || builtInAnimation(member) || !deps.library.has(member) || deps.library.isHeld(member)) continue;
            if (deps.library.profilesUsing(member).length > 0) continue;
            animations.push(await removeAnimation(member));
          }
        }
        log.info("alert set deleted", { id, animations: animations.length });
        return { id, animations };
      });
    },

    restore(raw) {
      return serial(async () => {
        const back = invalidSet(raw);
        const kept = new Set(keptAsIs.map((k) => (k as { id?: unknown } | null)?.id));
        if (sets.some((s) => s.id === back.id) || kept.has(back.id) || ALERT_SETS.some((s) => s.id === back.id))
          throw new AnimationSetsError("invalid", "There is already a set with that id, so it was not put back.");
        roomForOneMore();
        const gone = Object.values(back.members).filter((id) => id !== undefined && !builtInAnimation(id) && !deps.library.has(id));
        if (gone.length > 0) throw new AnimationSetsError("invalid", `Its animations are not all in your library: ${gone.slice(0, 3).join(", ")}.`);
        const set = invalidSet({ ...back, name: freeSetName(back.name), updatedAt: now() });
        // Back in its place among the others, oldest first.
        const at = sets.findIndex((s) => s.createdAt > set.createdAt);
        await save(at < 0 ? [...sets, set] : [...sets.slice(0, at), set, ...sets.slice(at)]);
        log.info("alert set put back", { id: set.id });
        return set;
      });
    },

    removeAnimation(id) {
      return serial(() => removeAnimation(id));
    },

    renameAnimation(id, name) {
      if (builtInAnimation(id))
        return Promise.reject(new AnimationSetsError("built-in", "Built-in animations cannot be renamed. Duplicate one to make a copy of your own."));
      return deps.library.rename(id, name);
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    problems() {
      if (held === "newer") return ["your alert sets came from a newer ShowSteward and can't be used until you update"];
      if (held === "locked") return ["your alert sets could not be read, so the file is left as it is and they can't be changed; ShowSteward keeps trying"];
      return [];
    },

    async stop() {
      cancelRetry?.();
      cancelRetry = null;
      await writing;
    },
  };
}
