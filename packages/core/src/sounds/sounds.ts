/**
 * Sounds (S-56 to S-59, O-30, O-31, D-54, SP-01; decision record 66): sounds and short videos viewers play by
 * typing `#name` at the start of a chat message.
 *
 * - A message plays a sound when it starts with # and the name of a sound that is on (any capitals); anything after
 *   the name is ignored. Everyone can play every sound. Turned away without a reply: Sounds off, the sound waiting
 *   between plays, too many from chat waiting (S-58), off stream with "Only while I'm live". Only a price that can't
 *   be paid is answered, with the sound's can't-afford line, as for commands. The price is taken only once the sound
 *   goes into the queue.
 * - Sounds wait their turn in the Alerts lane (ruleId `sound-<id>`, eventType SOUNDS_PLAY_EVENT), so pausing,
 *   skipping, clearing and Replay work on them as on alerts. One taken out, cleared, not shown, or dropped by
 *   "Catch up in one" gives its points back and refunds its reward.
 * - A sound's channel point reward plays it whatever its wait and however many are waiting (Twitch has taken the
 *   points); it is marked done once played and refunded when it can't play, also while the reward is still on Twitch
 *   after it was switched off here or its sound was deleted. Its Channel reward alert doesn't play.
 * - On its turn: the small alert and the sound go to the layout on air (SOUNDS_FEED_EVENTS.play), a video's picture
 *   to its Sounds widget if it has one; the music is lowered while it plays when S-58 says so. Activity gets a line
 *   when it plays, not when it was typed.
 * - `#sounds` answers with the list page's link; while the page is off, or the relay doesn't carry it, with the names of
 *   the sounds the page would list.
 * - Commands whose only step played a sound become sounds once, the first time this version starts (S-56-moved).
 *
 * Test events do nothing. A pretend viewer's #name (a rehearsal, D-47) plays as a test: free, not counted.
 */
import { randomUUID } from "node:crypto";
import {
  builtInSound,
  SOUND_ALERT_MS,
  SOUND_NAME,
  SOUND_REWARD_COST,
  soundPriceLine,
  soundRewardTitle,
  SOUND_STARTER_GROUPS,
  SOUNDS_FEED_EVENTS,
  SOUNDS_LIMITS,
  soundsPageAddress,
  SOUNDS_PAGE_PICTURE,
  SOUNDS_PLAY_EVENT,
  SOUNDS_WORD,
  type Asset,
  type ChatCommandMessage,
  type CommandPermissionLevel,
  type Sound,
  type SoundFileFacts,
  type SoundInput,
  type SoundMark,
  type SoundsNameCheck,
  type SoundsPageList,
  type SoundsPlayPayload,
  type SoundsResult,
  type SoundsSettings,
  type SoundsState,
  type SoundStarter,
  type SoundView,
  type StreamEvent,
} from "@showsteward/protocol";
import { STARTER_SOUNDS, starterAssetId, type StarterSound } from "../assets/index.js";
import type { CommandWords } from "../commands/index.js";
import { payloadOf, personOf, type DeliveryMeta, type EventBus } from "../engine/index.js";
import { createDelivery, NOT_SHOWN_REASON } from "../overlay-server/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import type { PlayAnswer, PlayRequest } from "../scheduler/index.js";
import { useEvenUnsaved, type Settings } from "../settings/index.js";
import { newestLeft, soundPlaysArea, soundsArea, soundsPageArea, type SoundsData } from "./area.js";
import type { SoundsPageOutcome } from "./page-client.js";

/** Who played a sound, as Activity and the small alert name them. */
export interface SoundsWho {
  id: string;
  login: string;
  name: string;
}

/** The sound's reward on Twitch, made by ShowSteward through the rewards module (S-14, S-15). */
export interface SoundRewardsPort {
  /** Makes a reward that waits in Twitch's queue (so it can be refunded); its id. Throws in plain words. */
  make(fields: { title: string; cost: number; paused: boolean }): Promise<string>;
  /** Changes it, leaving the rest as it is on Twitch. Throws in plain words. */
  change(id: string, fields: { title?: string; cost?: number; paused?: boolean }): Promise<void>;
  remove(id: string): Promise<void>;
  /** The streamer has given this reward a rule of its own. */
  used(id: string): boolean;
  /** Marks a redemption done ("fulfilled") or refunds it ("canceled"). */
  resolve(rewardId: string, redemptionId: string, status: "fulfilled" | "canceled"): Promise<void>;
}

/** The list page on the relay (SP-01). */
export interface SoundsPagePort {
  send(list: SoundsPageList): Promise<SoundsPageOutcome>;
  drop(): Promise<SoundsPageOutcome>;
}

/** The commands a sound may come from (S-13 "Make it a sound", S-56-moved). */
export interface SoundsCommandsPort {
  list(): ChatCommandMessage[];
  remove(id: string): Promise<void>;
}

export interface SoundsDeps {
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /** The scheduler's request: sounds wait in the Alerts lane. */
  requestPlay: (play: PlayRequest) => Promise<PlayAnswer>;
  /** Where a waiting play is in the alert queue (1 is next), by its event's id; null when it isn't waiting. */
  placeOf?: (eventId: string) => number | null;
  /** Publishes a feed event to the layout on air. Its answer says how many pages got it (`{ ok, value }`). */
  publish(type: string, payload: unknown): unknown;
  /** Why viewers can't hear a sound now (the overlay is hidden, the scene has none); null when they can. */
  cannotShow(): string | null;
  /** The same for Test, with what to do about it. */
  notOnStream(): string | null;
  /** Each layout, whether it has a Sounds widget and where, and whether it is on air. */
  layouts(): SoundsState["layouts"];
  /** A file in the media library (the streamer's or a built-in one); null when it isn't there. */
  asset(id: string): Promise<Asset | null>;
  /** Whether a video has a sound in it; null when that can't be told. */
  hasAudio?(assetId: string): Promise<boolean | null>;
  /** Viewer points (decision record 60), for a sound's price. */
  points?: {
    on(): boolean;
    currency(id: string): { name: string } | null;
    take(who: SoundsWho, currency: string, amount: number): { ok: true; left: number } | { ok: false; balance: number };
    /** The channel whose balances `take` reaches now (PointsWallet.bookOwner). */
    bookOwner(): string | null;
    /** Gives a price back into the balances it was taken from, now or once that channel is signed in again (Games.refundPrice). */
    refund(paid: { who: SoundsWho; currency: string; amount: number; channel: string | null }): "now" | "later";
    /** Says the can't-afford line in chat. */
    short(price: { amount: number; currency: string; short: string }, event: StreamEvent): void;
  };
  /** Whether the channel is live; null when not known. */
  live(): boolean | null;
  /** The signed-in channel, for the list page's address. */
  streamer(): { login: string; displayName: string } | null;
  /** Calls back whenever that may have changed. */
  watchChannel?(listener: () => void): () => void;
  /**
   * SP-01: the signed-in channel's picture address on Twitch (Get Users' profile_image_url); null when Twitch gave none
   * or couldn't be asked. Only an address on Twitch's picture server (SOUNDS_PAGE_PICTURE) is ever sent.
   */
  streamerPicture?(): Promise<string | null>;
  /** Answers in chat (#sounds), in its turn among chat messages. `typed`: the streamer's own line, not filled in. */
  reply(text: string, replyTo: string | null, rehearsal: boolean, typed: string): Promise<void>;
  /** Lowers the music under a key while a sound plays, and brings it back. */
  duck?(key: string): void;
  restore?(key: string): void;
  /** Activity's lines. */
  note?(line: { words: (string | [string])[]; eventId?: string | null; group?: "alerts" | "system"; test?: boolean; warn?: boolean; person?: SoundsWho }): void;
  rewards?: SoundRewardsPort;
  page?: SoundsPagePort;
  /** Whether the relay carrying the list page is online (RELAY_ONLINE, or a test relay). */
  pageOnline(): boolean;
  commands?: SoundsCommandsPort;
  /** Every command word in use, for names that would muddle chat. */
  words?: Pick<CommandWords, "owner">;
  /** Waits `ms`; false when `signal` fired first. Default: a timer. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<boolean>;
  clock: Clock;
  logger: Logger;
  newId?: () => string;
}

export interface Sounds {
  state(): SoundsState;
  marks(): { marks: SoundMark[] };
  save(params: { sound: SoundInput; fromCommand?: string | undefined }): Promise<SoundsResult>;
  setOn(id: string, on: boolean): Promise<SoundsResult>;
  remove(id: string): Promise<SoundsResult>;
  duplicate(id: string): Promise<SoundsResult>;
  sendReward(id: string): Promise<SoundsResult>;
  saveSettings(settings: SoundsSettings): Promise<SoundsResult>;
  setPage(on: boolean): Promise<SoundsResult>;
  sendPage(): Promise<SoundsResult>;
  dismissMoved(): Promise<SoundsResult>;
  checkName(params: { name: string; id?: string | undefined; command?: string | undefined }): SoundsNameCheck;
  fileFacts(asset: string): Promise<SoundFileFacts>;
  starters(): { starters: SoundStarter[] };
  addStarters(names: readonly string[]): Promise<SoundsResult>;
  test(id?: string): Promise<{ ok: boolean; message: string }>;
  /** Replay from Activity or the queue: back in the queue as it was played, free and whatever its wait. */
  replay(
    ruleId: string,
    event: StreamEvent,
    options?: { /** Says Test on stream: a rehearsal's, after it has ended. */ tag?: boolean },
  ): { ruleId: string; fired: true; runId: string } | { ruleId: string; fired: false; reason: string };
  /** "Catch up in one" (D-28): drops the held sounds, giving their points back. How many. */
  dropHeld(): number;
  /** The sound a reward plays, for S-14 and S-15 ("Plays the sound #name"). */
  soundFor(rewardId: string): { id: string; name: string } | null;
  /** The sound that plays instead of the Channel reward alert for this redemption ("#drumroll"); null for others. */
  playsInstead(event: StreamEvent): string | null;
  /** The alert queue moved: the places in the chat marks follow. */
  queueChanged(): void;
  /** The overlay layouts may have changed: which of them has a Sounds widget is in the state. */
  layoutsChanged(): void;
  /** The assets sounds use (lesson 25). */
  usage(): { asset: string; id: string; name: string }[];
  /** Moves commands that only played a sound, once. Call after the commands have loaded. */
  moveCommands(): Promise<void>;
  subscribe(listener: (state: SoundsState) => void): () => void;
  subscribeMarks(listener: (marks: { marks: SoundMark[] }) => void): () => void;
  /** Listens to chat and redemptions, and sends the list page. Returns a function that stops (and gives back what waits). */
  start(): () => void;
}

/** "Air Horn (2).wav" becomes "air-horn-2": a sound's name from a file's or a command's. */
export function soundNameFrom(text: string): string {
  const base = text.replace(/\.[a-z0-9]{1,5}$/i, "");
  const name = base
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SOUNDS_LIMITS.name)
    .replace(/-+$/, "");
  return name || "sound";
}

/** The first name not in `taken`: the name itself, else name-2, name-3 and so on, kept to 25. */
export function freeSoundName(name: string, taken: (n: string) => boolean): string {
  if (!taken(name)) return name;
  for (let n = 2; n < 10_000; n++) {
    const end = `-${n}`;
    const next = `${name.slice(0, SOUNDS_LIMITS.name - end.length).replace(/-+$/, "")}${end}`;
    if (!taken(next)) return next;
  }
  return name;
}

/** The name a message plays: `#name` at its very start, in any capitals, with anything after it ignored. */
export function soundNameInMessage(text: string): string | null {
  const found = /^#([A-Za-z0-9-]{1,25})(?![A-Za-z0-9-])/.exec(text.trimStart());
  return found ? found[1]!.toLowerCase() : null;
}

/** {user}, {sound}, {count} and {link} filled in; other braces are left as written. */
export function fillSoundWords(template: string, values: Record<string, string>): string {
  return template.replace(/\{(user|sound|count|link)\}/g, (all, key: string) => values[key] ?? all);
}

/** A chat message at most. */
const CHAT_MOST = 500;

/** "#bonk, #yeet, #airhorn and 12 more": as many as `room` characters hold, in the list's order. */
export function soundNamesInChat(names: readonly string[], room: number): string {
  for (let shown = names.length; shown > 0; shown--) {
    const left = names.length - shown;
    const line =
      names
        .slice(0, shown)
        .map((n) => `#${n}`)
        .join(", ") + (left > 0 ? ` and ${left} more` : "");
    if (line.length <= room) return line;
  }
  return "";
}

const megabytes = (bytes: number): string => `${Math.max(1, Math.round(bytes / (1024 * 1024)))} MB`;
const plural = (n: number, one: string, many: string): string => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const listWords = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;

const PERMISSION_WORDS: Record<Exclude<CommandPermissionLevel, "everyone">, string> = {
  followers: "Followers",
  subscribers: "Subs",
  vips: "VIPs",
  moderators: "Mods",
  broadcaster: "you only",
};

/** How long a part may play: 30 seconds for a sound, 15 for a video. */
export const partMostMs = (kind: Sound["kind"]): number => (kind === "video" ? SOUNDS_LIMITS.videoMs : SOUNDS_LIMITS.soundMs);

/** The list page lists the sounds that are on, free and played by typing #. */
export const listedOnPage = (sound: Sound): boolean => sound.on && sound.chat && !sound.price.on;

/** One play on its way: waiting its turn, or playing. */
interface Play {
  key: string;
  sound: Sound;
  event: StreamEvent;
  who: SoundsWho | null;
  via: "chat" | "reward" | "replay";
  /** Points taken for it, to give back, and the channel whose balances they came from. */
  paid: { currency: string; amount: number; channel: string | null } | null;
  /** The redemption that paid for it, to mark done or refund. */
  redemption: { rewardId: string; redemptionId: string; title: string; cost: number } | null;
  messageId: string | null;
  test: boolean;
  replay: boolean;
  controller: AbortController;
  playing: boolean;
  /** An overlay page has it: until then what was paid for it can go back. */
  shown: boolean;
  /** Dropped by "Catch up in one". */
  dropped: boolean;
  /** Twitch wouldn't give its redemption's points back. */
  notGivenBack: boolean;
  /** Settles once it has played, or what was paid for it has gone back. */
  over: Promise<void>;
}

/** From this many times in a row that the relay says "too many", the list page is shown as maybe out of date. */
const PAGE_BUSY_SHOWN = 3;

const sleepFor = (ms: number, signal: AbortSignal): Promise<boolean> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve(true);
    }, ms);
    const stop = (): void => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", stop, { once: true });
  });

export function createSounds(deps: SoundsDeps): Sounds {
  const log = deps.logger.child("sounds");
  const steady = steadyNow(deps.clock);
  const now = (): number => deps.clock.now().getTime();
  const newId = deps.newId ?? (() => randomUUID().replace(/-/g, "").slice(0, 12));
  const sleep = deps.sleep ?? sleepFor;
  const deliver = createDelivery(now);
  const listeners = new Set<(state: SoundsState) => void>();
  const markListeners = new Set<(marks: { marks: SoundMark[] }) => void>();

  /** Plays waiting or playing, by key. */
  const plays = new Map<string, Play>();
  /** Sounds whose reward is being deleted, with them or by itself: what is redeemed meanwhile is given back, and waited for, before it goes. */
  const leaving = new Map<string, Promise<boolean>[]>();
  /** When each sound last went into the queue from chat (steady ms), for its wait. */
  const lastQueued = new Map<string, number>();
  let answeredAt: number | null = null;
  /** Newest first. */
  let marks: SoundMark[] = [];
  /** Files that aren't in the media library, found when the sounds were last checked. */
  const gone = new Set<string>();
  let pageProblem: string | null = null;
  let pageTimer: ReturnType<typeof setTimeout> | null = null;
  /** Counts what was asked of the list page: only the newest is sent, and the ones it overtook answer with its outcome. */
  let pageAsk = 0;
  let pageNewest: Promise<SoundsResult> | null = null;
  /** Times in a row the relay has said "too many": shown only from PAGE_BUSY_SHOWN on, and sent again by itself meanwhile. */
  let pageBusy = 0;
  /** The switch on the page is being saved: what it asks for is sent, and answered, once it is. */
  let pageSwitching = false;
  /** What the switch last said; read in start(), as the settings are not open yet here. */
  let pageWasOn = false;
  let started = false;

  const data = (): SoundsData => deps.settings.get(soundsArea);
  const settings = (): SoundsSettings => data().settings;
  const sounds = (): Sound[] => data().sounds;
  const byId = (id: string): Sound | undefined => sounds().find((s) => s.id === id);
  const byName = (name: string): Sound | undefined => sounds().find((s) => s.name === name);
  const playsOf = (id: string) => deps.settings.get(soundPlaysArea).plays[id] ?? { count: 0, lastBy: null, lastAt: null };

  const rewardSig = (s: Sound): string => `${s.reward.title}|${s.reward.cost}`;
  const rewardSent = (s: Sound, d: SoundsData): boolean => (s.reward.on ? s.reward.id !== null && d.sent[s.id] === rewardSig(s) : s.reward.id === null);

  function problemOf(s: Sound): string | null {
    if (gone.has(s.asset)) return "The file is no longer in your media library. Choose it again.";
    return null;
  }

  function pageState(): SoundsState["page"] {
    const login = deps.streamer()?.login ?? null;
    return {
      on: deps.settings.get(soundsPageArea).on,
      available: deps.pageOnline(),
      address: login ? soundsPageAddress(login) : null,
      listed: sounds().filter(listedOnPage).length,
      problem: pageProblem,
    };
  }

  function state(): SoundsState {
    const d = data();
    const views: SoundView[] = d.sounds.map((sound) => {
      const p = playsOf(sound.id);
      return {
        sound,
        plays: p.count,
        last: p.lastBy !== null && p.lastAt !== null ? { by: p.lastBy, at: p.lastAt } : null,
        problem: problemOf(sound),
        rewardSent: rewardSent(sound, d),
      };
    });
    const live = deps.live();
    return {
      settings: d.settings,
      sounds: views,
      page: pageState(),
      moved: d.moved,
      layouts: deps.layouts().slice(0, 50),
      starters: {
        added: STARTER_SOUNDS.filter((s) => d.sounds.some((o) => o.origin.kind === "starter" && o.origin.name === s.name)).length,
        all: STARTER_SOUNDS.length,
      },
      live,
    };
  }

  let lastLayouts = "";
  const notify = (): void => {
    const s = state();
    for (const listener of [...listeners]) listener(s);
  };
  const result = (id: string | null, message: string): SoundsResult => ({ ok: true, state: state(), id, message });
  const refused = (reason: string): SoundsResult => ({ ok: false, state: state(), reason });

  /** What to say when the disk wouldn't take it, or null: it is in use all the same. */
  function write(change: (d: SoundsData) => SoundsData): Promise<string | null> {
    return useEvenUnsaved(deps.settings.set(soundsArea, change(data())), (unsaved) => {
      notify();
      return unsaved;
    });
  }

  // ---------------------------------------------------------------- marks (D-05)

  function publishMarks(): void {
    const view = { marks: marks.slice(0, SOUNDS_LIMITS.marks) };
    for (const listener of [...markListeners]) listener(view);
  }
  function mark(messageId: string | null, name: string, m: Omit<SoundMark, "messageId" | "name">): void {
    if (!messageId) return;
    marks = [{ messageId: messageId.slice(0, 64), name, ...m }, ...marks.filter((x) => x.messageId !== messageId)].slice(0, SOUNDS_LIMITS.marks);
    publishMarks();
  }
  const placeOf = (play: Play): number | null => deps.placeOf?.(play.event.id) ?? null;

  // ---------------------------------------------------------------- names

  function nameTaken(name: string, except?: { id?: string | undefined; command?: string | undefined }): boolean {
    if (name === SOUNDS_WORD) return true;
    if (sounds().some((s) => s.name === name && s.id !== except?.id)) return true;
    const owner = deps.words?.owner(name, { kinds: ["command", "rule"] });
    return owner !== null && owner !== undefined && owner.id !== except?.command;
  }

  function checkName(params: { name: string; id?: string | undefined; command?: string | undefined }): SoundsNameCheck {
    const raw = params.name.trim().replace(/^#/, "");
    const none: SoundsNameCheck = { problem: null, clash: null, command: null, suggest: null };
    if (raw === "") return { ...none, problem: "Write a name: letters, numbers and dashes, up to 25." };
    const name = raw.toLowerCase();
    if (!SOUND_NAME.test(name)) {
      const suggest = soundNameFrom(raw);
      if (name.length > SOUNDS_LIMITS.name && /^[a-z0-9-]+$/.test(name))
        return {
          ...none,
          problem: `Up to ${SOUNDS_LIMITS.name} letters, numbers and dashes: this has ${name.length}.`,
          suggest: freeSoundName(suggest, (n) => nameTaken(n, params)),
        };
      const odd = [...new Set([...raw].filter((c) => !/[A-Za-z0-9-]/.test(c)))].map((c) => (c === " " ? "a space" : /\s/.test(c) ? "a gap" : `a ${c}`));
      return {
        ...none,
        problem: `Only letters, numbers and dashes: "${raw.slice(0, 40)}" has ${listWords(odd.slice(0, 3))}. #${freeSoundName(suggest, (n) => nameTaken(n, params))} would work.`,
        suggest: freeSoundName(suggest, (n) => nameTaken(n, params)),
      };
    }
    if (name === SOUNDS_WORD) return { ...none, problem: "#sounds is ShowSteward's own: it answers with the link to your list of sounds." };
    const other = sounds().find((s) => s.name === name && s.id !== params.id);
    if (other)
      return {
        ...none,
        problem: `Another sound is called #${name}. Choose another name, or open #${name}.`,
        clash: other.id,
        suggest: freeSoundName(name, (n) => nameTaken(n, params)),
      };
    const owner = deps.words?.owner(name, { kinds: ["command", "rule"] });
    if (owner && owner.id !== params.command) {
      const word = owner.name.startsWith("!") ? owner.name : `!${name}`;
      return {
        ...none,
        problem: `There's a command called ${word}. A sound and a command with one name would muddle chat, so choose another name, or rename ${word}.`,
        command: owner.id,
        suggest: freeSoundName(name, (n) => nameTaken(n, params)),
      };
    }
    return none;
  }

  // ---------------------------------------------------------------- files

  async function checkFiles(): Promise<void> {
    const assets = [...new Set(sounds().map((s) => s.asset))];
    let changed = false;
    for (const asset of assets) {
      const there = (await deps.asset(asset).catch(() => null)) !== null;
      if (there === gone.has(asset)) {
        if (there) gone.delete(asset);
        else gone.add(asset);
        changed = true;
      }
    }
    if (changed) notify();
  }

  async function fileFacts(assetId: string): Promise<SoundFileFacts> {
    const a = await deps.asset(assetId);
    if (!a) throw new Error("That file is no longer in your media library. Choose another.");
    const kind = a.kind === "sound" ? "sound" : a.kind === "video" ? "video" : null;
    const name = freeSoundName(soundNameFrom(a.name), (n) => nameTaken(n));
    const facts: SoundFileFacts = {
      asset: a.id,
      fileName: a.name.slice(0, SOUNDS_LIMITS.fileName),
      kind,
      durationMs: a.durationMs,
      bytes: a.bytes,
      width: a.width,
      height: a.height,
      refused: null,
      trimmed: null,
      name,
    };
    if (!kind) return { ...facts, refused: { title: "This file isn't a sound or a video", text: "Choose a sound file, or a video with sound." } };
    const most = kind === "video" ? SOUNDS_LIMITS.videoBytes : SOUNDS_LIMITS.soundBytes;
    if (a.bytes > most) {
      const what = kind === "video" ? "video" : "sound";
      return {
        ...facts,
        refused: {
          title: `This ${what} is too big to use: ${megabytes(a.bytes)}`,
          text: `A ${what} can be up to ${megabytes(most)}, so the overlay has it ready the moment it's its turn. Choose a shorter or smaller copy.`,
        },
      };
    }
    if (kind === "video" && a.width !== null && a.height !== null) {
      const long = Math.max(a.width, a.height);
      const short = Math.min(a.width, a.height);
      if (long > SOUNDS_LIMITS.videoWidth || short > SOUNDS_LIMITS.videoHeight)
        return {
          ...facts,
          refused: { title: `This video is ${a.width} × ${a.height}`, text: "A video can be up to 1920 × 1080. Choose a smaller copy." },
        };
    }
    if (kind === "video" && (await deps.hasAudio?.(a.id).catch(() => null)) === false)
      return { ...facts, refused: { title: "This video has no sound", text: "A sound needs something to hear. Choose a video with sound, or a sound file." } };
    const mostMs = partMostMs(kind);
    if (a.durationMs !== null && a.durationMs > mostMs) {
      const what = kind === "video" ? "video" : "sound";
      return {
        ...facts,
        trimmed: {
          title: `This ${what} is ${Math.round(a.durationMs / 1000)} seconds long`,
          text: `A ${what} plays up to ${mostMs / 1000} seconds, so the first ${mostMs / 1000} are chosen. Drag the handles to play another part.`,
        },
      };
    }
    return facts;
  }

  // ---------------------------------------------------------------- changing sounds

  /** Why a sound as given can't be saved; null when it can. */
  function soundProblem(input: SoundInput, except?: string): string | null {
    const named = checkName({ name: input.name, id: except, command: undefined });
    if (named.problem) return named.problem;
    if (input.endMs <= input.startMs) return "The part that plays must end after it starts.";
    if (input.fileMs > 0 && input.endMs > input.fileMs + 50) return "The part that plays goes past the end of the file. Move the handles.";
    const length = input.endMs - input.startMs;
    if (length < SOUNDS_LIMITS.minPartMs) return "The part that plays is too short to hear. Move the handles apart.";
    const most = partMostMs(input.kind);
    if (length > most + 50) return `A ${input.kind} plays up to ${most / 1000} seconds. Move the handles closer together.`;
    if (input.reward.on && input.reward.title.trim() === "") return "Give the reward a name.";
    return null;
  }

  async function save(params: { sound: SoundInput; fromCommand?: string | undefined }): Promise<SoundsResult> {
    const input = { ...params.sound, name: params.sound.name.trim().replace(/^#/, "").toLowerCase() };
    const existing = input.id ? byId(input.id) : undefined;
    if (input.id && !existing) return refused("That sound has been deleted.");
    if (!existing && sounds().length >= SOUNDS_LIMITS.sounds)
      return refused(`You have ${SOUNDS_LIMITS.sounds} sounds, the most there can be. Delete one first.`);
    const named = checkName({ name: input.name, id: input.id, command: params.fromCommand });
    if (named.problem) return refused(named.problem);
    const problem = soundProblem(input, input.id);
    if (problem && !problem.startsWith("There's a command")) return refused(problem);
    if ((await deps.asset(input.asset).catch(() => null)) === null) return refused("That file is no longer in your media library. Choose another.");
    gone.delete(input.asset);
    const id = existing?.id ?? newId();
    const sound: Sound = {
      ...input,
      id,
      fileName: input.fileName.slice(0, SOUNDS_LIMITS.fileName),
      reward: { ...input.reward, id: existing?.reward.id ?? null, title: input.reward.title.trim() },
      addedAt: existing?.addedAt ?? now(),
    };
    const unsaved = await write((d) => ({ ...d, sounds: existing ? d.sounds.map((s) => (s.id === id ? sound : s)) : [...d.sounds, sound] }));
    let message = existing ? `#${sound.name} saved.` : `#${sound.name} added.`;
    if (params.fromCommand && deps.commands) {
      const word = deps.commands.list().find((c) => c.id === params.fromCommand)?.name;
      try {
        await deps.commands.remove(params.fromCommand);
        if (word) message = `#${sound.name} added, and the command !${word} was deleted.`;
      } catch (err) {
        log.warn("the command made into a sound was not deleted", { error: String(err) });
        message = `#${sound.name} added. The command couldn't be deleted: delete it in Commands.`;
      }
    }
    if (existing && existing.on !== sound.on) void pauseReward(sound);
    if (existing && unsaved) return refused(unsaved);
    return result(id, unsaved ?? message);
  }

  async function setOn(id: string, on: boolean): Promise<SoundsResult> {
    const s = byId(id);
    if (!s) return refused("That sound has been deleted.");
    const unsaved = await write((d) => ({ ...d, sounds: d.sounds.map((x) => (x.id === id ? { ...x, on } : x)) }));
    void pauseReward({ ...s, on });
    if (unsaved) return refused(unsaved);
    return result(id, on ? `#${s.name} is on.` : `#${s.name} is off.`);
  }

  async function remove(id: string): Promise<SoundsResult> {
    const s = byId(id);
    if (!s) return refused("That sound has been deleted.");
    let left = "";
    let stays = s.reward.id;
    let unsaved: string | null = null;
    try {
      const back = await giveBackFirst(id, (play) => play.sound.id === id);
      if (s.reward.id && deps.rewards) {
        if (back)
          try {
            await deps.rewards.remove(s.reward.id);
            stays = null;
          } catch (err) {
            left = " Its reward couldn't be deleted from Twitch: delete it in Channel rewards.";
            log.warn("a sound's reward was not deleted from Twitch", { error: String(err) });
          }
        else
          left =
            " Its reward is still on Twitch, as the points for a redemption that was waiting couldn't be given back: refund it on the dashboard, then delete the reward in Channel rewards.";
      }
      unsaved = await write((d) => {
        const { [id]: _sent, ...sent } = d.sent;
        return { ...d, sounds: d.sounds.filter((x) => x.id !== id), sent, left: stays ? newestLeft({ ...d.left, [stays]: s.name }) : d.left };
      });
    } finally {
      leaving.delete(id);
    }
    const forgot = deps.settings.update(soundPlaysArea, (p) => {
      const { [id]: _gone, ...rest } = p.plays;
      return { plays: rest };
    });
    await useEvenUnsaved(forgot, (too) => (unsaved ??= too));
    return result(null, unsaved ?? `#${s.name} deleted.${left}`);
  }

  async function duplicate(id: string): Promise<SoundsResult> {
    const s = byId(id);
    if (!s) return refused("That sound has been deleted.");
    if (sounds().length >= SOUNDS_LIMITS.sounds) return refused(`You have ${SOUNDS_LIMITS.sounds} sounds, the most there can be. Delete one first.`);
    const name = freeSoundName(s.name, (n) => nameTaken(n));
    const copy: Sound = {
      ...s,
      id: newId(),
      name,
      reward: { on: false, id: null, title: soundRewardTitle(name), cost: s.reward.cost },
      addedAt: now(),
    };
    const unsaved = await write((d) => ({ ...d, sounds: [...d.sounds, copy] }));
    return result(copy.id, unsaved ?? `#${name} added, a copy of #${s.name}.`);
  }

  /** Pauses a sound's reward on Twitch while it or Sounds is off, so nobody pays for a sound that won't play. */
  async function pauseReward(s: Sound): Promise<void> {
    if (!s.reward.on || !s.reward.id || !deps.rewards) return;
    try {
      await deps.rewards.change(s.reward.id, { paused: !(settings().on && s.on) });
    } catch (err) {
      log.warn("a sound's reward could not be paused or unpaused", { error: String(err) });
    }
  }

  async function sendReward(id: string): Promise<SoundsResult> {
    const s = byId(id);
    if (!s) return refused("That sound has been deleted.");
    if (!deps.rewards) return refused("Channel point rewards need you signed in with Twitch.");
    const paused = !(settings().on && s.on);
    try {
      if (s.reward.on && !s.reward.id) {
        const made = await deps.rewards.make({ title: s.reward.title, cost: s.reward.cost, paused });
        await write((d) => ({
          ...d,
          sounds: d.sounds.map((x) => (x.id === id ? { ...x, reward: { ...x.reward, id: made } } : x)),
          sent: { ...d.sent, [id]: rewardSig(s) },
        }));
        return result(id, `The reward ${s.reward.title} is on Twitch.`);
      }
      if (s.reward.on && s.reward.id) {
        await deps.rewards.change(s.reward.id, { title: s.reward.title, cost: s.reward.cost, paused });
        await write((d) => ({ ...d, sent: { ...d.sent, [id]: rewardSig(s) } }));
        return result(id, `The reward ${s.reward.title} is up to date on Twitch.`);
      }
      if (!s.reward.on && s.reward.id) {
        const going = s.reward.id;
        try {
          if (!(await giveBackFirst(id, (play) => play.redemption?.rewardId === going)))
            return refused(
              "The points for a redemption that was waiting couldn't be given back, so the reward is still on Twitch. Refund it on the dashboard, then try again.",
            );
          await deps.rewards.remove(going);
          await write((d) => {
            const { [id]: _sent, ...sent } = d.sent;
            return { ...d, sounds: d.sounds.map((x) => (x.id === id ? { ...x, reward: { ...x.reward, id: null } } : x)), sent };
          });
        } finally {
          leaving.delete(id);
        }
        return result(id, "The reward was deleted from Twitch.");
      }
      return result(id, "Nothing to send.");
    } catch (err) {
      return refused(err instanceof Error ? err.message : String(err));
    }
  }

  async function saveSettings(next: SoundsSettings): Promise<SoundsResult> {
    const was = settings();
    const unsaved = await write((d) => ({ ...d, settings: next }));
    if (was.on !== next.on) for (const s of sounds()) void pauseReward(s);
    if (unsaved) return refused(unsaved);
    return result(null, "Saved.");
  }

  async function dismissMoved(): Promise<SoundsResult> {
    await write((d) => ({ ...d, moved: null }));
    return result(null, "");
  }

  // ---------------------------------------------------------------- the starter sounds (S-59)

  const starterAdded = (name: string): boolean => sounds().some((s) => s.origin.kind === "starter" && s.origin.name === name);

  function starters(): { starters: SoundStarter[] } {
    return {
      starters: [...STARTER_SOUNDS]
        .sort((a, b) => SOUND_STARTER_GROUPS.indexOf(a.group) - SOUND_STARTER_GROUPS.indexOf(b.group))
        .map((s) => {
          const added = starterAdded(s.name);
          const own = freeSoundName(s.name, (n) => nameTaken(n));
          return {
            name: s.name,
            group: s.group,
            asset: starterAssetId(s.name),
            durationMs: s.durationMs,
            added,
            addedAs: added || own === s.name ? null : own,
          };
        }),
    };
  }

  function starterSound(s: StarterSound, name: string, at: number): Sound {
    const set = settings();
    const fileMs = s.durationMs;
    return {
      id: newId(),
      name,
      on: s.offAtFirst !== true,
      asset: starterAssetId(s.name),
      fileName: `${s.name}.ogg`,
      kind: "sound",
      fileMs,
      startMs: 0,
      endMs: Math.max(SOUNDS_LIMITS.minPartMs, Math.min(fileMs, SOUNDS_LIMITS.soundMs)),
      volumePercent: s.volumePercent ?? 80,
      waitSeconds: set.waitSeconds,
      chat: true,
      price: { on: false, amount: 100, currency: "coins" },
      reward: { on: false, id: null, title: soundRewardTitle(name), cost: SOUND_REWARD_COST },
      alert: { on: set.alert.on, text: set.alert.text },
      origin: { kind: "starter", name: s.name },
      addedAt: at,
    };
  }

  async function addStarters(names: readonly string[]): Promise<SoundsResult> {
    const wanted = STARTER_SOUNDS.filter((s) => names.includes(s.name) && !starterAdded(s.name));
    if (wanted.length === 0) return result(null, "Those are added already.");
    const room = SOUNDS_LIMITS.sounds - sounds().length;
    if (wanted.length > room) return refused(`You can have ${SOUNDS_LIMITS.sounds} sounds, so only ${room} more can be added.`);
    const at = now();
    const added: Sound[] = [];
    for (const s of wanted) {
      const name = freeSoundName(s.name, (n) => nameTaken(n) || added.some((a) => a.name === n));
      added.push(starterSound(s, name, at));
    }
    await write((d) => ({ ...d, sounds: [...d.sounds, ...added] }));
    return result(null, `${plural(added.length, "sound", "sounds")} added.`);
  }

  // ---------------------------------------------------------------- playing

  const whoOf = (event: StreamEvent): SoundsWho | null => {
    const person = personOf(event);
    return person ? { id: person.id, login: person.login, name: person.displayName || person.login } : null;
  };

  /** Gives back what was paid for a play that didn't play. */
  async function refund(play: Play): Promise<void> {
    if (play.paid && play.who && deps.points) {
      const sum = `${play.paid.amount.toLocaleString("en-GB")} ${deps.points.currency(play.paid.currency)?.name ?? "points"}`;
      if (deps.points.refund({ who: play.who, ...play.paid }) === "later")
        deps.note?.({
          words: [[play.who.name], ` gets ${sum} back once the channel they paid on is signed in again: `, [`#${play.sound.name}`], " didn't play"],
          eventId: play.event.id,
          person: play.who,
        });
    }
    if (play.redemption && !(await refundRedemption(play.redemption))) play.notGivenBack = true;
  }

  /** Gives a redemption's points back on Twitch. False: Twitch wouldn't, or couldn't be asked. */
  async function refundRedemption(redemption: { rewardId: string; redemptionId: string }): Promise<boolean> {
    if (!deps.rewards) return false;
    try {
      await deps.rewards.resolve(redemption.rewardId, redemption.redemptionId, "canceled");
      return true;
    } catch (err) {
      log.warn("a sound's redemption was not refunded", { error: String(err) });
      return false;
    }
  }

  /**
   * Takes these plays out of the queue and waits until what was paid for them has gone back: before a reward is
   * deleted, as Twitch marks what still waits for it as done then, and nothing can be given back. False: some couldn't.
   */
  async function giveBackWaiting(which: (play: Play) => boolean): Promise<boolean> {
    const waiting = [...plays.values()].filter((play) => !play.shown && which(play));
    for (const play of waiting) play.controller.abort();
    await Promise.all(waiting.map((play) => play.over));
    return !waiting.some((play) => play.notGivenBack);
  }

  /** The same, with what is redeemed for the sound meanwhile. The caller takes it out of `leaving` once the reward has gone. */
  async function giveBackFirst(id: string, which: (play: Play) => boolean): Promise<boolean> {
    const late: Promise<boolean>[] = [];
    leaving.set(id, late);
    let back = await giveBackWaiting(which);
    for (let next = late.shift(); next; next = late.shift()) back = (await next) && back;
    return back;
  }

  /** Counts a sound that is playing: what never played isn't counted (a test and a replay neither). */
  function countPlay(play: Play): void {
    if (play.test) return;
    const at = now();
    void deps.settings
      .update(soundPlaysArea, (p) => {
        const was = p.plays[play.sound.id] ?? { count: 0, lastBy: null, lastAt: null };
        return { plays: { ...p.plays, [play.sound.id]: { count: was.count + 1, lastBy: play.who?.name ?? was.lastBy, lastAt: at } } };
      })
      .then(notify, (err: unknown) => log.warn("a sound's plays were not counted", { error: String(err) }));
  }

  /** The Activity line once it plays: "tin_can_tom played #airhorn · 100 Coins". */
  function notePlayed(play: Play, where: string | null): void {
    if (play.test) return;
    const s = play.sound;
    const extra: string[] = [];
    if (s.kind === "video") extra.push(where ? `video, seen in ${where}` : "video, sound only");
    if (play.paid) extra.push(`${play.paid.amount.toLocaleString("en-GB")} ${deps.points?.currency(play.paid.currency)?.name ?? "points"}`);
    const tail = extra.length > 0 ? ` · ${extra.join(" · ")}` : "";
    const who = play.who?.name ?? "Someone";
    const words: (string | [string])[] = play.redemption
      ? [[who], ` redeemed ${play.redemption.title} · ${play.redemption.cost.toLocaleString("en-GB")} points: played `, [`#${s.name}`], tail]
      : [[who], " played ", [`#${s.name}`], tail];
    deps.note?.({ words, eventId: play.event.id, ...(play.who ? { person: play.who } : {}) });
  }

  function playPayload(play: Play, test: boolean): SoundsPlayPayload {
    const s = play.sound;
    const durationMs = Math.max(SOUNDS_LIMITS.minPartMs, Math.min(s.endMs - s.startMs, partMostMs(s.kind)));
    // Nobody but the streamer tests one.
    const user = play.who?.name ?? "You";
    // With this one, which is counted once the overlay has it.
    const count = playsOf(s.id).count + (play.test ? 0 : 1);
    const text = fillSoundWords(s.alert.text || settings().alert.text, { user, sound: `#${s.name}`, count: count.toLocaleString("en-GB") })
      .trim()
      .slice(0, SOUNDS_LIMITS.alertText + 200);
    return {
      id: play.key,
      asset: s.asset,
      kind: s.kind,
      startMs: s.startMs,
      durationMs,
      volume: s.volumePercent / 100,
      alert: s.alert.on
        ? { user: user.slice(0, 100), text, place: settings().alert.place, showMs: Math.max(SOUND_ALERT_MS.min, Math.min(SOUND_ALERT_MS.max, durationMs)) }
        : null,
      name: `#${s.name}`,
      by: user.slice(0, 100),
      test,
    };
  }

  /** Sends it to the overlay and waits while it plays. `begins`: viewers hear it from now on. False: no page got it. */
  async function show(play: Play, signal: AbortSignal, test: boolean, begins?: () => void): Promise<boolean> {
    const payload = playPayload(play, test);
    const sent = await deliver(
      () => {
        const answer = deps.publish(SOUNDS_FEED_EVENTS.play, payload);
        if (typeof answer === "object" && answer !== null && (answer as { ok?: unknown }).ok === false) {
          const error = (answer as { error?: unknown }).error;
          throw new Error(`The sound could not be sent to the overlay: ${typeof error === "string" ? error : "unknown reason"}`);
        }
        return answer;
      },
      (ms, stop) => sleep(ms, stop),
      signal,
    );
    if (!sent) return false;
    play.shown = true;
    countPlay(play);
    begins?.();
    const duckKey = settings().duckMusic && payload.volume > 0 ? `sounds:${play.key}` : null;
    if (duckKey) deps.duck?.(duckKey);
    try {
      const finished = await sleep(payload.durationMs, signal);
      if (!finished) deps.publish(SOUNDS_FEED_EVENTS.stop, { id: play.key });
    } finally {
      if (duckKey) deps.restore?.(duckKey);
    }
    return true;
  }

  const onAirWithWidget = (): string | null => deps.layouts().find((l) => l.onAir && l.widget !== null)?.name ?? null;

  function run(play: Play): Promise<void> {
    play.over = seeThrough(play);
    return play.over;
  }

  /** Puts a play in the queue and sees it through. */
  async function seeThrough(play: Play): Promise<void> {
    plays.set(play.key, play);
    if (play.via === "chat" && !play.test) lastQueued.set(play.sound.id, steady());
    const label = `#${play.sound.name} · ${play.who?.name ?? "you"}${play.redemption ? ", a reward" : ""}`.slice(0, 120);
    // D-54: Take out names what goes back.
    const paid = play.redemption
      ? `${play.redemption.cost.toLocaleString("en-GB")} points`
      : play.paid
        ? `${play.paid.amount.toLocaleString("en-GB")} ${deps.points?.currency(play.paid.currency)?.name ?? "points"}`
        : null;
    const answerP = deps.requestPlay({
      lane: "alerts",
      rule: { id: `sound-${play.sound.id}`, name: `#${play.sound.name}`, kind: "custom" },
      event: play.event,
      runId: play.key,
      test: play.test,
      // A pretend viewer's #name (D-47) is left out when the rehearsal ends, never played afterwards.
      ...(play.test && play.via !== "replay" ? { rehearsal: true } : {}),
      ...(play.replay ? { replay: true } : {}),
      ...(paid ? { paid } : {}),
      label,
      signal: play.controller.signal,
    });
    // The scheduler takes it in at once: its place is known straight after asking.
    queueMicrotask(() => {
      if (!play.playing && plays.has(play.key)) mark(play.messageId, play.sound.name, { mark: "queued", place: placeOf(play), seconds: null, why: null });
    });
    notify();
    let answer: PlayAnswer;
    try {
      answer = await answerP;
    } catch (err) {
      answer = { ok: false, outcome: "dropped", reason: err instanceof Error ? err.message : String(err) };
    }
    try {
      if (!answer.ok) {
        await refund(play);
        mark(play.messageId, play.sound.name, { mark: "away", place: null, seconds: null, why: play.dropped ? "held, not played" : "taken out" });
        return;
      }
      const grant = answer.grant;
      play.playing = true;
      const current = byId(play.sound.id);
      if (!current || !settings().on || (!current.on && !play.replay)) {
        grant.release(current ? `Not shown: #${current.name} was switched off` : "Not shown: the sound was deleted");
        await refund(play);
        mark(play.messageId, play.sound.name, { mark: "away", place: null, seconds: null, why: "switched off" });
        return;
      }
      play.sound = current;
      const unheard = deps.cannotShow();
      if (unheard) {
        grant.release(unheard);
        await refund(play);
        mark(play.messageId, play.sound.name, { mark: "away", place: null, seconds: null, why: "not on stream" });
        return;
      }
      let shown = false;
      let markedDone: Promise<void> | undefined;
      try {
        shown = await show(play, grant.signal, play.test && !play.replay, () => {
          // From here on nothing goes back, however it ends: chat, Activity and Twitch say so while it is heard.
          notePlayed(play, play.sound.kind === "video" ? onAirWithWidget() : null);
          mark(play.messageId, play.sound.name, { mark: "played", place: null, seconds: null, why: null });
          if (play.redemption)
            markedDone = deps.rewards
              ?.resolve(play.redemption.rewardId, play.redemption.redemptionId, "fulfilled")
              .catch((err: unknown) => log.warn("a sound's redemption was not marked done", { error: String(err) }));
        });
      } catch (err) {
        log.warn("a sound could not be played", { sound: play.sound.id, error: err instanceof Error ? err.message : String(err) });
      }
      if (!shown) {
        grant.release(NOT_SHOWN_REASON);
        await refund(play);
        mark(play.messageId, play.sound.name, { mark: "away", place: null, seconds: null, why: "not on stream" });
        return;
      }
      grant.release();
      await markedDone;
    } finally {
      plays.delete(play.key);
      notify();
    }
  }

  function newPlay(sound: Sound, event: StreamEvent, more: Partial<Play> & Pick<Play, "via">): Play {
    return {
      key: newId(),
      sound,
      event,
      who: whoOf(event),
      paid: null,
      redemption: null,
      messageId: null,
      test: false,
      replay: false,
      controller: new AbortController(),
      playing: false,
      shown: false,
      dropped: false,
      notGivenBack: false,
      over: Promise.resolve(),
      ...more,
    };
  }

  const playEvent = (sound: Sound, from: StreamEvent | null, who: SoundsWho | null): StreamEvent => ({
    id: randomUUID(),
    type: SOUNDS_PLAY_EVENT,
    timestamp: now(),
    source: "showsteward",
    payload: {
      sound: { id: sound.id, name: sound.name },
      ...(who ? { user: { id: who.id, login: who.login, displayName: who.name } } : {}),
      ...(from ? { from: from.id } : {}),
    },
  });

  function onChat(event: StreamEvent, meta: DeliveryMeta): void {
    if (meta.test) return;
    const p = payloadOf(event);
    if (p.fromShowSteward === true || typeof p.text !== "string") return;
    const name = soundNameInMessage(p.text);
    if (!name) return;
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    const pretend = meta.rehearsal === true;
    if (name === SOUNDS_WORD) return void answerSounds(event, messageId, pretend);
    const set = settings();
    const sound = byName(name);
    if (!set.on || !sound || !sound.on || !sound.chat) return;
    const who = whoOf(event);
    if (set.liveOnly && deps.live() === false && !pretend) return mark(messageId, name, { mark: "away", place: null, seconds: null, why: "off stream" });
    const last = lastQueued.get(sound.id);
    const left = last === undefined ? 0 : last + sound.waitSeconds * 1000 - steady();
    if (left > 0) return mark(messageId, name, { mark: "waiting", place: null, seconds: Math.ceil(left / 1000), why: null });
    const waitingFromChat = [...plays.values()].filter((x) => x.via === "chat" && !x.playing).length;
    if (waitingFromChat >= set.queueMost) return mark(messageId, name, { mark: "away", place: null, seconds: null, why: "queue full" });
    let paid: Play["paid"] = null;
    if (sound.price.on && !pretend && deps.points?.on() && deps.points.currency(sound.price.currency) && who) {
      const taken = deps.points.take(who, sound.price.currency, sound.price.amount);
      if (!taken.ok) {
        deps.points.short({ amount: sound.price.amount, currency: sound.price.currency, short: soundPriceLine(sound.name) }, event);
        const currency = deps.points.currency(sound.price.currency)?.name ?? "points";
        return mark(messageId, name, {
          mark: "away",
          place: null,
          seconds: null,
          why: `costs ${sound.price.amount.toLocaleString("en-GB")} ${currency}`.slice(0, 100),
        });
      }
      paid = { currency: sound.price.currency, amount: sound.price.amount, channel: deps.points.bookOwner() };
    }
    void run(newPlay(sound, playEvent(sound, event, who), { via: "chat", who, paid, messageId, test: pretend }));
  }

  /**
   * The sound a reward is for, also when it doesn't play it any more: the reward was switched off here but is still on
   * Twitch, or the sound was deleted and Twitch kept the reward. Null for any other, and once the streamer uses it for something else.
   */
  function soundOfReward(rewardId: string): { name: string; sound: Sound | null } | null {
    const sound = sounds().find((s) => s.reward.id === rewardId);
    if (sound?.reward.on) return { name: sound.name, sound };
    const name = sound?.name ?? (Object.hasOwn(data().left, rewardId) ? data().left[rewardId] : undefined);
    return name === undefined || deps.rewards?.used(rewardId) ? null : { name, sound: sound ?? null };
  }

  function onReward(event: StreamEvent, meta: DeliveryMeta): void {
    if (meta.test) return;
    const p = payloadOf(event);
    const reward = p.reward as { id?: unknown; title?: unknown; cost?: unknown } | undefined;
    if (typeof reward?.id !== "string") return;
    const found = soundOfReward(reward.id);
    if (!found) return;
    const { sound } = found;
    const redemption = {
      rewardId: reward.id,
      redemptionId: typeof p.redemptionId === "string" ? p.redemptionId : event.id,
      title: typeof reward.title === "string" && reward.title ? reward.title : (sound?.reward.title ?? soundRewardTitle(found.name)),
      cost: typeof reward.cost === "number" ? reward.cost : (sound?.reward.cost ?? 0),
    };
    const who = whoOf(event);
    const late = sound ? leaving.get(sound.id) : undefined;
    if (!sound?.reward.on || !settings().on || !sound.on || late) {
      if (deps.rewards && meta.rehearsal !== true) {
        const back = refundRedemption(redemption);
        late?.push(back);
      }
      const why = !sound ? "was deleted" : !sound.reward.on ? "no longer has a reward" : late ? "is being deleted" : "is off";
      const rest = sound ? "" : ". Delete the reward in Channel rewards";
      deps.note?.({
        words: [[who?.name ?? "Someone"], ` redeemed ${redemption.title}: #${found.name} ${why}, so the points went back${rest}`],
        eventId: event.id,
        warn: true,
        ...(who ? { person: who } : {}),
      });
      return;
    }
    const pretend = meta.rehearsal === true;
    void run(newPlay(sound, playEvent(sound, event, who), { via: "reward", who, redemption: pretend ? null : redemption, test: pretend }));
  }

  async function answerSounds(event: StreamEvent, replyTo: string | null, pretend: boolean): Promise<void> {
    const set = settings();
    const page = pageState();
    if (!set.on) return;
    // The page is off, or can't be had: the names themselves stand where its link would.
    const link = page.on && page.available ? page.address : null;
    if (!link && page.listed === 0) return;
    const at = steady();
    if (answeredAt !== null && at - answeredAt < set.answer.waitSeconds * 1000) return;
    answeredAt = at;
    const who = whoOf(event);
    const fill = (inPlace: string): string => fillSoundWords(set.answer.text, { link: inPlace, user: who?.name ?? "", count: String(page.listed) }).trim();
    const names = (): string => {
      const places = set.answer.text.split("{link}").length - 1;
      return soundNamesInChat(
        sounds()
          .filter(listedOnPage)
          .map((s) => s.name),
        Math.floor((CHAT_MOST - fill("").length - places) / Math.max(1, places)),
      );
    };
    const text = fill(link ?? names());
    if (!text) return;
    try {
      await deps.reply(text.slice(0, CHAT_MOST), replyTo, pretend, set.answer.text);
      deps.note?.({
        words: ["#sounds · ", [who?.name ?? "someone"], link ? ": the link to your list was sent" : ": the names of your sounds were sent"],
        ...(who ? { person: who } : {}),
      });
    } catch (err) {
      // Nobody got an answer, so the next to ask doesn't wait for one.
      answeredAt = null;
      log.warn("#sounds was not answered", { error: String(err) });
    }
  }

  async function test(id?: string): Promise<{ ok: boolean; message: string }> {
    const list = sounds();
    const sound = id ? byId(id) : [...list].sort((a, b) => playsOf(b.id).count - playsOf(a.id).count)[0];
    if (!sound) return { ok: false, message: id ? "That sound has been deleted." : "You have no sounds yet. Add one in Sounds." };
    const why = deps.notOnStream();
    if (why) return { ok: false, message: why };
    const play = newPlay(sound, playEvent(sound, null, null), { via: "replay", who: null, test: true });
    try {
      const shown = await show(play, play.controller.signal, true);
      return shown ? { ok: true, message: `#${sound.name} played on your overlay.` } : { ok: false, message: NOT_SHOWN_REASON };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
  }

  function replay(ruleId: string, event: StreamEvent, options: { tag?: boolean } = {}): ReturnType<Sounds["replay"]> {
    const id = ruleId.replace(/^sound-/, "");
    const sound = byId(id);
    if (!sound) return { ruleId, fired: false, reason: "That sound has been deleted, so it can't be played again." };
    const p = payloadOf(event);
    const user = p.user as { id?: unknown; login?: unknown; displayName?: unknown } | undefined;
    const who =
      user && typeof user.id === "string"
        ? { id: user.id, login: typeof user.login === "string" ? user.login : "", name: typeof user.displayName === "string" ? user.displayName : "" }
        : null;
    const play = newPlay(sound, playEvent(sound, null, who), { via: "replay", who, test: true, replay: options.tag !== true });
    void run(play);
    return { ruleId, fired: true, runId: play.key };
  }

  function dropHeld(): number {
    const held = [...plays.values()].filter((x) => !x.playing && !x.test);
    for (const play of held) {
      play.dropped = true;
      play.controller.abort();
    }
    if (held.length > 0)
      deps.note?.({ words: [`${plural(held.length, "held sound", "held sounds")} ${held.length === 1 ? "wasn't" : "weren't"} played`], warn: true });
    return held.length;
  }

  // ---------------------------------------------------------------- the list page

  async function pageList(): Promise<SoundsPageList | null> {
    const s = deps.streamer();
    if (!s || !/^[a-z0-9_]{1,25}$/.test(s.login)) return null;
    let picture: string | null = null;
    try {
      const address = (await deps.streamerPicture?.()) ?? null;
      picture = address !== null && address.length <= 300 && SOUNDS_PAGE_PICTURE.test(address) ? address : null;
    } catch {
      // No picture: the page shows the name's first letter.
    }
    return {
      channel: s.login,
      title: s.displayName.slice(0, 25),
      picture,
      on: settings().on,
      sounds: sounds()
        .filter(listedOnPage)
        .map((x) => ({ name: x.name, video: x.kind === "video", waitSeconds: x.waitSeconds })),
      at: now(),
    };
  }

  function sendPage(): Promise<SoundsResult> {
    // What waited to be sent goes with this one.
    if (pageTimer) clearTimeout(pageTimer);
    pageTimer = null;
    pageNewest = sendPageNow(++pageAsk);
    return pageNewest;
  }

  async function sendPageNow(ask: number): Promise<SoundsResult> {
    if (!deps.pageOnline() || !deps.page) return result(null, "");
    const list = deps.settings.get(soundsPageArea).on ? await pageList() : null;
    // The list may have waited for the picture: meanwhile a newer one was asked for, or the page was switched off.
    if (ask !== pageAsk && pageNewest) return pageNewest;
    const on = deps.settings.get(soundsPageArea).on;
    const answer = on ? (list ? await deps.page.send(list) : { ok: false as const, reason: "Sign in with Twitch first." }) : await deps.page.drop();
    if (ask !== pageAsk && pageNewest) return pageNewest;
    if (!answer.ok && answer.waiting) {
      if (answer.waiting.asked) pageBusy++;
      pageIn(answer.waiting.ms);
      if (pageBusy < PAGE_BUSY_SHOWN) return result(null, on ? "Your list page changes within a few minutes." : "Your list page goes within a few minutes.");
    } else pageBusy = 0;
    const problem = answer.ok ? null : answer.reason;
    if (problem !== pageProblem) {
      pageProblem = problem;
      notify();
    }
    return answer.ok ? result(null, on ? "Your list page is up to date." : "Your list page is off.") : refused(answer.reason);
  }

  function pageSoon(): void {
    if (!started || !deps.pageOnline() || !deps.settings.get(soundsPageArea).on) return;
    pageIn(2000);
  }

  /** The list as it is then, or the page down if it is off then. One waits at a time. */
  function pageIn(ms: number): void {
    if (!started) return;
    if (pageTimer) clearTimeout(pageTimer);
    pageTimer = setTimeout(() => {
      pageTimer = null;
      void sendPage();
    }, ms);
    (pageTimer as { unref?: () => void }).unref?.();
  }

  async function setPage(on: boolean): Promise<SoundsResult> {
    if (!deps.pageOnline()) return refused("The list page works once ShowSteward's relay is online.");
    pageSwitching = true;
    try {
      await deps.settings.set(soundsPageArea, { on });
    } finally {
      pageSwitching = false;
    }
    const sent = await sendPage();
    notify();
    return sent;
  }

  // ---------------------------------------------------------------- commands that only played a sound (S-56-moved)

  /** The sound a command makes, when its only step plays a sound; null for any other command. */
  function soundOfCommand(c: ChatCommandMessage): { asset: string; fileName: string; volume: number; lengthMs: number | null } | null {
    if (c.builtIn || c.animation || c.reply.trim() !== "" || c.readAloud) return null;
    if ((c.extraTriggers?.length ?? 0) > 0 || (c.extraChecks?.length ?? 0) > 0) return null;
    const steps = c.steps ?? [];
    const step = steps[0];
    if (steps.length !== 1 || step?.type !== "action" || step.action !== "sound.play") return null;
    const params = step.params as { sound?: { source?: unknown; id?: unknown; asset?: unknown }; volume?: unknown; durationMs?: unknown };
    const volume = typeof params.volume === "number" ? params.volume : 1;
    const lengthMs = typeof params.durationMs === "number" ? params.durationMs : null;
    if (params.sound?.source === "file" && typeof params.sound.asset === "string")
      return { asset: params.sound.asset, fileName: params.sound.asset, volume, lengthMs };
    if (params.sound?.source === "library" && typeof params.sound.id === "string") {
      const built = builtInSound(params.sound.id);
      return built ? { asset: built.asset, fileName: built.name, volume, lengthMs } : null;
    }
    return null;
  }

  async function moveCommands(): Promise<void> {
    if (data().commandsMoved || !deps.commands) return;
    const moved: NonNullable<SoundsData["moved"]>["moved"] = [];
    const made: Sound[] = [];
    const removed: string[] = [];
    for (const c of deps.commands.list()) {
      const found = soundOfCommand(c);
      if (!found || sounds().length + made.length >= SOUNDS_LIMITS.sounds) continue;
      const a = await deps.asset(found.asset).catch(() => null);
      const kind: Sound["kind"] = a?.kind === "video" ? "video" : "sound";
      const fileMs = a?.durationMs ?? found.lengthMs ?? partMostMs(kind);
      const name = freeSoundName(soundNameFrom(c.name), (n) => sounds().some((s) => s.name === n) || made.some((s) => s.name === n) || n === SOUNDS_WORD);
      const priced = c.price ? { on: true, amount: c.price.amount, currency: c.price.currency } : { on: false, amount: 100, currency: "coins" };
      const sound: Sound = {
        id: newId(),
        name,
        on: c.enabled,
        asset: found.asset,
        fileName: (a?.name ?? found.fileName).slice(0, SOUNDS_LIMITS.fileName),
        kind,
        fileMs,
        startMs: 0,
        endMs: Math.max(SOUNDS_LIMITS.minPartMs, Math.min(found.lengthMs ?? fileMs, fileMs || partMostMs(kind), partMostMs(kind))),
        volumePercent: Math.round(Math.max(0, Math.min(1, found.volume)) * 100),
        waitSeconds: Math.min(c.cooldownSeconds, SOUNDS_LIMITS.waitSeconds),
        chat: true,
        price: priced,
        reward: { on: false, id: null, title: soundRewardTitle(name), cost: SOUND_REWARD_COST },
        alert: { on: settings().alert.on, text: settings().alert.text },
        origin: { kind: "command", word: c.name.toLowerCase().slice(0, 50) },
        addedAt: now(),
      };
      const who = c.permission === "everyone" ? null : PERMISSION_WORDS[c.permission];
      const offNote = c.enabled ? "" : " It was off, so it stays off.";
      const priceNote = priced.on ? `Costs ${priced.amount.toLocaleString("en-GB")} ${deps.points?.currency(priced.currency)?.name ?? "points"}.` : "Free.";
      const note = who ? `Was for ${who}; sounds are for everyone.${offNote}` : `Same wait, ${sound.waitSeconds} s. ${priceNote}${offNote}`;
      made.push(sound);
      moved.push({ word: c.name, name, note: note.slice(0, 200), warn: who !== null });
      removed.push(c.id);
    }
    await write((d) => ({
      ...d,
      sounds: [...d.sounds, ...made],
      commandsMoved: true,
      moved: made.length > 0 ? { at: now(), moved } : d.moved,
    }));
    for (const id of removed)
      await deps.commands.remove(id).catch((err: unknown) => log.warn("a command moved to Sounds was not removed", { error: String(err) }));
    if (made.length > 0) {
      const words = moved.map((m) => `!${m.word}`);
      deps.note?.({
        words: [
          `${plural(made.length, "command", "commands")} that only played a sound ${made.length === 1 ? "became a sound" : "became sounds"}: ${listWords(words)}. The ${made.length === 1 ? "command was" : "commands were"} removed.`,
        ],
        group: "system",
      });
      log.info("commands that only played a sound became sounds", { count: made.length });
    }
  }

  // ---------------------------------------------------------------- the rest

  return {
    state,
    marks: () => ({ marks: marks.slice(0, SOUNDS_LIMITS.marks) }),
    save,
    setOn,
    remove,
    duplicate,
    sendReward,
    saveSettings,
    setPage,
    sendPage,
    dismissMoved,
    checkName,
    fileFacts,
    starters,
    addStarters,
    test,
    replay,
    dropHeld,
    soundFor(rewardId) {
      const s = sounds().find((x) => x.reward.on && x.reward.id === rewardId);
      return s ? { id: s.id, name: s.name } : null;
    },
    playsInstead(event) {
      if (event.type !== "twitch.reward.redeemed") return null;
      const reward = payloadOf(event).reward as { id?: unknown } | undefined;
      if (typeof reward?.id !== "string") return null;
      const found = soundOfReward(reward.id);
      return found ? `#${found.name}` : null;
    },
    layoutsChanged() {
      // Layouts change for many other reasons, so only a different list goes out.
      const key = JSON.stringify(deps.layouts());
      if (key === lastLayouts) return;
      lastLayouts = key;
      notify();
    },
    queueChanged() {
      let changed = false;
      for (const play of plays.values()) {
        if (play.playing || !play.messageId) continue;
        const at = marks.findIndex((m) => m.messageId === play.messageId);
        const place = placeOf(play);
        if (at !== -1 && marks[at]!.mark === "queued" && marks[at]!.place !== place) {
          marks[at] = { ...marks[at]!, place };
          changed = true;
        }
      }
      if (changed) publishMarks();
    },
    usage: () => sounds().map((s) => ({ asset: s.asset, id: s.id, name: `#${s.name}` })),
    moveCommands,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    subscribeMarks(listener) {
      markListeners.add(listener);
      return () => markListeners.delete(listener);
    },
    start() {
      started = true;
      pageWasOn = deps.settings.get(soundsPageArea).on;
      let channel = deps.streamer()?.login ?? null;
      const offs = [
        // ShowSteward starts before it knows whose it is, and the streamer may sign in to another channel: the page is that one's.
        ...(deps.watchChannel
          ? [
              deps.watchChannel(() => {
                const now = deps.streamer()?.login ?? null;
                if (now === null || now === channel) return;
                channel = now;
                if (deps.pageOnline() && deps.settings.get(soundsPageArea).on) void sendPage();
              }),
            ]
          : []),
        // A restore or an import that switches the list page on or off: it goes up, or comes down.
        deps.settings.subscribe(soundsPageArea, ({ on }) => {
          const was = pageWasOn;
          pageWasOn = on;
          if (on === was) return;
          notify();
          if (!pageSwitching && deps.pageOnline()) void sendPage();
        }),
        deps.bus.subscribe((event, meta) => onChat(event, meta), { types: ["chat.message"] }),
        deps.bus.subscribe((event, meta) => onReward(event, meta), { types: ["twitch.reward.redeemed"] }),
        // Every change, whoever made it: an edit here, a profile switch or a restore.
        deps.settings.subscribe(soundsArea, () => {
          notify();
          pageSoon();
        }),
      ];
      void checkFiles();
      if (channel !== null && deps.pageOnline() && deps.settings.get(soundsPageArea).on) void sendPage();
      return () => {
        started = false;
        for (const off of offs) off();
        if (pageTimer) clearTimeout(pageTimer);
        pageTimer = null;
        // What waits is given back: the points and the rewards (as wheels do).
        for (const play of plays.values()) if (!play.shown) play.controller.abort();
      };
    },
  };
}
