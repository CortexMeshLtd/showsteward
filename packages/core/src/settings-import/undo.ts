/**
 * Taking an import out again (S-25 "Take it all out again"), and putting everything back when one
 * stops part-way. Both work from the same record: what was added, and what was there before
 * anything was changed.
 *
 * What the streamer has changed since the import is theirs: it is left as it is, and named with its
 * own reason (S-30-v1-out "!dance: you gave it a longer wait on 21 December"). The record holds a
 * mark of each thing as the import left it, to tell, and for commands and timed messages what each
 * part of them was (`facts:<id>`), to say what changed.
 */
import { createHash } from "node:crypto";
import { commandRuleParts, readCommand, readTimed, SHARED_COOLDOWN_KEY, sharedCooldownsOf, type Commands } from "../commands/index.js";
import type { Counter, Counters } from "../counters/index.js";
import type { Rule, RuleStore } from "../engine/index.js";
import { ownRolesArea, roleUsedBy, viewerRecordsArea } from "../regulars/index.js";
import type { Settings } from "../settings/index.js";
import type { BuiltinCommands } from "../stream-info/index.js";
import { andList } from "./model.js";
import { quotesArea, viewerPointsArea, type ImportUndo } from "./stores.js";

export interface TakeOutDeps {
  settings: Pick<Settings, "get" | "set">;
  rules: Pick<RuleStore, "list" | "get" | "update" | "remove" | "setEnabled">;
  commands: Pick<Commands, "settings">;
  counters: Pick<Counters, "list" | "update" | "set" | "remove">;
  builtins?: Pick<BuiltinCommands, "list" | "save">;
  /** Saves the people Viewers holds in memory, before the roles an import gave are taken off them (VIEW5-1). */
  flushViewers?: () => Promise<void>;
}

/** Something a take-out leaves, and why: "!dance", "you gave it a longer wait on 21 December. Delete it in Commands if you don't want it." */
export interface KeptItem {
  name: string;
  why: string;
}

export interface TakenOut {
  removed: number;
  /** Changed since the import, or still used by something of the streamer's, so left as they are. */
  kept: KeptItem[];
  /** The rules the import added that go (or, in a dry run, would go). */
  gone: string[];
  /** Everything is out, but the disk would not take it yet (saving is tried again by itself). */
  notSaved: boolean;
}

/** A save the disk refused. What was being saved is in use, and is tried again by itself (settings/store.ts). */
export const isNotSaved = (err: unknown): boolean => (err as { code?: unknown } | null)?.code === "write-failed";

/** The same data gives the same text, whatever order its keys are in. */
function inOrder(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(inOrder);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => [k, inOrder(v)]),
  );
}
export const mark = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(inOrder(value)) ?? "")
    .digest("hex")
    .slice(0, 16);

/** Everything about a rule but its dates, and the shared cooldowns, which every command follows by itself. */
export function ruleMark(rule: Rule): string {
  const { name, kind, enabled, triggers, conditions, actions, whileRunning, alsoPlayAlert, meta } = rule;
  const own = conditions.filter((c) => c.kind !== "cooldown" || c.key !== SHARED_COOLDOWN_KEY);
  return mark([name, kind, enabled, triggers, own, actions, whileRunning, alsoPlayAlert, meta.description, meta.group ?? null, meta.tags]);
}
const counterMark = (c: { value?: unknown; min?: unknown }): string => mark([c.value, c.min]);
/** A counter the import made: its count, and everything else about it the streamer sets. */
const addedCounterMark = (c: Counter): string => mark([c.name, c.label, c.value, c.step, c.min, c.startAt, c.chat]);
const roleMark = (r: { name: string; colour: string }): string => mark([r.name, r.colour]);

/**
 * The marks after ShowSteward itself changed rules (alerts moved into their themes, decision 92): one that was as the
 * import left it still is. The same object back when none is among them.
 */
export function marksFollowing(marks: Record<string, string>, changed: readonly { readonly before: Rule; readonly after: Rule }[]): Record<string, string> {
  let next = marks;
  for (const { before, after } of changed)
    for (const key of [`added:${before.id}`, `rule:${before.id}`]) if (marks[key] === ruleMark(before)) next = { ...next, [key]: ruleMark(after) };
  return next;
}

/** The marks after animations made of layers are read as HTML (0.1.0-beta.8): one that was as the import left it still is. */
export function marksOfConverted(
  marks: Record<string, string>,
  { layersOf, get }: { readonly layersOf: (id: string) => unknown; readonly get: (id: string) => unknown },
): Record<string, string> {
  let next = marks;
  for (const [key, was] of Object.entries(marks)) {
    const id = /^(?:animation|setAnimation):(.+)$/.exec(key)?.[1];
    const layers = id === undefined ? null : layersOf(id);
    if (id !== undefined && layers !== null && was === mark(layers)) next = { ...next, [key]: mark(get(id)) };
  }
  return next;
}

/** A command's or timed message's parts as the import left them, to say which the streamer changed: marks for text, numbers for waits. */
export type RuleFacts =
  | { kind: "command"; name: string; enabled: boolean; wait: number; userWait: number; who: string; words: string; does: string; when: string }
  | { kind: "timer"; name: string; enabled: boolean; every: number; says: string; when: string };

export function ruleFacts(rule: Rule): RuleFacts | null {
  if (rule.kind === "command") {
    const { command: c } = readCommand(rule, sharedCooldownsOf(rule));
    return {
      kind: "command",
      name: rule.name,
      enabled: rule.enabled,
      wait: c.cooldownSeconds,
      userWait: c.userCooldownSeconds,
      // The streamer's own roles beside the level (decision record 63); just the level for a command with none.
      who: c.roles && c.roles.length > 0 ? `${c.permission}+${mark([...c.roles].sort())}` : c.permission,
      words: mark(c.aliases),
      does: mark([c.reply, c.animation, c.sound, c.soundVolume, c.readAloud]),
      when: mark([c.modsSkipCooldown, c.liveOnly]),
    };
  }
  if (rule.kind === "timer") {
    const { timed: t } = readTimed(rule);
    return {
      kind: "timer",
      name: rule.name,
      enabled: rule.enabled,
      every: t.intervalMinutes,
      says: mark(t.messages),
      when: mark([t.minChatLines, t.onlyWhenLive, t.atStreamStart]),
    };
  }
  return null;
}

/** The facts kept in the record; null for a record made before they were (its kept items say "changed it"). */
export function parseFacts(text: string | undefined): RuleFacts | null {
  if (!text) return null;
  try {
    const facts = JSON.parse(text) as RuleFacts | null;
    return facts?.kind === "command" || facts?.kind === "timer" ? facts : null;
  } catch {
    return null;
  }
}

/** What the streamer did to a rule since, part by part ("gave it a longer wait"). Empty when it can't be told. */
export function changeWords(before: RuleFacts | null, rule: Rule): string[] {
  const now = ruleFacts(rule);
  if (!before || !now) return [];
  const out: string[] = [];
  if (before.name !== now.name) out.push(`renamed it from ${before.name}`);
  if (before.enabled !== now.enabled) out.push(now.enabled ? "switched it on" : "switched it off");
  if (before.kind === "command" && now.kind === "command") {
    const moved = [now.wait - before.wait, now.userWait - before.userWait].filter((d) => d !== 0);
    if (moved.length > 0)
      out.push(moved.every((d) => d > 0) ? "gave it a longer wait" : moved.every((d) => d < 0) ? "gave it a shorter wait" : "changed its waits");
    if (before.who !== now.who) out.push("changed who can use it");
    if (before.words !== now.words) out.push("changed its other names");
    if (before.does !== now.does) out.push("changed what it does");
    if (before.when !== now.when) out.push("changed when it can be used");
  } else if (before.kind === "timer" && now.kind === "timer") {
    if (before.every !== now.every) out.push(now.every < before.every ? "made it come round more often" : "made it come round less often");
    if (before.says !== now.says) out.push("changed what it says");
    if (before.when !== now.when) out.push("changed when it is sent");
  }
  return out;
}

/** "21 December", on this PC's calendar. */
export const dayText = (ms: number): string => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long" });

const DELETE_IT: Readonly<Partial<Record<Rule["kind"], string>>> = {
  command: "Delete it in Commands if you don't want it.",
  timer: "Delete it in Automation if you don't want it.",
};

/**
 * Why a rule is kept (S-30-v1-out): what was changed, when, and what to do. `added`: the import made
 * it, so the streamer deletes it themselves; otherwise the import changed one of theirs, which isn't
 * put back as it was.
 */
export function ruleKeptWhy(rule: Rule, facts: string | undefined, added: boolean): string {
  const parts = changeWords(parseFacts(facts), rule);
  const what = parts.length === 0 || parts.length > 3 ? "changed it" : andList(parts);
  const when = `you ${what} on ${dayText(rule.meta.updatedAt)}`;
  return added
    ? `${when}. ${DELETE_IT[rule.kind] ?? "Delete it yourself if you don't want it."}`
    : `${when}, after the import changed it, so it isn't put back as you had it before.`;
}

/** Marks of everything an import changed in place, as it is now. Taken when the import has finished. */
export function marksOf(undo: ImportUndo, deps: Pick<TakeOutDeps, "settings" | "rules" | "counters">): Record<string, string> {
  const out: Record<string, string> = {};
  // What it added too, so one the streamer has changed since stays (S-30 "Changed since, so kept").
  const facts = (rule: Rule): void => {
    const f = ruleFacts(rule);
    if (f) out[`facts:${rule.id}`] = JSON.stringify(f);
  };
  for (const id of undo.addedRules) {
    const rule = deps.rules.get(id);
    if (!rule) continue;
    out[`added:${rule.id}`] = ruleMark(rule);
    facts(rule);
  }
  for (const raw of undo.changedRules) {
    const rule = deps.rules.get((raw as Rule).id);
    if (!rule) continue;
    out[`rule:${rule.id}`] = ruleMark(rule);
    facts(rule);
  }
  for (const counter of deps.counters.list()) if (undo.addedCounters.includes(counter.id)) out[`addedCounter:${counter.id}`] = addedCounterMark(counter);
  for (const raw of undo.changedCounters) {
    const counter = deps.counters.list().find((c) => c.id === (raw as { id: string }).id);
    if (counter) out[`counter:${counter.id}`] = counterMark(counter);
  }
  if (undo.quotesBefore) out.quotes = mark(deps.settings.get(quotesArea).quotes);
  if (undo.currenciesBefore) out.currencies = mark(deps.settings.get(viewerPointsArea).currencies);
  for (const role of deps.settings.get(ownRolesArea).roles) if (undo.addedRoles.includes(role.id)) out[`role:${role.id}`] = roleMark(role);
  return out;
}

/**
 * Takes everything in the record out. Running it twice, or on a part-finished import, is safe.
 * `dryRun`: changes nothing, and says what would be kept (S-30 "Take it all out again", before the yes).
 */
export async function takeOut(undo: ImportUndo, deps: TakeOutDeps, options: { dryRun?: boolean } = {}): Promise<TakenOut> {
  const result: TakenOut = { removed: 0, kept: [], gone: [], notSaved: false };
  const marks = undo.after;
  const save = async (run: () => Promise<unknown>): Promise<void> => {
    if (options.dryRun) return;
    try {
      await run();
    } catch (err) {
      if (!isNotSaved(err)) throw err;
      result.notSaved = true;
    }
  };
  /** True when it should be put back: it isn't as it was already, and only the import has changed it. */
  const putBack = (key: string, before: string, now: string, kept: KeptItem): boolean => {
    if (now === before) return false;
    if (marks?.[key] === undefined || marks[key] === now) return true;
    result.kept.push(kept);
    return false;
  };

  for (const id of undo.addedRules) {
    const rule = deps.rules.get(id);
    if (!rule) continue;
    const was = marks?.[`added:${id}`];
    if (was !== undefined && was !== ruleMark(rule)) {
      result.kept.push({ name: rule.name, why: ruleKeptWhy(rule, marks?.[`facts:${id}`], true) });
      continue;
    }
    await save(() => deps.rules.remove(id));
    result.gone.push(id);
    result.removed++;
  }
  for (const id of undo.addedCounters) {
    const counter = deps.counters.list().find((c) => c.id === id);
    if (!counter) continue;
    // None in a record from before these were kept: it goes, as everything did then.
    const was = marks?.[`addedCounter:${id}`];
    if (was !== undefined && was !== addedCounterMark(counter)) {
      result.kept.push({
        name: `the counter ${counter.name}`,
        why: "you have counted on it or changed it since it came in, so it stays as it is now. Delete it in Counters if you don't want it.",
      });
      continue;
    }
    await save(() => deps.counters.remove(id));
    result.removed++;
  }
  /** Rules put back as they were before the import: whatever role it gave them goes with that. */
  const putBackRules = new Set<string>();
  for (const raw of undo.changedRules) {
    const before = raw as Rule;
    const now = typeof before?.id === "string" ? deps.rules.get(before.id) : null;
    if (!now) continue;
    const kept = { name: now.name, why: ruleKeptWhy(now, marks?.[`facts:${now.id}`], false) };
    if (!putBack(`rule:${now.id}`, ruleMark(before), ruleMark(now), kept)) continue;
    putBackRules.add(before.id);
    // The shared cooldowns may have changed since: a command gets today's.
    const view = before.kind === "command" ? readCommand(before, sharedCooldownsOf(before)) : null;
    const conditions = view?.editable ? commandRuleParts(view.command, deps.commands.settings()).conditions : before.conditions;
    await save(() =>
      deps.rules.update(before.id, {
        name: before.name,
        kind: before.kind,
        enabled: before.enabled,
        triggers: before.triggers,
        conditions,
        actions: before.actions,
        whileRunning: before.whileRunning,
        alsoPlayAlert: before.alsoPlayAlert,
        meta: { description: before.meta.description, group: before.meta.group, tags: before.meta.tags },
      }),
    );
  }
  for (const raw of undo.changedCounters) {
    const before = raw as { id?: string; min?: number; value?: number };
    const now = deps.counters.list().find((c) => c.id === before.id);
    if (!now) continue;
    const kept = { name: `the counter ${now.name}`, why: "its count has changed since it came in, so it keeps the count it has now." };
    if (!putBack(`counter:${now.id}`, counterMark(before), counterMark(now), kept)) continue;
    await save(() => deps.counters.update(now.id, { min: before.min ?? 0 }));
    await save(() => deps.counters.set(now.id, before.value ?? 0, { via: "window" }));
  }
  for (const id of undo.switchedOff) {
    if (options.dryRun) continue;
    try {
      await save(() => switchOn(id, deps));
    } catch {
      // Its word has gone to something else since.
      result.kept.push({
        name: id.startsWith("counter:") ? `the command of the counter ${id.slice(8)}` : `!${id.split(":").pop() ?? id}`,
        why: "its word is used by something else now, so it stays off. Switch it on again yourself if you want it.",
      });
    }
  }
  if (undo.quotesBefore) {
    const now = deps.settings.get(quotesArea).quotes;
    // Only the book readers look at goes back: the other channels' books stay as they are (lesson 41).
    const before = quotesArea.parse({ ...deps.settings.get(quotesArea), quotes: undo.quotesBefore });
    if (
      putBack("quotes", mark(before.quotes), mark(now), { name: "your quotes", why: "they have changed since they came in, so they stay as they are now." })
    ) {
      await save(() => deps.settings.set(quotesArea, before));
      result.removed += Math.max(0, now.length - before.quotes.length);
    }
  }
  if (undo.currenciesBefore) {
    // Only the currencies go back: the switch, "Nobody earns" and the lines stay as they are now.
    const before = viewerPointsArea.parse({ ...deps.settings.get(viewerPointsArea), currencies: undo.currenciesBefore });
    const kept = { name: "your viewer points", why: "viewers' points have changed since they came in, so they stay as they are now." };
    if (putBack("currencies", mark(before.currencies), mark(deps.settings.get(viewerPointsArea).currencies), kept))
      await save(() => deps.settings.set(viewerPointsArea, before));
  }
  if (!options.dryRun) await takeOutGiven(undo, deps, save);
  await takeOutRoles(undo, deps, result, { save, going: new Set(result.gone), putBack: putBackRules });
  return result;
}

/**
 * The roles the import gave to the people in them in Firebot come off those people again (VIEW5-1), before the roles
 * themselves are looked at. Somebody it added to Viewers only to hold the role, with nothing else kept since, goes.
 */
async function takeOutGiven(undo: ImportUndo, deps: TakeOutDeps, save: (run: () => Promise<unknown>) => Promise<void>): Promise<void> {
  const gave = undo.gaveRoles ?? [];
  if (gave.length === 0) return;
  await deps.flushViewers?.();
  const records = deps.settings.get(viewerRecordsArea);
  let changed = false;
  const channels = records.channels.map((c) => {
    const here = gave.filter((g) => g.channel === c.channel);
    if (here.length === 0) return c;
    const people = c.people.flatMap((p) => {
      const off = new Set(here.filter((g) => g.people.includes(p.id)).map((g) => g.role));
      if (off.size === 0 || !p.roles.some((r) => off.has(r))) return [p];
      changed = true;
      const roles = p.roles.filter((r) => !off.has(r));
      const madeHere = here.some((g) => g.made.includes(p.id));
      const bare = roles.length === 0 && p.note === "" && p.firstSeen === null && p.lastHere === null && p.streams === 0 && p.messages === 0;
      return madeHere && bare ? [] : [{ ...p, roles }];
    });
    return { ...c, people };
  });
  if (changed) await save(() => deps.settings.set(viewerRecordsArea, { ...records, channels }));
}

/**
 * The roles the import made go (decision record 63), last, once the commands that came with them have. One the streamer
 * has changed, given to people, or picked in a command or rule that stays is theirs now: it stays, so nothing is left
 * picking a role that has gone.
 */
async function takeOutRoles(
  undo: ImportUndo,
  deps: TakeOutDeps,
  result: TakenOut,
  ctx: { save: (run: () => Promise<unknown>) => Promise<void>; going: ReadonlySet<string>; putBack: ReadonlySet<string> },
): Promise<void> {
  const made = new Set(undo.addedRoles);
  const roles = deps.settings.get(ownRolesArea).roles;
  if (!roles.some((r) => made.has(r.id))) return;
  const staying = deps.rules.list().filter((r) => !ctx.going.has(r.id) && !ctx.putBack.has(r.id));
  // Given by the streamer, not by the import itself (VIEW5-1): those come off with it.
  const gaveTo = new Set((undo.gaveRoles ?? []).flatMap((g) => g.people.map((id) => `${g.channel}:${g.role}:${id}`)));
  const given = new Set(
    deps.settings.get(viewerRecordsArea).channels.flatMap((c) => c.people.flatMap((p) => p.roles.filter((r) => !gaveTo.has(`${c.channel}:${r}:${p.id}`)))),
  );
  const gone = new Set<string>();
  for (const role of roles) {
    if (!made.has(role.id)) continue;
    const name = `the role ${role.name}`;
    const was = undo.after?.[`role:${role.id}`];
    const used = roleUsedBy(staying, role.id);
    // A built-in picking it (S-29) is the streamer's own choice, as one of their commands is.
    const builtins = (deps.builtins?.list().commands ?? []).filter((c) => c.roles.includes(role.id)).map((c) => `!${c.name}`);
    const users = [...used.commands, ...builtins, ...used.rules.map((r) => `your rule "${r}"`)];
    if (was !== undefined && was !== roleMark(role))
      result.kept.push({ name, why: "you changed it since it came in, so it stays. Delete it in Viewers if you don't want it." });
    else if (given.has(role.id))
      result.kept.push({ name, why: "you gave it to people since it came in, so it stays. Delete it in Viewers if you don't want it." });
    else if (users.length > 0)
      result.kept.push({
        name,
        why: `${andList(users.slice(0, 3))}${users.length > 3 ? " and more" : ""} still ${users.length === 1 ? "uses" : "use"} it, so it stays. Delete it in Viewers if you don't want it.`,
      });
    else gone.add(role.id);
  }
  if (gone.size === 0) return;
  await ctx.save(() => deps.settings.set(ownRolesArea, { roles: deps.settings.get(ownRolesArea).roles.filter((r) => !gone.has(r.id)) }));
  result.removed += gone.size;
}

/** Puts back on what "Use Firebot's" switched off. See ImportUndo.switchedOff for the names. */
async function switchOn(id: string, deps: TakeOutDeps): Promise<void> {
  const [what, name = "", alias] = id.split(":");
  if (what === "counter") {
    const counter = deps.counters.list().find((c) => c.id === name);
    if (counter && !counter.chat.enabled) await deps.counters.update(name, { chat: { enabled: true } });
    return;
  }
  if (what === "builtin") {
    const builtin = deps.builtins?.list().commands.find((c) => c.id === name);
    if (!builtin) return;
    if (alias === undefined) await deps.builtins?.save({ id: builtin.id, enabled: true });
    else if (!builtin.aliases.includes(alias)) await deps.builtins?.save({ id: builtin.id, aliases: [...builtin.aliases, alias] });
    return;
  }
  if (deps.rules.get(id)) await deps.rules.setEnabled(id, true);
}
