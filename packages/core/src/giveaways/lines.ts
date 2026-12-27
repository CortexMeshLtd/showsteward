/**
 * Giveaways' words (decision 68): who did something (Activity, History's "Run by"), who can enter ("Followers of 7
 * days or more"), why somebody wasn't let in (D-55), and the chat lines filled in.
 */
import { type GiveawayRefusal, type GiveawayWhoSettings } from "@showsteward/protocol";
import type { GiveawayActor } from "./types.js";

const n = (v: number): string => v.toLocaleString("en-GB");
const plural = (v: number, one: string, many = `${one}s`): string => `${n(v)} ${v === 1 ? one : many}`;

/** "alexplays, mossy_owl and Rookwood". */
export function listWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Who did it, for History's "Run by" and Activity's "· by …": "You", "PixelWarden (mod view)",
 * "Rookwood (!giveaway open)", "a rule", "a deck button", "a hotkey", "an AI assistant".
 * `command`: the `!giveaway` word the mod typed ("open"), for a mod in chat.
 */
export function giveawayActorWords(by: GiveawayActor, command?: string): string {
  switch (by.kind) {
    case "you":
      return "You";
    case "mod":
      return by.via === "modview" ? `${by.name} (mod view)` : `${by.name} (!giveaway${command ? ` ${command}` : ""})`;
    case "rule":
      return "a rule";
    case "deck":
      return "a deck button";
    case "hotkey":
      return "a hotkey";
    case "assistant":
      return "an AI assistant";
  }
}

/** The same, as it follows "by" in a sentence: "you" in lower case. */
export const byWords = (by: GiveawayActor, command?: string): string => (by.kind === "you" ? "you" : giveawayActorWords(by, command));

/** A mod's name for a rule event's `mod`, when a mod did it. */
export const modOf = (by: GiveawayActor): { login: string; name: string } | undefined =>
  by.kind === "mod" ? { login: by.login.slice(0, 25), name: by.name.slice(0, 64) } : undefined;

/** "Anyone in chat", "Followers of 7 days or more", "Mods, VIPs or Friend". `roleName` names the streamer's roles. */
export function whoWords(who: GiveawayWhoSettings, roleName: (id: string) => string | null): string {
  let words: string;
  if (who.who === "anyone") words = "Anyone in chat";
  else if (who.who === "followers") words = who.followDays ? `Followers of ${plural(who.followDays, "day")} or more` : "Followers";
  else {
    const names = [
      ...(who.only.mods ? ["Mods"] : []),
      ...(who.only.vips ? ["VIPs"] : []),
      ...who.only.roles.map((id) => roleName(id)).filter((x): x is string => x !== null),
    ];
    words = names.length === 0 ? "Nobody yet: choose who" : listWords(names).replace(/ and ([^,]+)$/, " or $1");
  }
  const more = [
    ...(who.accountDays ? [`accounts ${plural(who.accountDays, "day")} old`] : []),
    ...(who.watchMinutes ? [`watched ${plural(who.watchMinutes, "minute")}`] : []),
  ];
  return (more.length > 0 ? `${words}, ${more.join(", ")}` : words).slice(0, 200);
}

/** The card's short line (O-32): "Followers only", "Anyone in chat". */
export function cardWhoWords(who: GiveawayWhoSettings, roleName: (id: string) => string | null): string {
  if (who.who === "anyone") return "Anyone in chat";
  if (who.who === "followers") return "Followers only";
  return whoWords({ ...who, accountDays: null, watchMinutes: null }, roleName).slice(0, 80);
}

/** {who} in "Not this time": "followers", "mods and VIPs". */
export function whoForChat(who: GiveawayWhoSettings, roleName: (id: string) => string | null): string {
  return whoWords(who, roleName).replace(/^./, (c) => c.toLowerCase());
}

/** Why somebody wasn't let in, as D-55's list says it. */
export function refusalWords(kind: GiveawayRefusal, detail?: { days?: number; minutes?: number; price?: string }): string {
  switch (kind) {
    case "already":
      return "already in";
    case "notFollowing":
      return "doesn't follow";
    case "followAge":
      return `follows ${plural(detail?.days ?? 0, "day")}`;
    case "accountAge":
      return `account ${plural(detail?.days ?? 0, "day")} old`;
    case "watchTime":
      return `watched ${plural(detail?.minutes ?? 0, "minute")}`;
    case "notInRoles":
      return "not one of who can enter";
    case "pastWinner":
      return "won this giveaway before";
    case "cantPay":
      return detail?.price ? `can't pay ${detail.price}` : "can't pay";
    case "neverEnters":
      return "always left out";
    case "otherChannel":
      return "from another channel";
    case "closed":
      return "entries closed";
    case "full":
      return "the giveaway is full";
  }
}

/** "1:05" for a time left. */
export function clockWords(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Whole minutes left, at least 1 while any time is left. */
export const minutesLeft = (ms: number): number => Math.max(ms > 0 ? 1 : 0, Math.ceil(ms / 60_000));
