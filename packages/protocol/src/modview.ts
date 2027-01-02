/**
 * The mod view (decision record 64; MV-01 to MV-18, S-55, D-49 to D-53): mods the streamer chooses help run the stream
 * from a page on showsteward.com, carried by the relay (apps/relay, section 7 of 02-architecture.md), or from a window
 * of their own ShowSteward (MV-18). Off in a new copy: nothing goes through the relay for it until the streamer switches
 * it on and chooses a mod.
 *
 * The parts, and who does what:
 * - **The streamer's ShowSteward (the Core)** is the only judge. It reads Twitch's list of moderators, keeps which of
 *   them are chosen and what each may use (MOD_TICKS), checks every action against that, does it, and writes a line in
 *   Activity with the mod's name. Whatever a page sends, nothing outside MOD_TICKS can be reached: there is no action
 *   for anything that runs on the streamer's PC (Run a program, web requests, Home Assistant), sign-ins, OBS or ads,
 *   and a deck button or rule that would reach one is refused (`neverForMods`).
 * - **The relay** proves who a mod is (a Twitch ID token it checks with Twitch's published keys, or a ShowSteward's own
 *   Twitch sign-in checked with Twitch and forgotten), keeps the list of chosen mods the streamer's ShowSteward left on
 *   it, and carries sealed frames between the page and the streamer's ShowSteward. What it carries and keeps is sealed
 *   for the two ends, and it has no key to it. It does serve the page itself, and the page is where the mod's key is
 *   made: whoever controlled the relay could serve a page that gives the key away. No seal can prevent that
 *   (15-mod-view-security.md says so to people).
 * - **The page** (apps/relay/src/modview-page) signs the mod in with Twitch in their own browser (OpenID Connect,
 *   implicit flow). The access token never leaves the browser: moderating (delete, time out, ban, warn, shout-outs,
 *   shield mode, chat) is done by the page itself on Twitch, as the mod, so Twitch's logs show the mod. Only the ID
 *   token, which proves who they are and can do nothing, goes to the relay.
 *
 * ---------------------------------------------------------------- keys and seals (modview-crypto.ts does all of it)
 *
 * - **The channel's key pair** (ECDH P-256): made by the streamer's ShowSteward and kept in its secret store. The relay
 *   holds the public half for the channel (`MvLinkHello.publicKey`).
 * - **A device's key pair** (ECDH P-256): made by the page's browser the first time (or the ShowSteward window,
 *   MV-18), the private half kept in IndexedDB as a key that can't be read out (`extractable: false`). Its public half
 *   is given with the sign-in and bound by the relay to the Twitch user who signed in.
 * - **Live frames**: both sides derive two AES-256-GCM keys from ECDH(channel, device) with HKDF-SHA-256, salt = the
 *   page's nonce + ShowSteward's nonce (32 random bytes each), info = MODVIEW_SEAL.live + channel + " " + userId + " " +
 *   ("to-app" | "to-mod"). Each end makes its own nonce and never takes the relay's word for it, so whatever is played
 *   back to either end, the keys are new. The page says "join" with a new nonce each time ShowSteward is there to hear
 *   it (after the relay's hello, and after every "app on"); ShowSteward answers "ready" with its own, naming the page's.
 *   A frame is base64url(iv (12) + AES-GCM(JSON of { n, body }) with its tag). `n` starts at 1 and only ever goes up in
 *   each direction; a frame whose `n` is not above the last is dropped.
 * - **Held changes** (ShowSteward closed, MV-09): sealed by the page for the channel's public key, with a key pair of
 *   their own each time and the device's own key as well (`sealFrom`; info = MODVIEW_SEAL.held + channel). ShowSteward
 *   opens one only with a device key it already knows for that mod, so the relay, which knows every public key, can't
 *   make one up. Inside is the mod's user id, which the Core checks against the one the relay gives beside it.
 * - **The copy** (MV-09): what a mod may prepare, sealed by the streamer's ShowSteward for each of the mod's devices
 *   (info = MODVIEW_SEAL.copy + channel + " " + userId).
 * - **What the mod sees of a held change** ("Waiting for ShowSteward"): sealed by the page for its own device key
 *   (info = MODVIEW_SEAL.mine + channel + " " + userId).
 *
 * ---------------------------------------------------------------- addresses (all on RELAY_URL; the pages also on showsteward.com)
 *
 *   GET    /mods                              the page: the channels this mod may open (MV-17)
 *   GET    /mods/<channel>[/<area>]           the page for one channel (MV-01 to MV-16)
 *
 *   PUT    /v1/mods/link                      MvLinkPut → 200 MvLinkAnswer, or 201 with `key` when claimed. "Twitch" claims; "Channel key" after.
 *   DELETE /v1/mods/link                      → 204: the mod view is off. Everything held for the channel goes; every mod page closes.
 *   GET    /v1/mods/app                       → a WebSocket for the streamer's ShowSteward (MvRelayToApp / MvAppToRelay). Channel key.
 *
 *   POST   /v1/mods/sessions                  MvSignIn → MvSession. An ID token in the body, or "Twitch" (MV-18).
 *   DELETE /v1/mods/sessions                  → 204: signed out on this device. Session key.
 *   POST   /v1/mods/tickets                   → 201 MvAccountTicket: a ticket that only lists channels (D-53). "Twitch".
 *   GET    /v1/mods/channels[?after=login]    → MvChannels (MV-17, D-53), a page at a time. Session key, or ticket.
 *   GET    /v1/mods/live?channel=             → a WebSocket for a mod's page (MvRelayToPage / MvPageToRelay). The session key and the
 *                                              device's public key are in the subprotocols (`modLiveProtocols`), never in the
 *                                              address. The session is checked before the channel is asked anything: a wrong one
 *                                              closes with 4001 whatever the channel, and only somebody signed in is told 4007.
 *                                              4003 and 4004 close with the time as the reason (ms, digits).
 *   GET    /v1/mods/copy?channel=             → MvCopyEnvelope, or 404 when there is none for this device. Session key.
 *   GET    /v1/mods/held?channel=             → MvHeldList: this mod's held changes and what happened to the last ones. Session key.
 *   POST   /v1/mods/held?channel=             MvHeldPut → 201. 409 at MODVIEW_LIMITS.heldPerMod. Session key.
 *   DELETE /v1/mods/held/<id>?channel=        → 204: withdrawn. Session key.
 *
 * "Twitch" is `Authorization: Twitch <access token>`, checked with Twitch (made by ShowSteward's client, for that user, and
 * not by a mod's page, whose sign-ins have `openid`) and never kept. "Channel key" is `Authorization: Bearer <channel>.<key>`,
 * the key the relay gave when the channel was claimed; it ends MODVIEW_LIMITS.keyMs after Twitch last vouched for it.
 * "Session key" is `Authorization: Bearer <userId>.<key>`, from MvSession. "Ticket" is
 * `Authorization: Ticket <ticket>`, from MvAccountTicket. Only hashes of keys are kept, and nothing at all for a ticket: the
 * relay signs what it says, so it can tell its own from any other.
 */
import { z } from "zod";

// ---------------------------------------------------------------- limits and words

export const MODVIEW_LIMITS = {
  /** Held changes for one mod in one channel (decision record 64). */
  heldPerMod: 50,
  /** A held change not made by then is dropped, and the mod is told. */
  heldMs: 7 * 24 * 60 * 60 * 1000,
  /** Devices (browsers, ShowSteward windows) one mod can have signed in at once; the oldest goes. */
  devicesPerMod: 5,
  /** How long a session key works; then the page signs in again with Twitch, without a question when Twitch remembers. */
  sessionMs: 12 * 60 * 60 * 1000,
  /** A channel's key works this long after Twitch vouched for it. */
  keyMs: 30 * 24 * 60 * 60 * 1000,
  /** The ticket that lists an account's channels (D-53) works this long. It can't be taken back, so not for longer. */
  ticketMs: 7 * 24 * 60 * 60 * 1000,
  /** ShowSteward gets a new one when it has less than this left. */
  ticketRenewMs: 24 * 60 * 60 * 1000,
  /** New chosen mods a channel can add in one day, somebody taken off and put back counted again. */
  chosenEachDay: 600,
  /** A sealed frame, a held change or a copy larger than this is refused. */
  frameBytes: 64 * 1024,
  copyBytes: 256 * 1024,
  /** Twitch moderators read, and mods that can be chosen. */
  mods: 500,
  /** Channels one mod can be given the mod view by. */
  channelsPerMod: 100,
  /**
   * Channels in one answer of GET /v1/mods/channels and a sign-in: the relay asks each channel's object, and the
   * Cloudflare free plan lets one request make only 50 such calls. The rest come in more pages (`?after=`).
   */
  channelsPage: 40,
  /** The page: no word from the streamer's ShowSteward for this long, and it says "Lost touch" (MV-10), then becomes MV-09. */
  lostTouchMs: 30_000,
  /** Both ends send "ping" this often; the relay answers "pong" without waking. */
  pingMs: 20_000,
  /** The copy is sealed again this often while ShowSteward runs, if something in it changed, and when it closes (MV-09). */
  copyEveryMs: 10 * 60 * 1000,
  /** Twitch's list of moderators is read again this often, and when ShowSteward starts (S-55). */
  modsEveryMs: 60 * 60 * 1000,
  /** A raid suggestion goes after this long (D-52); at most this many cards show. */
  raidSuggestionMs: 15 * 60 * 1000,
  raidCards: 3,
  /** A mod's question to unmute a microphone goes after this long (MV-20). */
  unmuteAskMs: 15 * 60 * 1000,
  /** Sounds the mixer has at most (MIXER_LIMITS.channels: mixer.ts isn't read here, or the mods' page would carry it). */
  mixerSounds: 12,
  /** A clash left for later ("Not now") waits this long in Activity with Choose (D-51). */
  clashMs: 7 * 24 * 60 * 60 * 1000,
  /** Chat lines a page is sent when it opens chat. */
  chatLines: 150,
  /** Of a mod's own note on a viewer. The streamer's notes are REGULARS_LIMITS.note. */
  note: 500,
  /** Viewers' search answers. */
  found: 50,
} as const;

/** What the screens say until the relay is online (as Sounds' page: RELAY_WAITING_WORDS in relay.ts). */
export const MODVIEW_WAITING_WORDS = "Works once ShowSteward's relay is online.";

/** The page's address for a channel, as S-55 shows it and the streamer sends it. */
export const MODVIEW_SITE = "showsteward.com/mods";
export const modViewLinkFor = (login: string): string => `https://${MODVIEW_SITE}/${login}`;

/** Info strings of the seals above, with a version. */
export const MODVIEW_SEAL = {
  live: "showsteward-modview 1 live ",
  held: "showsteward-modview 1 held ",
  copy: "showsteward-modview 1 copy ",
  mine: "showsteward-modview 1 mine ",
  ivBytes: 12,
  nonceBytes: 32,
  publicKeyBytes: 65,
} as const;

/** Why the relay closed a connection. */
export const MODVIEW_CLOSE = {
  /** A wrong session or channel key. */
  wrongKey: 4001,
  /** The same device connected again, or another copy of ShowSteward took the channel. */
  replaced: 4002,
  /** The streamer took this mod's access away, or switched the mod view off (MV-02 "taken away"). */
  takenAway: 4003,
  /** Twitch says they aren't a mod there any more (MV-02 "no longer a mod"). */
  notAMod: 4004,
  /** The session ended: sign in again. */
  signedOut: 4005,
  /** Too large, or not a message. */
  bad: 4006,
  /** Not chosen by the streamer, or the mod view is off there (MV-02 "hasn't given you the mod view"): the page never says more. */
  notGiven: 4007,
  /** More messages than any page or ShowSteward sends (the relay's budgets, apps/relay/src/budget.ts). */
  tooMany: 4008,
} as const;

/**
 * The Twitch permissions the page asks a mod for (MV-01). `openid` gives the ID token the relay checks; the rest are
 * what the page does on Twitch as the mod. Chat is read from the streamer's ShowSteward, not from Twitch.
 */
export const MODVIEW_TWITCH_SCOPES = [
  "openid",
  "user:read:moderated_channels",
  "user:write:chat",
  "moderator:manage:chat_messages",
  "moderator:manage:banned_users",
  "moderator:manage:warnings",
  "moderator:manage:shoutouts",
  "moderator:manage:shield_mode",
] as const;

// ---------------------------------------------------------------- what a mod may use (S-55's table)

export const MOD_AREAS = ["chat", "viewers", "quotes", "games", "giveaways", "rewards", "stream", "live"] as const;
export type ModArea = (typeof MOD_AREAS)[number];
export const MOD_AREA_LABELS: Readonly<Record<ModArea, string>> = {
  chat: "Chat",
  viewers: "Viewers",
  quotes: "Quote book",
  games: "Games, points and wheels",
  giveaways: "Giveaways",
  rewards: "Channel rewards",
  stream: "The stream",
  live: "Live controls",
};

/** One tick each, in S-55's order. */
export const MOD_TICKS = [
  "chat.watch",
  "chat.moderate",
  "chat.shoutouts",
  "chat.shield",
  "chat.filters",
  "chat.blockedWords",
  "viewers.look",
  "viewers.roles",
  "viewers.yourNotes",
  "viewers.ownNotes",
  "quotes.add",
  "quotes.change",
  "wheels.spin",
  "wheels.change",
  "games.change",
  "points.change",
  "giveaways.see",
  "giveaways.run",
  "giveaways.change",
  "rewards.redemptions",
  "rewards.change",
  "stream.info",
  "stream.polls",
  "stream.clips",
  "stream.raids",
  "live.alerts",
  "live.activity",
  "live.counters",
  "live.readAloud",
  "live.music",
  "live.mixer",
  "live.runningOrder",
  "live.deck",
  "live.panic",
] as const;
export const modTickSchema = z.enum(MOD_TICKS);
export type ModTick = z.output<typeof modTickSchema>;

export interface ModTickInfo {
  area: ModArea;
  /** S-55's table. */
  label: string;
  /** S-55's "Adjust" list, where it is shorter. */
  short: string;
  helper: boolean;
  trusted: boolean;
}

export const MOD_TICK_INFO: Readonly<Record<ModTick, ModTickInfo>> = {
  "chat.watch": { area: "chat", label: "Watch chat, with viewer cards", short: "Watch chat, with viewer cards", helper: true, trusted: true },
  "chat.moderate": { area: "chat", label: "Moderate: delete, time out, ban, warn", short: "Moderate", helper: true, trusted: true },
  "chat.shoutouts": { area: "chat", label: "Shout-outs", short: "Shout-outs", helper: true, trusted: true },
  "chat.shield": { area: "chat", label: "Shield mode on or off", short: "Shield mode", helper: true, trusted: true },
  "chat.filters": {
    area: "chat",
    label: "Permit a link; see what the filters caught",
    short: "Permit a link; what the filters caught",
    helper: true,
    trusted: true,
  },
  "chat.blockedWords": { area: "chat", label: "Change blocked words", short: "Change blocked words", helper: false, trusted: true },
  "viewers.look": { area: "viewers", label: "Look anyone up, with their history", short: "Look anyone up, with their history", helper: true, trusted: true },
  "viewers.roles": { area: "viewers", label: "Give and take your roles", short: "Give and take your roles", helper: false, trusted: true },
  "viewers.yourNotes": { area: "viewers", label: "See your notes on viewers", short: "See your notes on viewers", helper: false, trusted: false },
  "viewers.ownNotes": { area: "viewers", label: "Add notes of their own", short: "Add notes of their own", helper: false, trusted: true },
  "quotes.add": { area: "quotes", label: "Add quotes", short: "Add quotes", helper: true, trusted: true },
  "quotes.change": { area: "quotes", label: "Change and delete quotes", short: "Change and delete quotes", helper: false, trusted: true },
  "wheels.spin": { area: "games", label: "Spin wheels", short: "Spin wheels", helper: true, trusted: true },
  "wheels.change": { area: "games", label: "Make and change wheels", short: "Make and change wheels", helper: false, trusted: true },
  "games.change": { area: "games", label: "Change games' settings", short: "Change games' settings", helper: false, trusted: true },
  "points.change": { area: "games", label: "Add or take away points", short: "Add or take away points", helper: false, trusted: true },
  "giveaways.see": { area: "giveaways", label: "See the giveaway and who entered", short: "See the giveaway and who entered", helper: true, trusted: true },
  "giveaways.run": {
    area: "giveaways",
    label: "Open, close, draw, accept, draw again, cancel with refunds; start a Coins raffle",
    short: "Run giveaways and Coins raffles",
    helper: false,
    trusted: true,
  },
  "giveaways.change": { area: "giveaways", label: "Make and change saved giveaways", short: "Make and change saved giveaways", helper: false, trusted: true },
  "rewards.redemptions": { area: "rewards", label: "Mark redemptions done, or refund", short: "Mark redemptions done, or refund", helper: true, trusted: true },
  "rewards.change": { area: "rewards", label: "Make, change and pause rewards", short: "Make, change and pause rewards", helper: false, trusted: true },
  "stream.info": { area: "stream", label: "Title and category", short: "Title and category", helper: false, trusted: true },
  "stream.polls": { area: "stream", label: "Polls and predictions: start, end, settle", short: "Polls and predictions", helper: false, trusted: true },
  "stream.clips": { area: "stream", label: "Clips and markers", short: "Clips and markers", helper: true, trusted: true },
  "stream.raids": { area: "stream", label: "Suggest a raid (you start it)", short: "Suggest a raid", helper: true, trusted: true },
  "live.alerts": { area: "live", label: "Alert queue: pause, skip, replay", short: "Alert queue", helper: true, trusted: true },
  "live.activity": { area: "live", label: "Activity, with Replay", short: "Activity, with Replay", helper: true, trusted: true },
  "live.counters": { area: "live", label: "Counters", short: "Counters", helper: true, trusted: true },
  "live.readAloud": { area: "live", label: "Read aloud: skip now, pause", short: "Read aloud: skip, pause", helper: true, trusted: true },
  "live.music": { area: "live", label: "Music: play, skip, volume", short: "Music", helper: false, trusted: true },
  "live.mixer": { area: "live", label: "Mixer: volumes and mutes", short: "Mixer", helper: false, trusted: true },
  "live.runningOrder": { area: "live", label: "Running order: Back and Next", short: "Running order", helper: false, trusted: true },
  "live.deck": { area: "live", label: "Deck buttons you let mods press", short: "Deck buttons you let mods press", helper: false, trusted: true },
  "live.panic": { area: "live", label: "Panic button", short: "Panic button", helper: false, trusted: true },
};

/** S-55: "Never for mods, whatever you tick". */
export const MODVIEW_NEVER_WORDS =
  "Run a program, web requests, Home Assistant actions, your sign-ins, OBS (except what your running order does in it) and ads.";

export const MOD_LEVELS = ["helper", "trusted", "custom"] as const;
export const modLevelSchema = z.enum(MOD_LEVELS);
export type ModLevel = z.output<typeof modLevelSchema>;
export const MOD_LEVEL_LABELS: Readonly<Record<ModLevel, string>> = { helper: "Helper", trusted: "Trusted", custom: "Custom" };

/** The ticks of a ready-made level. */
export const ticksOfLevel = (level: "helper" | "trusted"): ModTick[] => MOD_TICKS.filter((tick) => MOD_TICK_INFO[tick][level]);

/** A mod's ticks: their level's, or their own list when Custom. Unknown ticks give nothing (lesson 31). */
export function ticksOf(mod: { level: ModLevel; ticks: readonly ModTick[] }): ReadonlySet<ModTick> {
  return new Set(mod.level === "custom" ? mod.ticks.filter((tick) => MOD_TICKS.includes(tick)) : ticksOfLevel(mod.level));
}

/** The level a set of ticks reads as: Helper or Trusted when it is exactly theirs, Custom otherwise (S-55 "Adjust"). */
export function levelOfTicks(ticks: readonly ModTick[]): ModLevel {
  const set = new Set(ticks);
  for (const level of ["helper", "trusted"] as const) {
    const own = ticksOfLevel(level);
    if (own.length === set.size && own.every((tick) => set.has(tick))) return level;
  }
  return "custom";
}

// ---------------------------------------------------------------- the settings area "mod-view" (never exported, never in a bundle)

export const modUserIdSchema = z.string().regex(/^[0-9]{1,20}$/, "not a Twitch user id");
export const modLoginSchema = z.string().regex(/^[a-z0-9_]{1,25}$/, "not a Twitch login");
/** A name as Twitch shows it (may hold letters of other alphabets). */
export const modNameSchema = z.string().min(1).max(64);

export const modWhoSchema = z.strictObject({ userId: modUserIdSchema, login: modLoginSchema, name: modNameSchema });
export type ModWho = z.output<typeof modWhoSchema>;

/** One of the streamer's Twitch mods, chosen or not (S-55 "Your mods"). */
export const modEntrySchema = modWhoSchema.extend({
  /** The per-mod switch. Off at first. */
  on: z.boolean(),
  level: modLevelSchema,
  /** Used when `level` is "custom"; kept as the last custom ticks otherwise. */
  ticks: z.array(modTickSchema).max(MOD_TICKS.length),
  /** "Panic button · asks you first": the streamer said yes to this mod pressing it (S-55's question). */
  panicAllowed: z.boolean(),
  /** When they last used the mod view; null for never. */
  lastUsedAt: z.number().int().nonnegative().nullable(),
  /** "Take away" was pressed at this time; switching them on again clears it. */
  takenAwayAt: z.number().int().nonnegative().nullable(),
  /** Twitch's list no longer has them, since this time. They are greyed, and go at the next start (S-55). */
  notAModSince: z.number().int().nonnegative().nullable(),
});
export type ModEntry = z.output<typeof modEntrySchema>;

/** A device a mod has used, pinned by the streamer's ShowSteward: the copy is sealed for each (MV-09). */
export const modDeviceSchema = z.strictObject({
  /** base64url of SHA-256 of the public key, first 22 letters. */
  id: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  publicKey: z.string().regex(/^[A-Za-z0-9_-]{87}$/),
  kind: z.enum(["phone", "computer", "showsteward"]),
  lastSeenAt: z.number().int().nonnegative(),
});
export type ModDevice = z.output<typeof modDeviceSchema>;

const ID_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** Crockford's letters: no I, L, O or U, so none is read as another. */
const CHECK_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/**
 * A device's short id to compare by eye (15-mod-view-security.md, "What it doesn't stop"): "K7QM-2XRA-9F3T", the first
 * 60 bits of its id (ModDevice.id, from deviceIdOf) in Crockford's letters. The mod's page shows its own, and S-55
 * shows the ones the streamer's ShowSteward was given for each mod: a relay that put its own key in between shows
 * one the mod doesn't have.
 */
export function deviceCheckOf(id: string): string {
  let bits = "";
  for (const letter of id.slice(0, 10)) bits += Math.max(0, ID_LETTERS.indexOf(letter)).toString(2).padStart(6, "0");
  let out = "";
  for (let at = 0; at + 5 <= bits.length && out.length < 12; at += 5) out += CHECK_LETTERS.charAt(parseInt(bits.slice(at, at + 5), 2));
  return `${out.slice(0, 4)}-${out.slice(4, 8)}-${out.slice(8, 12)}`;
}

/** One device the streamer's ShowSteward was given for a chosen mod, as S-55 shows it. */
export const modViewDeviceSchema = z.strictObject({
  userId: modUserIdSchema,
  /** deviceCheckOf its id. */
  check: z.string().regex(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/),
  kind: z.enum(["phone", "computer", "showsteward"]),
  lastSeenAt: z.number().int().nonnegative(),
});
export type ModViewDevice = z.output<typeof modViewDeviceSchema>;

export const modViewSettingsSchema = z.strictObject({
  /** S-55's switch. Off in a new copy. */
  on: z.boolean(),
  mods: z.array(modEntrySchema).max(MODVIEW_LIMITS.mods),
  /** When Twitch's list of mods was last read; null for never. */
  modsReadAt: z.number().int().nonnegative().nullable(),
  /** By mod user id. */
  devices: z.record(modUserIdSchema, z.array(modDeviceSchema).max(MODVIEW_LIMITS.devicesPerMod)),
});
export type ModViewSettings = z.output<typeof modViewSettingsSchema>;
export const MODVIEW_STARTING_SETTINGS: ModViewSettings = { on: false, mods: [], modsReadAt: null, devices: {} };

// ---------------------------------------------------------------- what a mod can do (checked by the Core with zod, then by tick)

const id64 = z.string().min(1).max(64);
const text = (max: number) => z.string().trim().min(1).max(max);
/** A sound of the mixer's (mixer.ts mixerChannelIdSchema). */
const soundId = z.string().regex(/^[a-z0-9-]{1,40}$/);
/** A version the page saw, for "someone else changed it first" (MV-10): the Core refuses a change made from an older one. */
const base = z.number().int().nonnegative();

/** A viewer, as the page names one: an id when it has one, the login otherwise. */
export const modViewerSchema = z.strictObject({ id: modUserIdSchema.optional(), login: modLoginSchema });

/** A wheel as a mod may change it (MV-05): its name, choices and shares, on or off. Its command, reward and chat lines stay the streamer's. */
export const modWheelSchema = z.strictObject({
  id: id64.optional(),
  name: text(60),
  on: z.boolean(),
  choices: z
    .array(z.strictObject({ id: id64.optional(), text: text(100), share: z.number().int().min(1).max(100) }))
    .min(2)
    .max(100),
});
export type ModWheel = z.output<typeof modWheelSchema>;

/** A game's settings as a mod may change them (MV-06): switches, limits, waits, chances. Never its chat lines or currency. */
export const modGamesSchema = z.strictObject({
  slots: z.strictObject({
    on: z.boolean(),
    bets: z.strictObject({ min: z.number().int().min(1), max: z.number().int().min(1) }),
    waitSeconds: z.number().int().min(0).max(3600),
    jackpot: z.strictObject({ oneIn: z.number().int().min(1).max(1_000_000), pays: z.number().int().min(1).max(1000) }),
    three: z.strictObject({ oneIn: z.number().int().min(1).max(1_000_000), pays: z.number().int().min(1).max(1000) }),
    two: z.strictObject({ oneIn: z.number().int().min(1).max(1_000_000), pays: z.number().int().min(1).max(1000) }),
  }),
  heist: z.strictObject({
    on: z.boolean(),
    bets: z.strictObject({ min: z.number().int().min(1), max: z.number().int().min(1) }),
    gatherSeconds: z.number().int().min(10).max(600),
    waitMinutes: z.number().int().min(0).max(240),
    chances: z.strictObject({ small: z.number().int().min(0).max(10), medium: z.number().int().min(0).max(10), large: z.number().int().min(0).max(10) }),
    pays: z.number().int().min(1).max(1000),
  }),
  duel: z.strictObject({
    on: z.boolean(),
    bets: z.strictObject({ min: z.number().int().min(1), max: z.number().int().min(1) }),
    waitSeconds: z.number().int().min(0).max(3600),
    acceptSeconds: z.number().int().min(10).max(600),
  }),
});
export type ModGames = z.output<typeof modGamesSchema>;

/** A channel reward as a mod may change it (MV-07): only one ShowSteward made, and never what it sets going. */
export const modRewardSchema = z.strictObject({
  id: id64.optional(),
  title: text(45),
  cost: z.number().int().min(1).max(1_000_000_000),
  prompt: z.string().trim().max(200),
  userInput: z.boolean(),
  paused: z.boolean(),
  enabled: z.boolean(),
  cooldownSeconds: z
    .number()
    .int()
    .min(60)
    .max(7 * 24 * 3600)
    .nullable(),
});
export type ModReward = z.output<typeof modRewardSchema>;

/**
 * Giveaways' limits and words as the page needs them (decision 68, MV-19). The same as GIVEAWAY_LIMITS in giveaways.ts
 * (a unit test says so): written out here so the page's bundle takes only this file, not the giveaways contract.
 */
export const MOD_GIVEAWAY_LIMITS = {
  saved: 50,
  name: 60,
  prize: 60,
  how: 300,
  word: 50,
  rewardTitle: 45,
  rewardCost: { min: 1, max: 1_000_000 },
  line: 400,
  closeMinutes: { min: 1, max: 240 },
  remindMinutes: { min: 1, max: 60 },
  addMinutes: 5,
  winners: { min: 1, max: 20 },
  claimSeconds: { min: 10, max: 600 },
  days: { min: 1, max: 3650 },
  watchMinutes: { min: 1, max: 600 },
  recent: 50,
  found: 50,
  chatSince: 20,
} as const;
/** GIVEAWAY_LINES, in S-63's order. */
export const MOD_GIVEAWAY_LINES = ["opening", "reminder", "closed", "winner", "accepted", "cancelled", "youreIn", "notThisTime"] as const;
export type ModGiveawayLine = (typeof MOD_GIVEAWAY_LINES)[number];
export const MOD_GIVEAWAY_LINE_LABELS: Readonly<Record<ModGiveawayLine, string>> = {
  opening: "Opening",
  reminder: "Reminder",
  closed: "Entries closed",
  winner: "The winner",
  accepted: "Accepted",
  cancelled: "Cancelled",
  youreIn: "You're in",
  notThisTime: "Not this time",
};

const whole = (min: number, max: number) => z.number().int().min(min).max(max);
const L = MOD_GIVEAWAY_LIMITS;
export const modGiveawayIdSchema = z.string().regex(/^gv-[a-z0-9]{6,20}$/);
export const modGiveawayRunSchema = z.string().regex(/^gr-[a-z0-9]{6,20}$/);

/**
 * A saved giveaway as a mod may make and change it (MV-19, S-55 "Make and change saved giveaways"): the prize and how
 * the winner gets it, how to enter, who can enter, the timer, the winners and the chat lines. Its price, its replies,
 * the announcement, the pin, the look at the draw and the streamer's own roles in "Only…" stay the streamer's.
 * `lines`: a line as it will be said ("" says nothing); one left out is the set's own. A screen sends back the lines it
 * was shown, so a line the streamer wrote stays; the Core keeps only those that differ from the set's.
 */
export const modGiveawaySchema = z.strictObject({
  id: modGiveawayIdSchema.optional(),
  name: text(L.name),
  /** May be empty while it is being made: it can only run once it has one. */
  prize: z.string().trim().max(L.prize),
  how: z.string().trim().max(L.how),
  enter: z.strictObject({
    command: z.strictObject({ on: z.boolean(), word: z.string().regex(/^[a-z0-9_]{1,50}$/) }),
    reward: z.strictObject({ on: z.boolean(), title: text(L.rewardTitle), cost: whole(L.rewardCost.min, L.rewardCost.max) }),
    anywhere: z.strictObject({ on: z.boolean(), word: z.string().regex(/^[\p{L}\p{N}_]{1,30}$/u) }),
  }),
  who: z.strictObject({
    who: z.enum(["anyone", "followers", "only"]),
    followDays: whole(L.days.min, L.days.max).nullable(),
    mods: z.boolean(),
    vips: z.boolean(),
    accountDays: whole(L.days.min, L.days.max).nullable(),
    watchMinutes: whole(L.watchMinutes.min, L.watchMinutes.max).nullable(),
    leaveOutPastWinners: z.boolean(),
  }),
  timer: z.strictObject({
    closeMinutes: whole(L.closeMinutes.min, L.closeMinutes.max).nullable(),
    remindMinutes: whole(L.remindMinutes.min, L.remindMinutes.max).nullable(),
  }),
  winners: z.strictObject({
    count: whole(L.winners.min, L.winners.max),
    mode: z.enum(["oneByOne", "allAtOnce"]),
    inChat: z.boolean(),
    claimSeconds: whole(L.claimSeconds.min, L.claimSeconds.max).nullable(),
  }),
  lineSet: z.enum(["friendly", "plain"]),
  lines: z.partialRecord(z.enum(MOD_GIVEAWAY_LINES), z.string().max(L.line)),
});
export type ModGiveaway = z.output<typeof modGiveawaySchema>;

/**
 * Every action, by `type`. MOD_ACTION_TICK says which tick each needs; the Core refuses one the mod hasn't been given,
 * and the page never offers it. "did.*" are reports of what the page did on Twitch as the mod (MV-04, MV-15): the Core
 * writes their Activity lines, and offers Undo with the streamer's sign-in where Twitch allows it (a ban, a time-out).
 */
export const modActionSchema = z.discriminatedUnion("type", [
  // Chat (MV-04, MV-13, MV-15)
  z.strictObject({ type: z.literal("did.delete"), viewer: modViewerSchema, messageId: id64, text: z.string().max(500) }),
  z.strictObject({ type: z.literal("did.timeout"), viewer: modViewerSchema, seconds: z.number().int().min(1).max(1_209_600), reason: z.string().max(500) }),
  z.strictObject({ type: z.literal("did.ban"), viewer: modViewerSchema, reason: z.string().max(500) }),
  z.strictObject({ type: z.literal("did.unban"), viewer: modViewerSchema }),
  z.strictObject({ type: z.literal("did.warn"), viewer: modViewerSchema, reason: z.string().max(500) }),
  z.strictObject({ type: z.literal("did.shoutout"), channel: modViewerSchema }),
  z.strictObject({ type: z.literal("did.shield"), on: z.boolean() }),
  /** MV-13 "Permit a link": their next message (the default), or any link for a minute. */
  z.strictObject({ type: z.literal("filters.permit"), viewer: modViewerSchema, for: z.enum(["next", "minute"]).optional() }),
  z.strictObject({ type: z.literal("filters.show"), caughtId: id64 }),
  z.strictObject({ type: z.literal("filters.letPost"), caughtId: id64 }),
  z.strictObject({ type: z.literal("blockedWords.add"), word: text(100) }),
  z.strictObject({ type: z.literal("blockedWords.remove"), id: id64 }),
  // Viewers (MV-11)
  z.strictObject({ type: z.literal("viewers.giveRole"), viewer: modViewerSchema, roleId: id64, give: z.boolean() }),
  z.strictObject({ type: z.literal("viewers.note"), viewer: modViewerSchema, note: z.string().trim().max(MODVIEW_LIMITS.note).nullable() }),
  // Quote book (MV-12)
  z.strictObject({ type: z.literal("quotes.add"), text: text(500), who: z.string().trim().max(25), game: z.string().trim().max(100) }),
  z.strictObject({
    type: z.literal("quotes.edit"),
    number: z.number().int().min(1),
    text: text(500),
    who: z.string().trim().max(25),
    game: z.string().trim().max(100),
    base,
  }),
  z.strictObject({ type: z.literal("quotes.remove"), number: z.number().int().min(1) }),
  // Games, points and wheels (MV-05, MV-06)
  z.strictObject({ type: z.literal("wheels.spin"), wheelId: id64 }),
  z.strictObject({ type: z.literal("wheels.save"), wheel: modWheelSchema, base: base.nullable() }),
  z.strictObject({ type: z.literal("wheels.setOn"), wheelId: id64, on: z.boolean() }),
  z.strictObject({ type: z.literal("games.save"), games: modGamesSchema, base }),
  z.strictObject({
    type: z.literal("points.change"),
    viewer: modViewerSchema,
    amount: z
      .number()
      .int()
      .min(-1_000_000_000)
      .max(1_000_000_000)
      .refine((n) => n !== 0),
    reason: z.string().trim().max(200),
  }),
  // Channel rewards (MV-07)
  z.strictObject({ type: z.literal("rewards.resolve"), redemptionId: id64, rewardId: id64, done: z.boolean() }),
  z.strictObject({ type: z.literal("rewards.save"), reward: modRewardSchema, base: base.nullable() }),
  z.strictObject({ type: z.literal("rewards.setPaused"), rewardId: id64, paused: z.boolean() }),
  // Giveaways and the Coins raffle (MV-19, decision 68). Each names the run it was pressed for (lesson 32).
  z.strictObject({ type: z.literal("giveaways.run"), giveawayId: modGiveawayIdSchema }),
  z.strictObject({ type: z.literal("giveaways.close"), run: modGiveawayRunSchema }),
  z.strictObject({ type: z.literal("giveaways.reopen"), run: modGiveawayRunSchema }),
  z.strictObject({ type: z.literal("giveaways.draw"), run: modGiveawayRunSchema }),
  /** `place` null: the latest winner (all waiting, drawn all at once). */
  z.strictObject({ type: z.literal("giveaways.accept"), run: modGiveawayRunSchema, place: whole(1, L.winners.max).nullable() }),
  z.strictObject({ type: z.literal("giveaways.redraw"), run: modGiveawayRunSchema, place: whole(1, L.winners.max).nullable() }),
  /** Cancel, giving back what was spent to enter (D-57). */
  z.strictObject({ type: z.literal("giveaways.cancel"), run: modGiveawayRunSchema }),
  z.strictObject({ type: z.literal("giveaways.remind"), run: modGiveawayRunSchema }),
  z.strictObject({ type: z.literal("giveaways.addTime"), run: modGiveawayRunSchema }),
  /** Pick someone in chat now, with an optional prize: drawn at once. */
  z.strictObject({ type: z.literal("giveaways.pick"), prize: z.string().trim().max(L.prize) }),
  /** A Coins raffle with its usual pot and time (S-51). */
  z.strictObject({ type: z.literal("giveaways.raffle") }),
  z.strictObject({ type: z.literal("giveaways.save"), giveaway: modGiveawaySchema, base: base.nullable() }),
  // The stream (MV-14)
  z.strictObject({ type: z.literal("stream.info"), title: text(140), categoryId: z.string().max(32).nullable(), base }),
  z.strictObject({
    type: z.literal("polls.start"),
    title: text(60),
    choices: z.array(text(25)).min(2).max(5),
    seconds: z.number().int().min(15).max(1800),
  }),
  z.strictObject({ type: z.literal("polls.end") }),
  z.strictObject({
    type: z.literal("predictions.start"),
    title: text(45),
    outcomes: z.array(text(25)).min(2).max(10),
    seconds: z.number().int().min(30).max(1800),
  }),
  z.strictObject({ type: z.literal("predictions.lock") }),
  z.strictObject({ type: z.literal("predictions.payOut"), outcomeId: id64 }),
  z.strictObject({ type: z.literal("predictions.cancel") }),
  z.strictObject({ type: z.literal("stream.clip") }),
  z.strictObject({ type: z.literal("stream.marker"), description: z.string().trim().max(140) }),
  z.strictObject({ type: z.literal("raids.suggest"), channel: modViewerSchema }),
  // Live controls (MV-08, MV-15, MV-16)
  z.strictObject({ type: z.literal("alerts.pause"), paused: z.boolean() }),
  z.strictObject({ type: z.literal("alerts.skip") }),
  z.strictObject({ type: z.literal("activity.replay"), entryId: z.string().min(1).max(80) }),
  z.strictObject({
    type: z.literal("counters.change"),
    counterId: id64,
    by: z
      .number()
      .int()
      .min(-1000)
      .max(1000)
      .refine((n) => n !== 0),
  }),
  z.strictObject({ type: z.literal("readAloud.skip") }),
  z.strictObject({ type: z.literal("readAloud.pause"), paused: z.boolean() }),
  z.strictObject({ type: z.literal("music.control"), do: z.enum(["play", "pause", "next"]) }),
  z.strictObject({ type: z.literal("music.volume"), percent: z.number().int().min(0).max(100) }),
  // The mixer (MV-20, decision 88): what viewers hear only. Muting is done at once; a microphone is unmuted by the streamer.
  z.strictObject({ type: z.literal("mixer.volume"), soundId, percent: z.number().int().min(0).max(100) }),
  z.strictObject({ type: z.literal("mixer.mute"), soundId, muted: z.boolean() }),
  z.strictObject({ type: z.literal("mixer.askUnmute"), soundId }),
  z.strictObject({ type: z.literal("shows.move"), to: z.enum(["back", "next"]), from: z.string().max(64) }),
  /** `confirmed`: the mod was asked, and said yes. A button that asks first is refused without it. */
  z.strictObject({ type: z.literal("deck.press"), key: z.string().regex(/^[a-z0-9:-]{1,80}$/), confirmed: z.boolean().optional() }),
  z.strictObject({ type: z.literal("panic.press") }),
  z.strictObject({ type: z.literal("panic.undo") }),
]);
export type ModAction = z.output<typeof modActionSchema>;
export type ModActionType = ModAction["type"];

/** Which tick each action needs (a Record over the whole union, so a new action breaks the build until it has one: lesson 27). */
export const MOD_ACTION_TICK: Readonly<Record<ModActionType, ModTick>> = {
  "did.delete": "chat.moderate",
  "did.timeout": "chat.moderate",
  "did.ban": "chat.moderate",
  "did.unban": "chat.moderate",
  "did.warn": "chat.moderate",
  "did.shoutout": "chat.shoutouts",
  "did.shield": "chat.shield",
  "filters.permit": "chat.filters",
  "filters.show": "chat.filters",
  "filters.letPost": "chat.filters",
  "blockedWords.add": "chat.blockedWords",
  "blockedWords.remove": "chat.blockedWords",
  "viewers.giveRole": "viewers.roles",
  "viewers.note": "viewers.ownNotes",
  "quotes.add": "quotes.add",
  "quotes.edit": "quotes.change",
  "quotes.remove": "quotes.change",
  "wheels.spin": "wheels.spin",
  "wheels.save": "wheels.change",
  "wheels.setOn": "wheels.change",
  "games.save": "games.change",
  "points.change": "points.change",
  "rewards.resolve": "rewards.redemptions",
  "rewards.save": "rewards.change",
  "rewards.setPaused": "rewards.change",
  "giveaways.run": "giveaways.run",
  "giveaways.close": "giveaways.run",
  "giveaways.reopen": "giveaways.run",
  "giveaways.draw": "giveaways.run",
  "giveaways.accept": "giveaways.run",
  "giveaways.redraw": "giveaways.run",
  "giveaways.cancel": "giveaways.run",
  "giveaways.remind": "giveaways.run",
  "giveaways.addTime": "giveaways.run",
  "giveaways.pick": "giveaways.run",
  "giveaways.raffle": "giveaways.run",
  "giveaways.save": "giveaways.change",
  "stream.info": "stream.info",
  "polls.start": "stream.polls",
  "polls.end": "stream.polls",
  "predictions.start": "stream.polls",
  "predictions.lock": "stream.polls",
  "predictions.payOut": "stream.polls",
  "predictions.cancel": "stream.polls",
  "stream.clip": "stream.clips",
  "stream.marker": "stream.clips",
  "raids.suggest": "stream.raids",
  "alerts.pause": "live.alerts",
  "alerts.skip": "live.alerts",
  "activity.replay": "live.activity",
  "counters.change": "live.counters",
  "readAloud.skip": "live.readAloud",
  "readAloud.pause": "live.readAloud",
  "music.control": "live.music",
  "music.volume": "live.music",
  "mixer.volume": "live.mixer",
  "mixer.mute": "live.mixer",
  "mixer.askUnmute": "live.mixer",
  "shows.move": "live.runningOrder",
  "deck.press": "live.deck",
  "panic.press": "live.panic",
  "panic.undo": "live.panic",
};

/**
 * What can be prepared while ShowSteward is closed (MV-09): wheels, games' settings, the rewards ShowSteward made, and
 * points by name, and saved giveaways (decision 68: prepared only; nobody can open or draw one until ShowSteward starts).
 * Anything else held is dropped at the next start with a line saying so.
 */
export const MOD_HELD_TYPES = [
  "wheels.save",
  "wheels.setOn",
  "games.save",
  "rewards.save",
  "rewards.setPaused",
  "points.change",
  "giveaways.save",
] as const satisfies readonly ModActionType[];
export type ModHeldType = (typeof MOD_HELD_TYPES)[number];
export const isHeldType = (type: ModActionType): type is ModHeldType => (MOD_HELD_TYPES as readonly string[]).includes(type);

/** Questions a page asks; never a change. Each needs the tick named in MOD_ASK_TICK. */
export const modAskSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("viewers.find"), find: z.string().max(25), show: z.enum(["here", "regulars", "new", "all"]) }),
  z.strictObject({ type: z.literal("viewers.record"), viewer: modViewerSchema }),
  z.strictObject({ type: z.literal("chat.card"), viewer: modViewerSchema }),
  z.strictObject({ type: z.literal("quotes.find"), find: z.string().max(100) }),
  z.strictObject({ type: z.literal("points.find"), find: z.string().max(25) }),
  z.strictObject({ type: z.literal("stream.categories"), find: z.string().min(1).max(100) }),
  z.strictObject({ type: z.literal("raids.candidates") }),
  /** MV-19 "Find someone who entered": the running giveaway's entrants. */
  z.strictObject({ type: z.literal("giveaways.find"), find: z.string().max(25) }),
]);
export type ModAsk = z.output<typeof modAskSchema>;
export const MOD_ASK_TICK: Readonly<Record<ModAsk["type"], ModTick>> = {
  "viewers.find": "viewers.look",
  "viewers.record": "viewers.look",
  "chat.card": "chat.watch",
  "quotes.find": "quotes.add",
  "points.find": "points.change",
  "stream.categories": "stream.info",
  "raids.candidates": "stream.raids",
  "giveaways.find": "giveaways.see",
};

// ---------------------------------------------------------------- what a page is shown (MvAppFrame "view")

/** The page's screens. The Core sends a view only for areas the mod may use (`MOD_VIEW_TICKS`), and only while watched. */
export const MOD_VIEWS = [
  "home",
  "chat",
  "viewers",
  "quotes",
  "filters",
  "wheels",
  "games",
  "giveaways",
  "points",
  "rewards",
  "stream",
  "live",
  "activity",
  "deck",
] as const;
export type ModView = (typeof MOD_VIEWS)[number];
/** A view is sent when the mod has any of these ticks; Home always. */
export const MOD_VIEW_TICKS: Readonly<Record<ModView, readonly ModTick[]>> = {
  home: [],
  chat: ["chat.watch"],
  viewers: ["viewers.look"],
  quotes: ["quotes.add", "quotes.change"],
  filters: ["chat.filters", "chat.blockedWords"],
  wheels: ["wheels.spin", "wheels.change"],
  games: ["games.change"],
  giveaways: ["giveaways.see", "giveaways.run", "giveaways.change"],
  points: ["points.change"],
  rewards: ["rewards.redemptions", "rewards.change"],
  stream: ["stream.info", "stream.polls", "stream.clips", "stream.raids"],
  live: ["live.alerts", "live.counters", "live.readAloud", "live.music", "live.mixer", "live.runningOrder", "live.panic"],
  activity: ["live.activity"],
  deck: ["live.deck"],
};

const at = z.number().int().nonnegative();
const words = z.string().max(600);

export const modChatLineSchema = z.strictObject({
  id: id64,
  at,
  viewer: modViewerSchema.extend({ name: modNameSchema }),
  colour: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .nullable(),
  text: z.string().max(1000),
  badges: z.array(z.enum(["broadcaster", "mod", "vip", "sub"])).max(4),
  /** ShowSteward's extras (MV-04): Regular, New here, and the streamer's roles by name. */
  regular: z.boolean(),
  newHere: z.boolean(),
  roles: z.array(z.strictObject({ name: z.string().max(40), colour: z.string().max(20) })).max(10),
  deleted: z.boolean(),
});
export type ModChatLine = z.output<typeof modChatLineSchema>;

/** Somebody in a giveaway. Their id is Twitch's, or a pretend one in a rehearsal. */
const giveawayPerson = z.strictObject({ id: z.string().min(1).max(64), login: z.string().max(64), name: z.string().max(64) });
export const MOD_GIVEAWAY_PHASES = ["open", "closed", "drawing", "winner", "done"] as const;
export const MOD_GIVEAWAY_WINNER_STATES = ["waiting", "answered", "timedOut", "accepted", "redrawn"] as const;

/**
 * One row of MV-19's "Just entered" and "Who entered": how they came in ("!join", "reward", "word", "chat") and
 * `refused`, why they weren't let in ("follows 2 days"), null when in.
 */
export const modGiveawayEntrySchema = z.strictObject({ user: giveawayPerson, via: z.string().max(60), at, refused: z.string().max(120).nullable() });
export type ModGiveawayEntry = z.output<typeof modGiveawayEntrySchema>;

/** The giveaway running now, as MV-19 shows it. Who entered is shown only while the page is open, and kept nowhere on it. */
export const modGiveawayNowSchema = z.strictObject({
  run: modGiveawayRunSchema,
  /** The saved giveaway; null for Pick someone in chat now. */
  giveawayId: modGiveawayIdSchema.nullable(),
  name: z.string().max(L.name),
  prize: z.string().max(L.prize),
  phase: z.enum(MOD_GIVEAWAY_PHASES),
  kind: z.enum(["entries", "pick"]),
  openedAt: at,
  /** Entries close by themselves then; null with no timer, or once closed. */
  endsAt: at.nullable(),
  /** '!join, or the reward "Enter the giveaway"'. */
  ways: words,
  /** "Followers of 7 days or more". */
  whoWords: z.string().max(200),
  /** "100 Coins"; null when free. */
  price: z.string().max(80).nullable(),
  count: z.number().int().nonnegative(),
  lastMinute: z.number().int().nonnegative(),
  /** Newest first, those not let in included. Empty without "See the giveaway and who entered". */
  recent: z.array(modGiveawayEntrySchema).max(L.recent),
  winnersWanted: whole(L.winners.min, L.winners.max),
  mode: z.enum(["oneByOne", "allAtOnce"]),
  claimSeconds: z.number().int().positive().nullable(),
  winners: z
    .array(
      z.strictObject({
        place: whole(1, L.winners.max),
        user: giveawayPerson,
        state: z.enum(MOD_GIVEAWAY_WINNER_STATES),
        drawnAt: at,
        inDraw: z.number().int().nonnegative(),
        claimUntil: at.nullable(),
        answeredAt: at.nullable(),
        /** "in chat · follows 9 months", from what Twitch said at the draw. */
        facts: words,
        /** Their chat since the draw, oldest first. Empty without "See the giveaway and who entered". */
        chatSince: z.array(z.strictObject({ at, text: z.string().max(500) })).max(L.chatSince),
      }),
    )
    .max(L.winners.max * 10),
  /** While drawing: when the winner shows. */
  drawingUntil: at.nullable(),
  /** Who ran it: "You", "PixelWarden (mod view)", "a rule". */
  by: z.string().max(80),
  /** Who drew the latest winner on the mod view ("you", or a mod's name); null when it was drawn elsewhere. */
  drawnBy: z.string().max(64).nullable(),
  pretend: z.boolean(),
  cancelled: z.boolean(),
  /** The Cancel question's words, with how much goes back, as the dashboard asks it (giveawayCancelWords). */
  cancelWords: z.string().max(400),
});
export type ModGiveawayNow = z.output<typeof modGiveawayNowSchema>;

/** A saved giveaway in MV-19's "Run one of …" list. `edit` only with "Make and change saved giveaways". */
export const modGiveawaySavedSchema = z.strictObject({
  id: modGiveawayIdSchema,
  name: z.string().max(L.name),
  prize: z.string().max(L.prize),
  /** "!join · free · 1 winner". */
  line: words,
  version: base,
  edit: modGiveawaySchema.extend({ id: modGiveawayIdSchema }).nullable(),
});
export type ModGiveawaySaved = z.output<typeof modGiveawaySavedSchema>;

export const modViewDataSchema = z.discriminatedUnion("view", [
  z.strictObject({
    view: z.literal("home"),
    /** "Waiting for you" (MV-03): redemptions to check, held messages, raid answers. */
    waiting: z.array(z.strictObject({ view: z.enum(MOD_VIEWS), title: words, detail: words })).max(10),
    /** A line for each area the mod may use, under its name (MV-03 "Wheels · 3 wheels, 2 on"). */
    summary: z.array(z.strictObject({ view: z.enum(MOD_VIEWS), line: words })).max(MOD_VIEWS.length),
    /** "What you did today". */
    today: z.array(z.strictObject({ at, words })).max(50),
    /** Where the running giveaway is, for the Giveaways chip ("Open"); null when none runs. Only with a giveaways tick. */
    giveaway: z.enum(MOD_GIVEAWAY_PHASES).nullable().optional(),
  }),
  z.strictObject({
    view: z.literal("chat"),
    inChat: z.number().int().nonnegative(),
    lines: z.array(modChatLineSchema).max(MODVIEW_LIMITS.chatLines),
    slowSeconds: z.number().int().nonnegative(),
    followersOnly: z.boolean(),
    shield: z.boolean(),
    /** Whether more than these lines came before (the page asked for the newest only). */
    replace: z.boolean(),
  }),
  z.strictObject({
    view: z.literal("viewers"),
    /** The streamer's roles, for Give a role. */
    roles: z.array(z.strictObject({ id: id64, name: z.string().max(40), colour: z.string().max(20) })).max(50),
    hereNow: z.number().int().nonnegative(),
    newToday: z.number().int().nonnegative(),
  }),
  z.strictObject({ view: z.literal("quotes"), count: z.number().int().nonnegative(), version: base }),
  z.strictObject({
    view: z.literal("filters"),
    caught: z.array(z.strictObject({ id: id64, at, viewer: modViewerSchema, text: z.string().max(1000), why: words })).max(100),
    blockedWords: z
      .array(z.strictObject({ id: id64, word: z.string().max(100) }))
      .max(1000)
      .nullable(),
    /** MV-13 "Family friendly is on": its own list applies as well. */
    familyFriendly: z.boolean().optional(),
  }),
  z.strictObject({
    view: z.literal("wheels"),
    wheels: z.array(modWheelSchema.extend({ id: id64, version: base, lastSpin: z.strictObject({ at, choice: words }).nullable() })).max(50),
    /** A spin waiting its turn (MV-05 "waits its turn"). */
    spinning: z.strictObject({ wheelId: id64, waiting: z.number().int().nonnegative() }).nullable(),
  }),
  z.strictObject({ view: z.literal("games"), games: modGamesSchema, version: base, currency: z.string().max(40) }),
  z.strictObject({
    view: z.literal("giveaways"),
    now: modGiveawayNowSchema.nullable(),
    saved: z.array(modGiveawaySavedSchema).max(L.saved),
    /** The Coins raffle (S-51): its usual pot and time, the one running, and why one can't start now (null: it can). */
    raffle: z.strictObject({
      on: z.boolean(),
      pot: z.number().int().nonnegative(),
      seconds: z.number().int().nonnegative(),
      currency: z.string().max(40),
      /** `pretend`: a rehearsal's raffle, with pretend viewers and no Coins moved. */
      running: z.strictObject({ pot: z.number().int().nonnegative(), endsAt: at, joined: z.number().int().nonnegative(), pretend: z.boolean() }).nullable(),
      why: words.nullable(),
    }),
    live: z.boolean(),
  }),
  z.strictObject({
    view: z.literal("points"),
    currency: z.string().max(40),
    top: z.array(z.strictObject({ viewer: modViewerSchema.extend({ name: modNameSchema }), balance: z.number().int() })).max(10),
    viewersWithPoints: z.number().int().nonnegative(),
  }),
  z.strictObject({
    view: z.literal("rewards"),
    waiting: z
      .array(
        z.strictObject({
          redemptionId: id64,
          rewardId: id64,
          reward: z.string().max(45),
          viewer: modViewerSchema.extend({ name: modNameSchema }),
          input: z.string().max(500),
          at,
          cost: z.number().int().nonnegative(),
        }),
      )
      .max(100),
    rewards: z.array(modRewardSchema.extend({ id: id64, version: base, managed: z.boolean() })).max(50),
  }),
  z.strictObject({
    view: z.literal("stream"),
    title: z.string().max(140),
    category: z.strictObject({ id: z.string().max(32), name: z.string().max(100) }).nullable(),
    version: base,
    poll: z
      .strictObject({
        title: z.string().max(60),
        choices: z.array(z.strictObject({ title: z.string().max(25), votes: z.number().int().nonnegative() })),
        endsAt: at,
      })
      .nullable(),
    prediction: z
      .strictObject({
        title: z.string().max(45),
        status: z.enum(["active", "locked"]),
        outcomes: z.array(z.strictObject({ id: id64, title: z.string().max(25), points: z.number().int().nonnegative() })),
        locksAt: at,
      })
      .nullable(),
    /** Your suggestions and what the streamer said (MV-14). */
    suggestions: z
      .array(z.strictObject({ channel: modViewerSchema.extend({ name: modNameSchema }), at, answer: z.enum(["waiting", "raided", "not-now"]) }))
      .max(10),
  }),
  z.strictObject({
    view: z.literal("live"),
    alerts: z.strictObject({
      playing: words.nullable(),
      waiting: z.number().int().nonnegative(),
      paused: z.boolean(),
      /** MV-08 "Replay the last": the Activity entry of the last alert, for activity.replay (needs live.activity). */
      lastEntryId: z.string().min(1).max(80).nullable().optional(),
    }),
    readAloud: z.strictObject({ reading: words.nullable(), paused: z.boolean() }),
    music: z
      .strictObject({
        title: z.string().max(200),
        detail: words,
        playing: z.boolean(),
        positionSeconds: z.number().nonnegative(),
        lengthSeconds: z.number().nonnegative(),
        volume: z.number().int().min(0).max(100),
      })
      .nullable(),
    /**
     * MV-20: the sounds viewers hear in the scene on air. Left out while the mixer isn't carrying the sound, without the
     * tick, and by a ShowSteward from before it (0.0.28).
     */
    mixer: z
      .strictObject({
        sounds: z
          .array(
            z.strictObject({
              id: soundId,
              name: z.string().max(40),
              icon: z.string().max(30),
              volume: z.number().int().min(0).max(100),
              muted: z.boolean(),
              /** A microphone viewers don't hear now: only the streamer's yes brings it back (mixer.askUnmute). */
              mustAsk: z.boolean(),
              /** What became of the last question about it. */
              asked: z.enum(["waiting", "not-now"]).nullable(),
            }),
          )
          .max(MODVIEW_LIMITS.mixerSounds),
      })
      .optional(),
    counters: z.array(z.strictObject({ id: id64, name: z.string().max(60), value: z.number().int() })).max(50),
    show: z
      .strictObject({
        /** The part now, to send with Back or Next (so a late press can't move twice: lesson 32). */
        partId: z.string().max(64),
        part: z.string().max(100),
        index: z.number().int().nonnegative(),
        parts: z.number().int().positive(),
        next: z.string().max(100).nullable(),
        leftSeconds: z.number().int().nullable(),
        /** MV-08 "Normal stream" and "left of 20 min": the show's name and the part's planned length. */
        showName: z.string().max(100).optional(),
        partSeconds: z.number().int().positive().nullable().optional(),
      })
      .nullable(),
    panic: z.strictObject({ on: z.boolean(), by: z.string().max(64).nullable() }),
  }),
  z.strictObject({
    view: z.literal("activity"),
    entries: z.array(z.strictObject({ id: z.string().max(80), at, group: z.enum(["alerts", "mod", "system", "other"]), words, replay: z.boolean() })).max(100),
  }),
  z.strictObject({
    view: z.literal("deck"),
    buttons: z
      .array(
        z.strictObject({
          key: z.string().max(80),
          label: z.string().max(40),
          icon: z.string().max(30),
          colour: z.string().max(20),
          /** The streamer's Ask first (S-22): the page asks before it presses. */
          askFirst: z.boolean(),
        }),
      )
      .max(100),
  }),
]);
export type ModViewData = z.output<typeof modViewDataSchema>;

/** What a line of a viewer's history is about, for its icon (MV-11). */
export const MOD_HISTORY_KINDS = ["points", "redemption", "quote", "timeout", "ban", "raid", "game", "role", "other"] as const;

/** A viewer's record (MV-11), the answer to "viewers.record". */
export const modViewerRecordSchema = z.strictObject({
  viewer: modViewerSchema.extend({ id: modUserIdSchema, name: modNameSchema }),
  firstSeen: at.nullable(),
  lastHere: at.nullable(),
  watchMinutes: z.number().int().nonnegative(),
  messages: z.number().int().nonnegative(),
  points: z.number().int().nullable(),
  regular: z.boolean(),
  roles: z.array(z.strictObject({ id: id64, name: z.string().max(40), colour: z.string().max(20) })).max(50),
  /** The streamer's own note only with "See your notes"; mods' notes always, each with whose it is. */
  notes: z
    .array(z.strictObject({ by: z.string().max(64), byStreamer: z.boolean(), mine: z.boolean(), text: z.string().max(2000), at: at.nullable() }))
    .max(MODVIEW_LIMITS.mods + 1),
  history: z.array(z.strictObject({ at, words, /** Its icon (MV-11); "other" when left out. */ kind: z.enum(MOD_HISTORY_KINDS).optional() })).max(100),
  /** MV-11's "Here now · following 9 months", "Streams" and the points' name ("Coins"), where the Core knows them. */
  hereNow: z.boolean().optional(),
  followingSince: at.nullable().optional(),
  streams: z.number().int().nonnegative().optional(),
  currency: z.string().max(40).optional(),
});
export type ModViewerRecord = z.output<typeof modViewerRecordSchema>;

// ---------------------------------------------------------------- answers to a page's questions ("answer" frames)

const namedViewer = modViewerSchema.extend({ id: modUserIdSchema, name: modNameSchema });
const roleTag = z.strictObject({ name: z.string().max(40), colour: z.string().max(20) });

/** "chat.card" (MV-04): ShowSteward's records of one viewer. Never the streamer's notes. */
export const modViewerCardSchema = z.strictObject({
  viewer: namedViewer,
  regular: z.boolean(),
  newHere: z.boolean(),
  roles: z.array(roleTag).max(50),
  firstSeen: at.nullable(),
  lastHere: at.nullable(),
  watchMinutes: z.number().int().nonnegative(),
  messages: z.number().int().nonnegative(),
  /** Their balance; null when points are off or the mod may neither look viewers up nor change points. */
  points: z.number().int().nullable(),
  currency: z.string().max(40),
  followingSince: at.nullable(),
  streams: z.number().int().nonnegative().nullable(),
  /** "Account made 2 days ago" (MV-04), when Twitch said. */
  accountMadeAt: at.nullable(),
});
export type ModViewerCard = z.output<typeof modViewerCardSchema>;

/** "viewers.find" (MV-11): newest first; `total` is how many match in all. */
export const modViewersFoundSchema = z.strictObject({
  viewers: z
    .array(
      z.strictObject({
        viewer: namedViewer,
        regular: z.boolean(),
        newHere: z.boolean(),
        hereNow: z.boolean(),
        roles: z.array(roleTag).max(10),
        firstSeen: at.nullable(),
        watchMinutes: z.number().int().nonnegative(),
        messages: z.number().int().nonnegative(),
        /** "Banned today by PixelWarden". */
        banned: z.strictObject({ at, by: z.string().max(64) }).nullable(),
      }),
    )
    .max(MODVIEW_LIMITS.found),
  total: z.number().int().nonnegative(),
});
export type ModViewersFound = z.output<typeof modViewersFoundSchema>;

/** "quotes.find" (MV-12): newest first; an empty `find` gives the newest. `version` is the quotes view's, for quotes.edit. */
export const modQuotesFoundSchema = z.strictObject({
  quotes: z
    .array(
      z.strictObject({
        number: z.number().int().min(1),
        text: z.string().max(500),
        who: z.string().max(25),
        game: z.string().max(100),
        at,
        /** "added by PixelWarden", when a mod added it. */
        addedBy: z.string().max(64).nullable(),
      }),
    )
    .max(MODVIEW_LIMITS.found),
  total: z.number().int().nonnegative(),
  version: base,
});
export type ModQuotesFound = z.output<typeof modQuotesFoundSchema>;

/** "points.find" (MV-06). */
export const modPointsFoundSchema = z.strictObject({
  currency: z.string().max(40),
  viewers: z.array(z.strictObject({ viewer: modViewerSchema.extend({ name: modNameSchema }), balance: z.number().int() })).max(MODVIEW_LIMITS.found),
});

/** "stream.categories" (MV-14). */
export const modCategoriesFoundSchema = z.strictObject({
  categories: z.array(z.strictObject({ id: z.string().min(1).max(32), name: z.string().max(100) })).max(MODVIEW_LIMITS.found),
});

/** "raids.candidates" (MV-14): live channels worth suggesting, with why ("raided you in May", "follows you"). */
export const modRaidCandidatesSchema = z.strictObject({
  channels: z
    .array(z.strictObject({ channel: namedViewer, game: z.string().max(100), viewers: z.number().int().nonnegative(), why: words.nullable() }))
    .max(MODVIEW_LIMITS.found),
});

/** "giveaways.find" (MV-19): who entered the running giveaway, newest first. */
export const modGiveawayFoundSchema = z.strictObject({ entrants: z.array(modGiveawayEntrySchema).max(L.found) });

/** The answer to each question, read by the page with zod (a Record over the union: a new question breaks the build until it has one). */
export const MOD_ASK_ANSWER: Readonly<Record<ModAsk["type"], z.ZodType>> = {
  "viewers.find": modViewersFoundSchema,
  "viewers.record": modViewerRecordSchema,
  "chat.card": modViewerCardSchema,
  "quotes.find": modQuotesFoundSchema,
  "points.find": modPointsFoundSchema,
  "stream.categories": modCategoriesFoundSchema,
  "raids.candidates": modRaidCandidatesSchema,
  "giveaways.find": modGiveawayFoundSchema,
};

// ---------------------------------------------------------------- frames between a page and the streamer's ShowSteward (sealed)

/** From a page. */
export const modPageFrameSchema = z.discriminatedUnion("t", [
  /** Which views the page shows now; the Core sends those, and their changes, until the next "watch". */
  z.strictObject({ t: z.literal("watch"), views: z.array(z.enum(MOD_VIEWS)).max(MOD_VIEWS.length) }),
  z.strictObject({ t: z.literal("act"), id: z.uuid(), action: modActionSchema }),
  z.strictObject({ t: z.literal("ask"), id: z.uuid(), ask: modAskSchema }),
]);
export type ModPageFrame = z.output<typeof modPageFrameSchema>;

/** Why the Core said no (MV-10), worded by the Core (lesson 51). */
export const MOD_REFUSALS = ["not-allowed", "changed-first", "not-found", "not-now", "invalid", "failed", "unknown"] as const;
export type ModRefusal = (typeof MOD_REFUSALS)[number];

/** Who has the page open, the page's own mod included (MV-03 "Mods here now"). */
const modsHereSchema = z.array(modWhoSchema.extend({ level: modLevelSchema, device: z.enum(["phone", "computer", "showsteward"]), me: z.boolean() })).max(50);

/** To a page. */
export const modAppFrameSchema = z.discriminatedUnion("t", [
  z.strictObject({
    t: z.literal("welcome"),
    me: modWhoSchema.extend({ level: modLevelSchema, ticks: z.array(modTickSchema) }),
    channel: modWhoSchema.extend({
      live: z.strictObject({ since: at, category: z.string().max(100), viewers: z.number().int().nonnegative() }).nullable(),
    }),
    here: modsHereSchema,
  }),
  /**
   * Somebody came, went or got another level since: the whole list again. A page from before this frame drops it, as it does any
   * frame it doesn't know, and keeps the list of its welcome; a ShowSteward from before it never sends one.
   */
  z.strictObject({ t: z.literal("here"), here: modsHereSchema }),
  /** The mod's level or ticks changed; the page hides what went at once (S-55 "sees the change at once"). */
  z.strictObject({ t: z.literal("access"), level: modLevelSchema, ticks: z.array(modTickSchema) }),
  z.strictObject({ t: z.literal("view"), data: modViewDataSchema }),
  z.strictObject({ t: z.literal("chat"), lines: z.array(modChatLineSchema).max(50) }),
  // Two "done"s, told apart by `ok`: a discriminated union takes each `t` once, so they are a union of their own.
  z.discriminatedUnion("ok", [
    z.strictObject({ t: z.literal("done"), id: z.uuid(), ok: z.literal(true), words: words }),
    z.strictObject({ t: z.literal("done"), id: z.uuid(), ok: z.literal(false), refusal: z.enum(MOD_REFUSALS), words }),
  ]),
  z.strictObject({ t: z.literal("answer"), id: z.uuid(), answer: z.unknown() }),
  /** A question shown on the streamer's PC answered (MV-08 "questions asked on the streamer's PC"). */
  z.strictObject({ t: z.literal("note"), words }),
]);
export type ModAppFrame = z.output<typeof modAppFrameSchema>;
/** One schema per page/app frame, kept apart from the outer messages: z.discriminatedUnion("t", ...) needs distinct ts. */

// ---------------------------------------------------------------- the copy and held changes (MV-09, D-51)

/** What a mod may prepare while ShowSteward is closed, for one mod (sealed for each of their devices). */
export const modCopySchema = z.strictObject({
  /** When it was made, by the streamer's PC's clock: "Your copy is from 21 December, 23:14". */
  at,
  level: modLevelSchema,
  ticks: z.array(modTickSchema),
  wheels: z
    .array(modWheelSchema.extend({ id: id64, version: base }))
    .max(50)
    .nullable(),
  games: z.strictObject({ games: modGamesSchema, version: base, currency: z.string().max(40) }).nullable(),
  rewards: z
    .array(modRewardSchema.extend({ id: id64, version: base }))
    .max(50)
    .nullable(),
  /** Points by name only: the currency's name, no balances (MV-09). */
  points: z.strictObject({ currency: z.string().max(40) }).nullable(),
  /** Saved giveaways, to prepare (decision 68). Never who entered or who won. Absent from a copy made before giveaways. */
  giveaways: z
    .array(modGiveawaySchema.extend({ id: modGiveawayIdSchema, version: base }))
    .max(L.saved)
    .nullable()
    .optional(),
  /** What happened to this mod's held changes at the last start (MV-09 "After the next start"). */
  outcomes: z.array(z.strictObject({ id: z.uuid(), words, at, made: z.boolean() })).max(MODVIEW_LIMITS.heldPerMod),
});
export type ModCopy = z.output<typeof modCopySchema>;

/** Inside a held change, sealed for the channel. */
export const modHeldInsideSchema = z.strictObject({
  id: z.uuid(),
  userId: modUserIdSchema,
  /** When the mod saved it, by their device's clock (shown only). */
  at,
  /** Of MOD_HELD_TYPES; the Core drops any other with a line. */
  action: modActionSchema,
  /** The copy's `at` it was made from: what "changed since" is measured against. */
  copyAt: at,
});
export type ModHeldInside = z.output<typeof modHeldInsideSchema>;

/** What the mod's own page shows of one ("Punishments: add "Speak only in rhymes""), sealed for their device. */
export const modHeldMineSchema = z.strictObject({ words, at });

// ---------------------------------------------------------------- the relay's messages (outside the seals)

const sealed = z
  .string()
  .regex(/^[A-Za-z0-9_-]+$/)
  .max(Math.ceil((MODVIEW_LIMITS.copyBytes * 4) / 3) + 200);
const publicKey = z.string().regex(/^[A-Za-z0-9_-]{87}$/);
const nonce = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const deviceKind = z.enum(["phone", "computer", "showsteward"]);
export const modSessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{22}$/);

/** PUT /v1/mods/link: the channel, its public key, and the mods chosen now (with their level's name, for MV-17's list). */
export const mvLinkPutSchema = z.strictObject({
  channel: modLoginSchema,
  name: modNameSchema,
  publicKey,
  chosen: z.array(modWhoSchema.extend({ level: modLevelSchema })).max(MODVIEW_LIMITS.mods),
  /** Why somebody chosen until now isn't any more, as "drop" says it, for when this list gets there first. */
  dropped: z
    .array(z.strictObject({ userId: modUserIdSchema, why: z.enum(["taken-away", "not-a-mod"]) }))
    .max(MODVIEW_LIMITS.mods)
    .optional(),
});
export type MvLinkPut = z.output<typeof mvLinkPutSchema>;
/** Its answer. `key` when the channel was claimed; `notYet`: user ids not taken today (MODVIEW_LIMITS.chosenEachDay). */
export const mvLinkAnswerSchema = z.strictObject({
  key: nonce.optional(),
  notYet: z.array(modUserIdSchema).max(MODVIEW_LIMITS.mods).default([]),
});
export type MvLinkAnswer = z.output<typeof mvLinkAnswerSchema>;

/** From the relay to the streamer's ShowSteward. */
export const mvRelayToAppSchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("hello"), at, held: z.number().int().nonnegative() }),
  /** A mod's page is there to talk to; `nonce` is the page's own, for the live keys. Again with a new one: start again. */
  z.strictObject({
    type: z.literal("join"),
    session: modSessionIdSchema,
    mod: modWhoSchema,
    device: z.strictObject({ publicKey, kind: deviceKind }),
    nonce,
  }),
  z.strictObject({ type: z.literal("leave"), session: modSessionIdSchema }),
  z.strictObject({ type: z.literal("frame"), session: modSessionIdSchema, frame: sealed }),
  /** Held changes, oldest first, each with the mod the relay checked it came from. */
  z.strictObject({
    type: z.literal("held"),
    items: z.array(z.strictObject({ id: z.uuid(), mod: modWhoSchema, storedAt: at, sealed })).max(MODVIEW_LIMITS.heldPerMod * 20),
  }),
  /** A mod chosen here opened this channel on a device not seen before, so the copy can be sealed for it (MV-09). */
  z.strictObject({ type: z.literal("device"), mod: modWhoSchema, device: z.strictObject({ publicKey, kind: deviceKind }) }),
]);
export type MvRelayToApp = z.output<typeof mvRelayToAppSchema>;

/** From the streamer's ShowSteward to the relay. "ping" is sent as bare text. */
export const mvAppToRelaySchema = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("frame"), session: modSessionIdSchema, frame: sealed }),
  /** The answer to "join": ShowSteward's own nonce, and `to`, the page's it answers. Frames after it use the two. */
  z.strictObject({ type: z.literal("ready"), session: modSessionIdSchema, nonce, to: nonce }),
  /** Close one page, saying why (MODVIEW_CLOSE). */
  z.strictObject({ type: z.literal("close"), session: modSessionIdSchema, code: z.number().int().min(4000).max(4999) }),
  /** Take a mod's access away at once: every page of theirs closes, and none may join until they are chosen again. */
  z.strictObject({ type: z.literal("drop"), userId: modUserIdSchema, why: z.enum(["taken-away", "not-a-mod"]) }),
  /** Held changes handled (made, asked about, or dropped): the relay deletes them and keeps their outcome for the mod. */
  z.strictObject({ type: z.literal("handled"), items: z.array(z.strictObject({ id: z.uuid(), made: z.boolean() })).max(1000) }),
  /** The copy for one device of one mod (replaces the last). Only for a device the relay said is theirs. */
  z.strictObject({ type: z.literal("copy"), userId: modUserIdSchema, publicKey, sealed }),
  /** Whether the channel is live, for MV-17's list and D-53. */
  z.strictObject({ type: z.literal("live"), live: z.boolean() }),
]);
export type MvAppToRelay = z.output<typeof mvAppToRelaySchema>;

/** POST /v1/mods/sessions. `idToken` from Twitch's OpenID sign-in, or none with `Authorization: Twitch` (MV-18). */
export const mvSignInSchema = z.strictObject({
  idToken: z.string().min(20).max(4096).optional(),
  /** The `nonce` the page gave Twitch, which the ID token must carry. */
  nonce: z
    .string()
    .regex(/^[A-Za-z0-9_-]{16,64}$/)
    .optional(),
  device: z.strictObject({ publicKey, kind: deviceKind }),
});
export type MvSignIn = z.output<typeof mvSignInSchema>;

/** One channel that gave this mod the mod view (MV-17, D-53). */
export const mvChannelSchema = modWhoSchema.extend({
  level: modLevelSchema,
  live: z.boolean(),
  /** The streamer's ShowSteward is connected now. */
  appOn: z.boolean(),
  /** This mod's held changes waiting there. */
  held: z.number().int().nonnegative(),
});
export type MvChannel = z.output<typeof mvChannelSchema>;
export const mvChannelsSchema = z.strictObject({
  channels: z.array(mvChannelSchema).max(MODVIEW_LIMITS.channelsPerMod),
  /** More channels than one page holds: ask again with `?after=` this login. Null or left out: this is the last page. */
  next: modLoginSchema.nullable().optional(),
});
export type MvChannels = z.output<typeof mvChannelsSchema>;

/** MV-17 and D-53's order: live first, then by login. */
export const sortModChannels = (channels: readonly MvChannel[]): MvChannel[] =>
  [...channels].sort((a, b) => Number(b.live) - Number(a.live) || a.login.localeCompare(b.login));

/** The address of one page of a mod's channels. */
export const modChannelsPath = (after: string | null): string =>
  after === null ? "/v1/mods/channels" : `/v1/mods/channels?after=${encodeURIComponent(after)}`;

/**
 * Every page of a mod's channels, read one after another from `first` (or the first page), each once, sorted live
 * first. `read` answers null when a page can't be read, and then so does this: half a list would drop channels.
 */
export async function readAllModChannels(read: (after: string | null) => Promise<MvChannels | null>, first?: MvChannels): Promise<MvChannel[] | null> {
  const most = Math.ceil(MODVIEW_LIMITS.channelsPerMod / MODVIEW_LIMITS.channelsPage) + 1;
  const found = new Map<string, MvChannel>();
  let page = first ?? (await read(null));
  for (let pages = 1; ; pages++) {
    if (page === null) return null;
    for (const channel of page.channels) if (!found.has(channel.login)) found.set(channel.login, channel);
    const next = page.next ?? null;
    if (next === null || pages >= most || found.size >= MODVIEW_LIMITS.channelsPerMod) break;
    page = await read(next);
  }
  return sortModChannels([...found.values()]);
}

export const mvSessionSchema = z.strictObject({
  /** "<userId>.<key>": the session key. */
  session: z.string().regex(/^[0-9]{1,20}\.[A-Za-z0-9_-]{43}$/),
  user: modWhoSchema,
  expiresAt: at,
  /** The first page of the channels that chose this mod (MODVIEW_LIMITS.channelsPage). */
  channels: z.array(mvChannelSchema).max(MODVIEW_LIMITS.channelsPerMod),
  /** More than one page: the rest from GET /v1/mods/channels?after= this login. Null or left out: that is all of them. */
  channelsNext: modLoginSchema.nullable().optional(),
});
export type MvSession = z.output<typeof mvSessionSchema>;

/** POST /v1/mods/tickets (D-53): what a ShowSteward keeps so its Twitch sign-in is not sent each hour to list channels. */
export const mvAccountTicketSchema = z.strictObject({
  /** The relay's own signed word for whose it is (apps/relay/src/modview/ticket.ts). It lists that account's channels and does nothing else. */
  ticket: z
    .string()
    .max(600)
    .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/),
  until: at,
});
export type MvAccountTicket = z.output<typeof mvAccountTicketSchema>;

/** The subprotocol of GET /v1/mods/live that the relay answers with. */
export const MODVIEW_SOCKET = "showsteward-modview";
/**
 * What the page gives `new WebSocket(address, …)`: a browser can send no headers with one, and a key in an address
 * ends up in logs. Both are made of letters a subprotocol may have.
 */
export const modLiveProtocols = (session: string, devicePublicKey: string): string[] => [MODVIEW_SOCKET, `session.${session}`, `device.${devicePublicKey}`];
/** Those two out of the request's Sec-WebSocket-Protocol; null when they are not both there and right. */
export function readModLiveProtocols(header: string | null): { session: string; publicKey: string } | null {
  const given = (header ?? "").split(",").map((each) => each.trim());
  const after = (start: string): string | undefined => given.find((each) => each.startsWith(start))?.slice(start.length);
  const session = mvSessionSchema.shape.session.safeParse(after("session."));
  const device = publicKey.safeParse(after("device."));
  return given.includes(MODVIEW_SOCKET) && session.success && device.success ? { session: session.data, publicKey: device.data } : null;
}

export const mvRelayToPageSchema = z.discriminatedUnion("type", [
  /**
   * In: the channel as Twitch vouched for it to the relay (the only place the page takes its id from), its public key,
   * and whether its ShowSteward is connected.
   */
  z.strictObject({ type: z.literal("hello"), channel: modWhoSchema, publicKey, appOn: z.boolean(), at }),
  /** ShowSteward's answer to this page's "join": its own nonce, and `to`, the page's it answers. */
  z.strictObject({ type: z.literal("ready"), nonce, to: nonce }),
  z.strictObject({ type: z.literal("frame"), frame: sealed }),
  /** ShowSteward connected or went away (MV-09, MV-10). */
  z.strictObject({ type: z.literal("app"), on: z.boolean() }),
  /** Turned away before getting in (MV-02): the close code says which. */
]);
export type MvRelayToPage = z.output<typeof mvRelayToPageSchema>;
export const mvPageToRelaySchema = z.discriminatedUnion("type", [
  /** Start (again) with ShowSteward, with a new nonce of the page's own. */
  z.strictObject({ type: z.literal("join"), nonce }),
  z.strictObject({ type: z.literal("frame"), frame: sealed }),
]);
export type MvPageToRelay = z.output<typeof mvPageToRelaySchema>;

/**
 * What the relay puts in the page (/mods, MV-01) as JSON, read by the page with this: the channel in the address,
 * ShowSteward's Twitch client ID (null until the relay has one), Twitch's addresses (a test's stand-in in tests) and
 * where Twitch sends the mod back.
 */
export const mvPageOptionsSchema = z.strictObject({
  channel: modLoginSchema.nullable(),
  clientId: z
    .string()
    .regex(/^[A-Za-z0-9_-]{1,64}$/)
    .nullable(),
  twitchAuthBase: z.url().max(200),
  twitchApiBase: z.url().max(200),
  redirectUri: z.url().max(200),
});
export type MvPageOptions = z.output<typeof mvPageOptionsSchema>;

/** The page's own record while Twitch has the tab (sessionStorage): the state and nonce it sent, and where it was going. */
export const mvPagePendingSchema = z.strictObject({
  state: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  path: z.string().regex(/^\/mods(\/[a-z0-9_]{1,25}(\/[a-z]{1,20})?)?$/),
  at: z.number().int().nonnegative(),
});
export type MvPagePending = z.output<typeof mvPagePendingSchema>;

export const mvCopyEnvelopeSchema = z.strictObject({ sealed, storedAt: at });
export const mvHeldPutSchema = z.strictObject({ id: z.uuid(), sealed, mine: sealed });
export type MvHeldPut = z.output<typeof mvHeldPutSchema>;
export const mvHeldListSchema = z.strictObject({
  held: z.array(z.strictObject({ id: z.uuid(), storedAt: at, mine: sealed })).max(MODVIEW_LIMITS.heldPerMod),
  /** What happened to the last ones, from the "handled" message (MV-09 "After the next start"). */
  handled: z
    .array(
      z.strictObject({
        id: z.uuid(),
        at,
        made: z.boolean(),
        /** Not made in MODVIEW_LIMITS.heldMs, dropped by the relay. */ expired: z.boolean(),
        mine: sealed,
      }),
    )
    .max(MODVIEW_LIMITS.heldPerMod),
});
export type MvHeldList = z.output<typeof mvHeldListSchema>;

// ---------------------------------------------------------------- what the streamer's windows see (app contract: modView.*)

export const MODVIEW_RELAY_STATES = ["off", "waiting", "connecting", "connected", "unreachable", "refused"] as const;
export type ModViewRelayState = (typeof MODVIEW_RELAY_STATES)[number];

export const modHereSchema = modWhoSchema.extend({
  level: modLevelSchema,
  device: deviceKind,
  since: at,
});
export type ModHere = z.output<typeof modHereSchema>;

export const modClashSchema = z.strictObject({
  id: z.uuid(),
  mod: modWhoSchema,
  /** "the wheel What to play next" */
  what: words,
  yours: z.strictObject({ at, words }),
  theirs: z.strictObject({ at, words }),
  /** Asked once after the start-up checks of each start; then waits in Activity with Choose until this time. */
  until: at,
  asked: z.boolean(),
});
export type ModClash = z.output<typeof modClashSchema>;

export const modRaidSuggestionSchema = z.strictObject({
  id: z.uuid(),
  by: modWhoSchema,
  channel: modWhoSchema.extend({ game: z.string().max(100), viewers: z.number().int().nonnegative(), raidedYou: z.string().max(60).nullable() }),
  at,
});
export type ModRaidSuggestion = z.output<typeof modRaidSuggestionSchema>;

/** MV-20 on the dashboard: a mod asks for a microphone to be unmuted. Only the streamer's yes does it. */
export const modUnmuteAskSchema = z.strictObject({
  id: z.uuid(),
  by: modWhoSchema,
  /** `mic`: the microphone itself, not a second one or a capture card. */
  sound: z.strictObject({ id: soundId, name: z.string().max(40), mic: z.boolean() }),
  at,
});
export type ModUnmuteAsk = z.output<typeof modUnmuteAskSchema>;

/** D-53: the channels that gave this streamer the mod view, read from the relay. */
export const modChannelsStateSchema = z.strictObject({
  /** Twitch has been asked for user:read:moderated_channels (the "moderated-channels" feature). */
  asked: z.boolean(),
  /** Only channels Twitch itself says this account mods for: any streamer can put any account on their list. */
  channels: z.array(mvChannelSchema).max(MODVIEW_LIMITS.channelsPerMod),
  /** The relay knows of a channel that chose this account, and Twitch hasn't been asked: nothing else is said of it. */
  unchecked: z.boolean().optional(),
  /** Windows open now (MV-18's "Modding comedymonkey" chip). */
  open: z.array(modLoginSchema).max(MODVIEW_LIMITS.channelsPerMod),
});
export type ModChannelsState = z.output<typeof modChannelsStateSchema>;

export interface ModViewState {
  /** S-55's switch. */
  on: boolean;
  /** RELAY_ONLINE, or a test's own relay. While false, S-55 shows MODVIEW_WAITING_WORDS and nothing can be switched on. */
  ready: boolean;
  relay: ModViewRelayState;
  /** Words for "unreachable" or "refused" (S-55 "The relay can't be reached"). */
  relayWords: string | null;
  /** showsteward.com/mods/<channel>, once signed in to Twitch. */
  link: string | null;
  twitch: "ok" | "signed-out" | "unreachable" | "missing-scope";
  mods: ModEntry[];
  modsReadAt: number | null;
  /** D-49. */
  here: ModHere[];
  /** D-51. */
  clashes: ModClash[];
  /** D-52, newest first. */
  raidSuggestions: ModRaidSuggestion[];
  /** MV-20: questions to unmute a microphone, newest first. */
  unmuteAsks?: ModUnmuteAsk[] | undefined;
  /** D-53. */
  channels: ModChannelsState;
  /** S-55: each chosen mod's devices, by their short id to compare with the mod's page. */
  devices?: ModViewDevice[] | undefined;
}
export const modViewStateSchema: z.ZodType<ModViewState, ModViewState> = z.strictObject({
  on: z.boolean(),
  ready: z.boolean(),
  relay: z.enum(MODVIEW_RELAY_STATES),
  relayWords: z.string().max(300).nullable(),
  link: z.string().max(200).nullable(),
  twitch: z.enum(["ok", "signed-out", "unreachable", "missing-scope"]),
  mods: z.array(modEntrySchema).max(MODVIEW_LIMITS.mods),
  modsReadAt: at.nullable(),
  here: z.array(modHereSchema).max(MODVIEW_LIMITS.mods * MODVIEW_LIMITS.devicesPerMod),
  clashes: z.array(modClashSchema).max(MODVIEW_LIMITS.mods * MODVIEW_LIMITS.heldPerMod),
  raidSuggestions: z.array(modRaidSuggestionSchema).max(50),
  unmuteAsks: z.array(modUnmuteAskSchema).max(MODVIEW_LIMITS.mixerSounds).optional(),
  channels: modChannelsStateSchema,
  devices: z
    .array(modViewDeviceSchema)
    .max(MODVIEW_LIMITS.mods * MODVIEW_LIMITS.devicesPerMod)
    .optional(),
});

export interface ModViewResult {
  ok: boolean;
  /** Words for the streamer when it didn't work (lesson 51). */
  message: string | null;
  state: ModViewState;
}
export const modViewResultSchema: z.ZodType<ModViewResult, ModViewResult> = z.strictObject({
  ok: z.boolean(),
  message: z.string().max(400).nullable(),
  state: modViewStateSchema,
});

export type ModViewSetOnParams = {
  on: boolean;
};
export const modViewSetOnParamsSchema: z.ZodType<ModViewSetOnParams, ModViewSetOnParams> = z.strictObject({ on: z.boolean() });

export type ModViewSetModParams = {
  userId: string;
  /** The per-mod switch. */
  on?: boolean | undefined;
  level?: ModLevel | undefined;
  /** With level "custom" (S-55 "Adjust"). */
  ticks?: ModTick[] | undefined;
  /** S-55's "Let them" answer for the panic button. */
  panicAllowed?: boolean | undefined;
};
export const modViewSetModParamsSchema: z.ZodType<ModViewSetModParams, ModViewSetModParams> = z.strictObject({
  userId: modUserIdSchema,
  on: z.boolean().optional(),
  level: modLevelSchema.optional(),
  ticks: z.array(modTickSchema).max(MOD_TICKS.length).optional(),
  panicAllowed: z.boolean().optional(),
});

export type ModViewUserParams = {
  userId: string;
};
export const modViewUserParamsSchema: z.ZodType<ModViewUserParams, ModViewUserParams> = z.strictObject({ userId: modUserIdSchema });

/** D-50: Undo on a mod's Activity line; D-51 on a held change. */
export type ModViewUndoParams = {
  undoId: string;
};
export const modViewUndoParamsSchema: z.ZodType<ModViewUndoParams, ModViewUndoParams> = z.strictObject({ undoId: z.string().min(1).max(80) });

export type ModViewClashParams = {
  clashId: string;
  answer: "keep" | "theirs" | "later";
};
export const modViewClashParamsSchema: z.ZodType<ModViewClashParams, ModViewClashParams> = z.strictObject({
  clashId: z.uuid(),
  answer: z.enum(["keep", "theirs", "later"]),
});

/** D-52's No thanks. Raid opens the raid box (D-12) in the window; the raid itself is raids.start, by the streamer. */
export type ModViewRaidParams = {
  suggestionId: string;
  answer: "not-now" | "raided";
};
export const modViewRaidParamsSchema: z.ZodType<ModViewRaidParams, ModViewRaidParams> = z.strictObject({
  suggestionId: z.uuid(),
  answer: z.enum(["not-now", "raided"]),
});

/** MV-20 on the dashboard: "Unmute it" or "Not now". */
export type ModViewUnmuteParams = {
  askId: string;
  answer: "unmute" | "not-now";
};
export const modViewUnmuteParamsSchema: z.ZodType<ModViewUnmuteParams, ModViewUnmuteParams> = z.strictObject({
  askId: z.uuid(),
  answer: z.enum(["unmute", "not-now"]),
});

/** MV-18: the window for one channel this streamer mods for. */
export type ModViewChannelParams = {
  channel: string;
  /**
   * modView.windowSession: the window page's own device key (its public half), so the session at the relay is bound to
   * the key whose private half only the page holds, and the page can open its live frames and the copy. Without it the
   * Core has no key the page can use.
   */
  publicKey?: string | undefined;
};
export const modViewChannelParamsSchema: z.ZodType<ModViewChannelParams, ModViewChannelParams> = z.strictObject({
  channel: modLoginSchema,
  publicKey: publicKey.optional(),
});

/**
 * MV-18: what a ShowSteward window's preload gives its page as `window.showstewardModView`. `session` asks the Core for
 * modView.windowSession with the page's device key; `call` is modView.windowCall for this window's channel.
 */
export interface ModViewWindowBridge {
  session(device: { publicKey: string }): Promise<ModViewWindowSession>;
  call(params: ModViewWindowCallParams): Promise<ModViewWindowCallResult>;
}

/** MV-18: a session at the relay for this ShowSteward's own Twitch account, for one window, made with its sign-in. */
export interface ModViewWindowSession {
  ok: boolean;
  message: string | null;
  /** The page's address (RELAY_URL or a test's relay) + "/mods/<channel>". */
  url: string | null;
  session: MvSession | null;
}
export const modViewWindowSessionSchema: z.ZodType<ModViewWindowSession, ModViewWindowSession> = z.strictObject({
  ok: z.boolean(),
  message: z.string().max(400).nullable(),
  url: z.string().max(300).nullable(),
  session: mvSessionSchema.nullable(),
});

/**
 * MV-18: what the window's page does on Twitch as this streamer, in another channel (the page's own Helix calls,
 * made by the Core with its sign-in so the token never reaches the page). Only these, only for `channel`.
 */
export const MODVIEW_WINDOW_CALLS = ["chat.send", "message.delete", "user.timeout", "user.ban", "user.unban", "user.warn", "shoutout", "shield"] as const;
export type ModViewWindowCallParams = {
  channel: string;
  call: (typeof MODVIEW_WINDOW_CALLS)[number];
  /** The viewer it is about, where it has one. */
  userId?: string | undefined;
  messageId?: string | undefined;
  text?: string | undefined;
  seconds?: number | undefined;
  on?: boolean | undefined;
};
export const modViewWindowCallParamsSchema: z.ZodType<ModViewWindowCallParams, ModViewWindowCallParams> = z.strictObject({
  channel: modLoginSchema,
  call: z.enum(MODVIEW_WINDOW_CALLS),
  userId: modUserIdSchema.optional(),
  messageId: id64.optional(),
  text: z.string().max(500).optional(),
  seconds: z.number().int().min(1).max(1_209_600).optional(),
  on: z.boolean().optional(),
});
export interface ModViewWindowCallResult {
  ok: boolean;
  message: string | null;
}
export const modViewWindowCallResultSchema: z.ZodType<ModViewWindowCallResult, ModViewWindowCallResult> = z.strictObject({
  ok: z.boolean(),
  message: z.string().max(400).nullable(),
});

/** D-09-mods: deleting a mod's note on a viewer. */
export type ModViewNoteParams = {
  viewerId: string;
  byUserId: string;
};
export const modViewNoteParamsSchema: z.ZodType<ModViewNoteParams, ModViewNoteParams> = z.strictObject({
  viewerId: modUserIdSchema,
  byUserId: modUserIdSchema,
});

// ---------------------------------------------------------------- deck buttons mods can press (S-22-mods)

/** The action groups never for mods (S-22-mods): OBS and ads, the mixer (what viewers hear, the microphone with it; mods have it in Live controls instead, where a microphone asks), and windows, which are the streamer's own. */
export const NEVER_FOR_MODS_GROUPS = ["obs", "mixer", "windows"] as const;
/**
 * Actions never for mods although their group is not: ads. A command, rule or effect button is judged by the Core from
 * what it would run (a Run a program, Web request or Home Assistant step, an OBS step, an ad): `deckButtonForMods` in
 * deck.ts covers the action itself, the Core the rest.
 */
export const NEVER_FOR_MODS_ACTIONS = ["twitch.ad"] as const;
