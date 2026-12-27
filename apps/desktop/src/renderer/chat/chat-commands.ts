/**
 * Slash commands typed in the chat box (D-08). Twitch's Send Chat Message does not run commands,
 * so ShowSteward reads them itself and does each through the Core's chat.moderate, which uses
 * Twitch's moderation API. Pure: no bridge, no React.
 */
import { MAX_FOLLOWER_MINUTES, MAX_MODERATION_TEXT, MAX_TIMEOUT_SECONDS, SLOW_MODE_SECONDS, type ChatModerateParams } from "@showsteward/protocol";

export interface SlashCommand {
  name: string;
  /** What follows the name, as the list shows it: "user [10m] [reason]". */
  args: string;
  hint: string;
  /** Other names that do the same ("so" for "shoutout"). */
  aliases?: readonly string[];
}

/** Every command, the five the mock-up lists first. /help is the 23rd. */
export const SLASH_COMMANDS: readonly SlashCommand[] = [
  { name: "timeout", args: "user [10m] [reason]", hint: "Time someone out" },
  { name: "ban", args: "user [reason]", hint: "Ban someone" },
  { name: "slow", args: "[seconds]", hint: "Slow mode" },
  { name: "shoutout", args: "user", hint: "Shout out a channel", aliases: ["so"] },
  { name: "announce", args: "message", hint: "Highlighted announcement" },
  { name: "untimeout", args: "user", hint: "End someone's timeout" },
  { name: "unban", args: "user", hint: "Unban someone" },
  { name: "warn", args: "user reason", hint: "Warn someone" },
  { name: "slowoff", args: "", hint: "Slow mode off" },
  { name: "followers", args: "[10m]", hint: "Followers-only chat" },
  { name: "followersoff", args: "", hint: "Followers-only off" },
  { name: "subscribers", args: "", hint: "Subscribers-only chat" },
  { name: "subscribersoff", args: "", hint: "Subscribers-only off" },
  { name: "emoteonly", args: "", hint: "Emote-only chat" },
  { name: "emoteonlyoff", args: "", hint: "Emote-only off" },
  { name: "uniquechat", args: "", hint: "Block repeated messages", aliases: ["r9kbeta"] },
  { name: "uniquechatoff", args: "", hint: "Unique chat off", aliases: ["r9kbetaoff"] },
  { name: "clear", args: "", hint: "Clear chat for everyone" },
  { name: "vip", args: "user", hint: "Make someone a VIP" },
  { name: "unvip", args: "user", hint: "Remove someone's VIP" },
  { name: "mod", args: "user", hint: "Make someone a moderator" },
  { name: "unmod", args: "user", hint: "Remove a moderator" },
  { name: "help", args: "", hint: "See every command" },
];

/** How many the list shows before "See all": the mock-up's five. */
export const FIRST_COMMANDS = 5;

export type SlashParse =
  /** Not a command: send it as a message. */
  | { kind: "message" }
  | { kind: "help" }
  /** `confirm`: ask first (clearing chat cannot be undone; making a moderator gives powers). */
  | { kind: "action"; params: ChatModerateParams; confirm: boolean }
  | { kind: "error"; message: string };

const LOGIN = /^@?[A-Za-z0-9_]{1,25}$/;
const UNITS: Readonly<Record<string, number>> = { s: 1, m: 60, h: 3600, d: 86_400, w: 604_800 };

/**
 * "10m", "1h", "90s", "2d", "1w", or a bare number in `bareUnit` seconds. Null when it is not a
 * duration.
 */
export function parseDuration(word: string, bareUnit = 1): number | null {
  const m = /^(\d{1,7})([smhdw])?$/i.exec(word.trim());
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2] ? UNITS[m[2].toLowerCase()]! : bareUnit;
  return n * unit;
}

function find(name: string): SlashCommand | undefined {
  const lower = name.toLowerCase();
  return SLASH_COMMANDS.find((c) => c.name === lower || c.aliases?.includes(lower));
}

/** The commands to offer while the draft is "/" and part of a name; empty once there is a space. */
export function slashSuggestions(draft: string): SlashCommand[] {
  const m = /^\/([a-z0-9]*)$/i.exec(draft);
  if (!m) return [];
  const typed = m[1]!.toLowerCase();
  if (typed === "") return SLASH_COMMANDS.slice(0, FIRST_COMMANDS);
  return SLASH_COMMANDS.filter((c) => c.name.startsWith(typed) || c.aliases?.some((a) => a.startsWith(typed))).slice(0, 8);
}

/**
 * /me (gap fixes 2026-12-22): Twitch's Send Chat Message (POST /helix/chat/messages), the only way an app may send
 * chat, takes the words and a reply id; its reference says nothing of /me or an action message, so ShowSteward does
 * not send one. Said under the box while the draft starts with /me, and as the problem if it is sent anyway.
 */
export const ME_WORDS = "ShowSteward can't send /me: Twitch's way for apps to send chat has no /me. Type your message without it.";

/** Whether the draft starts with /me. */
export const startsWithMe = (draft: string): boolean => /^\s*\/me(\s|$)/i.test(draft);

/** Reads what was typed. Anything not starting with "/" is a message. */
export function parseSlash(text: string): SlashParse {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return { kind: "message" };
  const [head = "", ...rest] = trimmed.slice(1).split(/\s+/);
  if (head.toLowerCase() === "me") return { kind: "error", message: ME_WORDS };
  const command = find(head);
  if (!command) return { kind: "error", message: `ShowSteward does not know /${head.slice(0, 30)}. Type /help to see the commands it knows.` };
  const usage = `Type /${command.name}${command.args ? ` ${command.args}` : ""}.`;
  const action = (params: ChatModerateParams, confirm = false): SlashParse => ({ kind: "action", params, confirm });
  const who = (): { login: string } | null => (rest[0] && LOGIN.test(rest[0]) ? { login: rest[0].replace(/^@/, "") } : null);
  const words = (from: number): string => rest.slice(from).join(" ").slice(0, MAX_MODERATION_TEXT);
  const modes = (modes: Extract<ChatModerateParams, { action: "modes" }>["modes"]): SlashParse => action({ action: "modes", modes });

  switch (command.name) {
    case "help":
      return { kind: "help" };
    case "timeout": {
      const user = who();
      if (!user) return { kind: "error", message: `Say who to time out. ${usage}` };
      const given = rest[1] === undefined ? null : parseDuration(rest[1]);
      const seconds = given ?? 600;
      if (seconds < 1 || seconds > MAX_TIMEOUT_SECONDS) return { kind: "error", message: "A timeout lasts from 1 second to 2 weeks." };
      const reason = words(given === null ? 1 : 2);
      return action({ action: "timeout", user, seconds, ...(reason ? { reason } : {}) });
    }
    case "ban": {
      const user = who();
      if (!user) return { kind: "error", message: `Say who to ban. ${usage}` };
      const reason = words(1);
      return action({ action: "ban", user, ...(reason ? { reason } : {}) });
    }
    case "untimeout":
    case "unban":
    case "shoutout":
    case "vip":
    case "unvip":
    case "mod":
    case "unmod": {
      const user = who();
      if (!user) return { kind: "error", message: `Say who. ${usage}` };
      if (command.name === "untimeout" || command.name === "unban" || command.name === "shoutout") return action({ action: command.name, user });
      if (command.name === "vip" || command.name === "unvip") return action({ action: "vip", user, on: command.name === "vip" });
      return action({ action: "mod", user, on: command.name === "mod" }, command.name === "mod");
    }
    case "warn": {
      const user = who();
      const reason = words(1);
      if (!user || !reason) return { kind: "error", message: `Say who and why: the reason is shown to them. ${usage}` };
      return action({ action: "warn", user, reason });
    }
    case "announce": {
      const message = rest.join(" ");
      if (!message) return { kind: "error", message: `Say what to announce. ${usage}` };
      if (message.length > MAX_MODERATION_TEXT) return { kind: "error", message: `An announcement can be at most ${MAX_MODERATION_TEXT} characters.` };
      return action({ action: "announce", message });
    }
    case "slow": {
      const seconds = rest[0] === undefined ? 30 : parseDuration(rest[0]);
      if (seconds === null || seconds < SLOW_MODE_SECONDS.min || seconds > SLOW_MODE_SECONDS.max)
        return { kind: "error", message: "Slow mode waits from 3 to 120 seconds between messages." };
      return modes({ slowSeconds: seconds });
    }
    case "slowoff":
      return modes({ slowSeconds: null });
    case "followers": {
      const seconds = rest[0] === undefined ? 0 : parseDuration(rest[0], 60);
      if (seconds === null || seconds > MAX_FOLLOWER_MINUTES * 60)
        return { kind: "error", message: "Followers-only takes a follow age from 0 minutes to 3 months, like 10m or 1w." };
      return modes({ followersMinutes: Math.round(seconds / 60) });
    }
    case "followersoff":
      return modes({ followersMinutes: null });
    case "subscribers":
    case "subscribersoff":
      return modes({ subscribersOnly: command.name === "subscribers" });
    case "emoteonly":
    case "emoteonlyoff":
      return modes({ emotesOnly: command.name === "emoteonly" });
    case "uniquechat":
    case "uniquechatoff":
      return modes({ uniqueChat: command.name === "uniquechat" });
    case "clear":
      return action({ action: "clear" }, true);
  }
  return { kind: "error", message: usage };
}
