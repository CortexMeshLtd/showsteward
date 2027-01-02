/**
 * Wording for the Connections pages and the connection states (S-03, S-04, S-05, X-01, X-02,
 * X-03, X-05, X-13). Pure, so it is tested alone.
 */
import type {
  AppStatus,
  ObsSourceCheck,
  ObsWindowState,
  OverlayLayoutsState,
  PlexState,
  TwitchAuthState,
  TwitchConnectionState,
  TwitchFeature,
  TwitchSlotState,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { layoutProblems, overlaySourceCount, sourceOf } from "../states/layout-overlay-format.js";
import { stillWorking, type WorkingFacts } from "./provider-cards-format.js";
import { dateLocale } from "../language.js";

// ------------------------------------------------------------ S-03 permissions

export type PermissionKey =
  | "chat"
  | "alerts"
  | "moderation"
  | "vips"
  | "automod"
  | "shield"
  | "shoutouts"
  | "rewards"
  | "ads"
  | "raids"
  | "stream-info"
  | "clips"
  | "goals"
  | "polls"
  | "blocked-terms"
  | "filters"
  | "charity"
  | "schedule"
  | "mod-view";

/** Which row of S-03's list each Core feature belongs to. Every feature has one (the compiler checks). */
export const FEATURE_GROUP: Readonly<Record<TwitchFeature, PermissionKey>> = {
  "chat-read": "chat",
  "chat-send": "chat",
  chatters: "chat",
  alerts: "alerts",
  moderation: "moderation",
  vips: "vips",
  shoutouts: "shoutouts",
  rewards: "rewards",
  ads: "ads",
  raids: "raids",
  automod: "automod",
  "stream-info": "stream-info",
  clips: "clips",
  goals: "goals",
  "shield-mode": "shield",
  polls: "polls",
  "blocked-terms": "blocked-terms",
  "blocked-terms-manage": "filters",
  "automod-settings": "filters",
  charity: "charity",
  schedule: "schedule",
  "mod-view": "mod-view",
  "moderated-channels": "mod-view",
};

/** S-03's rows, grouped by what they are for, in the mock-up's order. */
export const PERMISSION_ROWS: readonly { key: PermissionKey; icon: IconName; title: string; text: string }[] = [
  { key: "chat", icon: "chat", title: "Chat", text: "Read chat, see who is chatting, and send messages as you" },
  { key: "alerts", icon: "bell", title: "Alerts", text: "See follows, subs, gifts, cheers, Hype Trains and channel point redemptions" },
  {
    key: "moderation",
    icon: "shield",
    title: "Moderation",
    text: "Delete messages, time out, ban, warn, change chat modes, shout out",
  },
  // D-29: asked for the first time the chat panel offers held messages (X-03).
  { key: "automod", icon: "shield", title: "AutoMod's held messages", text: "See the messages AutoMod holds back, and allow or deny them" },
  // D-34: asked for the first time the chat panel offers the Shield button (X-03).
  { key: "shield", icon: "shield", title: "Shield mode", text: "Turn shield mode on and off, and see when a mod does" },
  { key: "shoutouts", icon: "megaphone", title: "Shout-outs", text: "Shout out a channel from a rule. Moderation includes this" },
  // Decision record 40 (D-32, D-33): asked for the first time the Poll and prediction card is used (X-03).
  { key: "polls", icon: "sort", title: "Polls and predictions", text: "Start, end and show polls and predictions, and pay out predictions" },
  { key: "rewards", icon: "award", title: "Channel rewards", text: "Make rewards, see redemptions and mark them as done" },
  { key: "ads", icon: "megaphone", title: "Ads", text: "Show the ad timer, snooze and run ads" },
  {
    key: "raids",
    icon: "send",
    title: "Raids",
    text: "Start and cancel a raid, and list the channels you follow. Twitch's countdown can't be skipped by an app",
  },
  // Decision record 38: S-03's "Stream info" row, and the clips and creator goals it needs.
  { key: "stream-info", icon: "edit", title: "Stream info", text: "Change your title, category, tags and content labels, and add stream markers" },
  { key: "clips", icon: "film", title: "Clips", text: "Make a clip with !clip or from a rule" },
  { key: "goals", icon: "flag", title: "Creator goals", text: "Show the follower or sub goal you set on Twitch in a goal bar" },
  // S-03 draws it as its own row (it was part of Moderation until 2026-12-22).
  { key: "vips", icon: "users", title: "VIPs and moderators", text: "Add or remove a VIP or moderator from the chat menu" },
  // Decision record 40 (S-31): Read aloud leaves them out.
  { key: "blocked-terms", icon: "shield", title: "Blocked terms", text: "See the words and phrases you block in chat, so Read aloud never says them" },
  // Decision record 54 (S-34, S-36): asked for the first time one of them is changed, or family friendly is switched on.
  { key: "filters", icon: "shield", title: "Blocked words and AutoMod", text: "Add and remove blocked words, and change how strict AutoMod is" },
  // Decision record 51: S-03's "Twitch charity" row; asked for when Twitch charity is first used (S-06).
  { key: "charity", icon: "dollar", title: "Twitch charity", text: "Show donations to your charity campaign as alerts" },
  // Decision record 56: asked for when the schedule is first changed (S-40).
  { key: "schedule", icon: "calendar", title: "Schedule", text: "Add, change, cancel and delete streams on your schedule, and say when you are on holiday" },
  // Decision record 64: asked for when the mod view is switched on (S-55), and by Ask Twitch (D-53).
  { key: "mod-view", icon: "shield", title: "Mod view", text: "See who your mods are, and which channels you mod for" },
];

export type PermissionStatus = "granted" | "missing";

export interface PermissionRow {
  key: PermissionKey;
  icon: IconName;
  title: string;
  text: string;
  status: PermissionStatus;
  /** The features to ask for ("Ask now"); empty when granted. */
  ask: TwitchFeature[];
}

/** S-03's list for the channel account: granted when every feature in the row is. */
export function permissionRows(state: Pick<TwitchSlotState, "granted" | "missing">): PermissionRow[] {
  return PERMISSION_ROWS.map((row) => {
    const ask = state.missing.filter((f) => FEATURE_GROUP[f] === row.key);
    return { ...row, status: ask.length === 0 ? "granted" : "missing", ask };
  });
}

/**
 * The line S-03's list is folded to (decision 99): how many are granted. Those missing are listed over it, so it never
 * says "all" while there is one.
 */
export function permissionsLine(signedIn: boolean, missing: number, rest: number): { title: string; text: string } {
  if (!signedIn)
    return {
      title: `${rest} permissions, asked for once`,
      text: "Connecting asks Twitch for all of these at once, so you approve one time. There is no developer account or key to set up.",
    };
  if (missing === 0) return { title: "All permissions granted", text: "Anything missing always shows here, with a button to allow it." };
  return { title: `${rest} ${rest === 1 ? "permission" : "permissions"} granted`, text: "What is missing is above." };
}

/** "Signed in on 2 December." (or with the year when it is not this year). */
export function signedInWords(at: number | null | undefined, now: number): string | null {
  if (at === null || at === undefined) return null;
  const d = new Date(at);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return `Signed in on ${d.toLocaleDateString(dateLocale(), { day: "numeric", month: "long", ...(sameYear ? {} : { year: "numeric" }) })}.`;
}

/** The chip beside the name: "Affiliate", "Partner", or none. */
export function broadcasterLabel(type: TwitchSlotState["broadcasterType"]): string | null {
  return type === "affiliate" ? "Affiliate" : type === "partner" ? "Partner" : null;
}

// ------------------------------------------------------------ X-03 one more permission

export interface PermissionAsk {
  icon: IconName;
  /** "ShowSteward needs permission to manage ads". */
  title: string;
  can: string[];
  /** What it does not allow, and where it can be taken back. */
  not: string;
  /** After approval: "Done. ShowSteward can manage ads". */
  done: string;
  /** After approval, under `done`: what works now (X-03 "After you approve"). */
  ready: string;
  /** "If you choose Not now": "Ads are switched off in ShowSteward". */
  off: string;
}

const TAKE_BACK = "You can take it back at any time in Studio, under Connections, Twitch.";

/** X-03's words for each permission row. */
export const PERMISSION_ASKS: Readonly<Record<PermissionKey, PermissionAsk>> = {
  chat: {
    icon: "chat",
    title: "ShowSteward needs permission to use your chat",
    can: ["Show your chat and who is in it", "Send messages as you, such as command replies"],
    not: `It does not let ShowSteward change your channel. ${TAKE_BACK}`,
    done: "Done. ShowSteward can use your chat",
    ready: "Your chat shows in the chat panel, and replies to commands are sent as you.",
    off: "Chat is switched off in ShowSteward",
  },
  alerts: {
    icon: "bell",
    title: "ShowSteward needs permission to see your alerts",
    can: ["Show follows, subs, gifts and cheers as alerts", "Show Hype Trains and channel point redemptions"],
    not: `It does not let ShowSteward see your earnings or change anything. ${TAKE_BACK}`,
    done: "Done. ShowSteward can show your alerts",
    ready: "Follows, subs, gifts, cheers, Hype Trains and redemptions play their alerts from now on.",
    off: "Those alerts are switched off in ShowSteward",
  },
  moderation: {
    icon: "shield",
    title: "ShowSteward needs permission to moderate your chat",
    can: ["Delete messages, time out, warn and ban", "Change chat modes and shout out a channel"],
    not: `It does not let ShowSteward change your channel's settings or see your earnings. ${TAKE_BACK}`,
    done: "Done. ShowSteward can moderate your chat",
    ready: "The chat panel can delete messages, time out, ban and warn now, and change the chat modes.",
    off: "Moderation is switched off in ShowSteward",
  },
  // S-03's own row (it was part of Moderation until 2026-12-22).
  vips: {
    icon: "users",
    title: "ShowSteward needs permission to add and remove VIPs and moderators",
    can: [
      "Make a viewer a VIP or a moderator from their menu in chat, and take it away again",
      "Show on a viewer's card whether they are a VIP or a moderator",
    ],
    not: `It does not let ShowSteward ban anyone or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can add and remove VIPs and moderators",
    ready: "A viewer's menu in chat can make them a VIP or a moderator now, or take it away.",
    off: "Adding VIPs and moderators is switched off in ShowSteward",
  },
  automod: {
    icon: "shield",
    title: "ShowSteward needs permission to show AutoMod's held messages",
    can: ["Show the messages AutoMod holds back, in your chat panel", "Allow or deny them"],
    not: `It does not change how strict AutoMod is. ${TAKE_BACK}`,
    done: "Done. ShowSteward can show AutoMod's held messages",
    ready: "Messages AutoMod holds back show in your chat panel from now on, for you to allow or deny.",
    off: "Held messages are not shown in ShowSteward",
  },
  shield: {
    icon: "shield",
    title: "ShowSteward needs permission to turn shield mode on and off",
    can: ["Turn shield mode on or off from the chat panel, the panic button, a rule or a deck button", "Show when you or a mod turn it on or off"],
    not: `It does not change your shield mode settings, which stay on Twitch. ${TAKE_BACK}`,
    done: "Done. ShowSteward can turn shield mode on and off",
    ready: "The Shield button in the chat panel works now, and so do shield mode's rule steps and deck buttons.",
    off: "Shield mode can't be turned on from ShowSteward",
  },
  shoutouts: {
    icon: "megaphone",
    title: "ShowSteward needs permission to shout out channels",
    can: ["Send a Twitch shout-out when your rule says so"],
    not: `It does not let ShowSteward moderate or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can shout out channels",
    ready: "Rules that shout out a channel send Twitch's own shout-out from now on.",
    off: "Shout-outs are switched off in ShowSteward",
  },
  rewards: {
    icon: "award",
    title: "ShowSteward needs permission to manage channel rewards",
    can: ["Make and change rewards for your channel", "See redemptions and mark them as done or refund them"],
    not: `It does not let ShowSteward see your earnings or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can manage channel rewards",
    ready: "Rewards you make in ShowSteward go to Twitch now, and redemptions can be marked as done or refunded.",
    off: "Channel rewards are switched off in ShowSteward",
  },
  ads: {
    icon: "megaphone",
    title: "ShowSteward needs permission to manage ads",
    can: ["Start an ad break when you press Run ad", "Show when Twitch will run the next ad", "Snooze the next ad when Twitch allows it"],
    not: `It does not let ShowSteward see your earnings or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can manage ads",
    ready: "The ad timer on the dashboard is now live, and you can run or snooze an ad from it.",
    off: "Ads are switched off in ShowSteward",
  },
  raids: {
    icon: "send",
    title: "ShowSteward needs permission to raid",
    can: ["Start and cancel a raid", "Suggest channels you follow that are live"],
    not: `It does not let ShowSteward change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can raid",
    ready: "You can start a raid from the dashboard now, with the channels you follow that are live to choose from.",
    off: "Raids are switched off in ShowSteward",
  },
  "stream-info": {
    icon: "edit",
    title: "ShowSteward needs permission to change your stream info",
    can: ["Change your title, category, tags and content labels", "Add stream markers with !marker or from a rule"],
    not: `It does not let ShowSteward see your earnings or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can change your stream info",
    ready: "Your title, category, tags and content labels can be changed from ShowSteward now, and !marker adds markers.",
    off: "Changing your stream info is switched off in ShowSteward",
  },
  clips: {
    icon: "film",
    title: "ShowSteward needs permission to make clips",
    can: ["Make a clip of the last moments of your stream with !clip or from a rule"],
    not: `It does not let ShowSteward change or delete your clips. ${TAKE_BACK}`,
    done: "Done. ShowSteward can make clips",
    ready: "!clip and the rule step Make a clip can make clips now.",
    off: "Clips are switched off in ShowSteward",
  },
  goals: {
    icon: "flag",
    title: "ShowSteward needs permission to read your creator goals",
    can: ["Show the follower or sub goal you set on Twitch in a goal bar", "Start a rule when a goal starts, moves on or ends"],
    not: `It does not let ShowSteward make or change goals: they are set on Twitch. ${TAKE_BACK}`,
    done: "Done. ShowSteward can read your creator goals",
    ready: "Goal bars that follow Twitch show your goal now, and rules can start when a goal starts, moves on or ends.",
    off: "Twitch goals are switched off in ShowSteward",
  },
  // D-32: "Twitch asks you to allow one more thing: letting ShowSteward start and end them."
  polls: {
    icon: "sort",
    title: "ShowSteward needs permission to run polls and predictions",
    can: ["Start and end polls, and show them on stream", "Start, lock and pay out predictions, or give the points back"],
    not: `It does not let ShowSteward see your earnings or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can run polls and predictions",
    ready: "The Polls and predictions card on the dashboard can start them now.",
    off: "Polls and predictions are switched off in ShowSteward",
  },
  // Decision record 40 (S-31): Read aloud never reads the channel's blocked terms.
  "blocked-terms": {
    icon: "shield",
    title: "ShowSteward needs permission to see your blocked terms",
    can: ["Leave the words and phrases you block in chat out of everything Read aloud reads", "Show them in Studio, under Chat filters"],
    not: `It does not let ShowSteward add or remove blocked terms: that is asked for separately. ${TAKE_BACK}`,
    done: "Done. Read aloud leaves out your blocked terms",
    ready: "From now on Read aloud never says the words and phrases you block in chat.",
    off: "Read aloud can't see your blocked terms",
  },
  // Decision record 54 (S-34, S-36, W-26).
  filters: {
    icon: "shield",
    title: "ShowSteward needs permission to change your blocked words and AutoMod",
    can: ["Add words to your blocked list on Twitch, and take them off again", "Change how strict AutoMod is, and put it back"],
    not: `It does not let ShowSteward ban anyone or see your earnings. ${TAKE_BACK}`,
    done: "Done. ShowSteward can change your blocked words and AutoMod",
    ready: "Blocked words and AutoMod's level can be changed in Studio, under Chat filters, from now on.",
    off: "Blocked words and AutoMod can only be changed on Twitch",
  },
  // Decision record 51 (S-06, S-07).
  charity: {
    icon: "dollar",
    title: "ShowSteward needs permission to see your charity campaign",
    can: ["Show donations made through Twitch's charity tool as alerts", "Show how much your campaign has raised in a goal bar"],
    not: `It does not let ShowSteward start, change or end a campaign, or handle any money. ${TAKE_BACK}`,
    done: "Done. ShowSteward can see your charity campaign",
    ready: "Donations to your charity campaign play the Donation alert from now on.",
    off: "Donations to your Twitch charity campaign are not shown",
  },
  // Decision record 56 (S-40, S-41).
  schedule: {
    icon: "calendar",
    title: "ShowSteward needs permission to change your schedule",
    can: ["Add, change, cancel and delete streams on your Twitch schedule", "Say you are on holiday, and take that off again"],
    not: `It does not let ShowSteward start a stream or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can change your schedule",
    ready: "Changes you make to your schedule in ShowSteward go to Twitch now.",
    off: "Your schedule can only be changed on Twitch",
  },
  // Decision record 64 (S-55, D-53).
  "mod-view": {
    icon: "shield",
    title: "ShowSteward needs permission to see your mods",
    can: ["See who your mods are on Twitch, and hear at once when that changes", "See which channels you mod for"],
    not: `It does not let ShowSteward add or remove a mod, or change anything else. ${TAKE_BACK}`,
    done: "Done. ShowSteward can see your mods",
    ready: "Your mods are listed under Mod view, and the channels you mod for can be opened from the dashboard.",
    off: "The mod view can't list your mods",
  },
};

/** The ask for one feature (the row it belongs to). */
export const askFor = (feature: TwitchFeature): PermissionAsk => PERMISSION_ASKS[FEATURE_GROUP[feature]];

// ------------------------------------------------------------ X-01 countdown

/** Whole seconds until `at`, never below 0; null without a time. */
export function secondsUntil(at: number | null | undefined, now: number): number | null {
  if (at === null || at === undefined) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** "12s", "1m 05s". */
export function countdownWords(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

// ------------------------------------------------------------ X-01 and X-02 in the main window

/** Whether chat works now, so a card or a question may name it, and what goes through it, as "Still working". */
export const chatWorks = (facts: Pick<WorkingFacts, "live" | "auth">): boolean =>
  stillWorking({ obs: null, status: null, music: null, donations: null, ...facts }).includes("Chat");

/** Whether an alert can come now: from Twitch, or as a donation from a service that is on. One rule for each question's "Still working". */
export const alertsCanCome = ({ live, auth, donations }: Pick<WorkingFacts, "live" | "auth" | "donations">): boolean =>
  stillWorking({ live, auth, donations, obs: null, status: null, music: null }).length > 0;

/**
 * The cards put away with Not now that still are: a card's own trouble over (`over`, by the start of their keys: overNow),
 * it is forgotten, so the card shows again when the same thing goes wrong again. The same set when nothing changed.
 */
export function stillPutAway(hidden: ReadonlySet<string>, over: readonly string[]): ReadonlySet<string> {
  const kept = [...hidden].filter((key) => !over.includes(key.split("|")[0]!));
  return kept.length === hidden.size ? hidden : new Set(kept);
}

/**
 * The cards whose own trouble is known to be over, by the start of their keys. Asked of the facts, not of which cards are
 * drawn: a card also goes while another takes its place, or while nothing can be read, and "could not be read" is never
 * "gone" (lesson 54). What isn't known yet, or is on its way, is left out.
 */
export function overNow(facts: Omit<WorkingFacts, "music"> & { sources: ObsSourceCheck | null; plex: PlexState | null }): string[] {
  const { live, auth, obs, sources, status, donations, plex } = facts;
  const over: string[] = [];
  for (const [slot, key] of [
    ["broadcaster", "twitch-signin"],
    ["bot", "bot-signin"],
  ] as const) {
    const now = auth?.available ? auth[slot].status : null;
    if (now === "signed-in" || now === "signed-out") over.push(key);
  }
  if (live && live.state !== "reconnecting" && live.state !== "connecting") over.push("twitch-down");
  if (obs?.available && (obs.status === "connected" || obs.status === "off")) over.push("obs-down");
  for (const service of donations?.services ?? []) if (service.status === "on" || service.status === "off") over.push(`donation-${service.provider}`);
  if (plex && (!plex.server || plex.server.connection === "connected" || plex.account.status === "signed-out")) over.push("plex");
  const read = sources?.connected && !sources.error && sources.overlay ? sources : null;
  if (status?.overlay?.moved === false || (read && !read.repaired && read.overlay?.status !== "needs-repair")) over.push("moved");
  if (read?.missing.length === 0) over.push("missing");
  return over;
}

export interface ConnectionCardLook {
  key: "twitch-down" | "twitch-signin" | "bot-signin" | "obs-down";
  icon: IconName;
  title: string;
  text: string;
  /** What is still working (provider-cards-format.ts stillWorking); empty when nothing can be said. */
  works: string[];
  details: string;
}

/**
 * X-02: the channel account (or the bot) needs signing in again. Null when neither does. The
 * card stays while a sign-in it started waits for approval (`started`).
 */
export function signInLook(
  auth: TwitchAuthState | null,
  started: ReadonlySet<"broadcaster" | "bot">,
  facts: WorkingFacts | null = null,
): ConnectionCardLook | null {
  if (!auth?.available) return null;
  for (const slot of ["broadcaster", "bot"] as const) {
    const s = auth[slot];
    const waiting = s.status === "awaiting-approval" && started.has(slot);
    if (s.status !== "needs-sign-in" && !waiting) continue;
    const bot = slot === "bot";
    return {
      key: bot ? "bot-signin" : "twitch-signin",
      icon: "tv",
      title: bot ? "Your bot account needs you to sign in again" : "Twitch needs you to sign in again",
      text: bot
        ? "Until then, automatic chat messages come from your own account. Your alerts, commands and layouts are all still here."
        : "This usually happens when ShowSteward has not been opened for 30 days, or when your Twitch password has changed. Your alerts, commands and layouts are all still here.",
      // The bot only sends messages: everything else on Twitch still works while it is signed out.
      works: facts ? stillWorking(facts, bot ? [] : ["twitch"]) : [],
      details: s.reason ?? "Twitch ended the sign-in.",
    };
  }
  return null;
}

/** This many failed tries in a row before X-01 shows: a single quick drop is not news, nor is one try that fails. */
export const TWITCH_BANNER_AFTER = 2;

/** X-01 "Twitch unreachable": the live event connection keeps failing. */
export function twitchDownLook(live: TwitchConnectionState | null, auth: TwitchAuthState | null, facts: WorkingFacts | null = null): ConnectionCardLook | null {
  if (!live || live.state !== "reconnecting" || auth?.broadcaster.status !== "signed-in") return null;
  if ((live.attempts ?? TWITCH_BANNER_AFTER) < TWITCH_BANNER_AFTER) return null;
  return {
    key: "twitch-down",
    icon: "wifi",
    title: "ShowSteward can't reach Twitch right now",
    text: "Chat is paused and new follows, subs and rewards will not show until the connection is back. Your stream itself is not affected: OBS sends that directly.",
    works: facts ? stillWorking(facts, ["twitch"]) : [],
    details: [live.reason ?? "The connection to Twitch's live events closed.", `attempt ${live.attempts ?? 0}`].join(" · "),
  };
}

/**
 * S-04's line under "Connected to OBS 33.0.3": `On this PC · scene collection "Main" · connected since 18:54.`, without
 * what OBS has not said. `time` words a time of day (timeOfDay).
 */
export function obsConnectedLine(obs: Pick<ObsWindowState, "sceneCollection" | "connectedAt">, time: (at: number) => string): string {
  const parts = [
    "On this PC",
    obs.sceneCollection ? `scene collection "${obs.sceneCollection}"` : null,
    typeof obs.connectedAt === "number" ? `connected since ${time(obs.connectedAt)}` : null,
  ];
  return `${parts.filter(Boolean).join(" · ")}. If OBS closes, ShowSteward reconnects by itself when it opens again.`;
}

/**
 * X-16 (decision record 21): an OBS ShowSteward is not tested with. "older" is allowed, with a
 * warning: `asked` until the streamer chooses Carry on for it. "too-old" is refused. Null for any other.
 */
export function obsVersionLook(
  obs: ObsWindowState | null,
  carryOnWithObs: number | null,
): { kind: "older"; major: number; version: string; asked: boolean } | { kind: "too-old"; version: string } | null {
  const version = obs?.version?.obs;
  if (!obs?.available || !version) return null;
  if (obs.status === "waiting" && obs.problem?.code === "too-old") return { kind: "too-old", version };
  const major = Number.parseInt(version, 10);
  if (obs.status !== "connected" || !obs.versionWarning || !Number.isInteger(major)) return null;
  return { kind: "older", major, version, asked: carryOnWithObs !== major };
}

/** X-01 "OBS not found" (and OBS's other connection problems). Null while connected, connecting, switched off, or after "Not now". */
export function obsDownLook(obs: ObsWindowState | null, facts: WorkingFacts | null = null): (ConnectionCardLook & { closed: boolean; tooOld: boolean }) | null {
  if (!obs?.available || obs.status !== "waiting" || !obs.problem) return null;
  const closed = obs.problem.code === "not-running";
  const port = obs.connection?.port;
  return {
    key: "obs-down",
    icon: "obs",
    title: closed ? "ShowSteward can't find OBS" : obs.problem.message,
    text: closed
      ? "OBS looks closed, or it closed a moment ago. Alerts need OBS open to reach your stream. ShowSteward will connect by itself as soon as OBS is running."
      : obs.problem.fix,
    // Chat, commands and moderation go through Twitch, so they are named only while it is reached.
    works: facts && chatWorks(facts) ? ["Chat", "Commands", "Moderation"] : [],
    details: [`obs-websocket at 127.0.0.1:${port ?? 4455}`, obs.problem.code, obs.version ? `OBS ${obs.version.obs} last seen` : null]
      .filter(Boolean)
      .join(" · "),
    closed,
    tooOld: obs.problem.code === "too-old",
  };
}

// ------------------------------------------------------------ X-05 and X-13

/**
 * X-05's banner and dialog: the scenes the overlay went missing from. Null when none. With a source for
 * each layout (decision 61, `perLayout`) a layout's source missing from its scene is X-20's, which the
 * dashboard's warnings (D-18) and Connections › OBS (S-05) show, so this gives nothing.
 */
export function missingLook(check: ObsSourceCheck | null, perLayout = false): { title: string; text: string; scenes: string[] } | null {
  if (perLayout || !check?.connected || check.missing.length === 0 || !check.overlay) return null;
  const name = check.overlay.status === "missing" ? "ShowSteward Overlay" : check.overlay.name;
  const scenes = check.missing.map((s) => s.sceneName);
  const where = scenes.length === 1 ? `the scene "${scenes[0]}"` : `${scenes.length} scenes`;
  return {
    title: check.overlay.status === "missing" ? `${name} is missing from OBS` : `${name} is missing from ${where}`,
    text: "Alerts can't reach your stream there until it's back.",
    scenes,
  };
}

/** The steps "Put it back" will take, in X-05's words. */
export function putBackSteps(check: ObsSourceCheck, scenes: readonly string[]): string[] {
  const list = scenes.map((s) => `"${s}"`).join(", ");
  const steps: string[] = [];
  if (check.overlay?.status === "missing") steps.push(`Add a browser source called ShowSteward Overlay to ${list}`);
  else steps.push(`Add ${check.overlay?.name ?? "ShowSteward Overlay"} to ${list}`);
  steps.push("Point it at ShowSteward and size it to your OBS canvas");
  steps.push("Put it on top of the scene and lock it, so it isn't moved by accident");
  return steps;
}

export type MovedLook =
  | { kind: "fixed"; title: string; text: string; details: string }
  | { kind: "not-fixed"; title: string; text: string; works: string[]; details: string; obsClosed: boolean; foot: string };

/**
 * X-13: the overlay server could not have its usual address and took another. Fixed: ShowSteward
 * pointed its source at the new one. Not fixed: OBS is not connected, so the source still points
 * at the old one. With a source for each layout (decision 61) every one of them is updated, and
 * ShowSteward Music with them. `facts`: what works now; without them nothing is named as working.
 */
export function movedLook(
  status: AppStatus | null,
  check: ObsSourceCheck | null,
  obs: ObsWindowState | null,
  layouts: Pick<OverlayLayoutsState, "layouts" | "scenes" | "perLayout"> | null = null,
  facts: WorkingFacts | null = null,
): MovedLook | null {
  const overlay = status?.overlay;
  if (!overlay?.moved) return null;
  const details = `127.0.0.1:${overlay.requestedPort} in use · now on 127.0.0.1:${overlay.port}`;
  const many = layouts?.perLayout === true;
  const count = overlaySourceCount(layouts);
  const yours = `your ${count} overlay ${count === 1 ? "source" : "sources"} and ShowSteward Music`;
  if (check?.repaired) {
    return {
      kind: "fixed",
      title: "Something else is using the address ShowSteward needs",
      text: many
        ? "ShowSteward picked another one and updated all its OBS sources, one for each overlay layout and one for music, to match. Everything is working, and there is nothing for you to do."
        : "ShowSteward picked another one and updated the ShowSteward Overlay source in OBS to match. Everything is working, and there is nothing for you to do.",
      details: many
        ? `${details} · ${count} overlay ${count === 1 ? "source" : "sources"} and ShowSteward Music updated`
        : `${details} · ShowSteward Overlay updated`,
    };
  }
  // Connected and nothing to repair: the source already points at the new address, or there is no source yet.
  if (check?.connected && check.overlay?.status !== "needs-repair") return null;
  if (!obs?.available) return null;
  const obsClosed = obs.status !== "connected";
  // The overlays and music are what this is about: chat and commands go through Twitch.
  const works = facts && chatWorks(facts) ? ["Chat", "Commands"] : [];
  if (many)
    return {
      kind: "not-fixed",
      title: "Something else is using the address ShowSteward needs",
      text: obsClosed
        ? "ShowSteward picked another one, but OBS is closed so its sources still point at the old one. Until that is fixed, overlays and music will not show in OBS."
        : "ShowSteward picked another one, but could not update its sources in OBS, so they still point at the old one. Until that is fixed, overlays and music will not show in OBS.",
      works,
      details: `${details} · ${obsClosed ? "OBS not running" : "OBS connected"}, ${count + 1} browser sources not updated`,
      obsClosed,
      foot: obsClosed ? `"Fix it" opens OBS and updates ${yours}.` : `"Fix it" updates ${yours}.`,
    };
  return {
    kind: "not-fixed",
    title: "Something else is using the address ShowSteward needs",
    text: obsClosed
      ? "ShowSteward picked another one, but OBS is closed so its source still points at the old one. Until that is fixed, overlays will not show in OBS."
      : "ShowSteward picked another one, but could not update its source in OBS, so it still points at the old one. Until that is fixed, overlays will not show in OBS.",
    works,
    details: `${details} · ${obsClosed ? "OBS not connected" : "OBS connected"}, ShowSteward Overlay not updated`,
    obsClosed,
    foot: obsClosed ? '"Fix it" opens OBS; ShowSteward updates ShowSteward Overlay as soon as it connects.' : '"Fix it" updates ShowSteward Overlay.',
  };
}

// ------------------------------------------------------------ S-05 and "Put it back"

/** What obs.ensureSources answers, in one line: done, or the Core's own words for what went wrong. */
export function ensureWords(
  result: {
    ok: boolean;
    error: string | null;
    changed: boolean;
    source: { outcome: string; message: string | null } | null;
    scenes: readonly { outcome: string; message: string | null }[];
  },
  done: string,
): { ok: true; title: string } | { ok: false; problem: string } {
  const failed = result.scenes.find((s) => s.outcome === "failed" || s.outcome === "scene-missing" || s.outcome === "skipped");
  const problem =
    result.error ?? (result.source?.outcome === "failed" || result.source?.outcome === "not-created" ? result.source.message : null) ?? failed?.message ?? null;
  if (problem || !result.ok) return { ok: false, problem: problem ?? "OBS did not accept the change." };
  return { ok: true, title: result.changed ? done : "Nothing to change. ShowSteward's source was already in place." };
}

/** S-05's chip for the overlay source. */
export function overlayChip(check: ObsSourceCheck | null): { tone: "good" | "warn" | "bad" | "neutral"; label: string } {
  if (!check?.connected || !check.overlay) return { tone: "neutral", label: check?.connected === false ? "OBS not connected" : "Not checked yet" };
  switch (check.overlay.status) {
    case "missing":
      return { tone: "warn", label: "Not in OBS" };
    case "name-taken":
      return { tone: "bad", label: "Name taken" };
    case "needs-repair":
      return { tone: "warn", label: "Needs repair" };
    case "ok":
      if (check.missing.length > 0) return { tone: "warn", label: `Missing from ${check.missing.length} ${check.missing.length === 1 ? "scene" : "scenes"}` };
      if (check.inScenes.length === 0) return { tone: "warn", label: "Not in a scene" };
      if ((check.hidden ?? []).length === check.inScenes.length) return { tone: "warn", label: "Hidden in OBS" };
      return { tone: "good", label: "Healthy" };
  }
}

/** A scene that lost the overlay, and the source it should have. */
export interface LostScene {
  sceneName: string;
  sceneUuid: string;
  source: string;
}

/**
 * The scenes that lost their overlay. With a source for each layout (decision 61) X-20 judges them, as S-05 does: each by
 * its own layout's source, without the scenes left without one on purpose. Before that, all by the one shared source.
 */
export function lostScenes(check: ObsSourceCheck | null, layouts: OverlayLayoutsState | null): LostScene[] {
  if (!check?.connected || !check.overlay) return [];
  if (layouts?.perLayout && layouts.obsOpen)
    return layoutProblems(layouts).flatMap((p) =>
      p.kind === "taken-out" ? [{ sceneName: p.scene.name, sceneUuid: p.scene.uuid, source: sourceOf(p.layout) }] : [],
    );
  const source = check.overlay.name;
  return check.missing.map(({ sceneName, sceneUuid }) => ({ sceneName, sceneUuid, source }));
}

/** The count beside OBS in the Studio's sidebar (S-01): one for a source that needs putting right, and one for each scene that lost its overlay. */
export function obsAttention(check: ObsSourceCheck | null, layouts: OverlayLayoutsState | null): number {
  if (!check?.connected || !check.overlay) return 0;
  const lost = lostScenes(check, layouts).length;
  // A source that is in OBS no more was taken out of those scenes: that is one thing to put right, not two.
  if (check.overlay.status === "missing") return Math.max(1, lost);
  return (check.overlay.status === "ok" ? 0 : 1) + lost;
}
