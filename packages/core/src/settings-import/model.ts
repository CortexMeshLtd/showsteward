/**
 * What another app's settings become once read: one shape for Firebot and Intermission V1, before
 * anything is compared with what ShowSteward already has (plan.ts) or brought in (importer.ts).
 * Every item says what it is in the other app (`theirs`), whether it comes as it is, with a change
 * or not at all, and why, in words a streamer can read.
 */
import type { AnyAlertKey, ImportProblem, ImportSource, ReadAloudStep } from "@showsteward/protocol";
import type { CommandPermission } from "../commands/index.js";
import type { Quote } from "./stores.js";

/** "same": as it is; "changed": with a change; "cant": can't come across. A clash is decided later, against what is here. */
export type Outcome = "same" | "changed" | "cant";

interface Item {
  /** Stable within one read: "command:3". */
  key: string;
  /** What it is in the other app, in words: "Replies "Join us: discord.gg/cosyblocks"". */
  theirs: string;
  outcome: Outcome;
  /** Each reason for a change, or the one reason it can't come across. */
  why: string[];
}

export interface IncomingCommand extends Item {
  /** Lower case, without "!". */
  name: string;
  aliases: string[];
  /** Translated; may be longer than one chat message (it is then sent as more than one). */
  reply: string;
  permission: CommandPermission;
  cooldownSeconds: number;
  userCooldownSeconds: number;
  enabled: boolean;
  liveOnly: boolean;
  modsSkipCooldown: boolean;
  /** It was limited to one of the streamer's own viewer roles in Firebot and became Mods only (W-22). */
  widened: boolean;
  /**
   * S-13 "Or anyone with": the keys of the roles coming across (`incoming.roles`) that may also use it, as in
   * Firebot (decision record 63). Each becomes the id of the ShowSteward role it is made as, or matched to, when it
   * comes in. Missing for none.
   */
  roles?: string[];
  /** Firebot's text to speech as a Read aloud step (decision record 40); missing or null for none. */
  readAloud?: ReadAloudStep | null;
  /** W-22's line under the status: "On, with its video". */
  detail?: string;
  /** V1's command whose video it plays (decision record 59); null or missing for none. */
  video?: string | null;
}

export interface IncomingTimed extends Item {
  name: string;
  messages: string[];
  intervalMinutes: number;
  minChatLines: number;
  onlyWhenLive: boolean;
  atStreamStart: boolean;
  enabled: boolean;
}

export interface IncomingCounter extends Item {
  name: string;
  value: number;
  min: number;
}

export interface IncomingQuotes extends Item {
  quotes: Quote[];
}

export interface IncomingCurrency extends Item {
  /** The other app's id for it (Firebot's currency id), to match balances. */
  sourceId: string;
  name: string;
  earn: { amount: number; everyMinutes: number };
  /** Null when balances were not read (only the settings came, from the Setup file). */
  balances: { userId: string; login?: string; name: string; points: number }[] | null;
}

/**
 * One of the streamer's own viewer roles from Firebot (decision record 63): its name only. Who is in it isn't read
 * yet, as where Firebot keeps that is still to be checked against Firebot, so it comes with nobody in it.
 */
/** Somebody in one of the streamer's roles in Firebot, by Twitch id (VIEW5-1). */
export interface RoleMember {
  id: string;
  login: string;
  name: string;
}

export interface IncomingRole extends Item {
  /** Tidied: one space between words, at most 30 letters (protocol REGULARS_LIMITS.roleName). */
  name: string;
  /** Who is in it in Firebot, read from its local API (VIEW5-1). Missing: not read (Firebot wasn't open). */
  members?: RoleMember[];
  /** The commands that use it ("!regular"), for W-22's "In Firebot". */
  usedBy: string[];
}

export interface IncomingAlert {
  key: string;
  /** "Community subs gifted". */
  theirs: string;
  targets: AnyAlertKey[];
  enabled: boolean;
  /** Translated words, or null to keep ShowSteward's own. */
  words: string | null;
  note: string;
  /** The least it played for there (Raid's viewers, Cheer's bits). */
  from?: number;
  /** It played no sound in the other app, so it plays none here. */
  silent?: boolean;
}

export interface Incoming {
  source: ImportSource;
  problems: ImportProblem[];
  commands: IncomingCommand[];
  timed: IncomingTimed[];
  counters: IncomingCounter[];
  quotes: IncomingQuotes | null;
  currencies: IncomingCurrency[];
  alerts: IncomingAlert[];
  /** The streamer's own viewer roles (decision record 63). */
  roles: IncomingRole[];
  /** From V1: its shared waits, and W-22's line about them and who could use the commands. */
  v1?: { waits: { any: number; each: number }; who: string };
}

export const emptyIncoming = (source: ImportSource): Incoming => ({
  source,
  problems: [],
  commands: [],
  timed: [],
  counters: [],
  quotes: null,
  currencies: [],
  alerts: [],
  roles: [],
});

/** A list in words: "a, b and c". */
export function andList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "2,318". */
export const thousands = (n: number): string => n.toLocaleString("en-GB");

export const plural = (n: number, one: string, many: string): string => `${thousands(n)} ${n === 1 ? one : many}`;

/** Text cut to a length with an ellipsis, for "In Firebot" lines. */
export function clip(text: string, max: number): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= max ? one : `${one.slice(0, max - 1).trimEnd()}…`;
}
