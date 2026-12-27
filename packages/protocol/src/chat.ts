/**
 * Chat as windows see it (roadmap tasks 2.4 and 2.4a): sending a message typed in ShowSteward's
 * chat box, the sending state (which account automatic messages come from, and any notice about
 * the bot account), and the chat log. The Core's chat module (packages/core/src/chat) produces
 * these shapes; this file only describes them for the IPC contract.
 */
import { z } from "zod";
import { chatHeldSchema } from "./automod.js";
import { chatMessageDisplaySchema } from "./chat-events.js";
import { chatCaughtSchema } from "./chat-filters.js";
import { viewerRoleSchema, VIEWER_ROLES } from "./event-catalogue.js";
import { sharedChannelSchema } from "./shared-chat.js";
import { twitchSlotSchema } from "./twitch.js";

/** Twitch's limit for one chat message is 500 characters; a longer message is split into at most three. */
export const MAX_CHAT_INPUT_LENGTH = 1500;

/** A message the streamer typed in ShowSteward. It always goes from their own account (decision record 27). */
export const chatSendParamsSchema = z.object({
  text: z.string().min(1).max(MAX_CHAT_INPUT_LENGTH),
  /** Twitch's id of the chat message being replied to. */
  replyTo: z.string().max(64).nullable().optional(),
});
export type ChatSendParams = z.output<typeof chatSendParamsSchema>;

export const CHAT_SEND_FAILURES = ["not-ready", "invalid", "dropped", "refused", "busy", "cancelled", "unavailable"] as const;

export const chatSendResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    from: twitchSlotSchema,
    messageIds: z.array(z.string().max(64)).max(3),
    fellBack: z.boolean(),
  }),
  z.object({
    ok: z.literal(false),
    code: z.enum(CHAT_SEND_FAILURES),
    /** Plain words for a person. */
    reason: z.string().max(500),
    from: twitchSlotSchema.nullable(),
    /** Twitch's drop code when Twitch did not post it, e.g. "slow_mode". */
    dropCode: z.string().max(64).nullable(),
    messageIds: z.array(z.string().max(64)).max(3),
  }),
]);
export type ChatSendResultMessage = z.output<typeof chatSendResultSchema>;

export const chatStateSchema = z.object({
  canSendTyped: z.boolean(),
  /** Who automatic messages (command replies, timed messages, rule actions) come from now. */
  automaticFrom: twitchSlotSchema.nullable(),
  /** Why nothing can be sent, in plain words. */
  reason: z.string().max(500).nullable(),
  /** About the bot account, e.g. "Your bot account could not send, so messages are coming from your own account." */
  notice: z.string().max(1000).nullable(),
  /** The notice is about the bot being set aside for a while after it could not send: "Try the bot again" ends that. */
  canRetryBot: z.boolean(),
  waiting: z.number().int().nonnegative(),
});
export type ChatStateMessage = z.output<typeof chatStateSchema>;

/**
 * D-05's lines for what happened in chat that is not a message. A follow is a quiet grey line; the rest are
 * highlighted, as Twitch's own chat does.
 */
export const CHAT_LINE_EVENT_KINDS = ["follow", "sub", "resub", "gift", "raid", "streak", "upgrade", "pay-forward", "bits-badge"] as const;
export type ChatLineEventKind = (typeof CHAT_LINE_EVENT_KINDS)[number];

export const chatLogUserSchema = z.object({
  id: z.string().max(64),
  login: z.string().max(64),
  displayName: z.string().max(64),
  roles: z.array(viewerRoleSchema).max(VIEWER_ROLES.length),
});

export const chatLogEntrySchema = z.object({
  key: z.string().max(80),
  messageIds: z.array(z.string().max(64)).max(3),
  user: chatLogUserSchema.nullable(),
  text: z.string().max(MAX_CHAT_INPUT_LENGTH),
  at: z.number().int().nonnegative(),
  fromShowSteward: z.boolean(),
  typedInApp: z.boolean(),
  status: z.enum(["pending", "sent", "failed", "delivered"]),
  failure: z.string().max(500).nullable(),
  deleted: z.boolean(),
  test: z.boolean(),
  /**
   * Held back by Twitch's AutoMod (D-29): shown dimmed with Allow and Deny, to the streamer only.
   * Left out (or null) on every ordinary line. Held lines never reach the overlay.
   */
  held: chatHeldSchema.nullable().optional(),
  /**
   * From another channel in Twitch's shared chat (D-35): that channel. Left out (or null) on the
   * streamer's own chat. These lines never run commands, alerts, points or rules, and offer no
   * reply, timeout, ban or pin.
   */
  source: sharedChannelSchema.nullable().optional(),
  /**
   * A grey line of ShowSteward's own (D-34, D-35): "Shared chat started…", "You turned on shield
   * mode.". It has no viewer and no message ids. Left out (or null) on every chat message.
   */
  notice: z.string().max(500).nullable().optional(),
  /**
   * Taken out by a chat filter (D-40): shown as ShowSteward's line in its place, and the message
   * itself dimmed after "Show it". It never reached anything else in ShowSteward. Its `text` is ""
   * once a day has passed. Left out (or null) on every other line.
   */
  caught: chatCaughtSchema.nullable().optional(),
  /** D-40 "link allowed by PixelWarden": who let this viewer post a link ("you" for the streamer). Left out (or null) otherwise. */
  linkAllowedBy: z.string().max(64).nullable().optional(),
  /**
   * Made during a rehearsal (D-47): the pretend audience's lines, and what the streamer and ShowSteward
   * said then. Never in Twitch's chat. Left out (or false) otherwise.
   */
  rehearsal: z.boolean().optional(),
  /**
   * D-05: something that happened in chat that is not a message ("mossy_owl followed", "alexplays gifted 5 subs to
   * the community"), from the same events the alerts hear. `user` is who did it (null for an anonymous gifter, when
   * `words` names them); `text` is what they wrote with it (a resub's message), often "". It has no message ids, so
   * it can't be deleted, replied to, pinned or shown on stream. Left out (or null) on every chat message.
   */
  event: z
    .object({
      kind: z.enum(CHAT_LINE_EVENT_KINDS),
      /** What happened, after the name when there is a `user`: "followed", "gifted 5 subs to the community". */
      words: z.string().max(300),
    })
    .nullable()
    .optional(),
});
export type ChatLogEntryMessage = z.output<typeof chatLogEntrySchema>;

/** The log's current contents: `chat.getLog`. */
export const chatLogStateSchema = z.object({
  entries: z.array(chatLogEntrySchema).max(1000),
  limit: z.number().int().min(1).max(1000),
});

/** Entries added or changed, published on the `chat.log` topic. Windows key them by `key`. */
export const chatLogChangeSchema = z.object({
  entries: z.array(chatLogEntrySchema).max(1000),
});

// ---- The chat panel in ShowSteward's window (methods chat.getState, chat.getLog, chat.send;
// topics chat.state and chat.log in app-contract.ts). ----

/**
 * One line of the chat panel: a log entry plus how Twitch draws it (name colour, /me, emotes,
 * mentions, the message replied to), when the chat reader sent that. Null for lines Twitch has
 * not echoed back yet (a message still being sent) and for chat without drawing details.
 */
export const chatPanelEntrySchema = chatLogEntrySchema.extend({
  display: chatMessageDisplaySchema.nullable(),
  /**
   * D-05 "first message": the first time ShowSteward saw this viewer chat in the channel, ever (the same judge as a
   * rule's "First time in your chat"; a rehearsal's pretend viewers, the first time they speak in it). Left out otherwise.
   */
  firstTime: z.literal(true).optional(),
});
export type ChatPanelEntry = z.output<typeof chatPanelEntrySchema>;

/** Most lines in one `chat.getLog` answer or one `chat.log` message. */
export const MAX_CHAT_PANEL_ENTRIES = 1000;

/** `chat.getLog`: the newest lines, oldest first, and how many the Core keeps. */
export const chatPanelLogSchema = z.object({
  entries: z.array(chatPanelEntrySchema).max(MAX_CHAT_PANEL_ENTRIES),
  limit: z.number().int().min(1).max(MAX_CHAT_PANEL_ENTRIES),
});
export type ChatPanelLog = z.output<typeof chatPanelLogSchema>;

/**
 * The `chat.log` topic. The first message after subscribing (and after every reconnect) has
 * `replace: true` and holds the newest lines: drop what was shown and draw these. Later messages
 * have `replace: false` and hold lines added or changed (sent, removed by a moderator), oldest
 * first; a window matches them to what it shows by `key`.
 */
export const chatPanelLogChangeSchema = z.object({
  replace: z.boolean(),
  entries: z.array(chatPanelEntrySchema).max(MAX_CHAT_PANEL_ENTRIES),
});
export type ChatPanelLogChange = z.output<typeof chatPanelLogChangeSchema>;
