/**
 * The check list (W-22), the names to choose (W-23, S-30) and the alerts (W-24), from what was read
 * (model.ts) and what ShowSteward already has. Pure.
 *
 * Clash rules (decision record 39, approved with the screens):
 * - Something with the same name as something already here is a clash, and is asked about.
 * - A clash starts on Keep both, with a free new name ("!title2", "Coins (Firebot)").
 * - A clash with a built-in command that does a fixed job (a clip, a marker: SAME_JOB_BUILT_INS)
 *   starts on Skip, because the two do the same thing. Built-in commands are whichever commands the
 *   Commands module lists as `builtIn`, so ones added later are covered as they arrive.
 * - "theirs" is "Use Firebot's" for a built-in (the built-in is switched off) and "Replace mine"
 *   for one of the streamer's own (what is attached to it is kept).
 * - "Replace mine" takes the place of a command of the same main name. One that only answers to it as
 *   another name, and a rule made in the rule editor, stay: the word is taken off them.
 */
import type { ImportClash, ImportRow, ImportStatus, SettingsImportPreview } from "@showsteward/protocol";
import { IMPORT_SOURCE_NAMES, REGULARS_LIMITS } from "@showsteward/protocol";
import { sameRoleName } from "../regulars/index.js";
import { andList, plural, thousands, type Incoming, type IncomingCommand, type Outcome } from "./model.js";

/**
 * Built-in commands that do one fixed job, so another app's command of the same name is taken to do
 * the same and starts on Skip (W-23: "They do the same thing, so ShowSteward's is kept"). Other
 * built-ins (!title, !game, !commands) start on Keep both: ShowSteward's does more or less.
 */
export const SAME_JOB_BUILT_INS: readonly string[] = ["clip", "marker"];

export interface ExistingCommand {
  /** The rule's, counter's or built-in's id. */
  id: string;
  /** What has the word: a command or rule, a counter's own command, or a built-in with no rule (!title, !game, !clip, !marker). */
  what: "rule" | "counter" | "builtin";
  name: string;
  aliases: string[];
  builtIn: boolean;
  /** Not switched off. */
  enabled: boolean;
  /** For a rule. Missing for a counter and a built-in with no rule. */
  rule?: {
    /** "your !socials", "your rule "BRB"". */
    called: string;
    /** The command's form shows all of it, so another command can take its place. False for one changed in the rule editor. */
    plain: boolean;
    /** Nothing starts it but one word. */
    oneWord: boolean;
  };
  /** S-30's "Yours": what it does here. */
  mine: string;
}

export interface ExistingNamed {
  id: string;
  name: string;
  mine: string;
  /** A timed message changed in the rule editor in a way its form can't show. */
  custom?: boolean;
}

/** What ShowSteward has now, as far as clashes go. */
export interface Existing {
  commands: ExistingCommand[];
  timed: ExistingNamed[];
  counters: ExistingNamed[];
  /** How many quotes are in the quote book. */
  quotes: number;
  currencies: ExistingNamed[];
  /** The streamer's own viewer roles (decision record 63). Missing: none. */
  roles?: { id: string; name: string }[];
}

const STATUS_ORDER: readonly ImportStatus[] = ["same", "changed", "cant", "clash"];
const KIND_ORDER = ["command", "timed", "counter", "quotes", "points", "roles"] as const;

const lower = (s: string): string => s.toLowerCase();

/** The first free "!title2", "!title3", ... */
export function freeCommandName(name: string, taken: ReadonlySet<string>): string {
  for (let n = 2; n < 1000; n++) {
    const suffix = String(n);
    const next = `${name.slice(0, 50 - suffix.length)}${suffix}`;
    if (!taken.has(next)) return next;
  }
  return name;
}

/** "Coins (Firebot)", then "Coins (Firebot) 2", ... */
export function freeLabel(name: string, source: string, taken: ReadonlySet<string>, max: number): string {
  const base = `${name} (${source})`.slice(0, max);
  if (!taken.has(lower(base))) return base;
  for (let n = 2; n < 1000; n++) {
    const next = `${base.slice(0, max - String(n).length - 1)} ${n}`;
    if (!taken.has(lower(next))) return next;
  }
  return base;
}

/** The existing command that answers to the incoming one's name, if any: one that is on before one that is off. */
export function commandClash(cmd: Pick<IncomingCommand, "name">, existing: readonly ExistingCommand[]): ExistingCommand | undefined {
  const answering = existing.filter((e) => e.name === cmd.name || e.aliases.includes(cmd.name));
  return answering.find((e) => e.enabled) ?? answering[0];
}

/** Can "Replace mine" put the incoming command in this one's place? Otherwise the word is taken off it. */
const takesPlace = (clash: ExistingCommand, name: string): boolean => !clash.builtIn && clash.rule?.plain === true && clash.name === name;

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** S-30's "Yours", with its name where the card's own title isn't it. */
function mineOf(clash: ExistingCommand, name: string): string {
  if (!clash.rule || clash.builtIn || (clash.rule.plain && clash.name === name)) return clash.mine;
  const also = clash.name === name ? "" : `, which also answers to !${name}`;
  return `${capital(clash.rule.called)}${also} · ${clash.mine}`.slice(0, 600);
}

/** What "Replace mine" (or "Use Firebot's") does to a command or rule of the streamer's, naming it. */
function replaceNote(clash: ExistingCommand, name: string, source: string): string {
  const rule = clash.rule;
  if (clash.builtIn)
    return clash.name === name ? `"Use ${source}'s" switches the built-in one off.` : `"Use ${source}'s" takes !${name} off ShowSteward's !${clash.name}.`;
  if (!rule) return "Switches off your counter's command; the counter and its count stay.";
  if (takesPlace(clash, name)) {
    const others = clash.aliases.length > 0 ? `, other names (${clash.aliases.map((a) => `!${a}`).join(", ")})` : "";
    return `${capital(rule.called)} takes ${source}'s reply and settings in place of its own. It keeps its animation${others}, hotkeys and deck buttons.`;
  }
  if (rule.oneWord) return `Switches ${rule.called} off, as !${name} is all that starts it. Nothing in it is lost.`;
  return `${capital(rule.called)} stays, but no longer answers to !${name}.`;
}

export interface PlanOptions {
  session: string;
}

export interface Plan {
  preview: SettingsImportPreview;
  /** The clashes by key, for apply. */
  clashes: Map<string, PlanClash>;
}

export type PlanClash = ImportClash & {
  existingId: string | null;
  what?: ExistingCommand["what"];
  /** "Replace mine" puts the incoming command in the place of the streamer's. */
  takesPlace?: boolean;
};

const rowOf = (
  key: string,
  kind: ImportRow["kind"],
  name: string,
  theirs: string,
  outcome: Outcome,
  why: readonly string[],
  more: { detail?: string | undefined; video?: string | null | undefined } = {},
): ImportRow => ({
  key,
  kind,
  name: name.slice(0, 120),
  theirs: theirs.slice(0, 600),
  status: outcome,
  why: why.join(" ").slice(0, 600),
  ...(more.detail ? { detail: more.detail.slice(0, 120) } : {}),
  ...(more.video ? { video: true } : {}),
});

export function buildPlan(incoming: Incoming, existing: Existing, options: PlanOptions): Plan {
  const source = IMPORT_SOURCE_NAMES[incoming.source];
  const short = incoming.source === "v1" ? "V1" : source;
  const rows: ImportRow[] = [];
  const clashes = new Map<string, PlanClash>();

  // ---- Commands ----
  const commandNames = new Set<string>();
  for (const e of existing.commands) [e.name, ...e.aliases].forEach((n) => commandNames.add(n));
  for (const c of incoming.commands) if (c.outcome !== "cant") [c.name, ...c.aliases].forEach((n) => commandNames.add(n));
  for (const c of incoming.commands) {
    const clash = c.outcome === "cant" ? undefined : commandClash(c, existing.commands);
    // An other name already used here is left out rather than asked about.
    const taken = c.aliases.filter((a) => existing.commands.some((e) => e.name === a || e.aliases.includes(a)));
    const leftOut = taken.length > 0 ? [`${taken.map((a) => `!${a}`).join(", ")} is already used here, so it is left out.`] : [];
    if (!clash) {
      const why = [...c.why, ...leftOut];
      rows.push(rowOf(c.key, "command", `!${c.name}`, c.theirs, taken.length > 0 && c.outcome === "same" ? "changed" : c.outcome, why, c));
      continue;
    }
    const sameJob = clash.builtIn && SAME_JOB_BUILT_INS.includes(clash.name);
    const newName = freeCommandName(c.name, commandNames);
    commandNames.add(newName);
    clashes.set(c.key, {
      key: c.key,
      kind: "command",
      name: `!${c.name}`,
      builtIn: clash.builtIn,
      mine: mineOf(clash, c.name),
      theirs: c.theirs,
      start: sameJob ? "skip" : "keep-both",
      newName: `!${newName}`,
      canTakeTheirs: true,
      canKeepBoth: true,
      replaceNote: replaceNote(clash, c.name, source),
      existingId: clash.id,
      what: clash.what,
      takesPlace: takesPlace(clash, c.name),
    });
    rows.push({
      key: c.key,
      kind: "command",
      name: `!${c.name}`,
      theirs: c.theirs.slice(0, 600),
      status: "clash",
      why: [
        clash.builtIn
          ? `ShowSteward has its own !${clash.name}. You choose next.`
          : clash.what === "counter"
            ? `One of your counters answers to !${c.name}. You choose next.`
            : clash.name === c.name
              ? `You already have !${c.name}. You choose next.`
              : `${capital(clash.rule?.called ?? "one of yours")} already answers to !${c.name}. You choose next.`,
        ...leftOut,
      ]
        .join(" ")
        .slice(0, 600),
      ...(c.detail ? { detail: c.detail.slice(0, 120) } : {}),
      ...(c.video ? { video: true } : {}),
    });
  }

  // ---- Timed messages, counters, currencies: clash by name ----
  const named = <T extends { key: string; name: string; theirs: string; outcome: Outcome; why: string[] }>(
    kind: "timed" | "counter" | "points",
    items: readonly T[],
    here: readonly ExistingNamed[],
    max: number,
    words: (name: string) => string,
    replaceNote: (item: T, mine: ExistingNamed) => string,
  ): Set<string> => {
    const taken = new Set([...here.map((e) => lower(e.name)), ...items.filter((i) => i.outcome !== "cant").map((i) => lower(i.name))]);
    for (const item of items) {
      const mine = item.outcome === "cant" ? undefined : here.find((e) => lower(e.name) === lower(item.name));
      if (!mine) {
        rows.push(rowOf(item.key, kind, item.name, item.theirs, item.outcome, item.why));
        continue;
      }
      const newName = freeLabel(item.name, short, taken, max);
      taken.add(lower(newName));
      clashes.set(item.key, {
        key: item.key,
        kind,
        name: item.name,
        builtIn: false,
        mine: mine.mine,
        theirs: item.theirs,
        start: "keep-both",
        newName,
        canTakeTheirs: true,
        canKeepBoth: true,
        replaceNote: replaceNote(item, mine),
        existingId: mine.id,
        takesPlace: mine.custom !== true,
      });
      rows.push({ key: item.key, kind, name: item.name.slice(0, 120), theirs: item.theirs.slice(0, 600), status: "clash", why: words(item.name) });
    }
    return taken;
  };
  const timedTaken = named(
    "timed",
    incoming.timed,
    existing.timed,
    100,
    (n) => `You already have a timed message called "${n}". You choose next.`,
    (t, mine) =>
      mine.custom
        ? `Switches your "${t.name}" off and adds ${source}'s beside it. Nothing in yours is lost.`
        : `${source}'s messages and times replace the ones in your "${t.name}".`,
  );
  const counterTaken = named(
    "counter",
    incoming.counters,
    existing.counters,
    40,
    (n) => `You already have a counter called ${n}. You choose next.`,
    (c) => `Keeps your command, hotkey and place on stream; the count becomes ${thousands(c.value)}.`,
  );
  const pointsTaken = named(
    "points",
    incoming.currencies,
    existing.currencies,
    40,
    (n) => `You already have viewer points called ${n}. You choose next.`,
    () => `Each viewer's balance, and how points are earned, become ${source}'s; viewers only in yours keep theirs.`,
  );

  // ---- Quotes: one quote book ----
  if (incoming.quotes) {
    const q = incoming.quotes;
    const name = plural(q.quotes.length, "quote", "quotes");
    if (existing.quotes > 0 && q.quotes.length > 0) {
      clashes.set(q.key, {
        key: q.key,
        kind: "quotes",
        name: "Quote book",
        builtIn: false,
        mine: plural(existing.quotes, "quote", "quotes"),
        theirs: name,
        start: "keep-both",
        newName: "",
        canTakeTheirs: true,
        canKeepBoth: true,
        replaceNote: `Your quotes are replaced by ${source}'s.`,
        existingId: null,
      });
      rows.push({
        key: q.key,
        kind: "quotes",
        name,
        theirs: q.theirs,
        status: "clash",
        why: "You already have quotes. You choose next: keep both numbers them after yours.",
      });
    } else if (q.quotes.length === 0) rows.push(rowOf(q.key, "quotes", "No quotes", q.theirs, "cant", ["There were no quotes to read."]));
    else rows.push(rowOf(q.key, "quotes", name, q.theirs, q.outcome, q.why));
  }

  // ---- The streamer's own viewer roles: one of the same name is used, not made again ----
  const rolesHere = existing.roles ?? [];
  let roomForRoles = REGULARS_LIMITS.roles - rolesHere.length;
  for (const r of incoming.roles) {
    const mine = rolesHere.find((h) => sameRoleName(h.name, r.name));
    const uses = r.usedBy.length > 0 ? ` ${andList(r.usedBy)} ${r.usedBy.length === 1 ? "uses" : "use"} yours.` : "";
    if (mine) rows.push(rowOf(r.key, "roles", r.name, r.theirs, "same", [`You already have a role called ${mine.name}, so it isn't made again.${uses}`]));
    else if (roomForRoles <= 0) rows.push(rowOf(r.key, "roles", r.name, r.theirs, "cant", [`ShowSteward keeps up to ${REGULARS_LIMITS.roles} roles.`]));
    else {
      roomForRoles--;
      rows.push(rowOf(r.key, "roles", r.name, r.theirs, r.outcome, r.why));
    }
  }

  rows.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status));

  const counts = { same: 0, changed: 0, cant: 0, clash: 0 };
  for (const r of rows) counts[r.status]++;
  const alerts = incoming.alerts.map((a) => ({ key: a.key, theirs: a.theirs, targets: [...a.targets], enabled: a.enabled, words: a.words, note: a.note }));
  const empty = rows.every((r) => r.status === "cant") && !alerts.some((a) => a.targets.length > 0);
  const widened = incoming.commands.filter((c) => c.widened && c.outcome !== "cant").map((c) => `!${c.name}`);

  return {
    preview: {
      session: options.session,
      source: incoming.source,
      problems: incoming.problems.slice(0, 8),
      rows: rows.slice(0, 2000),
      clashes: [...clashes.values()].map(({ existingId: _, what: _what, takesPlace: _takesPlace, ...c }) => c),
      alerts: alerts.slice(0, 60),
      counts,
      widened: widened.slice(0, 2000),
      empty,
      taken: {
        command: [...commandNames].slice(0, 5000),
        counter: [...counterTaken].slice(0, 5000),
        timed: [...timedTaken].slice(0, 5000),
        points: [...pointsTaken].slice(0, 5000),
      },
    },
    clashes,
  };
}

/** "Save the list": every row and alert, in words. */
export function listText(preview: SettingsImportPreview, readAt: Date, extra: { leftBehind?: { name: string; why: string }[] } = {}): string {
  const source = IMPORT_SOURCE_NAMES[preview.source];
  const when = readAt.toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const out: string[] = [`ShowSteward: what comes across from ${source}`, `Read on ${when}`, ""];
  const STATUS_WORDS: Readonly<Record<ImportStatus, string>> = {
    same: "as it is",
    changed: "with a change",
    cant: "can't come across",
    clash: "has a name to choose",
  };
  const HEADINGS: Readonly<Record<ImportRow["kind"], string>> = {
    command: "Commands",
    timed: "Timed messages",
    counter: "Counters",
    quotes: "Quotes",
    points: "Viewer points",
    roles: "Your viewer roles",
  };
  for (const kind of KIND_ORDER) {
    const rows = preview.rows.filter((r) => r.kind === kind);
    if (rows.length === 0) continue;
    out.push(HEADINGS[kind]);
    for (const r of rows) out.push(`  ${r.name}: ${STATUS_WORDS[r.status]}. In ${source}: ${r.theirs}.${r.why ? ` ${r.why}` : ""}`);
    out.push("");
  }
  if (preview.alerts.length > 0) {
    out.push("Alerts");
    for (const a of preview.alerts) {
      const target = a.targets.length > 0 ? `becomes ShowSteward's ${a.targets.join(" and ")} alert, ${a.enabled ? "on" : "off"}` : "no matching alert";
      out.push(`  ${a.theirs}: ${target}.${a.words ? ` Words: ${a.words}` : ""}${a.note ? ` ${a.note}` : ""}`);
    }
    out.push("");
  }
  if (extra.leftBehind && extra.leftBehind.length > 0) {
    out.push("Left behind");
    for (const l of extra.leftBehind) out.push(`  ${l.name}: ${l.why}`);
    out.push("");
  }
  return `${out.join("\n").trimEnd()}\n`;
}
