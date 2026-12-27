/**
 * Words for the built-in commands (decision record 38): S-12's "Built in" section and the S-29
 * settings page. Pure, so it is tested alone. The commands and their settings come from the Core
 * (`builtinCommands.*`); this only says them as the mock-ups do.
 */
import {
  BUILTIN_CHANGE_LEVELS,
  BUILTIN_COMMAND_IDS,
  BUILTIN_LOOKUP_IDS,
  BUILTIN_USE_LEVELS,
  type BuiltinCommand,
  type BuiltinCommandId,
  type BuiltinLookupId,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

export const BUILTIN_ROUTE = "#commands/built-in";

/** The built-in a route opens (#commands/built-in/<id>; #commands/built-in opens !title), or null for any other route. */
export function builtinRouteOf(hash: string): BuiltinCommandId | null {
  if (hash !== BUILTIN_ROUTE && !hash.startsWith(`${BUILTIN_ROUTE}/`)) return null;
  const id = hash.slice(BUILTIN_ROUTE.length + 1);
  return (BUILTIN_COMMAND_IDS as readonly string[]).includes(id) ? (id as BuiltinCommandId) : "title";
}

export const builtinRoute = (id: BuiltinCommandId): string => `${BUILTIN_ROUTE}/${id}`;

/** S-12's "What it does", and S-29's line under the name. */
export const BUILTIN_INFO: Readonly<Record<BuiltinCommandId, { icon: IconName; does: string; about: string; whoAria: string }>> = {
  title: {
    icon: "edit",
    does: "Changes the stream title. On its own, replies with the title.",
    about: "Built in. Changes your stream title from chat.",
    whoAria: "Who can change the title with !title",
  },
  game: {
    icon: "tv",
    does: "Changes the category to the closest match. On its own, replies with the category.",
    about: "Built in. Changes your category from chat, to the closest match Twitch finds.",
    whoAria: "Who can change the category with !game",
  },
  clip: {
    icon: "film",
    does: "Makes a Twitch clip of the last moments and replies with its link",
    about: "Built in. Makes a Twitch clip of the last moments of your stream and replies with its link. Only while you are live.",
    whoAria: "Who can use !clip",
  },
  marker: {
    icon: "flag",
    does: "Adds a stream marker, with the words after it as its note",
    about: "Built in. Adds a stream marker at this moment, so it is easy to find in the video afterwards. Only while you are live.",
    whoAria: "Who can use !marker",
  },
  song: {
    icon: "music",
    does: "Replies with the track that's playing",
    about: "Built in. Replies with the track your viewers can hear.",
    whoAria: "Who can use !song",
  },
  permit: {
    icon: "link",
    does: "Lets a viewer post one link. Works while the Links filter is on.",
    about: "Built in. Lets the viewer you name post one link, without turning the Links filter off. How long they have is in Chat filters, under Links.",
    whoAria: "Who can use !permit",
  },
  schedule: {
    icon: "calendar",
    does: "Replies with the next stream on your Twitch schedule",
    about: "Built in. Replies with the next stream on your Twitch schedule, with your time zone. One you have cancelled is left out.",
    whoAria: "Who can use !schedule",
  },
  // Decision record 63: viewers asking about themselves, from ShowSteward's own records (S-46).
  watchtime: {
    icon: "clock",
    does: "Tells a viewer how long they have watched",
    about: "Built in. Tells a viewer how long they have watched you, from ShowSteward's own count.",
    whoAria: "Who can use !watchtime",
  },
  firstseen: {
    icon: "calendar",
    does: "Tells a viewer when they first chatted here",
    about: "Built in. Tells a viewer when they first chatted here, and how many streams they have been in since.",
    whoAria: "Who can use !firstseen",
  },
  messages: {
    icon: "chat",
    does: "Tells a viewer how many messages they have sent",
    about:
      "Built in. Tells a viewer how many messages they have sent in your chat. Only the count is kept, never the messages. It is stored locally on your computer, and we have no access to it.",
    whoAria: "Who can use !messages",
  },
};

/** !watchtime, !firstseen and !messages: S-29's "About themselves" tabs, after the others. */
export const isLookup = (id: BuiltinCommandId): id is BuiltinLookupId => (BUILTIN_LOOKUP_IDS as readonly string[]).includes(id);

/** S-29's first row of tabs: the built-ins that are not lookups, in the Core's order. */
export const BUILTIN_TAB_IDS: readonly BuiltinCommandId[] = BUILTIN_COMMAND_IDS.filter((id) => !isLookup(id));

const LEVEL_WORDS: Readonly<Record<string, string>> = {
  everyone: "Everyone",
  followers: "Followers",
  subscribers: "Subs",
  vips: "VIPs and mods",
  moderators: "Mods",
  broadcaster: "Only me",
};
/** !clip, !song and !schedule's "Who can use it" says VIPs alone: each choice includes the ones to its right. */
const USE_WORDS: Readonly<Record<string, string>> = { ...LEVEL_WORDS, vips: "VIPs" };
const ANYONE_MAY: readonly BuiltinCommandId[] = ["clip", "song", "schedule", ...BUILTIN_LOOKUP_IDS];

export interface LevelChoice {
  value: string;
  label: string;
}

/** S-29's "Who can change it" (!title, !game, !marker) and "Who can use it" (!clip, !song, !schedule), in the mock-up's order. */
export function whoChoices(id: BuiltinCommandId): LevelChoice[] {
  return ANYONE_MAY.includes(id)
    ? BUILTIN_USE_LEVELS.map((value) => ({ value, label: USE_WORDS[value] ?? value }))
    : BUILTIN_CHANGE_LEVELS.map((value) => ({ value, label: LEVEL_WORDS[value] ?? value }));
}

/** S-12's menu in each row: Mods first for the three that change things, as the mock-up lists them. */
export function rowChoices(id: BuiltinCommandId): LevelChoice[] {
  if (ANYONE_MAY.includes(id)) return whoChoices(id);
  return ["moderators", "vips", "broadcaster"].map((value) => ({ value, label: LEVEL_WORDS[value] ?? value }));
}

/** "Who can ask for it" (!title). */
export function askChoices(): LevelChoice[] {
  return BUILTIN_USE_LEVELS.map((value) => ({ value, label: USE_WORDS[value] ?? value }));
}

/** S-12's "Wait": "10 s", "1 min", "None"; a lookup's is for each person, "2 min each". */
export function waitCell(seconds: number, id?: BuiltinCommandId): string {
  if (seconds <= 0) return "None";
  if (id && isLookup(id)) return `${waitCell(seconds)} each`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  if (seconds > 60) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
  return `${seconds} s`;
}

/** "20:12" for a use today, "3 Dec at 20:12" for an earlier one. */
export function usedWhen(at: number, now: number): string {
  const when = new Date(at);
  const time = timeOfDay(when);
  const today = new Date(now);
  const sameDay = when.getFullYear() === today.getFullYear() && when.getMonth() === today.getMonth() && when.getDate() === today.getDate();
  return sameDay ? time : `${when.toLocaleDateString(dateLocale(), { day: "numeric", month: "short" })} at ${time}`;
}

/** S-29: "Used 23 times; last by PixelWarden at 20:12." ("Not used yet." before the first.) */
export function usedLine(command: Pick<BuiltinCommand, "uses" | "lastUsed">, now: number): string {
  if (command.uses === 0 || !command.lastUsed) return "Not used yet.";
  const times = command.uses === 1 ? "once" : `${command.uses.toLocaleString("en-GB")} times`;
  return `Used ${times}; last by ${command.lastUsed.by} at ${usedWhen(command.lastUsed.at, now)}.`;
}

/** Who a level lets in, for the "Who can" column: badges and words ("mods and you", "subs, VIPs, mods and you"). */
export function whoCanCell(level: string): { badges: ("sub" | "vip" | "mod")[]; words: string } {
  switch (level) {
    case "everyone":
      return { badges: [], words: "Everyone" };
    case "followers":
      return { badges: [], words: "Followers, subs, VIPs, mods and you" };
    case "subscribers":
      return { badges: ["sub"], words: ", VIPs, mods and you" };
    case "vips":
      return { badges: ["vip", "mod"], words: " and you" };
    case "moderators":
      return { badges: ["mod"], words: " and you" };
    default:
      return { badges: [], words: "Only you" };
  }
}

export interface ChatForm {
  typed: string;
  what: string;
  /** "ask": who can ask; "who": the command's own level. */
  by: "ask" | "who";
}

/** S-29's "Typed in chat / What happens / Who can" table. */
export function chatForms(id: BuiltinCommandId): ChatForm[] {
  switch (id) {
    case "title":
      return [
        { typed: "!title", what: "Replies with the title", by: "ask" },
        { typed: "!title Nether tonight!", what: 'Changes the title on Twitch to "Nether tonight!" and replies', by: "who" },
      ];
    case "game":
      return [
        { typed: "!game", what: "Replies with the category", by: "ask" },
        { typed: "!game just chatting", what: "Changes the category to Just Chatting and replies", by: "who" },
        { typed: "!game minecrat", what: "No exact match: uses Twitch's closest one (Minecraft) and says so", by: "who" },
      ];
    case "clip":
      return [{ typed: "!clip", what: "Makes a clip, then replies with the link once Twitch has finished it", by: "who" }];
    case "marker":
      return [
        { typed: "!marker", what: "Adds a marker with no note", by: "who" },
        { typed: "!marker boss down", what: 'Adds a marker with the note "boss down" (up to 140 characters)', by: "who" },
      ];
    case "song":
      return [{ typed: "!song", what: "Replies with the track that's playing", by: "who" }];
    case "permit":
      return [{ typed: "!permit alexplays", what: "Lets the next link from alexplays through", by: "who" }];
    case "schedule":
      return [{ typed: "!schedule", what: "Replies with your next stream", by: "who" }];
    case "watchtime":
      return [
        { typed: "!watchtime", what: "Replies with how long they have watched, and since when", by: "who" },
        { typed: "!watchtime @alexplays", what: "Still answers about the person who typed it. Nobody can look anyone else up.", by: "who" },
      ];
    case "firstseen":
      return [
        { typed: "!firstseen", what: "Replies with when they first chatted here, and how many streams since", by: "who" },
        { typed: "!firstseen @alexplays", what: "Still answers about the person who typed it. Nobody can look anyone else up.", by: "who" },
      ];
    case "messages":
      return [
        { typed: "!messages", what: "Replies with how many messages they have sent here", by: "who" },
        { typed: "!messages @alexplays", what: "Still answers about the person who typed it. Nobody can look anyone else up.", by: "who" },
      ];
  }
}

/** Help for each reply variable (S-29 "Click to insert"). */
export const VARIABLE_HELP: Readonly<Record<string, string>> = {
  title: "The title now",
  user: "Who typed the command",
  game: "Your category",
  clip_url: "The clip's link on Twitch",
  uptime: "How far into the stream",
  artist: "Who the track is by",
  album: "The album it is on",
  viewer: "Who may post a link",
  next_stream: "The day, time and time zone of your next stream",
  // Decision record 63's lookups: only the asker's own.
  watchtime: "How long they have watched, as 38 hours 20 minutes",
  firstseen: "The day they were first seen, as 3 Mar 2026",
  streams: "How many of your streams they have been in",
  messages: "How many messages they have sent",
};

/** Fills a reply with sample values for the preview ("Title changed to: Nether tonight!"). */
export function sampleReply(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{([a-z_]+)\}/g, (whole, name: string) => values[name] ?? whole).trim();
}

/** "Nothing happens: tin_can_tom isn't a mod" for a level, or null when everyone may. */
export function notAllowedLine(level: string, viewer: string): string | null {
  switch (level) {
    case "everyone":
      return null;
    case "followers":
      return `Nothing happens: ${viewer} doesn't follow`;
    case "subscribers":
      return `Nothing happens: ${viewer} isn't a sub`;
    case "vips":
      return `Nothing happens: ${viewer} isn't a VIP or a mod`;
    case "moderators":
      return `Nothing happens: ${viewer} isn't a mod`;
    default:
      return `Nothing happens: only you can`;
  }
}

/**
 * S-13-roles' last line in a preview (decision record 63): "mossy_owl isn't a sub, but has the role Friend", for somebody
 * a role lets in. Shared by the command editor (S-13) and the built-ins (S-29). Null for Everyone: roles add nothing.
 */
export function roleLetInLine(level: string, viewer: string, role: string): string | null {
  switch (level) {
    case "everyone":
      return null;
    case "followers":
      return `${viewer} doesn't follow, but has the role ${role}`;
    case "subscribers":
      return `${viewer} isn't a sub, but has the role ${role}`;
    case "vips":
      return `${viewer} isn't a VIP or a mod, but has the role ${role}`;
    case "moderators":
      return `${viewer} isn't a mod, but has the role ${role}`;
    default:
      return `Only you can, but ${viewer} has the role ${role}`;
  }
}

/** S-29's line under a "Who can use it" that has Everyone: roles go with any other choice (S-29-lookups). */
export const ROLES_HELP = "Roles can be added with any other choice.";

/** S-12's question when one of the streamer's commands and a built-in answer to the same word. */
export function clashQuestion(clash: BuiltinCommand["clashes"][number], id: BuiltinCommandId): { title: string; text: string; mine: string } {
  const theirs = clash.ruleName.trim() || `!${clash.word}`;
  return {
    title: `Two commands answer to !${clash.word}`,
    text: `Your command ${theirs === `!${clash.word}` ? theirs : `"${theirs}"`} and the built-in !${id} share a name. Which one should answer to !${clash.word}? Until you choose, yours does.`,
    mine: "Keep mine",
  };
}

/** A wait typed in S-29, in whole seconds (`unit` 60 for !clip's minutes), or the words for why not. */
export function readWait(text: string, unit: 1 | 60): { seconds: number } | { error: string } {
  const trimmed = text.trim();
  if (!/^\d{1,6}$/.test(trimmed)) return { error: unit === 60 ? "Type a whole number of minutes." : "Type a whole number of seconds." };
  return { seconds: Number(trimmed) * unit };
}
