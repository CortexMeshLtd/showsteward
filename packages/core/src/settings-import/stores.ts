/**
 * Where things brought across from another app are kept, and the record of the last import, so
 * "Take it all out again" can undo it (decision record 39).
 *
 * - `quotes`: the quote book, numbered as it was in the other app (!quote 17 finds the same quote). Its page
 *   and chat commands are ../quotes (decision record 63, S-52).
 * - `viewer-points`: named currencies with how they are earned, and each viewer's balance by Twitch
 *   user id (so a name change loses nothing).
 * - `settings-import`: the last import: what it added, what it changed (with what was there before)
 *   and what it left behind, until it is taken out again.
 *
 * Each parser fills in defaults, drops unknown keys and throws a plain sentence when the data is bad.
 */
import { IMPORT_EARLIER_KEPT, QUOTES_LIMITS } from "@showsteward/protocol";
import { CHANNEL_ID, defineArea, parseChannelHeld, switchChannel, type ChannelHeld } from "../settings/index.js";

type Obj = Record<string, unknown>;

const bad = (message: string): never => {
  throw new Error(message);
};
const obj = (value: unknown, what: string): Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Obj) : bad(`${what} must be an object.`);
const list = (value: unknown, max: number, what: string): unknown[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return bad(`${what} must be a list of at most ${max}.`);
  return value;
};
const str = (value: unknown, max: number, what: string, fallback = ""): string => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") return bad(`${what} must be text.`);
  return value.slice(0, max);
};
const whole = (value: unknown, min: number, max: number, what: string, fallback: number): number => {
  if (value === undefined || value === null) return fallback;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) return bad(`${what} must be a whole number from ${min} to ${max}.`);
  return value as number;
};
const when = (value: unknown): number | null => (Number.isInteger(value) && (value as number) >= 0 ? (value as number) : null);

// ---- Quotes ----

// The quote book's own limits (decision record 63, S-52), one place for both.
export const MAX_QUOTES = QUOTES_LIMITS.quotes;
export const MAX_QUOTE_LENGTH = QUOTES_LIMITS.text;

export interface Quote {
  /** Its number: !quote 17. */
  id: number;
  text: string;
  /** Who said it. */
  by: string;
  /** Who added it. */
  addedBy: string;
  /** The game or category it was said in. */
  game: string;
  /** When it was added, milliseconds since the Unix epoch; null when not known. */
  at: number | null;
}

/**
 * The quote book of each channel (lesson 41): `quotes` is the book of `channel`, where every reader looks; the
 * other channels' books are aside in `elsewhere` (../settings/channel-books.ts). Version 1 kept one book for every
 * channel: it has no owner until a channel is signed in.
 */
export interface QuotesSettings extends ChannelHeld<Quote[]> {
  quotes: Quote[];
}

export function parseQuote(value: unknown): Quote {
  const q = obj(value, "A quote");
  const text = str(q.text, MAX_QUOTE_LENGTH, "A quote's words").trim();
  if (!text) bad("A quote needs its words.");
  return {
    id: whole(q.id, 1, QUOTES_LIMITS.number, "A quote's number", 1),
    text,
    by: str(q.by, QUOTES_LIMITS.name, "Who said it"),
    addedBy: str(q.addedBy, QUOTES_LIMITS.name, "Who added it"),
    game: str(q.game, QUOTES_LIMITS.game, "The game"),
    at: when(q.at),
  };
}

/** One channel's quotes, numbered once each, in number order. */
export function parseQuoteBook(value: unknown): Quote[] {
  const quotes = list(value, MAX_QUOTES, "The quotes").map(parseQuote);
  const seen = new Set<number>();
  for (const q of quotes) {
    if (seen.has(q.id)) bad(`Two quotes have the number ${q.id}.`);
    seen.add(q.id);
  }
  return quotes.sort((a, b) => a.id - b.id);
}

export const quotesArea = defineArea<QuotesSettings>({
  name: "quotes",
  version: 2,
  defaults: { quotes: [], channel: null, fromBefore: null, elsewhere: [] },
  parse(data) {
    const d = obj(data, "The quotes");
    return { quotes: parseQuoteBook(d.quotes), ...parseChannelHeld(d, parseQuoteBook, "The quotes") };
  },
  // Version 1 had one book for every channel: the first channel signed in takes it.
  migrations: [{ from: 1, migrate: (data) => ({ ...obj(data, "The quotes"), channel: null, fromBefore: null, elsewhere: [] }) }],
});

/** The quotes area with `channel`'s book where readers look; the same object when it already is. */
export function quotesForChannel(kept: QuotesSettings, channel: string | null): QuotesSettings {
  if (channel === null) return kept;
  const next = switchChannel(
    kept,
    kept.quotes,
    channel,
    () => [],
    (q) => q.length === 0,
  );
  if (!next) return kept;
  const { active, ...held } = next;
  return { ...held, quotes: active };
}

// ---- Viewer points ----

// Viewer points (decision record 60) keep their area with the rest of viewer points (../points/area.ts).
export { currencyIdFromName, viewerPointsArea, type Currency, type KeptBalance, type ViewerPointsSettings } from "../points/index.js";

// ---- The last import ----

/** One line of W-25: "34 commands", "7 with a change · !title kept as !title2". */
export interface DoneLine {
  kind: string;
  title: string;
  detail: string;
}

export interface LeftLine {
  name: string;
  mono: boolean;
  why: string;
}

/** What "Take it all out again" needs: what was added, and what was there before anything was changed. */
export interface ImportUndo {
  /** Rules (commands, timed messages, alerts) added. */
  addedRules: string[];
  /** Rules changed in place (Replace mine, alerts), as they were before. */
  changedRules: unknown[];
  /**
   * What was switched off for "Use Firebot's" or "Replace mine": a rule's id, "counter:<id>" for a
   * counter's own command, "builtin:<name>", or "builtin:<name>:<word>" for one other name of it.
   */
  switchedOff: string[];
  addedCounters: string[];
  /** Counters changed by Replace mine, as they were before. */
  changedCounters: unknown[];
  /** The quote book before, when it changed. */
  quotesBefore: unknown[] | null;
  /** The currencies before, when they changed. */
  currenciesBefore: unknown[] | null;
  /**
   * The streamer's own viewer roles the import made (decision record 63), by id: only these go when it is taken out.
   * A role of the same name that was there already was used, and isn't listed. Empty in a record from before roles came.
   */
  addedRoles: string[];
  /**
   * Who was given a role by the import, with who is in it in Firebot (VIEW5-1): the channel, the role, the people given
   * it (by Twitch id), and those of them who weren't kept in Viewers before (`made`). Only these lose it again when it is
   * taken out. Missing in a record from before roles came with their people.
   */
  gaveRoles?: GaveRole[];
  /**
   * A mark of each thing as the import left it (undo.ts), so what the streamer has changed since is
   * left alone. Missing while an import is under way, and in a record from before marks were kept.
   */
  after?: Record<string, string>;
  /** What came from Intermission V1 besides rules (decision record 59). */
  v1?: V1Undo;
}

/** One role given to people by an import (ImportUndo.gaveRoles). */
export interface GaveRole {
  channel: string;
  role: string;
  people: string[];
  made: string[];
}

/** A scene item in OBS. */
export interface SceneItemRecord {
  sceneName: string;
  sceneUuid: string;
  sceneItemId: number;
}

/** An alert set an import from V1 made. */
export interface V1Set {
  id: string;
  name: string;
  from: string;
  /** The animations the import made for it; missing in a record from before they were kept. */
  members?: string[];
}

/** What a take-out still has to put back in OBS: kept apart from the last import's record, so a new import can't lose it (IMP5-6). */
export interface ObsWaiting {
  /** Where the overlay was added, to come out again. */
  overlayAdded: (SceneItemRecord & { sourceUuid: string })[];
  /** V1's sources hidden, to show again. */
  hidden: SceneItemRecord[];
}

/** What an import from V1 made, changed in OBS, and what was there before. */
export interface V1Undo {
  /** Videos added to the media library (not ones that were there already). */
  assets: string[];
  /** The command animations made. */
  animations: string[];
  videos: { count: number; bytes: number };
  /**
   * The alert set of the streamer's own made, and what it was copied from. `members`: the animations the import
   * made for it (IMP5-1); missing in a record from before they were kept.
   */
  set: V1Set | null;
  /** The set the alerts used before (null: a mix). */
  alertSetBefore: string | null;
  /** The theme of the streamer's own made. */
  theme: { id: string; name: string } | null;
  /** Sets and themes an earlier import from V1 made, joined into this record when V1 came across again (IMP5-2). */
  earlier?: { set: V1Set | null; theme: { id: string; name: string } | null }[];
  /** The theme in use before. */
  themeBefore: string;
  /** V1's waits came as the shared waits: what they were before. */
  sharedBefore: { sharedCooldownSeconds: number; sharedUserCooldownSeconds: number } | null;
  /** placed, later ("Do this later"), or none. */
  places: "placed" | "later" | "none";
  /** Layouts made, with their names and scenes for the summary. */
  layouts: { id: string; name: string; scenes: string[] }[];
  /** Each scene given a new layout, and the layout it showed before (null: the default). */
  scenesBefore: { name: string; uuid: string; layout: string | null }[];
  /** S-30's "Gameplay and Just Chatting moved from your layouts Main and Just Chatting". */
  moved: string | null;
  /** Where the overlay was added in OBS, and its source. */
  overlayAdded: (SceneItemRecord & { sourceUuid: string })[];
  /** V1's sources hidden in OBS. */
  hidden: SceneItemRecord[];
  /** V1's sources when OBS was last read, by scene, with their items (for hiding). */
  sources: { scene: string; sceneUuid: string; items: { name: string; sceneItemId: number }[] }[];
  /** Taken out while OBS was closed: the overlay comes out and V1's sources show again when it next connects. */
  obsPending?: boolean;
}

export interface ImportRecord {
  source: "firebot" | "v1";
  at: number;
  from: "wizard" | "studio";
  lines: DoneLine[];
  leftBehind: LeftLine[];
  summary: string;
  backup: boolean;
  /** Set once it has been taken out again. */
  undone: boolean;
  undo: ImportUndo;
  /** "Save the list" afterwards. */
  listText: string;
  /** The channel signed in when it was brought across, whose quote book and balances it went into; null when none was, or in a record from before. */
  channel?: string | null;
  /**
   * The profile (S-02) in use when it was brought across: its commands, timed messages, counters and layouts are in that
   * one only, so it is taken out while that one is in use (REL-13). Null or missing in a record from before.
   */
  profile?: string | null;
  /** S-50's "Brought across from Firebot" banner: the currency that came in, how many viewers, and its watching. */
  points?: { currency: string; viewers: number; watch: { amount: number; everyMinutes: number } } | null;
}

/** An import before the last one, still in: kept as words, so the summaries name every app brought across (UX-116). */
export interface EarlierImport {
  source: "firebot" | "v1";
  at: number;
  from: "wizard" | "studio";
  summary: string;
}

export interface SettingsImportSettings {
  last: ImportRecord | null;
  /** Newest first, at most IMPORT_EARLIER_KEPT. */
  earlier: EarlierImport[];
  /** What take-outs still have to put back in OBS when it next connects. Missing in a file from before it was kept. */
  obsWaiting?: ObsWaiting[];
}

const MAX_LIST_TEXT = 1_000_000;

function parseV1Undo(value: unknown): V1Undo {
  const v = obj(value, "What came from V1");
  const ids = (x: unknown, what: string): string[] => list(x, 5000, what).filter((i): i is string => typeof i === "string" && i.length <= 100);
  const item = (x: unknown): SceneItemRecord => {
    const o = obj(x, "A scene item");
    return {
      sceneName: str(o.sceneName, 300, "A scene"),
      sceneUuid: str(o.sceneUuid, 64, "A scene"),
      sceneItemId: whole(o.sceneItemId, 0, 2 ** 31, "A scene item", 0),
    };
  };
  const named = (x: unknown): { id: string; name: string } | null => {
    if (x === null || x === undefined) return null;
    const o = obj(x, "A set or theme");
    return { id: str(o.id, 100, "Its id"), name: str(o.name, 120, "Its name") };
  };
  const setOf = (x: unknown): V1Set | null => {
    if (x === null || x === undefined) return null;
    const o = obj(x, "The set");
    return {
      ...named(x)!,
      from: str(o.from, 40, "Where it came from"),
      ...(o.members === undefined ? {} : { members: ids(o.members, "Its animations").slice(0, 100) }),
    };
  };
  const set = setOf(v.set);
  const shared = v.sharedBefore === null || v.sharedBefore === undefined ? null : obj(v.sharedBefore, "The waits before");
  const places = v.places === "placed" || v.places === "later" ? v.places : "none";
  const videos = v.videos === undefined ? {} : obj(v.videos, "The videos");
  return {
    assets: ids(v.assets, "The videos added"),
    animations: ids(v.animations, "The animations made"),
    videos: { count: whole(videos.count, 0, 1000, "How many videos", 0), bytes: whole(videos.bytes, 0, Number.MAX_SAFE_INTEGER, "Their size", 0) },
    set,
    alertSetBefore: typeof v.alertSetBefore === "string" ? v.alertSetBefore.slice(0, 40) : null,
    theme: named(v.theme),
    ...(v.earlier === undefined
      ? {}
      : {
          earlier: list(v.earlier, 20, "The earlier sets and themes").map((x) => {
            const o = obj(x, "An earlier set and theme");
            return { set: setOf(o.set), theme: named(o.theme) };
          }),
        }),
    themeBefore: str(v.themeBefore, 100, "The theme before", "marquee"),
    sharedBefore: shared
      ? {
          sharedCooldownSeconds: whole(shared.sharedCooldownSeconds, 0, 86_400, "A wait", 0),
          sharedUserCooldownSeconds: whole(shared.sharedUserCooldownSeconds, 0, 86_400, "A wait", 0),
        }
      : null,
    places,
    layouts: list(v.layouts, 100, "The layouts made").map((x) => {
      const o = obj(x, "A layout");
      return { id: str(o.id, 40, "Its id"), name: str(o.name, 80, "Its name"), scenes: list(o.scenes, 200, "Its scenes").map((n) => str(n, 300, "A scene")) };
    }),
    scenesBefore: list(v.scenesBefore, 200, "The scenes before").map((x) => {
      const o = obj(x, "A scene");
      return { name: str(o.name, 300, "A scene"), uuid: str(o.uuid, 64, "A scene"), layout: typeof o.layout === "string" ? o.layout.slice(0, 40) : null };
    }),
    moved: typeof v.moved === "string" ? v.moved.slice(0, 400) : null,
    overlayAdded: list(v.overlayAdded, 200, "Where the overlay was added").map((x) => ({
      ...item(x),
      sourceUuid: str(obj(x, "A scene item").sourceUuid, 64, "A source"),
    })),
    hidden: list(v.hidden, 1000, "V1's sources hidden").map(item),
    sources: list(v.sources, 200, "V1's sources").map((x) => {
      const o = obj(x, "A scene");
      return {
        scene: str(o.scene, 300, "A scene"),
        sceneUuid: str(o.sceneUuid, 64, "A scene"),
        items: list(o.items, 40, "Its sources").map((i) => {
          const io = obj(i, "A source");
          return { name: str(io.name, 300, "A source"), sceneItemId: whole(io.sceneItemId, 0, 2 ** 31, "A scene item", 0) };
        }),
      };
    }),
    ...(v.obsPending === true ? { obsPending: true } : {}),
  };
}

function parseRecord(value: unknown): ImportRecord {
  const r = obj(value, "The last import");
  const source = r.source === "firebot" || r.source === "v1" ? r.source : bad("The last import must say where it came from.");
  const from = r.from === "studio" ? "studio" : "wizard";
  const lines = list(r.lines, 10, "Its lines").map((l) => {
    const o = obj(l, "A line");
    return { kind: str(o.kind, 20, "A line's kind"), title: str(o.title, 120, "A line"), detail: str(o.detail, 600, "A line's detail") };
  });
  const leftBehind = list(r.leftBehind, 2000, "What was left behind").map((l) => {
    const o = obj(l, "A line");
    return { name: str(o.name, 120, "A name"), mono: o.mono === true, why: str(o.why, 600, "A reason") };
  });
  const u = obj(r.undo ?? {}, "What undo needs");
  const ids = (v: unknown, what: string): string[] => list(v, 5000, what).filter((x): x is string => typeof x === "string" && x.length <= 100);
  const after =
    u.after === undefined || u.after === null
      ? null
      : Object.fromEntries(Object.entries(obj(u.after, "What the import left")).filter((e): e is [string, string] => typeof e[1] === "string"));
  const nullable = (v: unknown, what: string): unknown[] | null => (v === null || v === undefined ? null : list(v, MAX_QUOTES, what));
  return {
    source,
    at: whole(r.at, 0, Number.MAX_SAFE_INTEGER, "When", 0),
    from,
    lines,
    leftBehind,
    summary: str(r.summary, 400, "The summary"),
    backup: r.backup === true,
    undone: r.undone === true,
    undo: {
      addedRules: ids(u.addedRules, "The rules added"),
      changedRules: list(u.changedRules, 5000, "The rules changed"),
      switchedOff: ids(u.switchedOff, "The built-in commands switched off"),
      addedCounters: ids(u.addedCounters, "The counters added"),
      changedCounters: list(u.changedCounters, 100, "The counters changed"),
      quotesBefore: nullable(u.quotesBefore, "The quotes before"),
      currenciesBefore: nullable(u.currenciesBefore, "The currencies before"),
      addedRoles: ids(u.addedRoles, "The roles added"),
      ...(Array.isArray(u.gaveRoles) ? { gaveRoles: parseGaveRoles(u.gaveRoles) } : {}),
      ...(after ? { after } : {}),
      ...(u.v1 !== undefined && u.v1 !== null ? { v1: parseV1Undo(u.v1) } : {}),
    },
    listText: str(r.listText, MAX_LIST_TEXT, "The list"),
    points: pointsIn(r.points),
    channel: typeof r.channel === "string" && CHANNEL_ID.test(r.channel) ? r.channel : null,
    profile: typeof r.profile === "string" && r.profile.length <= 100 ? r.profile : null,
  };
}

/** Who an import gave roles to, leniently: an entry that can't be read is left out on its own. */
function parseGaveRoles(value: unknown[]): GaveRole[] {
  const idList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && CHANNEL_ID.test(x)).slice(0, 20_000) : []);
  return value.slice(0, 100).flatMap((x): GaveRole[] => {
    if (typeof x !== "object" || x === null || Array.isArray(x)) return [];
    const g = x as Record<string, unknown>;
    if (typeof g.channel !== "string" || !CHANNEL_ID.test(g.channel) || typeof g.role !== "string" || g.role.length > 100) return [];
    return [{ channel: g.channel, role: g.role, people: idList(g.people), made: idList(g.made) }];
  });
}

/** Earlier imports, leniently: one that can't be read is dropped, never the record. Missing in a file from before they were kept. */
function parseEarlier(value: unknown): EarlierImport[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, IMPORT_EARLIER_KEPT).flatMap((x): EarlierImport[] => {
    if (typeof x !== "object" || x === null || Array.isArray(x)) return [];
    const o = x as Record<string, unknown>;
    if (o.source !== "firebot" && o.source !== "v1") return [];
    return [
      {
        source: o.source,
        at: whole(o.at, 0, Number.MAX_SAFE_INTEGER, "When", 0),
        from: o.from === "studio" ? "studio" : "wizard",
        summary: typeof o.summary === "string" ? o.summary.slice(0, 400) : "",
      },
    ];
  });
}

function parseItem(x: unknown): SceneItemRecord {
  const o = obj(x, "A scene item");
  return {
    sceneName: str(o.sceneName, 300, "A scene"),
    sceneUuid: str(o.sceneUuid, 64, "A scene"),
    sceneItemId: whole(o.sceneItemId, 0, 2 ** 31, "A scene item", 0),
  };
}

/** What waits for OBS, leniently: one that can't be read is dropped, never the record. */
function parseObsWaiting(value: unknown): ObsWaiting[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((x): ObsWaiting[] => {
    try {
      const o = obj(x, "What waits for OBS");
      return [
        {
          overlayAdded: list(o.overlayAdded, 200, "Where the overlay was added").map((i) => ({
            ...parseItem(i),
            sourceUuid: str(obj(i, "A scene item").sourceUuid, 64, "A source"),
          })),
          hidden: list(o.hidden, 1000, "V1's sources hidden").map(parseItem),
        },
      ];
    } catch {
      return [];
    }
  });
}

function pointsIn(value: unknown): ImportRecord["points"] {
  if (value === null || value === undefined || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  const watch = typeof p.watch === "object" && p.watch !== null ? (p.watch as Record<string, unknown>) : {};
  return {
    currency: str(p.currency, 40, "The currency"),
    viewers: whole(p.viewers, 0, 10_000_000, "How many viewers", 0),
    watch: { amount: whole(watch.amount, 0, 1_000_000, "Points earned", 0), everyMinutes: whole(watch.everyMinutes, 1, 1440, "Minutes", 5) },
  };
}

export const settingsImportArea = defineArea<SettingsImportSettings>({
  name: "settings-import",
  version: 1,
  defaults: { last: null, earlier: [], obsWaiting: [] },
  parse(data) {
    const d = obj(data, "The import record");
    return {
      last: d.last === null || d.last === undefined ? null : parseRecord(d.last),
      earlier: parseEarlier(d.earlier),
      obsWaiting: parseObsWaiting(d.obsWaiting),
    };
  },
});
