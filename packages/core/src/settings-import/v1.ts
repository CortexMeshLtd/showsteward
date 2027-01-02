/**
 * Reading Intermission V1's settings file (decision record 39, W-21). Only an allow-list of fields
 * is taken, and nothing else in the file is kept, looked at or passed on:
 *
 *   commands       who can use them, their waits, which were off, and the reminder (V1 kept the
 *                  reminder with the commands: reminderText, reminderMinutes, ...)
 *   kofiAnnounce   the Ko-fi announcement: its text, how often, after how many chat lines
 *   playSound      whether the follow alert played its sound
 *
 * The Twitch sign-in, the Twitch app id and secret, the Ko-fi and Epidemic Sound keys, the music
 * settings and everything else stay where they are: JSON.parse's reviver drops every other key of
 * the file as it is read, so they never reach the rest of ShowSteward.
 *
 * Since decision record 59, V1's 20 commands come with their videos (v1-program.ts): each plays its
 * video as an animation of the streamer's own, on or off as it was in V1, with V1's waits and who
 * could use them. V1's alerts all come on, in a theme of the streamer's own called
 * Intermission, with ShowSteward's own animations and sounds (V1's whoosh and music never come).
 * `playSound` off in V1 leaves them silent.
 */
import os from "node:os";
import path from "node:path";
import type { ImportProblem } from "@showsteward/protocol";
import type { CommandPermission } from "../commands/index.js";
import { clip, emptyIncoming, plural, type Incoming, type IncomingAlert, type IncomingCommand, type IncomingTimed } from "./model.js";
import { V1_COMMAND_VIDEOS } from "./v1-program.js";

/** V1's commands, in its order (src/commands.js). */
export const V1_COMMANDS: readonly string[] = V1_COMMAND_VIDEOS.map((c) => c.name);

/** The top-level keys taken from V1's file. Everything else is dropped as the file is read. `playSound`: whether alerts played a sound. */
export const V1_ALLOWED_KEYS = ["commands", "kofiAnnounce", "playSound"] as const;

/** The fields taken from inside each. */
const COMMAND_FIELDS = [
  "enabled",
  "who",
  "cooldown",
  "userCooldown",
  "modsSkip",
  "off",
  "reminder",
  "reminderMinutes",
  "reminderText",
  "reminderLiveOnly",
  "reminderMinChats",
  "reminderAtStart",
] as const;
const KOFI_FIELDS = ["enabled", "minutes", "text", "liveOnly", "minChats", "atStart"] as const;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** Where V1 keeps its settings: Electron's userData for the app named "Intermission". */
export function defaultV1ConfigFile(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string | null {
  if (platform === "win32") return env.APPDATA ? path.join(env.APPDATA, "Intermission", "config.json") : null;
  if (platform === "darwin") return path.join(home, "Library", "Application Support", "Intermission", "config.json");
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "Intermission", "config.json");
}

/** Only the allowed fields of V1's file, or a problem. Nothing else in the file survives this. */
export type V1Read = { ok: true; settings: V1Settings } | { ok: false; problem: ImportProblem };

export interface V1Settings {
  commands: Partial<Record<(typeof COMMAND_FIELDS)[number], unknown>>;
  kofiAnnounce: Partial<Record<(typeof KOFI_FIELDS)[number], unknown>> | null;
  playSound: boolean | null;
}

const pick = <K extends string>(value: unknown, keys: readonly K[]): Partial<Record<K, unknown>> => {
  const out: Partial<Record<K, unknown>> = {};
  if (!isObj(value)) return out;
  for (const k of keys) if (Object.hasOwn(value, k)) out[k] = value[k];
  return out;
};

/** V1 wrote these in every file it saved, whatever was set. Only whether they are there is looked at. */
const V1_MARKS = [...V1_ALLOWED_KEYS, "channel", "clientId", "musicDir"] as const;

export function readV1File(bytes: Uint8Array, fileName: string): V1Read {
  let root: unknown;
  let isV1 = false;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, "");
    // The reviver runs from the inside out; at the top (key "") only the allowed keys are kept.
    root = JSON.parse(text, function (this: unknown, key: string, value: unknown) {
      if (key !== "" || !isObj(value)) return value;
      isV1 = V1_MARKS.some((k) => Object.hasOwn(value, k));
      const kept: Obj = {};
      for (const k of V1_ALLOWED_KEYS) if (Object.hasOwn(value, k)) kept[k] = value[k];
      return kept;
    });
  } catch {
    return { ok: false, problem: { part: "v1", code: "damaged", fileName } };
  }
  // Another app's settings have none of V1's: read as V1's, they would bring in all of its defaults.
  if (!isObj(root) || !isV1) return { ok: false, problem: { part: "v1", code: "not-setup", fileName } };
  return {
    ok: true,
    settings: {
      commands: pick(root.commands, COMMAND_FIELDS),
      kofiAnnounce: isObj(root.kofiAnnounce) ? pick(root.kofiAnnounce, KOFI_FIELDS) : null,
      playSound: typeof root.playSound === "boolean" ? root.playSound : null,
    },
  };
}

const WHO: Readonly<Record<string, CommandPermission>> = { everyone: "everyone", subs: "subscribers", vips: "vips", mods: "moderators" };
const seconds = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(3600, Math.round(v))) : fallback);
const minutes = (v: unknown, fallback: number): number =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.max(1, Math.min(240, Math.round(v))) : fallback;
const lines = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.min(1000, Math.round(v)) : fallback);
const flag = (v: unknown, fallback: boolean): boolean => (typeof v === "boolean" ? v : fallback);
const tidy = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, 500) : "");

/** "every 15 minutes after 10 chat lines, only while live". */
function timing(every: number, chats: number, liveOnly: boolean): string {
  return `every ${plural(every, "minute", "minutes")}${chats > 0 ? ` after ${plural(chats, "chat line", "chat lines")}` : ""}${liveOnly ? ", only while live" : ""}`;
}

export interface V1Parts {
  commands: boolean;
  /** The alerts, as a theme called Intermission (decision record 59). */
  alerts: boolean;
  /** The reminder and the Ko-fi message. */
  messages: boolean;
  /** Where V1's pages sat in OBS (read at W-27, not here). */
  places: boolean;
}

/**
 * V1's events page and the ShowSteward alerts each became (W-24). V1 had no switch for each, so all
 * start on; Ko-fi's four kinds share one row.
 */
const V1_ALERTS: readonly { key: string; theirs: string; targets: IncomingAlert["targets"] }[] = [
  { key: "alert:follow", theirs: "Followed", targets: ["follow"] },
  { key: "alert:subscription", theirs: "Subscribed", targets: ["subscription"] },
  { key: "alert:resub", theirs: "Resubscribed", targets: ["resub"] },
  { key: "alert:gift", theirs: "Gifted subs", targets: ["gift"] },
  { key: "alert:cheer", theirs: "Cheered", targets: ["cheer"] },
  { key: "alert:raid", theirs: "Raided", targets: ["raid"] },
  { key: "alert:kofi", theirs: "Ko-fi: donated, joined, renewed, bought or commissioned", targets: ["donation", "membership", "shop-order", "commission"] },
];

const WHO_SENTENCE: Readonly<Record<CommandPermission, string>> = {
  everyone: "Everyone could use them in V1, so everyone can here.",
  followers: "Followers could use them in V1, so followers can here.",
  subscribers: "Subs, VIPs and mods could use them in V1, and the same can here.",
  vips: "VIPs and mods could use them in V1, and the same can here.",
  moderators: "Only mods could use them in V1, and the same here.",
  broadcaster: "Only you could use them in V1, and the same here.",
};

/**
 * What V1's settings bring. `videos` names the commands whose video was found: those come on or off
 * as they were in V1, each playing its video; without its video a command comes switched off, with no
 * animation. Each command's own waits are 0: V1's waits were shared by all its commands, and come as
 * the shared waits (`incoming.v1.waits`).
 */
export function v1Incoming(read: V1Read | null, parts: V1Parts, missing: ImportProblem | null, videos: ReadonlySet<string> = new Set()): Incoming {
  const incoming = emptyIncoming("v1");
  if (missing) incoming.problems.push(missing);
  if (!read) return incoming;
  if (!read.ok) {
    incoming.problems.push(read.problem);
    return incoming;
  }
  const c = read.settings.commands;
  const permission = WHO[String(c.who)] ?? "everyone";
  const cooldown = seconds(c.cooldown, 15);
  const userCooldown = seconds(c.userCooldown, 60);
  const modsSkip = flag(c.modsSkip, true);
  incoming.v1 = {
    waits: { any: cooldown, each: userCooldown },
    who: `${WHO_SENTENCE[permission]} V1's waits come across as they were: ${plural(cooldown, "second", "seconds")} between any two commands, and ${plural(userCooldown, "second", "seconds")} for each viewer.${modsSkip ? " Mods and you skip them." : ""}`,
  };
  if (parts.commands) {
    const off = new Set(Array.isArray(c.off) ? c.off.filter((n): n is string => typeof n === "string") : []);
    const allOn = flag(c.enabled, true);
    let explained = false;
    incoming.commands = V1_COMMAND_VIDEOS.map((v, i): IncomingCommand => {
      const wasOn = allOn && !off.has(v.name);
      const video = videos.has(v.name);
      const why: string[] = [];
      if (!video) why.push("V1's video wasn't found, so it comes switched off, with no animation. Give it one in Studio › Commands.");
      else if (!wasOn) why.push("Switched off in V1, so off here, with its video ready.");
      else if (!explained) {
        why.push("Plays its V1 video along the bottom, full width, with its sound. The music is lowered while it plays, as in V1.");
        explained = true;
      }
      return {
        key: `command:${i}`,
        name: v.name,
        aliases: [],
        reply: "",
        permission,
        cooldownSeconds: 0,
        userCooldownSeconds: 0,
        enabled: video && wasOn,
        liveOnly: false,
        modsSkipCooldown: modsSkip,
        widened: false,
        theirs: `${v.about} · ${Math.round(v.seconds)} s`,
        outcome: video ? "same" : "changed",
        why,
        detail: video ? (wasOn ? "On, with its video" : "Off, with its video") : "Switched off: no video",
        video: video ? v.name : null,
      };
    });
  }
  const timed: IncomingTimed[] = [];
  if (parts.messages) {
    const text = tidy(c.reminderText) || "type !commands for a list of commands";
    const every = minutes(c.reminderMinutes, 15);
    const chats = lines(c.reminderMinChats, 10);
    const liveOnly = flag(c.reminderLiveOnly, true);
    timed.push({
      key: "timed:reminder",
      name: "Reminder",
      messages: [text],
      intervalMinutes: every,
      minChatLines: chats,
      onlyWhenLive: liveOnly,
      atStreamStart: flag(c.reminderAtStart, true),
      enabled: flag(c.enabled, true) && flag(c.reminder, true),
      theirs: clip(`"${text}", ${timing(every, chats, liveOnly)}`, 200),
      outcome: "same",
      why: [],
    });
    const k = read.settings.kofiAnnounce;
    const kofiText = tidy(k?.text);
    const kofiEvery = minutes(k?.minutes, 25);
    const kofiChats = lines(k?.minChats, 10);
    const kofiLive = flag(k?.liveOnly, true);
    timed.push({
      key: "timed:kofi",
      name: "Ko-fi message",
      messages: kofiText ? [kofiText] : [],
      intervalMinutes: kofiEvery,
      minChatLines: kofiChats,
      onlyWhenLive: kofiLive,
      atStreamStart: flag(k?.atStart, true),
      enabled: flag(k?.enabled, true),
      theirs: kofiText ? clip(`"${kofiText}", ${timing(kofiEvery, kofiChats, kofiLive)}`, 200) : "No message typed",
      outcome: kofiText ? "same" : "cant",
      why: kofiText ? [] : ["V1 had no Ko-fi message typed, so there is nothing to post."],
    });
  }
  incoming.timed = timed;
  if (parts.alerts) {
    const sound = read.settings.playSound !== false;
    incoming.alerts = V1_ALERTS.map((a): IncomingAlert => ({
      key: a.key,
      theirs: a.theirs,
      targets: [...a.targets],
      enabled: true,
      words: null,
      note: sound ? "" : "V1 played it without a sound, so it has none here.",
      silent: !sound,
    }));
  }
  return incoming;
}
