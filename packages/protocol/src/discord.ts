/**
 * Discord posts (S-47; decision record 58): a webhook in one channel of the streamer's server, and four
 * things ShowSteward can tell it. Each has its own switch and words, and all are off to start.
 *
 * The webhook's address is a secret: whoever has it can post in that channel. It stays in the Core and the
 * system's secure store; windows see only its last four letters and the name the webhook has in Discord.
 *
 * Discord's side, checked 2026-12-20 (https://discord.com/developers/docs/resources/webhook):
 * - Get Webhook with Token, GET /webhooks/{id}/{token}: the webhook's name, channel and server ids. A
 *   webhook deleted in Discord answers 404 (or 401 for a token that is no longer right).
 * - Execute Webhook, POST /webhooks/{id}/{token}: `content` up to 2,000 characters, `embeds`, and
 *   `allowed_mentions`, which ShowSteward always sends so that a name or title in a post pings nobody.
 *   429 says how long to wait in `retry_after` (seconds).
 * - The channel's own name isn't given to a webhook, so the page names the webhook instead.
 */
import { z } from "zod";

export const DISCORD_LIMITS = {
  /** Discord's limit on a post's words, after the {…} are filled in. */
  content: 2_000,
  /** What can be typed as a post's words. */
  words: 1_000,
  /** A webhook's name in Discord is at most 80 characters. */
  name: 80,
  /** How long a post is tried for before Activity says it didn't go. */
  tryForMs: 10 * 60_000,
  /** Posts waiting to go at once; older ones make room. */
  waiting: 20,
  /** Names thanked in a recap, at most. */
  thanks: 100,
} as const;

/** The four posts, in S-47's order. */
export const DISCORD_POSTS = ["live", "recap", "schedule", "clip"] as const;
export const discordPostSchema = z.enum(DISCORD_POSTS);
export type DiscordPost = z.output<typeof discordPostSchema>;

/** What each post is called on S-47, and the line under it. */
export const DISCORD_POST_WORDS: Readonly<Record<DiscordPost, { title: string; text: string }>> = {
  live: { title: "You went live", text: "With your title, category and picture. Once for each stream" },
  recap: { title: "The recap", text: "How long, new followers, and a thank you. Never amounts of money" },
  schedule: { title: "A change to your schedule", text: "When you add, move or cancel a stream in ShowSteward" },
  clip: { title: "A new clip", text: "When you make one from ShowSteward" },
};

/** The {…} each post's words can hold, with what each becomes. */
export const DISCORD_PLACEHOLDERS: Readonly<Record<DiscordPost, readonly { name: string; about: string }[]>> = {
  live: [
    { name: "channel", about: "your channel's name" },
    { name: "title", about: "the stream's title" },
    { name: "category", about: "what you are playing" },
    { name: "link", about: "your channel's address" },
  ],
  recap: [
    { name: "title", about: "the stream's title" },
    { name: "category", about: "what you played" },
    { name: "duration", about: "how long it was" },
    { name: "followers", about: "the new followers, in words: 14 new followers" },
    { name: "thanks", about: "the names you thank, or everyone who watched" },
  ],
  schedule: [
    { name: "change", about: "new, moved or cancelled" },
    { name: "title", about: "the stream's title" },
    { name: "category", about: "its category" },
    { name: "when", about: "its day and time, in each reader's own time zone" },
  ],
  clip: [
    { name: "link", about: "the clip's address" },
    { name: "title", about: "the stream's title" },
  ],
};

export const DISCORD_DEFAULT_WORDS: Readonly<Record<DiscordPost, string>> = {
  live: "{channel} is live! Come and say hello.",
  recap: "Thanks for watching {title}: {duration} of {category}, and {followers}. Thank you to {thanks}!",
  schedule: "{change}: {title}, {when}.",
  clip: "A new clip from the stream: {link}",
};

/** Who the post that you went live pings. The other posts never ping anyone. */
export const DISCORD_PINGS = ["nobody", "everyone", "here", "role"] as const;
export const discordPingSchema = z.enum(DISCORD_PINGS);
export type DiscordPing = z.output<typeof discordPingSchema>;
export const DISCORD_PING_WORDS: Readonly<Record<DiscordPing, string>> = {
  nobody: "Nobody",
  everyone: "Everyone (@everyone)",
  here: "Everyone online (@here)",
  role: "A role…",
};
/** A role's id, as Discord's Copy Role ID gives it. */
export const discordRoleIdSchema = z.string().regex(/^\d{15,22}$/, "A role's id is a long number. In Discord, right-click the role and press Copy Role ID.");

const words = z.string().max(DISCORD_LIMITS.words);
export const discordPostSettingsSchema = z.object({ on: z.boolean(), words });
export type DiscordPostSettings = z.output<typeof discordPostSettingsSchema>;

/** Why posts can't go, for the banner: Discord says the webhook is gone, or its address isn't in this PC's secure store any more. */
export const DISCORD_NEEDS = ["gone", "missing"] as const;

export const discordStateSchema = z.object({
  /** Null until an address is pasted; and after Disconnect. */
  hook: z
    .object({
      /** The webhook's name in Discord, which posts appear under. */
      name: z.string().max(DISCORD_LIMITS.name),
      /** The address's last four letters. */
      ending: z.string().max(4),
    })
    .nullable(),
  needs: z.enum(DISCORD_NEEDS).nullable(),
  posts: z.object({ live: discordPostSettingsSchema, recap: discordPostSettingsSchema, schedule: discordPostSettingsSchema, clip: discordPostSettingsSchema }),
  ping: z.object({ who: discordPingSchema, role: discordRoleIdSchema.nullable() }),
  /** Posts waiting to go: Discord didn't answer yet, or the stream is not a minute old. */
  waiting: z.number().int().nonnegative(),
  /** The last post that didn't reach Discord, until one does. */
  failed: z.object({ what: z.string().max(200), reason: z.string().max(300), at: z.number().int().nonnegative() }).nullable(),
  /** Posting is switched off in this copy (tests): nothing can be connected. */
  available: z.boolean(),
});
export type DiscordState = z.output<typeof discordStateSchema>;

/** `address`: what was pasted. Checked with Discord, then a test is posted. */
export const discordConnectParamsSchema = z.object({ address: z.string().max(500) });
/** Only what is named changes. */
export const discordSaveParamsSchema = z.object({
  post: z.object({ post: discordPostSchema, on: z.boolean().optional(), words: words.optional() }).optional(),
  ping: z.object({ who: discordPingSchema, role: discordRoleIdSchema.nullable() }).optional(),
});
export type DiscordSaveParams = z.output<typeof discordSaveParamsSchema>;

/** Connect and Send a test: what happened, in words when it didn't work. */
export const discordResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), state: discordStateSchema }),
  z.object({
    ok: z.literal(false),
    state: discordStateSchema,
    reason: z.string().max(400),
    /**
     * Connect: the address pasted was kept, and only the test didn't arrive. False when it was refused: the
     * address there before, if any, is still the one posts go to. Always false for Send a test.
     */
    kept: z.boolean(),
  }),
]);
export type DiscordResult = z.output<typeof discordResultSchema>;

/** `words`: unsaved words from the dialog; left out, the saved ones. */
export const discordPreviewParamsSchema = z.object({ post: discordPostSchema, words: words.optional() });

/** A post as Discord shows it. The same as is sent, with an example where tonight's isn't known yet. */
export const discordMessageSchema = z.object({
  /** Who it is posted as: the webhook's name. */
  name: z.string().max(DISCORD_LIMITS.name),
  content: z.string().max(DISCORD_LIMITS.content),
  embed: z
    .object({
      title: z.string().max(256),
      url: z.string().max(300),
      fields: z.array(z.object({ name: z.string().max(256), value: z.string().max(1024) })).max(4),
      /** The stream's picture, a minute in. */
      picture: z.boolean(),
    })
    .nullable(),
});
export type DiscordMessage = z.output<typeof discordMessageSchema>;

/** Puts the values in place of their {…}. A {…} the post doesn't have stays as it was typed. */
export function fillDiscordWords(words: string, values: Readonly<Record<string, string>>): string {
  return words.replace(/\{([a-z]+)\}/g, (whole, name: string) => (Object.hasOwn(values, name) ? values[name]! : whole));
}

/** "1 hour 5 minutes", "45 minutes". */
export function discordDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const h = hours === 0 ? "" : hours === 1 ? "1 hour" : `${hours} hours`;
  const r = rest === 1 ? "1 minute" : `${rest} minutes`;
  return hours === 0 ? r : rest === 0 ? h : `${h} ${r}`;
}

// ---------------------------------------------------------------- the Post to Discord step

/**
 * The Post to Discord step (decision record 34, S-17-discord), in rules and commands. It posts through the one webhook
 * S-47 holds; the step names it rather than choosing, as S-47 connects one. Its words may hold the event's details
 * ({user}, {message}), which are posted as typed: never Discord's formatting, never a link, never a ping. Who it pings
 * follows S-47: nobody to start with, and @everyone or @here in the words never pings.
 */
export const DISCORD_ACTION = "discord.post";
export const DISCORD_STEP_LIMITS = { words: DISCORD_LIMITS.words } as const;
/** Details from the event that are ShowSteward's own links, so they stay links: a clip a step made. */
export const DISCORD_LINK_VARIABLES: readonly string[] = ["clip_url"];

export const discordStepSchema = z.object({
  words: z.string().max(DISCORD_STEP_LIMITS.words).default(""),
  ping: discordPingSchema.default("nobody"),
  /** A role's id, when `ping` is "role". */
  role: discordRoleIdSchema.nullable().default(null),
});
export type DiscordStep = z.output<typeof discordStepSchema>;
