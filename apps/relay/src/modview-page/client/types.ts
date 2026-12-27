/**
 * The page's state, and what a screen may ask the page to do. Screens draw from `Model` and change things only
 * through `Ctl`, so every change to the Core goes the one way (sealed "act" and "ask" frames) and every Twitch call
 * the other (twitch.ts or the window's `call`).
 */
import type { ModKeyPair } from "@showsteward/protocol/modview-crypto";
import type {
  ModAction,
  ModAppFrame,
  ModAsk,
  ModChatLine,
  ModCopy,
  ModLevel,
  ModTick,
  ModView,
  ModViewData,
  ModWho,
  MvChannel,
  MvSession,
} from "@showsteward/protocol/modview";
import type { Area, OfflineArea } from "./areas.js";
import type { Child } from "./dom.js";
import type { IconName } from "./icons.js";
import type { PageOptions } from "./options.js";
import type { ModCall } from "./twitch.js";
import type { Refused } from "./words.js";

export type ViewOf<V extends ModView> = Extract<ModViewData, { view: V }>;
export type Views = { [V in ModView]?: ViewOf<V> };

export type Welcome = Extract<ModAppFrame, { t: "welcome" }>;

/** Where the page is in signing in and getting in (MV-01, MV-02, MV-17). */
export type Stage =
  | { kind: "boot" }
  /** MV-01: the link the streamer sent; also /mods before signing in. */
  | { kind: "sign-in"; note: string | null }
  /** MV-01's second screen: back from Twitch, the relay and then the streamer's ShowSteward checking. */
  | { kind: "checking"; name: string | null; modThere: boolean | null }
  /** MV-01's third screen: the first time, the channels and levels. */
  | { kind: "welcome" }
  /** MV-17: showsteward.com/mods. */
  | { kind: "channels" }
  /** MV-02, and MV-10's "taken away while open". */
  | { kind: "refused"; refused: Refused; at: number | null; whileOpen: boolean }
  /** The same browser opened this channel again elsewhere (MODVIEW_CLOSE.replaced). */
  | { kind: "replaced" }
  /** Something stopped signing in (a refusal at Twitch, a relay that said no). */
  | { kind: "failed"; title: string; words: string }
  /** In: MV-03 to MV-16 while ShowSteward answers, MV-09 while it is closed. */
  | { kind: "channel" };

/** MV-10's problems and the Core's refusals, shown where they happen. */
export interface Banner {
  id: string;
  tone: "info" | "warn" | "bad" | "good";
  icon: IconName;
  title: string;
  body: string;
  action?: { label: string; run: () => void } | undefined;
  /** The area it was raised in; null for everywhere. */
  area: Area | OfflineArea | null;
}

/** The live link (MV-09, MV-10). */
export interface LinkState {
  /** "joining": connected, waiting for the streamer's ShowSteward to say who you are (MV-01's second screen). */
  status: "idle" | "connecting" | "joining" | "in" | "lost" | "offline";
  /** The relay can't be reached (MV-10). */
  unreachable: boolean;
  /** The channel's public key, from the relay's hello: what held changes are sealed for (MV-09). */
  channelKey: string | null;
  /** The user id of the channel in the address, from the relay's hello: Twitch vouched for it when the channel was claimed. */
  channelId: string | null;
  appOn: boolean;
}

/** MV-09: the sealed copy and what is held. */
export interface Offline {
  loaded: boolean;
  copy: ModCopy | null;
  /** No copy for this device yet (it was never used while ShowSteward was on), or it couldn't be opened. */
  copyMissing: boolean;
  held: { id: string; storedAt: number; words: string | null; at: number | null }[];
  handled: { id: string; at: number; made: boolean; expired: boolean; words: string | null; detail: string | null }[];
  /** Points prepared by name (MV-09: "Add or take away by name"). */
  heldError: string | null;
}

export interface Model {
  options: PageOptions;
  /** MV-18: inside a ShowSteward window. */
  inWindow: boolean;
  channel: string | null;
  area: Area | OfflineArea;
  now: number;
  phone: boolean;
  /** Chat beside everything (1,240 px and wider). */
  wide: boolean;
  stage: Stage;
  session: MvSession | null;
  user: ModWho | null;
  device: ModKeyPair | null;
  /** This device's short id (deviceCheckOf), to compare by eye with S-55 (15-mod-view-security.md). */
  deviceCheck: string | null;
  /** The Twitch access token ended (MV-10): moderating waits for Sign in again. */
  twitchEnded: boolean;
  /** Only those Twitch says this mod mods for. */
  channels: MvChannel[];
  /** Twitch couldn't be asked which those are, so channels that chose this mod may be missing. */
  channelsUnchecked: boolean;
  link: LinkState;
  /** From the welcome frame, kept up to date by "access". */
  level: ModLevel | null;
  ticks: ReadonlySet<ModTick>;
  welcome: Welcome | null;
  views: Views;
  chat: ModChatLine[];
  banners: Banner[];
  sheet: { key: string; draw: () => Child } | null;
  /** The channel switcher's menu on a computer (MV-17). */
  menu: boolean;
  toast: string | null;
  offline: Offline;
  /** Drafts, by input key: what was typed survives every redraw (lesson 4). */
  drafts: Map<string, string>;
  /** Small per-screen choices: segments, the open record, the wheel being changed. */
  ui: Map<string, unknown>;
}

export interface Ctl {
  readonly m: Model;
  redraw(): void;
  go(area: Area | OfflineArea): void;
  /** A change, sealed for the Core. Resolves with whether it was done; refusals become banners (MV-10). */
  act(action: ModAction): Promise<boolean>;
  /** A question; null when it was refused, didn't pass its schema, or the link went. */
  ask<T>(ask: ModAsk): Promise<T | null>;
  /** Moderating on Twitch as the mod, then the matching did.* report. */
  twitch(call: ModCall, report: ModAction | null, done: string): Promise<boolean>;
  /** MV-09: a change held for the next start. */
  hold(action: ModAction): Promise<boolean>;
  withdraw(id: string): Promise<void>;
  openSheet(key: string, draw: () => Child): void;
  closeSheet(): void;
  toast(words: string): void;
  draft(key: string, initial: string): string;
  setDraft(key: string, value: string): void;
  dropDrafts(prefix: string): void;
  ui<T>(key: string, initial: T): T;
  setUi(key: string, value: unknown): void;
  banner(banner: Omit<Banner, "id" | "area"> & { area?: Banner["area"] }): void;
  dismiss(id: string): void;
  signIn(forceVerify: boolean): void;
  signOut(): Promise<void>;
  openChannel(login: string | null): void;
  tryAgain(): void;
  openTwitchMod(): string;
}
