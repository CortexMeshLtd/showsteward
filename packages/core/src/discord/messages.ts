/**
 * The words and pictures of each post (S-47), made the same way for Discord and for the page's preview.
 * Text from somebody else (titles, names) is shown as typed, never as Discord's formatting, and only the
 * post that you went live may ping, and only whom the streamer chose.
 */
import { DISCORD_LIMITS, discordDuration, fillDiscordWords, type DiscordPing } from "@showsteward/protocol";
import type { DiscordRecap, ScheduleChange } from "./area.js";

export interface Built {
  content: string;
  embed: { title: string; url: string; fields: { name: string; value: string }[]; picture: string | null } | null;
  /** Discord's message flags: SUPPRESS_EMBEDS for a post that holds names from viewers. */
  flags?: number;
}

/**
 * Discord's message flag SUPPRESS_EMBEDS (1 << 2): no preview card is made for any address in the post. Execute Webhook
 * takes it (https://discord.com/developers/docs/resources/webhook#execute-webhook, "flags": only SUPPRESS_EMBEDS and
 * SUPPRESS_NOTIFICATIONS can be set; https://discord.com/developers/docs/resources/message#message-object-message-flags).
 */
export const SUPPRESS_EMBEDS = 1 << 2;

/** Bold, italics, strikes, spoilers, code, quotes, masked links and mentions: shown as the characters, not what they do. */
export function plain(text: string): string {
  return text.replace(/[\\*_~`|<>[\]]/g, (c) => `\\${c}`).replace(/^([#>-])/, "\\$1");
}

const NO_BREAK = "\u200b";

/**
 * A name from a viewer (a donor can type anything) as text that is never a link: a zero-width space after each ":"
 * and before each "." means Discord sees no "https://", "www.", "discord.gg/" or "name.tld/" in it, so it makes no
 * link and no invite or preview card. It looks the same. Then as `plain`.
 */
export function notALink(text: string): string {
  return plain(text.replace(/:/g, `:${NO_BREAK}`).replace(/\./g, `${NO_BREAK}.`));
}

/** Cut to Discord's limit, without splitting a character in two. */
export function fit(text: string, max: number = DISCORD_LIMITS.content): string {
  const chars = Array.from(text);
  return chars.length <= max ? text : `${chars.slice(0, max - 1).join("")}…`;
}

const channelLink = (login: string): string => `https://www.twitch.tv/${login}`;

export interface LiveValues {
  name: string;
  login: string;
  title: string;
  category: string;
  /** The stream's picture, as Twitch gives it; null when it isn't known. */
  picture: string | null;
}

export function liveMessage(words: string, v: LiveValues): Built {
  return {
    content: fillDiscordWords(words, { channel: plain(v.name), title: plain(v.title), category: plain(v.category), link: channelLink(v.login) }),
    embed: {
      title: fit(v.title || `${v.name} is live`, 256),
      url: channelLink(v.login),
      fields: [
        { name: "Playing", value: plain(v.category) || "Not set" },
        { name: "Where", value: plain(`twitch.tv/${v.login}`) },
      ],
      picture: v.picture,
    },
  };
}

/** "Sam, Jo and Kit"; "everyone who watched" for nobody. */
function names(list: readonly string[], left: number): string {
  if (list.length === 0) return "everyone who watched";
  const shown = list.map(notALink);
  if (left > 0) return `${shown.join(", ")} and ${left} more`;
  return shown.length === 1 ? shown[0]! : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)!}`;
}

/** "14 new followers", "1 new follower", "no new followers". */
export function newFollowersWords(n: number): string {
  if (n === 0) return "no new followers";
  return `${n.toLocaleString("en-GB")} new follower${n === 1 ? "" : "s"}`;
}

/**
 * Fewer names, and "and 12 more", when all of them would make it too long for Discord. Sent with SUPPRESS_EMBEDS: the
 * names are from viewers. {followers} is the number with its words; words saved before that said
 * "{followers} new followers" themselves, so those words are taken as part of it.
 */
export function recapMessage(words: string, r: DiscordRecap): Built {
  const said = words.replace(/\{followers\} new followers?\b/g, "{followers}");
  const make = (count: number): string =>
    fillDiscordWords(said, {
      title: plain(r.title),
      category: plain(r.category),
      duration: discordDuration(r.durationMinutes),
      followers: newFollowersWords(r.newFollowers),
      thanks: names(r.thanks.slice(0, count), r.thanks.length - count),
    });
  let count = r.thanks.length;
  let content = make(count);
  while (Array.from(content).length > DISCORD_LIMITS.content && count > 1) content = make(--count);
  return { content, embed: null, flags: SUPPRESS_EMBEDS };
}

const CHANGE_WORDS: Readonly<Record<ScheduleChange, string>> = {
  added: "New on the schedule",
  moved: "Moved",
  cancelled: "Cancelled",
  removed: "Off the schedule",
};

export interface ScheduleValues {
  change: ScheduleChange;
  title: string;
  category: string;
  startsAt: number | null;
  weekly: boolean;
}

/** `when`: a time as Discord shows it to each reader in their own time zone, or as the preview writes it. */
export function scheduleMessage(words: string, v: ScheduleValues, when: (ms: number) => string): Built {
  const at = v.startsAt === null ? "" : when(v.startsAt);
  // A cancel is always one week, of a weekly stream too: Twitch cancels only the next one (DISC4-1).
  const day = !v.weekly || v.change === "cancelled" ? at : v.change === "removed" || at === "" ? "every week" : `every week from ${at}`;
  return { content: fillDiscordWords(words, { change: CHANGE_WORDS[v.change], title: plain(v.title), category: plain(v.category), when: day }), embed: null };
}

/** Discord's own timestamp: each reader sees the day and time in their time zone. */
export const discordTime = (ms: number): string => `<t:${Math.floor(ms / 1000)}:F>`;

export function clipMessage(words: string, v: { link: string; title: string }): Built {
  return { content: fillDiscordWords(words, { link: v.link, title: plain(v.title) }), embed: null };
}

/**
 * "@everyone" and "@here" in the words can't ping: a zero-width space goes after the "@". Discord's
 * `allowed_mentions` has one type, `everyone`, for both, so a post that may ping @here may also ping
 * @everyone. Only the ping put in front, as the streamer chose it, may be a real one (DISC4-5).
 */
export function quiet(text: string): string {
  return text.replace(/@(everyone|here)/gi, "@\u200b$1");
}

/**
 * What Discord is sent. `allowed_mentions` is always there, as Discord's reference describes it: `parse: []`
 * allows no ping, `roles` only the role named, and `parse: ["everyone"]` both @everyone and @here. With the
 * words made quiet, only the ping chosen for the post that you went live can happen.
 */
export function bodyOf(built: Built, ping: { who: DiscordPing; role: string | null } | null): Record<string, unknown> {
  const who = ping?.who === "role" && ping.role === null ? "nobody" : (ping?.who ?? "nobody");
  const before = who === "everyone" ? "@everyone " : who === "here" ? "@here " : who === "role" ? `<@&${ping!.role!}> ` : "";
  const allowed = who === "everyone" || who === "here" ? { parse: ["everyone"] } : who === "role" ? { parse: [], roles: [ping!.role!] } : { parse: [] };
  const content = fit(`${before}${quiet(built.content)}`);
  const embed = built.embed;
  return {
    content,
    allowed_mentions: allowed,
    ...(built.flags ? { flags: built.flags } : {}),
    embeds: embed
      ? [
          {
            title: embed.title,
            url: embed.url,
            fields: embed.fields.map((f) => ({ name: f.name, value: fit(f.value, 1024), inline: true })),
            ...(embed.picture ? { image: { url: embed.picture } } : {}),
          },
        ]
      : [],
  };
}
