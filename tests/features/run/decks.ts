/**
 * What the streamer presses that isn't one of ShowSteward's own pages: hotkeys on the keyboard, the web deck on a phone or tablet,
 * a Stream Deck and a Loupedeck. All that is ours between a press and the Core is the real thing: the window process's hotkeys,
 * what the web deck's page sends, and the Stream Deck's whole plugin. Made up are the keys, Elgato's program, the phone's browser,
 * and the Loupedeck's plugin, which is in C#: here it sends what that one does (KeyHelper.cs, RemoteSession.cs).
 *
 * Each connects when it is first used, and again when ShowSteward has restarted. What isn't on one yet is put there first, as
 * whoever has the thing in front of them would have done before the story.
 */
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { expect } from "vitest";
import { recordingRegistrar, startHotkeyHost, type HotkeyHost } from "../../../apps/desktop/src/hotkeys/host.js";
import { buttonPress } from "../../../apps/desktop/src/renderer/deck/deck-format.js";
import { Connection } from "../../../apps/streamdeck-plugin/src/connection.js";
import { Deck } from "../../../apps/streamdeck-plugin/src/deck.js";
import { readConnection } from "../../../apps/streamdeck-plugin/src/endpoint.js";
import { hardwareReport, type DeviceSeen } from "../../../apps/streamdeck-plugin/src/hardware.js";
import type { InspectorView } from "../../../apps/streamdeck-plugin/src/inspector-messages.js";
import { PLUGIN_VERSION } from "../../../apps/streamdeck-plugin/src/manifest.js";
import {
  ADDABLE_WIDGET_TYPES,
  CONNECTION_DIR_ENV,
  createRemoteApiClient,
  deckButtonFor,
  deckButtonLook,
  keyCapText,
  localAppText,
  MEDIA_KEYS,
  parseHotkey,
  REMOTE_API_BASE,
  REMOTE_API_VERSION,
  REMOTE_FEED_PATH,
  REMOTE_FEED_PROTOCOL,
  REMOTE_TOKEN_PROTOCOL_PREFIX,
  remoteActionLit,
  remoteActionsFor,
  remoteOrigin,
  type DeckBuiltInAction,
  type DeckButton,
  type DeckForm,
  type DeckInfo,
  type DeckLayout,
  type DeckPress,
  type HotkeyRow,
  type LocalConnection,
  type RemoteActionId,
  type RemoteActionInfo,
  type RemoteActionInput,
  type RemoteApiClient,
  type RemoteChoices,
  type RemoteFeedMessage,
  type RemoteHttp,
  type RemoteSocket,
  type RemoteState,
  type RemoteStateView,
  type RemoteSurface,
  type RemoteTargetKind,
} from "../../../packages/protocol/src/index.js";
import { isOn } from "./fields.js";
import type { Answer } from "./home-network.js";
import { kindNames } from "./overlay-page.js";
import type { Client, World } from "./world.js";

// ------------------------------------------------------------ what a button is called

interface Does {
  info: RemoteActionInfo & { id: RemoteActionId };
  input: RemoteActionInput;
  /** The name of what it points at. */
  target?: string;
}
type Named = { id: string; name: string }[];
const plain = (names: string[]): Named => names.map((name) => ({ id: name, name }));
/** What an action can point at. A filter, a poll and a prediction are filled in, and never picked by a name. */
const TARGETS: Partial<Record<RemoteTargetKind, (choices: RemoteChoices) => Named>> = {
  command: ({ commands }) => commands,
  rule: ({ rules }) => rules,
  animation: ({ animations }) => animations,
  scene: ({ scenes }) => plain(scenes),
  input: ({ inputs }) => plain(inputs),
  counter: ({ counters }) => counters,
  playlist: ({ playlists }) => playlists,
  wheel: ({ wheels }) => wheels,
  widget: ({ widgets }) => widgets,
  giveaway: ({ giveaways }) => giveaways,
  "game-layout": ({ gameLayouts }) => gameLayouts,
  "mixer-channel": ({ mixerChannels }) => mixerChannels,
};
/** What a scenario calls these, beside the action's own words: as their hotkey says it, or as a person does. */
const ALSO: Partial<Record<RemoteActionId, (name: string) => string[]>> = {
  "commands.run": (name) => [`Run !${name}`],
  "effects.play": (name) => [`Play "${name}"`],
  "rules.run": (name) => [`Run "${name}"`],
  "counters.add": (name) => [`Add 1 to ${name}`, `${name} +1`],
  "wheels.spin": (name) => [`Spin ${name}`, `Spin "${name}"`],
  "giveaways.run": (name) => [`Run ${name}`],
  "overlay.widget": (name) => [`Show or hide "${name}"`],
};
const ALONE: Partial<Record<RemoteActionId, string[]>> = {
  "music.stream-volume": ["Stream volume"],
  "music.listen-volume": ["Listen volume"],
  "obs.record": ["Start recording"],
};

/** What does this, by the words ShowSteward has for it on this sort of thing. */
async function whatDoes(client: Client, words: string, on: RemoteSurface): Promise<Does> {
  const choices = await client.request("remote.choices", {});
  const all = (remoteActionsFor(on) as readonly Does["info"][]).flatMap((info): { does: Does; called: string[] }[] => {
    const alone = { does: { info, input: {} }, called: [info.label, info.short, deckButtonFor(info.id).label, ...(ALONE[info.id] ?? [])] };
    if (!info.target) return [alone];
    const pointing = (TARGETS[info.target]?.(choices) ?? []).map(({ id, name }) => ({
      does: { info, input: { target: id }, target: name },
      called: [
        `${info.label}: ${name}`,
        `${info.short}: ${name}`,
        deckButtonFor(info.id, { target: id }, name).label,
        ...(ALSO[info.id]?.(name) ?? []),
        ...(info.id === "counters.add" ? [`${name}: add ${choices.counters.find((one) => one.id === id)?.step}`] : []),
      ],
    }));
    return info.targetOptional ? [alone, ...pointing] : pointing;
  });
  const found = all.filter(({ called }) => called.includes(words));
  // "Skip this alert" before whatever only has it for its short name.
  const it = found.find(({ does }) => does.info.label === words) ?? found[0];
  if (!it) throw new Error(`Nothing a ${on} can do is called "${words}". There are: ${all.map(({ called }) => called[0]).join(" · ")}`);
  return it.does;
}
/** The same, with what it has been set to do: "Hide Chat for 30 seconds". What it points at is there first, as nobody has a key for nothing. */
async function whatItDoes(world: World, words: string, on: RemoteSurface): Promise<Does> {
  const client = await world.client();
  if (words === "Hide a widget" || words === "Show a widget") {
    const it = await whatItDoes(world, 'Show or hide "Chat"', on);
    return { ...it, input: { ...it.input, show: words.startsWith("Show") } };
  }
  if (words === "Play alerts again") {
    await client.request("queues.pause", { lane: "alerts" });
    return whatDoes(client, "Pause alerts", on);
  }
  const [, does, widget, seconds] = /^(Hide|Show) (.+) for (\d+) seconds$/.exec(words) ?? [];
  if (widget) {
    const it = await whatItDoes(world, `Show or hide "${widget}"`, on);
    return { ...it, input: { ...it.input, show: does === "Show", value: Number(seconds) } };
  }
  const [, slow] = /^Slow mode: (\d+) seconds$/.exec(words) ?? [];
  if (slow) return { ...(await whatDoes(client, "Slow mode", on)), input: { value: Number(slow) } };
  // By the action alone: whichever there is of what it can point at.
  if (words === "Switch scene") return whatItDoes(world, "Switch scene: BRB", on);
  if (words === "Mute a sound") return whatDoes(client, `Mute a sound: ${(await client.request("remote.choices", {})).mixerChannels[0]!.name}`, on);
  if (/^!\w+$/.test(words)) return whatItDoes(world, `Run ${words}`, on);
  const [, scene] = /^Switch scene: (.+)$/.exec(words) ?? [];
  if (scene) {
    if (!world.obs.spokenOf) await world.obs.opens();
    await world.obs.hasScene(scene);
    await world.time.sees(async () => expect((await client.request("remote.choices", {})).scenes).toContain(scene));
  }
  const [, shown] = /^Show or hide "(.+)"$/.exec(words) ?? [];
  if (shown && !(await client.request("remote.choices", {})).widgets.some(({ name }) => name === shown)) {
    const type = ADDABLE_WIDGET_TYPES.find((one) => kindNames(one).includes(shown));
    if (type) await world.overlay.hasWidget(type);
  }
  const [counter] = [/^Add 1 to (.+)$/, /^(.+) \+1$/, /^(.+): add 1$/].flatMap((one) => one.exec(words)?.slice(1) ?? []);
  if (counter && !(await client.request("remote.choices", {})).counters.some(({ name }) => name === counter)) await world.counters.have(counter);
  const [, command] = /^Run (!\w+)$/.exec(words) ?? [];
  if (command && !(await world.commands.named(command))) await world.commands.have(command);
  return whatDoes(client, words, on);
}

// ------------------------------------------------------------ the keyboard

/** Buttons many keyboards and headphones have, which do the same whatever ShowSteward's hotkeys are. */
const MEDIA: Record<string, string> = {
  Play: MEDIA_KEYS.playPause,
  Pause: MEDIA_KEYS.playPause,
  Next: MEDIA_KEYS.next,
  Previous: MEDIA_KEYS.previous,
};
/** The same, by the longer words. "Next track" is a hotkey of ShowSteward's as well. */
const MEDIA_BUTTONS: Record<string, string> = { "Play or pause": MEDIA_KEYS.playPause, "Next track": MEDIA_KEYS.next, "Previous track": MEDIA_KEYS.previous };

const NAMED_KEYS: Record<string, string> = { "↑": "Up", "↓": "Down", "←": "Left", "→": "Right", Windows: "Super" };
/** "Ctrl + Alt + ↑", or "Ctrl Alt H" as a row has it, in ShowSteward's own spelling; or as they are, when they can't be a hotkey. */
export function keysOf(words: string): string {
  const typed = words
    .split(/[ +]+/)
    .map((key) => NAMED_KEYS[key] ?? key)
    .join("+");
  const hotkey = parseHotkey(typed);
  return hotkey.ok ? hotkey.keys : typed;
}
const keyWords = (keys: string | null): string =>
  keys === null
    ? "Not set"
    : keys
        .split("+")
        .map((part) => keyCapText(part, false))
        .join(" ");
/** Windows says a key again half a second after it went down, and then some thirty times a second. */
const REPEATS_AFTER = 500;
const REPEATS_EVERY = 33;

export class Keyboard {
  private readonly system = recordingRegistrar();
  /** Keys another program has, as ShowSteward writes them. */
  private readonly taken = new Set<string>();
  /** This computer lets no program have any (Wayland). */
  letsNone = false;
  /** How loud the music was as I took hold of the key that is held, or was last. */
  loudBefore = 0;
  private host: HotkeyHost | null = null;
  private follows: Client | null = null;
  constructor(private readonly world: World) {}

  /** Its hotkeys are held by the window process of the ShowSteward that runs now, whichever program is in front. */
  private async held(): Promise<Client> {
    const { world } = this;
    const client = await world.client();
    if (this.follows !== client) {
      if (!this.host) world.after(() => this.host?.stop());
      this.host?.stop();
      this.follows = client;
      this.host = startHotkeyHost({
        registrar: { ...this.system, available: () => !this.letsNone },
        core: client,
        pid: process.pid,
        windowAction: (action) => {
          throw new Error(`Say what the hotkey for "${action}" does to the windows, in run/decks.ts`);
        },
      });
    }
    await world.time.settle();
    return client;
  }
  /** The window process runs, as it does as soon as a window is open. */
  async isThere(): Promise<void> {
    await this.held();
  }
  /** Which keys are free shows when ShowSteward asks for them again. */
  otherProgramHas(keys: string, has: boolean): void {
    this.taken[has ? "add" : "delete"](keysOf(keys));
    this.system.refuse([...this.taken]);
  }
  /** The keys that did this when the story first had them pressed. */
  private readonly given = new Map<string, string>();
  /** Presses what does this. One with no keys yet gets some: which they are is said nowhere. */
  async press(words: string): Promise<void> {
    const client = await this.held();
    if (MEDIA[words]) return this.use(MEDIA[words]);
    const { rows } = await client.request("hotkeys.get", {});
    // What is pressed a second time may have lost what it points at, and its name with it.
    const row = rows.find(({ label }) => label === words) ?? rows.find(({ keys }) => keys !== null && keys === this.given.get(words));
    if (row?.keys) return this.use(row.keys);
    // F13 to F24, which no program uses for itself.
    const keys = Array.from({ length: 12 }, (_, i) => `F${i + 13}`).find((key) => rows.every((one) => one.keys !== key))!;
    if (row) await client.request("hotkeys.set", { id: row.id, keys });
    else {
      const { info, input } = await whatDoes(client, words, "hotkey");
      await client.request("hotkeys.set", { action: info.id, input, keys });
    }
    this.given.set(words, keys);
    await this.world.time.settle();
    return this.use(keys);
  }
  /** Presses these keys ("Control+Alt+P"), as ShowSteward writes them. */
  async use(keys: string): Promise<void> {
    const client = await this.held();
    const lines = async () => (await client.request("activity.get", {})).entries;
    const before = new Set((await lines()).map(({ id }) => id));
    if (!this.system.press(keys)) throw new Error(`ShowSteward doesn't hold ${keys}. It holds: ${this.system.registered().join(" · ") || "nothing"}`);
    // A second press soon after the first may be a key held down: which it is shows within this.
    await this.world.moment();
    // A keyboard is told nothing: what came of it is in Activity.
    this.world.answered = (await lines()).filter(({ id }) => !before.has(id)).map(({ words }) => words.map(({ text }) => text).join(""));
  }
  /** Whatever has these keys. While I am setting a hotkey nothing has any. */
  async useWhatIsThere(keys: string): Promise<void> {
    const client = await this.held();
    const { capturing } = await client.request("hotkeys.get", {});
    if (!capturing) return this.use(keys);
    this.system.press(keys);
    await this.world.moment();
  }
  /** The same keys again and again, as fast as somebody presses them. */
  async taps(keys: string, times: number): Promise<void> {
    await this.held();
    for (let i = 0; i < times; i++) {
      if (!this.system.press(keys)) throw new Error(`ShowSteward doesn't hold ${keys}`);
      await this.world.time.advance(150);
    }
    await this.world.moment();
  }
  async holds(keys: string, ms: number): Promise<void> {
    const { world } = this;
    await this.held();
    this.loudBefore = world.music.viewersHear().loud * 100;
    if (!this.system.press(keys)) throw new Error(`ShowSteward doesn't hold ${keys}`);
    await world.time.advance(REPEATS_AFTER);
    for (let held = REPEATS_AFTER; held < ms; held += REPEATS_EVERY) {
      this.system.press(keys);
      await world.time.advance(REPEATS_EVERY);
    }
    await world.moment();
  }
  /** A media button does something else, or nothing, when ShowSteward doesn't have it. */
  async pressMedia(words: string): Promise<void> {
    const keys = MEDIA_BUTTONS[words];
    if (!keys) throw new Error(`No media button is called "${words}". There are: ${Object.keys(MEDIA_BUTTONS).join(" · ")}`);
    await this.held();
    this.system.press(keys);
    await this.world.moment();
  }

  // ------------------------------------------------------------ which hotkeys there are

  private async rows(): Promise<HotkeyRow[]> {
    return (await (await this.world.client()).request("hotkeys.get", {})).rows;
  }
  /** Gives it these keys, by the words of its row on the Hotkeys page; "Not set" for none. */
  async set(words: string, keys: string): Promise<void> {
    const { world } = this;
    const row = (await this.rows()).find(({ label }) => label === words);
    if (keys === "Not set") return row && this.clear(words);
    const does = row ? null : await whatItDoes(world, words, "hotkey");
    await world.does((client) =>
      client.request("hotkeys.set", does ? { action: does.info.id, input: does.input, keys: keysOf(keys) } : { id: row!.id, keys: keysOf(keys) }),
    );
  }
  async clear(words: string): Promise<void> {
    const row = (await this.rows()).find(({ label }) => label === words);
    if (!row) throw new Error(`There is no hotkey "${words}" to clear`);
    await this.world.does((client) => client.request("hotkeys.remove", { id: row.id }));
  }
  /** Every hotkey by its words, with its keys as its row has them. */
  async all(): Promise<{ hotkey: string; keys: string }[]> {
    await this.world.time.settle();
    return (await this.rows()).map(({ label, keys }) => ({ hotkey: label, keys: keyWords(keys) }));
  }
  /** I have pressed "Set" on its row, and no keys yet. */
  async startsSetting(words: string): Promise<void> {
    if (!(await this.rows()).some(({ label }) => label === words)) throw new Error(`There is no hotkey "${words}"`);
    await this.held();
    await this.world.does((client) => client.request("hotkeys.capture", { on: true }));
    await this.world.time.settle();
  }
}

// ------------------------------------------------------------ the web deck

/** A page's own controls, by what is on them. */
const CONTROLS: Record<string, DeckBuiltInAction> = {
  Play: "music.play-pause",
  Pause: "music.play-pause",
  Next: "music.next",
  Previous: "music.previous",
  "Previous track": "music.previous",
};

type Pressed = Omit<DeckPress, "form">;
interface FeedSocket {
  readonly readyState: number;
  on(event: "message", listener: (data: Buffer) => void): void;
  on(event: "open" | "ping" | "error", listener: () => void): void;
  on(event: "close", listener: (code: number) => void): void;
  pong(): void;
  close(): void;
  terminate(): void;
}
/** The Core's own, as a browser's answers ShowSteward whatever the story says of the phone. */
const FeedSocket = createRequire(new URL("../../../packages/core/package.json", import.meta.url))("ws") as new (
  url: string,
  protocols: string[],
  options: { autoPong: boolean; headers: Record<string, string> },
) => FeedSocket;
const OPEN = 1;

/** What its browser says it is, by the name ShowSteward gives it for that: "Pixel 8 · Chrome". */
function browserOf(name: string): string {
  const [device = "", browser = ""] = name.replace(/ \d$/, "").split(" · ");
  if (browser === "Safari") {
    const system = device === "iPad" ? "iPad; CPU OS 17_5 like Mac OS X" : "iPhone; CPU iPhone OS 17_5 like Mac OS X";
    return `Mozilla/5.0 (${system}) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1`;
  }
  return `Mozilla/5.0 (Linux; Android 14; ${device}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36`;
}
interface PressAnswer {
  done?: string;
  error?: { message: string };
}
/** How a button looks: lit or plain, and the small line under its label. */
export interface Face {
  look: string;
  says: string;
}

export class WebDeck {
  /** Its key, once it is paired. */
  private key: string | null = null;
  private feed: FeedSocket | null = null;
  /** What it shows its buttons with: the last it was told. */
  private state: RemoteState | null = null;
  /** What it was told while it "doesn't know it yet". */
  private late: RemoteState | null = null;
  private isLate = false;
  /** What it showed as the last thing I did began. */
  private before: RemoteState | null = null;
  /** Its buttons that have other words on them than what a scenario calls them. */
  private readonly labels = new Map<string, string>();
  /** It is out of reach, and says nothing to my PC. */
  private isSilent = false;
  /** What it was answered with last. */
  told = "";
  readonly address: string;

  constructor(
    private readonly world: World,
    readonly name: string,
    readonly form: DeckForm,
  ) {
    this.address = world.homeNetwork.address();
  }

  /** What its browser says it is. */
  get browser(): string {
    return browserOf(this.name);
  }
  get itsKey(): string | null {
    return this.key;
  }
  /** Where the web deck is now, or null while it is off. */
  async portNow(): Promise<number | null> {
    return (await (await this.world.client()).request("remote.get", {})).lan.port;
  }
  private async port(): Promise<number> {
    const port = await this.portNow();
    if (port === null) throw new Error("The web deck is switched off, so nothing shows on the phone");
    return port;
  }
  /** A page on it opens a feed of its own (deck-page.ts), or can't: null. */
  async feeds(
    protocols: string[],
    heard: { opens: () => void; says: (text: string) => void; closes: (code: number) => void; answers: () => boolean },
  ): Promise<{ close: () => void } | null> {
    const port = await this.portNow();
    if (port === null) return null;
    const feed = new FeedSocket(`ws://127.0.0.1:${port}${REMOTE_FEED_PATH}`, protocols, { autoPong: false, headers: { "User-Agent": this.browser } });
    this.world.after(() => feed.terminate());
    feed.on("ping", () => {
      if (heard.answers()) feed.pong();
    });
    feed.on("message", (data) => heard.says(data.toString("utf8")));
    const opened = new Promise<boolean>((resolve) => {
      feed.on("open", () => {
        heard.opens();
        resolve(true);
      });
      feed.on("error", () => resolve(false));
    });
    if (!(await opened)) return null;
    feed.on("close", heard.closes);
    return { close: () => feed.terminate() };
  }
  /** Paired some time ago, with nothing of it open. */
  async isMine(): Promise<void> {
    if (this.key !== null) return;
    const client = await this.world.client();
    if (!(await client.request("remote.get", {})).lan.enabled) await client.request("remote.setLan", { enabled: true });
    this.key = (await client.request("remote.addClient", { name: this.name, kind: "device", scopes: ["look", "control", "moderate"] })).token;
  }
  /** Its page is open: it is told how everything is. */
  private listens(port: number): void {
    this.state = null;
    this.feed?.terminate();
    const headers = { "User-Agent": this.browser };
    const feed = new FeedSocket(`ws://127.0.0.1:${port}${REMOTE_FEED_PATH}`, [REMOTE_FEED_PROTOCOL, `${REMOTE_TOKEN_PROTOCOL_PREFIX}${this.key}`], {
      autoPong: false,
      headers,
    });
    this.feed = feed;
    this.world.after(() => feed.terminate());
    feed.on("error", () => undefined);
    feed.on("ping", () => {
      if (!this.isSilent) feed.pong();
    });
    feed.on("message", (data) => {
      const message = JSON.parse(data.toString("utf8")) as RemoteFeedMessage;
      if (message.type !== "state") return;
      if (this.isLate) this.late = message.state as RemoteState;
      else this.state = message.state as RemoteState;
    });
  }
  /** Paired, with its page open. */
  async connected(): Promise<void> {
    const { world } = this;
    await this.isMine();
    if (this.feed?.readyState !== OPEN) this.listens(await this.port());
    await world.time.sees(() => expect(this.state, `what ${this.name} is told`).not.toBeNull());
  }
  async ask(what: string, body?: unknown): Promise<Answer> {
    const answer = await this.world.homeNetwork.call({
      port: await this.port(),
      path: `${REMOTE_API_BASE}${what}`,
      method: body === undefined ? "GET" : "POST",
      headers: { "User-Agent": this.browser, ...(this.key === null ? {} : { Authorization: `Bearer ${this.key}` }) },
      body,
      address: this.address,
    });
    if (!answer) throw new Error(`Nothing answers ${this.name}`);
    return answer;
  }
  private async read<T>(what: string, body?: unknown): Promise<T> {
    return JSON.parse((await this.ask(what, body)).text) as T;
  }
  private async send(press: Pressed): Promise<PressAnswer> {
    const answer = await this.read<PressAnswer>("/deck/press", { form: this.form, ...press });
    this.told = answer.error?.message ?? answer.done ?? "";
    this.world.answered = [this.told];
    this.isLate = false;
    this.state = this.late ?? this.state;
    this.late = null;
    // Until it shows what came of it: pressed again, it goes by that.
    await this.world.moment();
    return answer;
  }

  // ------------------------------------------------------------ what is on it

  private async pages(): Promise<DeckInfo["layouts"][DeckForm]["pages"]> {
    return (await this.read<DeckInfo>("/deck")).layouts[this.form].pages;
  }
  /** The first button like this, and where it is. */
  private async find(like: (button: DeckButton) => boolean): Promise<{ page: string; slot: number; button: DeckButton } | null> {
    for (const { id, buttons } of await this.pages()) {
      const slot = buttons.findIndex((button) => button !== null && like(button));
      const button = buttons[slot];
      if (button) return { page: id, slot, button };
    }
    return null;
  }
  /** The words on the button for this, or these words themselves when it is something else there: "Skip this alert" is "Skip alert". */
  async wordsOn(name: string): Promise<string> {
    const label = this.labels.get(name);
    if (label !== undefined) return label;
    try {
      const { info, input, target } = await whatDoes(await this.world.client(), name, "deck");
      return deckButtonFor(info.id, input, target).label;
    } catch {
      return name;
    }
  }
  private labelled(words: string): (button: DeckButton) => boolean {
    const label = this.labels.get(words) ?? words;
    return (button) => button.label === label;
  }
  /** What a press of the first button like this sends, or null when there is none. One that asks first is answered yes. */
  private async buttonLike(like: (button: DeckButton) => boolean): Promise<Pressed | null> {
    const found = await this.find(like);
    if (!found) return null;
    return { ...buttonPress(found.page, found.slot, found.button, this.state), ...(found.button.askFirst ? { confirmed: true } : {}) };
  }
  /** What is on the Music page, by the words on it, or null. */
  private async onMusicPage(words: string): Promise<Pressed | null> {
    const page = (await this.pages()).find(({ kind }) => kind === "music")?.id;
    const control = CONTROLS[words];
    if (!page || !control) return null;
    if (control !== "music.play-pause") return { page, control };
    // One button, which says what it does now.
    const { playing } = this.state!.music;
    if (playing !== (words === "Pause")) throw new Error(`The deck shows "${playing ? "Pause" : "Play"}", and no "${words}"`);
    return { page, control, on: !playing };
  }
  /** The Music page lists every playlist, and the Scenes page every scene, by the names they have now. */
  private async inAList({ info, input }: Does): Promise<Pressed | null> {
    const list = { "music.playlist": "music", "obs.scene": "scenes" }[info.id as string];
    const page = list && (await this.pages()).find(({ kind }) => kind === list)?.id;
    return page ? { page, control: info.id as DeckBuiltInAction, target: input.target! } : null;
  }
  /** It has a button for this, whatever else is on it. */
  async has(words: string): Promise<void> {
    await this.put(await whatDoes(await this.world.client(), words, "deck"));
  }
  /** It has these buttons, as I have put them on it in the Studio: what each does, and what is chosen for it there. */
  async hasButtons(rows: readonly Record<string, string>[]): Promise<void> {
    const client = await this.world.client();
    for (const { button = "", label: written = "", "Mods can press this": forMods = "", "Ask before running": asks = "", ...choices } of rows) {
      const label = written || undefined;
      const does = await whatItDoes(this.world, button, "deck");
      const { layouts } = await client.request("remote.choices", {});
      const input = { ...does.input };
      for (const [name, choice] of Object.entries(choices)) {
        const chosen = CHOICES[name]?.(choice, layouts);
        if (!chosen) throw new Error(`A deck's button has no "${name}: ${choice}"`);
        Object.assign(input, chosen);
      }
      const made = deckButtonFor(does.info.id, input, does.target);
      this.labels.set(button, label ?? made.label);
      const isIt = (one: DeckButton): boolean => one.action === made.action && one.label === (label ?? made.label);
      if (!(await this.layout()).pages.some(({ buttons }) => buttons.some((one) => one !== null && isIt(one)))) await this.put({ ...does, input }, label);
      if (forMods || asks) await this.change(isIt, { ...(forMods ? { forMods: isOn(forMods) || undefined } : {}), ...(asks ? { askFirst: isOn(asks) } : {}) });
    }
  }
  /** One gets the place of another, as I drag it there. */
  async takesThePlaceOf(button: string, other: string): Promise<void> {
    const does = await whatItDoes(this.world, button, "deck");
    const words = await this.wordsOn(other);
    if (!(await this.layout()).pages.some(({ buttons }) => buttons.some((one) => one?.label === words))) throw new Error(`The deck has no "${other}"`);
    await this.change((one) => one.label === words, deckButtonFor(does.info.id, does.input, does.target));
  }
  private async change(which: (one: DeckButton) => boolean, to: Partial<DeckButton>): Promise<void> {
    const layout = await this.layout();
    const pages = layout.pages.map((page) => ({ ...page, buttons: page.buttons.map((one) => (one && which(one) ? { ...one, ...to } : one)) }));
    await this.world.puts((client) => client.request("deck.set", { form: this.form, layout: { ...layout, pages } }));
  }
  async layout(): Promise<DeckLayout> {
    return (await (await this.world.client()).request("deck.get", {}))[this.form];
  }
  /** Puts a button for it on the deck, as the deck's page in the Studio does. */
  private async put({ info, input, target }: Does, label?: string): Promise<void> {
    const client = await this.world.client();
    const layout = await this.layout();
    const first = layout.pages.findIndex(({ kind }) => kind === "buttons");
    const made = deckButtonFor(info.id, input, target);
    const button = label === undefined ? made : { ...made, label };
    await client.request("deck.set", {
      form: this.form,
      layout: { ...layout, pages: layout.pages.map((page, i) => (i === first ? { ...page, buttons: [...page.buttons, button] } : page)) },
    });
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ pressing

  /** The button that did this when the story first had it pressed: what it points at may be gone since. */
  private readonly pressed = new Map<string, (button: DeckButton) => boolean>();
  /** What a press of this sends; it is put on the deck first when it isn't there. */
  private async pressOf(words: string): Promise<Pressed> {
    const press = (await this.buttonLike(this.pressed.get(words) ?? this.labelled(words))) ?? (await this.onMusicPage(words));
    if (press) return press;
    const does = await whatDoes(await this.world.client(), words, "deck");
    // One with words of my own on it, or that was made for more than this.
    const same = ({ action, input }: DeckButton): boolean => action === does.info.id && isDeepStrictEqual(input, does.input);
    this.pressed.set(words, same);
    const there = (await this.buttonLike(same)) ?? (await this.inAList(does));
    if (there) return there;
    await this.put(does);
    return (await this.buttonLike(same))!;
  }
  async press(words: string): Promise<void> {
    await this.connected();
    await this.send(await this.pressOf(words));
  }
  /** Pressed and answered "no", or by something that never asks. */
  async pressWithoutAYes(words: string): Promise<void> {
    await this.connected();
    const { confirmed: _, ...press } = await this.pressOf(words);
    await this.send(press);
  }
  /** It still shows one button where there is another by now. */
  async pressWhatWasThere(old: string, now: string): Promise<void> {
    await this.connected();
    const there = await this.find(this.labelled(now));
    if (!there) throw new Error(`The deck has no "${now}"`);
    const { info, input } = await whatDoes(await this.world.client(), old, "deck");
    await this.send(buttonPress(there.page, there.slot, deckButtonFor(info.id, input), this.state));
  }
  /** What is sent as it goes down is what it is let go with. */
  private readonly held = new Map<string, Pressed>();
  async hold(words: string): Promise<void> {
    await this.connected();
    const press = await this.pressOf(words);
    this.held.set(words, press);
    await this.send({ ...press, down: true });
  }
  async letGo(words: string): Promise<void> {
    const press = this.held.get(words);
    if (!press) throw new Error(`"${words}" isn't held on ${this.name}`);
    this.held.delete(words);
    await this.send({ ...press, down: false });
  }
  /** A slider of the Music page. */
  async drag(words: string, value: number): Promise<void> {
    await this.connected();
    const page = (await this.pages()).find(({ kind }) => kind === "music")!.id;
    const control = { Stream: "music.stream-volume", Listen: "music.listen-volume" }[words] as DeckBuiltInAction | undefined;
    if (!control) throw new Error(`The deck has no slider "${words}"`);
    await this.send({ page, control, value });
  }
  /** Something on it asks for more than its buttons do. */
  async asksFor(words: string): Promise<void> {
    await this.connected();
    const { info, input } = await whatDoes(await this.world.client(), words, "deck");
    const { error } = await this.read<PressAnswer>("/actions/run", { action: info.id, input });
    this.told = error?.message ?? "";
    await this.world.moment();
  }

  // ------------------------------------------------------------ what it knows, and shows

  /** I begin to do something. */
  marks(): void {
    if (!this.isLate) this.before = this.state;
  }
  /** The last thing I did hasn't reached it, and won't until it has been pressed again. */
  doesntKnowYet(): void {
    if (!this.before) throw new Error(`${this.name} has shown nothing yet`);
    this.isLate = true;
    this.late = this.state;
    this.state = this.before;
  }
  async face(words: string): Promise<Face> {
    await this.connected();
    const found = await this.find(this.labelled(words));
    if (!found) throw new Error(`${this.name} has no "${words}"`);
    const { lit, note, says } = deckButtonLook(found.button, this.state);
    // One that is there to say how things are does so in place of its name.
    return { look: lit ? "lit" : "plain", says: says?.label ?? note ?? "" };
  }
  /** Its Scenes page: each scene, and whether it says that it is live. */
  async liveScenes(): Promise<string[]> {
    await this.connected();
    const { obs } = this.state!;
    return (obs?.scenes ?? []).filter((scene) => scene === obs?.scene);
  }
  async readsChat(): Promise<{ name: string; text: string }[]> {
    await this.connected();
    return (await this.read<{ chat: { name: string; text: string }[] }>("/recent")).chat.map(({ name, text }) => ({ name, text }));
  }
  /** Its panic key, held for as long as that takes. */
  async setsOffPanic(): Promise<void> {
    await this.connected();
    const { error } = await this.read<PressAnswer>("/deck/panic", { do: "press" });
    this.told = error?.message ?? "";
    await this.world.moment();
  }
  /** Its page is closed, and its feed with it. */
  async closes(): Promise<void> {
    this.feed?.close();
    await this.world.moment();
  }
  /** My PC hears nothing from it for this long. */
  async isSilentFor(ms: number): Promise<void> {
    this.isSilent = true;
    await this.world.time.advance(ms);
    this.isSilent = false;
  }

  // ------------------------------------------------------------ pairing

  /** The digits it typed, and what came of that: my PC's question, or why not. */
  typed = "";
  /** The four digits it shows, to compare with my PC's. */
  check: string | null = null;
  private request: string | null = null;
  async types(code: string): Promise<void> {
    this.typed = code;
    const { error, ...open } = await this.read<{ request?: string; check?: string; error?: { message: string } }>("/pair/open", { code });
    this.told = error?.message ?? "";
    this.world.answered = [];
    this.request = open.request ?? null;
    this.check = open.check ?? null;
    // "Pair this phone", on the page that comes next.
    if (this.request) await this.read("/pair/ask", { request: this.request });
    await this.world.moment();
  }
  /** "Cancel" on the phone. */
  async cancels(): Promise<void> {
    await this.read("/pair/cancel", { request: this.request });
  }
  /** Its page looks whether my PC has answered, and keeps the key it is given. */
  private async looks(): Promise<void> {
    if (!this.request) return;
    const { token } = await this.read<{ token?: string }>("/pair/status", { request: this.request });
    if (!token) return;
    this.key = token;
    this.request = null;
  }
  async isPaired(): Promise<void> {
    const { world } = this;
    const client = await world.client();
    await world.decks.showsACode();
    await this.types(world.decks.code!);
    const { asking } = (await client.request("remote.get", {})).pairing;
    await client.request("remote.pairAnswer", { id: asking.find(({ check }) => check === this.check)!.id, allow: true });
    await this.looks();
    expect(this.key, `the key of ${this.name}`).not.toBeNull();
  }
  /** Presses "Pause alerts" on it, looks whether alerts are the other way round for it, and puts them back. */
  async canPress(): Promise<boolean> {
    const { world } = this;
    if ((await this.portNow()) === null) return false;
    await this.looks();
    const client = await world.client();
    const paused = async (): Promise<boolean> => (await client.request("queues.getState", {})).lanes.find(({ id }) => id === "alerts")!.paused;
    const before = await paused();
    const { pages } = await this.layout();
    const page = pages.find(({ buttons }) => buttons.some((button) => button?.action === "alerts.pause"))!;
    const slot = page.buttons.findIndex((button) => button?.action === "alerts.pause");
    const press = { form: this.form, page: page.id, slot, shown: { action: "alerts.pause", input: {} } };
    await this.ask("/deck/press", { ...press, on: !before });
    await world.time.settle();
    if ((await paused()) === before) return false;
    await this.ask("/deck/press", { ...press, on: before });
    await world.time.settle();
    return true;
  }
}
/** What the Deck layout page lets me choose for a button of the overlay's, as what is kept of it. */
const CHOICES: Record<string, (choice: string, layouts: { id: string; name: string }[]) => RemoteActionInput | undefined> = {
  In: (choice, layouts) => {
    if (choice === "Every layout that has it") return {};
    const it = layouts.find(({ name }) => choice === `Only ${name}`);
    return it && { layout: it.id };
  },
  "Each press": (choice) => ({ "Switches it: shows it, then hides it": {}, "Hides it": { show: false }, "Shows it": { show: true } })[choice],
  Then: (choice) => {
    if (choice === "It stays as it is left") return {};
    const [, seconds] = /^Puts it back after (\d+) seconds$/.exec(choice) ?? [];
    return seconds ? { value: Number(seconds) } : undefined;
  },
};

// ------------------------------------------------------------ ShowSteward's own plugins

/** As the plugins ask: with no page behind them. */
const http: RemoteHttp = async ({ method, url, headers, body, timeoutMs }) => {
  const answer = await fetch(url, { method, headers, ...(body === undefined ? {} : { body }), signal: AbortSignal.timeout(timeoutMs) });
  return { status: answer.status, body: await answer.json().catch(() => undefined) };
};
const socket = (url: string, protocols: string[]): RemoteSocket => new WebSocket(url, protocols) as unknown as RemoteSocket;

/** Where the ShowSteward that runs now has said it is, or null. */
const whereItIs = async (world: World): Promise<LocalConnection | null> =>
  readConnection({
    env: { [CONNECTION_DIR_ENV]: await world.connectionDir() },
    platform: process.platform,
    home: "",
    readFile: (file) => readFile(file, "utf8"),
    // Each ShowSteward of a scenario is in this process, and takes its file away as it closes. One that crashed leaves it.
    isRunning: (pid) => pid === process.pid && world.isRunning,
  });

type KeyAction = Parameters<Deck["keyDown"]>[0];
type DialAction = Parameters<Deck["rotate"]>[0];
type KeyPress = Parameters<Deck["keyDown"]>[1];
/** A key or a dial, and what the plugin has drawn on it. */
interface Key {
  info: Does["info"];
  action: KeyAction & DialAction;
  settings: KeyPress["settings"];
  image: string;
  title: string;
  /** What a dial's strip says beside its picture. */
  value: string | null;
  /** The warning triangle, since it was last pressed. */
  warned: boolean;
}
/** A key's look, by the colour of its face (faces.ts). */
const LOOKS: Record<string, string> = { "#26222d": "plain", "#4a2a3d": "lit", "#c43333": "lit", "#4a3d26": "amber" };
const AMBER_DOT = '<circle cx="124" cy="20" r="8" fill="#f2b84b"/>';
const VERSION = /"version":\d+/;

export class StreamDeck {
  private readonly connection: Connection;
  private readonly deck: Deck;
  private readonly keys = new Map<string, Key>();
  /** Which key a scenario means, by the words it has for it. */
  private readonly called = new Map<string, string>();
  /** How ShowSteward and the plugin talk to each other, by ShowSteward's side of it: another number when one is too old for the other. */
  private speaks = REMOTE_API_VERSION;
  /** The plugin's version, where the story says which. */
  version = PLUGIN_VERSION;
  private feed: RemoteSocket | null = null;
  private started = false;
  private over = false;
  /** The key whose settings are open in the Stream Deck app: the one pressed last. */
  private shown: string | undefined;
  /** What those settings say. */
  private pane: InspectorView | null = null;

  constructor(private readonly world: World) {
    const says = (): string => localAppText({ id: "stream-deck", version: this.version });
    this.connection = new Connection({
      find: () => whereItIs(world),
      get app() {
        return says();
      },
      http,
      socket: (url, protocols) => {
        const it = socket(url, protocols);
        this.feed = it;
        const hears = new Proxy(it, {
          get: (of, name) => {
            const value: unknown = Reflect.get(of, name, of);
            return typeof value === "function" ? (value as (...args: unknown[]) => unknown).bind(of) : value;
          },
          set: (of, name, value: unknown) => {
            if (name !== "onmessage" || typeof value !== "function") return Reflect.set(of, name, value, of);
            const said = (event: { data: unknown }): unknown =>
              (value as (event: unknown) => unknown)({ ...event, data: String(event.data).replace(VERSION, `"version":${this.speaks}`) });
            return Reflect.set(of, name, said, of);
          },
        });
        return this.speaks === REMOTE_API_VERSION ? it : hears;
      },
      // The plugin goes with the scenario: it looks for ShowSteward for as long as it runs.
      setTimer: (run, ms) => (this.over ? null : setTimeout(run, ms)),
      clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
      now: () => Date.now(),
    });
    this.deck = new Deck({
      connection: this.connection,
      inspector: { currentId: () => this.shown, send: (view) => Promise.resolve(void (this.pane = view as unknown as InspectorView)) },
      log: () => undefined,
    });
    this.connection.onChange(() => this.deck.redrawAll());
  }
  /** The Stream Deck app runs, and its plugin with it. It looks for ShowSteward by itself, every two seconds. */
  async runs(): Promise<void> {
    await this.world.client();
    if (!this.started) {
      this.started = true;
      this.world.after(() => (this.over = true));
      this.connection.start();
    }
    await this.world.time.advance(2_500);
  }
  async connected(): Promise<void> {
    if (!this.started) await this.runs();
    await this.world.client();
    await this.world.time.sees(() => expect(this.connection.status.message).toBe("Connected to ShowSteward."), 250, 10_000);
  }
  /** What Elgato's program tells the plugin is plugged in, and how many of our keys each shows. */
  async isPluggedIn(devices: readonly DeviceSeen[]): Promise<void> {
    await this.connected();
    await this.world.puts(() => this.connection.hardware(hardwareReport(devices)));
  }
  /** Elgato's program is closed, and the plugin with it. */
  async closes(): Promise<void> {
    this.over = true;
    this.feed?.close();
    await this.world.moment();
  }
  /** One of the two is older than the other can work with. */
  isTooOld(older: "plugin" | "ShowSteward"): void {
    this.speaks = REMOTE_API_VERSION + (older === "plugin" ? 1 : -1);
  }
  /** Puts this on a key, or on a dial. */
  private put({ info, input, target }: Does, isDial = false): string {
    const id = JSON.stringify([info.id, input, isDial]);
    if (this.keys.has(id)) return id;
    const settings = { ...input, ...(target === undefined ? {} : { targetName: target }) } as KeyPress["settings"];
    const draws = (change: (key: Key) => void): Promise<void> => Promise.resolve(change(this.keys.get(id)!));
    // As much of the Stream Deck's own key as the plugin uses.
    const action = {
      id,
      isKey: () => !isDial,
      isDial: () => isDial,
      setState: () => Promise.resolve(),
      setImage: (image: string) => draws((key) => (key.image = decodeURIComponent(image))),
      setTitle: (title?: string) => draws((key) => (key.title = title ?? "")),
      setFeedback: ({ value }: { value: string }) => draws((key) => (key.value = value)),
      showOk: () => Promise.resolve(),
      showAlert: () => draws((key) => (key.warned = true)),
    } as unknown as Key["action"];
    this.keys.set(id, { info, action, settings, image: "", title: "", value: null, warned: false });
    this.deck.appear(info, action, settings);
    return id;
  }
  /** These are on it, as they were dragged there in the Stream Deck app. */
  async hasKeys(rows: readonly Record<string, string>[]): Promise<void> {
    for (const { key = "", with: chosen = "" } of rows) {
      if (!["", "a dial", "no microphone chosen"].includes(chosen)) throw new Error(`No key is put on a Stream Deck with "${chosen}"`);
      this.called.set(key, this.put(await whatItDoes(this.world, key, "deck"), chosen === "a dial"));
    }
    await this.connected();
    await this.world.time.settle();
  }
  private async key(words: string): Promise<Key> {
    const id = this.called.get(words) ?? this.put(await whatItDoes(this.world, words, "deck"));
    this.called.set(words, id);
    return this.keys.get(id)!;
  }
  hasDial(words: string): boolean {
    return this.keys.get(this.called.get(words) ?? "")?.action.isDial() === true;
  }
  /** The settings of the one that is pressed are open beside it. */
  private async touch(words: string): Promise<Key> {
    await this.connected();
    const key = await this.key(words);
    this.shown = key.action.id;
    key.warned = false;
    return key;
  }
  private async down({ action, settings }: Key): Promise<void> {
    await this.world.time.during(this.deck.keyDown(action, { settings, isInMultiAction: false } as KeyPress), 50);
  }
  private async up({ action }: Key): Promise<void> {
    const { world } = this;
    await world.time.during(this.deck.keyUp(action), 50);
    await world.time.settle();
    world.answered = [this.pane?.lastProblem ?? ""].filter(Boolean);
  }
  async press(words: string): Promise<void> {
    const key = await this.touch(words);
    await this.down(key);
    // As long as a finger is on it.
    await this.world.time.advance(100);
    await this.up(key);
  }
  async hold(words: string): Promise<void> {
    await this.down(await this.touch(words));
    await this.world.time.settle();
  }
  async letGo(words: string): Promise<void> {
    await this.up(await this.key(words));
  }
  /** Another page of keys: none of these is there any more. */
  async goesToAnotherPage(): Promise<void> {
    for (const id of this.keys.keys()) this.deck.disappear(id);
    this.keys.clear();
    this.called.clear();
    await this.world.moment();
  }
  /** `ticks`: how far, to the right for more. It says so a few clicks at a time, as fast as a hand turns it. */
  async turn(words: string, ticks: number): Promise<void> {
    const { action } = await this.touch(words);
    const step = Math.sign(ticks);
    for (let left = Math.abs(ticks); left > 0; left -= 3) {
      this.deck.rotate(action, step * Math.min(3, left));
      await this.world.time.advance(40);
    }
    await this.world.moment();
  }
  async pushDial(words: string): Promise<void> {
    const { action } = await this.touch(words);
    await this.world.time.during(this.deck.dialPush(action), 50);
    await this.world.moment();
  }

  /** How a key looks now; "every key" when they all look the same way. */
  face(words: string): Face & { has: string[] } {
    if (words === "every key") {
      const faces = [...this.called.keys()].map((one) => this.face(one));
      const first = faces[0]!;
      return { ...first, has: first.has.filter((one) => faces.every(({ has }) => has.includes(one))) };
    }
    const { image, title, value, warned } = this.keys.get(this.called.get(words) ?? "") ?? {};
    if (image === undefined) throw new Error(`My Stream Deck has no key "${words}"`);
    const [, colour = ""] = /<rect [^>]*fill="(#\w+)"/.exec(image) ?? [];
    const [, text = ""] = /<text [^>]*>([^<]*)</.exec(image) ?? [];
    return {
      look: LOOKS[colour] ?? (image ? `a face of ${colour}` : "not drawn"),
      says: value ?? text,
      has: [...(image.includes(AMBER_DOT) ? ["an amber dot"] : []), ...(warned ? ["the warning triangle"] : []), ...(title ? [`the title ${title}`] : [])],
    };
  }
  /** What the settings of a key say of the connection, and of its last press. */
  says(): string[] {
    const problem = this.pane?.lastProblem;
    return [this.connection.status.message, ...(problem ? [`Last press: ${problem}`] : [])];
  }
}

/** The plugin's version, which ShowSteward shows (LoupedeckPackage.yaml). */
const LOUPEDECK_VERSION = "1.4.0";

export class Loupedeck {
  private link: { client: RemoteApiClient; to: LocalConnection } | null = null;
  private state: RemoteStateView | null = null;
  /** Keys that say "Press again", and until when. */
  private readonly asking = new Map<string, number>();
  /** Holds that are on: a key is pressed once to hold, and once more to let go. */
  private readonly holding = new Set<string>();
  private stopFeed: (() => void) | null = null;
  constructor(private readonly world: World) {}

  async connected(): Promise<RemoteApiClient> {
    const { world } = this;
    await world.client();
    const to = await whereItIs(world);
    if (!to) throw new Error("The Loupedeck's plugin can't find ShowSteward");
    if (this.link?.to.key !== to.key || !this.state) {
      const client = createRemoteApiClient({
        origin: remoteOrigin(to.port),
        token: to.key,
        app: localAppText({ id: "loupedeck", version: LOUPEDECK_VERSION }),
        http,
        socket,
      });
      this.link = { client, to };
      this.state = null;
      this.holding.clear();
      await world.time.during(client.whoami());
      this.stopFeed = client.feed({
        onEvent: (event) => {
          if (event.type === "state") this.state = event.state;
        },
        onClose: () => (this.state = null),
      });
      await world.time.sees(() => expect(this.state, "what the Loupedeck is told").not.toBeNull());
    }
    return this.link.client;
  }
  /** The Loupedeck software is closed, and the plugin with it. */
  async stops(): Promise<void> {
    this.stopFeed?.();
    this.link = null;
    this.state = null;
    await this.world.moment();
  }
  /** A counter's dial says how far it was turned, and never the count it shows (ShowStewardCounterDial.cs). */
  async turn(name: string, clicks: number): Promise<void> {
    const { world } = this;
    const client = await this.connected();
    const { id, step, min } = (await world.time.during(client.choices())).counters.find((one) => one.name === name)!;
    const now = this.state!.counters!.find((one) => one.id === id)!.value;
    const by = Math.max(now + clicks * step, min ?? -Infinity) - now;
    if (by === 0) return;
    await world.time.during(client.run({ action: by > 0 ? "counters.add" : "counters.subtract", input: { target: id, value: Math.abs(by) } }), 50);
    await world.time.settle();
  }
  /** All that it can put on a key, by its kind and its name, and what else it is told of each. */
  async isToldOf(): Promise<{ kind: string; name: string; with: string[] }[]> {
    const { world } = this;
    const client = await this.connected();
    const { scenes, commands, counters, playlists, widgets, layouts } = await world.time.during(client.choices());
    const answer = await world.homeNetwork.call({
      port: this.link!.to.port,
      path: `${REMOTE_API_BASE}/actions`,
      headers: { Authorization: `Bearer ${this.link!.to.key}` },
      address: "127.0.0.1",
    });
    const { actions } = JSON.parse(answer!.text) as { actions: { label: string }[] };
    const count = (id: string): number | undefined => this.state!.counters!.find((one) => one.id === id)?.value;
    const names = (all: readonly string[]): string => all.map((id) => layouts.find((one) => one.id === id)?.name ?? id).join(", ");
    return [
      ...scenes.map((name) => ({ kind: "scene", name, with: [""] })),
      ...commands.map(({ name }) => ({ kind: "command", name, with: [""] })),
      ...counters.map(({ id, name, min }) => ({ kind: "counter", name, with: [`at ${count(id)}`, `${min} as its lowest count`] })),
      ...playlists.map(({ name }) => ({ kind: "playlist", name, with: [""] })),
      ...widgets.map((widget) => ({ kind: "widget", name: widget.name, with: [`layouts ${names(widget.layouts)}`] })),
      ...actions.map(({ label }) => ({ kind: "action", name: label, with: [""] })),
    ];
  }
  async press(words: string): Promise<void> {
    const { world } = this;
    const client = await this.connected();
    const { info, input } = await whatDoes(await world.client(), words, "deck");
    const key = JSON.stringify([info.id, input]);
    const confirmed = (this.asking.get(key) ?? 0) > world.time.now() || (info.id === "panic.press" && this.lit(info, input) === true);
    this.asking.delete(key);
    if (info.askFirst && !confirmed) {
      this.asking.set(key, world.time.now() + 4_000);
      world.answered = ["Press again to confirm"];
      return;
    }
    const down = !this.holding.has(key);
    const lit = this.lit(info, input);
    const answer = await world.time.during(
      client.run({
        action: info.id,
        input,
        ...(confirmed ? { confirmed } : {}),
        ...(info.kind === "hold" ? { down } : {}),
        ...(info.kind === "toggle" && lit !== null ? { on: !lit } : {}),
      }),
      50,
    );
    if (info.kind === "hold" && answer.ok) this.holding[down ? "add" : "delete"](key);
    // Only what went wrong is written on the key.
    world.answered = answer.ok ? [] : [answer.reason];
    await world.time.settle();
  }
  private lit(info: Does["info"], input: RemoteActionInput): boolean | null {
    return remoteActionLit(info.id, input, this.state!);
  }
}

/** All that the streamer has. */
export class Decks {
  readonly keyboard: Keyboard;
  readonly phone: WebDeck;
  readonly tablet: WebDeck;
  readonly streamDeck: StreamDeck;
  readonly loupedeck: Loupedeck;
  /** The digits that the Decks page showed when the story said that it shows a code. */
  code: string | null = null;
  /** The four digits that the next phone to pair and my PC show, where the story says them. */
  check: string | undefined;
  private leavePage: (() => Promise<unknown>) | null = null;
  private readonly devices = new Map<string, WebDeck>();
  constructor(private readonly world: World) {
    this.keyboard = new Keyboard(world);
    this.phone = this.device("iPhone · Safari");
    this.tablet = this.device("iPad · Safari");
    this.streamDeck = new StreamDeck(world);
    this.loupedeck = new Loupedeck(world);
  }
  /** A phone or tablet, by the name ShowSteward gives it. */
  device(name: string): WebDeck {
    const there = this.devices.get(name);
    if (there) return there;
    const made = new WebDeck(this.world, name, name.startsWith("iPad") ? "tablet" : "phone");
    this.devices.set(name, made);
    return made;
  }
  /** I begin to do something. */
  marks(): void {
    for (const device of this.devices.values()) device.marks();
  }

  /** The Decks page is open, with the web deck on. It makes another code by itself as soon as one is used, or has run out. */
  async showsACode(): Promise<void> {
    const client = await this.world.client();
    await this.leavesPage();
    await client.request("remote.setLan", { enabled: true });
    let runsOut: NodeJS.Timeout | undefined;
    const shows = async (): Promise<string> => {
      const { code, expiresAt } = await client.request("remote.pairStart", {});
      clearTimeout(runsOut);
      runsOut = setTimeout(() => void shows().catch(() => undefined), expiresAt - Date.now());
      return code;
    };
    const stop = client.subscribe("remote.state", ({ pairing }) => {
      if (pairing.codeUsed) void shows().catch(() => undefined);
    });
    this.code = await shows();
    const leaves = async (): Promise<unknown> => {
      stop();
      clearTimeout(runsOut);
      this.leavePage = null;
      return client.request("remote.pairStop", {}).catch(() => undefined);
    };
    this.leavePage = leaves;
    this.world.after(leaves);
    await this.world.time.settle();
  }
  async leavesPage(): Promise<void> {
    await this.leavePage?.();
    await this.world.time.settle();
  }

  private lastPort: number | null = null;
  /** Where the web deck is, or was when it was last on. */
  async webDeckPort(): Promise<number> {
    const client = await this.world.client();
    const { lan } = await client.request("remote.get", {});
    if (lan.port !== null) return lan.port;
    // It has to have been somewhere for anybody to call there.
    const { lan: on } = await client.request("remote.setLan", { enabled: true });
    this.lastPort ??= on.port;
    await client.request("remote.setLan", { enabled: false });
    return this.lastPort!;
  }

  /** ShowSteward is gone from one moment to the next, so the file that says where it is stays. */
  async leavesItsFile(goes: () => Promise<void>): Promise<void> {
    const file = await this.world.connectionDir();
    const asItWas = `${file}-as-it-was`;
    await cp(file, asItWas, { recursive: true });
    await goes();
    await mkdir(file, { recursive: true });
    await cp(asItWas, file, { recursive: true });
    await rm(asItWas, { recursive: true, force: true });
  }
}
/** Where a scenario's ShowSteward says where it is, for its plugins: never in the streamer's own place for it. */
export const connectionDirIn = (dir: string): string => path.join(dir, "connection");
