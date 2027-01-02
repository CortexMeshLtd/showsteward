/**
 * Philips Hue lights (S-53, S-17-lights; decision record 63; research 18). ShowSteward works with Philips Hue; it
 * isn't made by Signify.
 *
 * - Finding: the home network first (mDNS `_hue._tcp`), then Signify's bridge finder (at most once in 15 minutes,
 *   also across a restart), then a typed address. Each answer is checked with the bridge's own `/api/0/config`.
 * - Pairing: "I'm 18 or over" first (asked once), then 30 seconds for the bridge's button; the button pressed
 *   chooses the bridge. The key it gives is kept in the secure store and nowhere else.
 * - Every later request is HTTPS to the paired bridge, trusting only the certificate it had at pairing. Another
 *   certificate is "This isn't the bridge you paired": nothing is sent to it. Never HTTP.
 * - Commands go through the sender (sender.ts): a room at most once a second, lights ten a second, merged per target.
 *   Fades are always sent; a flash is the bridge's own blink or breathe, never a loop of on and off.
 * - A step while the bridge isn't answering is skipped at once, with the reason, and nothing else waits. Steps are
 *   used for real in tests and rehearsals too ("Lights, web requests and programs are used for real").
 * - Put back: each light's state (or the room's scene) is read just before the step, and put back after the time,
 *   even after the rule has ended. A later step on the same lights wins: with its own put back it takes over the
 *   earlier one, so the lights end as they were before both; without one, the earlier put back is dropped for them.
 */
import {
  findHueScene,
  findHueTarget,
  HUE_ACTION,
  hueStepSchema,
  LIGHT_SWATCHES,
  LIGHTS_LIMITS,
  putBackMs,
  type HueFound,
  type HueLists,
  type HueState,
  type HueStep,
  type HueTarget,
  type LightsResult,
} from "@showsteward/protocol";
import type { ActionContext, ActionDefinition } from "../engine/index.js";
import { hexToXy, kelvinToMirek, lightsPutBackArea, PUT_BACK_STALE_MS, whiteKelvin, type KeptHuePutBack, type MdnsBrowse } from "../lights/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { hueArea, type HueBridgeKept, type HueSettings } from "./area.js";
import {
  addressText,
  BridgeError,
  openBridgeLink,
  parseBridgeAddress,
  probeBridge,
  type BridgeAddress,
  type BridgeFailure,
  type BridgeLink,
  type PinnedCert,
} from "./bridge-link.js";
import { activeSceneOf, dataOf, lightNowOf, listsOf, type ActiveScene, type LightNow } from "./lists.js";
import { createSender, type Sender } from "./sender.js";

/** The bridge's key, in the secure store. */
export const HUE_SECRET = "hue.application-key";
/**
 * What the secure store holds: the key, with the id and certificate fingerprint of the bridge that gave it. It is sent
 * only to that bridge (lesson 205). An earlier copy kept the key alone: that one is the bridge's that is kept on this
 * PC, and is noted so when it is first read; never one that has come with a backup.
 */
interface HeldKey {
  id: string;
  fingerprint: string;
  key: string;
}
type BridgeKnown = Pick<HeldKey, "id" | "fingerprint">;
const isFor = (held: BridgeKnown | null | undefined, bridge: BridgeKnown): boolean => held?.id === bridge.id && held.fingerprint === bridge.fingerprint;
const keepKey = (bridge: BridgeKnown, key: string): string => JSON.stringify({ id: bridge.id, fingerprint: bridge.fingerprint, key });
/** `bridge` null: kept by an earlier copy, with no bridge noted. */
function heldKey(raw: string): { key: string; bridge: BridgeKnown | null } | null {
  if (!raw.startsWith("{")) return raw === "" ? null : { key: raw, bridge: null };
  try {
    const v = JSON.parse(raw) as Partial<HeldKey>;
    return typeof v.id === "string" && typeof v.fingerprint === "string" && typeof v.key === "string" && v.key !== ""
      ? { key: v.key, bridge: { id: v.id, fingerprint: v.fingerprint } }
      : null;
  } catch {
    return null;
  }
}
/** Signify's bridge finder. */
export const HUE_FINDER = "https://discovery.meethue.com";
/** Signify's finder may be asked once in this long. */
export const FINDER_EVERY_MS = LIGHTS_LIMITS.finderEveryMs;
/** The bridge is asked for a key this often while its button is waited for. */
export const PAIR_EVERY_MS = 1_000;
/** A bridge that isn't answering is checked again this often. */
export const RECHECK_MS = 60_000;
/** The fade a put back uses. */
export const PUT_BACK_FADE_MS = 400;
const FIND_MS = 3_000;
const FINDER_TIMEOUT_MS = 5_000;
const STOP_MS = 4_000;

export const NOT_CONNECTED = "Connect your Hue Bridge first, in Integrations.";
export const NOT_ANSWERING = "Your Hue Bridge isn't answering, so this step was skipped.";
export const NOTE_FIRST = "Read the note about light effects first, in Integrations, Philips Hue lights.";
export const DIFFERENT = "This isn't the bridge you paired, so this step was skipped. Pair again in Integrations, Philips Hue lights.";
export const KEY_REFUSED = "Your Hue Bridge didn't accept ShowSteward's key, so this step was skipped. Pair again in Integrations, Philips Hue lights.";
export const KEY_MISSING = "ShowSteward's key for your Hue Bridge isn't on this PC, so this step was skipped. Pair again in Integrations, Philips Hue lights.";
export const KEY_UNREADABLE = "This PC's secure store couldn't be read, so ShowSteward couldn't use your Hue Bridge's key and this step was skipped.";
export const CERTIFICATE_ENDED = "Your Hue Bridge's certificate has ended, going by this PC's clock, so this step was skipped. Check this PC's date and time.";
export const CERTIFICATE_EARLY =
  "Your Hue Bridge's certificate isn't good yet, going by this PC's clock, so this step was skipped. Check this PC's date and time.";
export const NO_PRESS = "The bridge didn't hear its button.";
export const ADULT_FIRST = "Tick I'm 18 or over first, as Signify's terms for Hue ask.";
const OFF = "Philips Hue lights are switched off in this copy of ShowSteward.";
const BAD_ADDRESS = "That isn't an address ShowSteward can use. Type it as 192.168.1.40.";
const NOT_A_BRIDGE = "That isn't a Hue Bridge.";
/** Why a bridge couldn't be paired with, when it isn't its button. */
const PAIR_TROUBLE: Partial<Record<BridgeFailure, string>> = {
  different: "This isn't the bridge that was found. Look again.",
  "certificate-ended":
    "The bridge's certificate has ended, going by this PC's clock, so ShowSteward can't pair with it. Check this PC's date and time, then try again.",
  "certificate-early":
    "The bridge's certificate isn't good yet, going by this PC's clock, so ShowSteward can't pair with it. Check this PC's date and time, then try again.",
};
const nothingAt = (address: string): string => `Nothing answered at ${address}. Check the router, and that the bridge's second light is on.`;

/** A change refused, with why, in words for the streamer. */
export class HueRefusal extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HueRefusal";
  }
}

export interface HueDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  secrets: SecretStore;
  /** So the key never shows in a log. */
  registerSecret: (value: string) => void;
  /** Finds bridges on the network; null: never looks (a copy made for testing). */
  browse: MdnsBrowse | null;
  /** Signify's bridge finder, a pretend one's address in tests; null: never asked. */
  finder: string | null;
  /** False: a copy made for testing with no pretend bridge. It contacts nothing. */
  available: boolean;
  /** This computer's name, for the name the bridge lists ShowSteward under. */
  computerName: string;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** How long pairing waits for the bridge's button. Default LIGHTS_LIMITS.pairSeconds; a test of the whole app may shorten it. */
  pairMs?: () => number;
}

export interface Hue {
  state(): HueState;
  subscribe(listener: (state: HueState) => void): () => void;
  /**
   * Checks the kept bridge at its address and reads its lists, and takes up what an earlier run left to put back.
   * Returns a stop, which puts back what waits (as stop() does) before it closes the link (LIGHT5-1).
   */
  start(): () => Promise<void>;
  /** Puts back whatever waits to be put back, now, then closes. */
  stop(): Promise<void>;
  /** Looks for bridges, or checks a typed address. */
  find(address?: string): Promise<HueState>;
  adult(): Promise<HueState>;
  /** Waits 30 seconds for the button of one of these bridges. Answers at once. Throws a HueRefusal. */
  pair(bridges: string[]): Promise<HueState>;
  cancelPair(): Promise<HueState>;
  disconnect(): Promise<HueState>;
  refresh(): Promise<HueState>;
  noteSeen(): Promise<HueState>;
  tryTarget(target: HueTarget): Promise<LightsResult>;
  readonly action: ActionDefinition<HueStep>;
}

/** "ShowSteward#<computer>", cut to what the bridge takes: device at most 19 characters, 40 in all. */
export function deviceType(computerName: string): string {
  const device =
    computerName
      .replace(/[^A-Za-z0-9 _-]/g, "")
      .trim()
      .slice(0, 19) || "PC";
  return `ShowSteward#${device}`.slice(0, 40);
}

/** What a step changes: the resource to send to, its lights, and the room or zone (for its scene). */
interface Aim {
  path: string;
  lights: string[];
  group: string | null;
  name: string;
  /** Some of its lights show colours (true when not known). */
  colour: boolean;
  /** The whites all of its lights can show. */
  mirek: { min: number; max: number };
  /** The bridge's own blinks every light in it can do; null when not known. */
  signals: Set<string> | null;
  /** The step's Hue scene as found on the bridge now (by its id, or by its name in the room); missing: the step's own. */
  scene?: { id: string; name: string };
  /** Found by its name, as its id isn't on the bridge paired now (S-53: steps keep their rooms after pairing again). */
  byName?: boolean;
}

/** The command a step sends, and its words for the run's notes. Exported for tests. */
export function commandOf(step: HueStep, aim: Aim): { path: string; body: Record<string, unknown>; words: string } {
  const dynamics = { duration: Math.round(step.fadeSeconds * 1000) };
  const swatch = (hex: string): string => LIGHT_SWATCHES.find((s) => s.colour.toLowerCase() === hex.toLowerCase())?.name.toLowerCase() ?? hex;
  const xy = (hex: string): { xy: { x: number; y: number } } => ({ xy: hexToXy(hex) });
  switch (step.do) {
    case "on":
      // S-17-lights: "Turn on works the same way, with their last colour": no brightness is sent, so each light comes on as
      // it was. Research 18: Hue lights keep their colour and brightness while off; some lights from other makers on a Hue
      // Bridge may come on dim. The step that sets a brightness is Colour and brightness.
      return { path: aim.path, body: { on: { on: true }, dynamics }, words: `turned on ${aim.name}` };
    case "off":
      return { path: aim.path, body: { on: { on: false }, dynamics }, words: `turned off ${aim.name}` };
    case "colour": {
      const kelvin = whiteKelvin(step.colour);
      const colour =
        kelvin !== null ? { color_temperature: { mirek: kelvinToMirek(kelvin, aim.mirek.min, aim.mirek.max) } } : aim.colour ? { color: xy(step.colour) } : {};
      return {
        path: aim.path,
        body: { on: { on: true }, dimming: { brightness: step.brightness }, ...colour, dynamics },
        words: `set ${aim.name} to ${swatch(step.colour)} at ${step.brightness}%`,
      };
    }
    case "scene": {
      if (!step.scene) throw new Error("The step isn't finished: choose the Hue scene.");
      const scene = aim.scene ?? step.scene;
      return {
        path: `scene/${pathId(scene.id)}`,
        body: { recall: { action: "active", duration: dynamics.duration } },
        words: `recalled the scene ${scene.name}`,
      };
    }
    case "flash": {
      const duration = step.flash.seconds * 1000;
      const [first = "#ff5ca8", second] = step.flash.colours;
      const can = (signal: string): boolean => aim.signals === null || aim.signals.has(signal);
      const breathe = { path: aim.path, body: { alert: { action: "breathe" } }, words: `made ${aim.name} breathe once` };
      switch (step.flash.how) {
        case "breathe":
          return breathe;
        case "blink":
          return can("on_off")
            ? { path: aim.path, body: { signaling: { signal: "on_off", duration } }, words: `blinked ${aim.name} for ${step.flash.seconds} seconds` }
            : breathe;
        case "blink-colour":
          return can("on_off_color")
            ? {
                path: aim.path,
                body: { signaling: { signal: "on_off_color", duration, colors: [xy(first)] } },
                words: `blinked ${aim.name} ${swatch(first)} for ${step.flash.seconds} seconds`,
              }
            : breathe;
        case "swap":
          return can("alternating")
            ? {
                path: aim.path,
                body: { signaling: { signal: "alternating", duration, colors: [xy(first), xy(second ?? first)] } },
                words: `swapped ${aim.name} between ${swatch(first)} and ${swatch(second ?? first)} for ${step.flash.seconds} seconds`,
              }
            : breathe;
      }
    }
  }
}

/** A put back waiting: each light's state before, or the scene its room was in, and its timer. */
interface PutBackWait {
  lights: Map<string, LightNow>;
  scene: ActiveScene | null;
  cancel: () => void;
  /** When it is due (LIGHT5-3: kept on disk, so a restart still puts it back). */
  due: number;
}

/** A Hue id as it may go into the bridge's path: a UUID's letters, digits and hyphens (HUE5-2). */
const HUE_ID = /^[A-Za-z0-9-]+$/;
const pathId = (id: string): string => {
  if (!HUE_ID.test(id)) throw new Error("The step names something that isn't a Hue room, light or scene.");
  return id;
};

const keptOf = (w: PutBackWait): KeptHuePutBack => ({
  due: w.due,
  lights: [...w.lights].map(([id, s]) => ({ id, on: s.on, brightness: s.brightness, xy: s.xy, mirek: s.mirek })),
  scene: w.scene ? { id: w.scene.id, action: w.scene.action, lights: [...w.scene.lights] } : null,
});
const waitOf = (k: KeptHuePutBack): PutBackWait => ({
  due: k.due,
  lights: new Map(k.lights.map((l) => [l.id, { on: l.on, brightness: l.brightness, xy: l.xy, mirek: l.mirek }])),
  scene: k.scene ? { id: k.scene.id, action: k.scene.action, lights: new Set(k.scene.lights) } : null,
  cancel: () => undefined,
});

/** A light's state as a command, with a short fade. */
function restoreBody(snap: LightNow): Record<string, unknown> {
  const dynamics = { duration: PUT_BACK_FADE_MS };
  if (!snap.on) return { on: { on: false }, dynamics };
  return {
    on: { on: true },
    ...(snap.brightness !== null ? { dimming: { brightness: snap.brightness } } : {}),
    ...(snap.mirek !== null ? { color_temperature: { mirek: snap.mirek } } : snap.xy ? { color: { xy: snap.xy } } : {}),
    dynamics,
  };
}

const reasonOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

interface Probed {
  id: string;
  name: string;
  address: BridgeAddress;
  cert: PinnedCert;
}

export function createHue(deps: HueDeps): Hue {
  const log = deps.logger.child("hue");
  const later = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const steady = steadyNow(deps.clock);
  const kept = (): HueSettings => deps.settings.get(hueArea);
  const update = (change: (s: HueSettings) => HueSettings): Promise<void> => deps.settings.update(hueArea, change);
  const listeners = new Set<(state: HueState) => void>();

  let health: HueState["health"] = null;
  let finding: Omit<HueState["finding"], "finderNextAt"> = { phase: "idle", found: [], problem: null };
  const probed = new Map<string, Probed>();
  let pairing: HueState["pairing"] = null;
  let pairFailed: HueState["pairFailed"] = null;
  let lists: HueLists | null = null;
  let listsAt: number | null = null;
  let mirek = new Map<string, { min: number; max: number }>();
  let key: HeldKey | null = null;
  /** The last thing asked of the secure store: reads that note the bridge, and writes, go one after another. */
  let store: Promise<unknown> = Promise.resolve();
  let link: { link: BridgeLink; sender: Sender; for: string } | null = null;
  let putBacks: PutBackWait[] = [];
  /** Put backs that fell while the bridge wasn't answering: done when it answers again (LIGHT5-3). */
  let missed: PutBackWait[] = [];
  let flushing = false;
  /** What an earlier run left to put back has been taken up. */
  let keptTaken = false;
  let started = false;
  /** Each goes up when its work is replaced, so late answers are dropped (lesson 18). */
  let pairTurn = 0;
  let checkTurn = 0;
  let findTurn = 0;
  let looking = false;
  let cancelRecheck: (() => void) | null = null;

  function state(): HueState {
    const s = kept();
    const next = s.finderAskedAt === null ? null : s.finderAskedAt + FINDER_EVERY_MS;
    return {
      available: deps.available,
      adult: s.adult,
      effectsNoteSeen: s.effectsNoteSeen,
      bridge: s.bridge && { id: s.bridge.id, name: s.bridge.name, address: s.bridge.address, pairedAt: s.bridge.pairedAt },
      health: s.bridge ? (health ?? "checking") : null,
      finding: { ...finding, finderNextAt: next !== null && next > now() ? next : null },
      pairing,
      pairFailed,
      lists: s.bridge ? lists : null,
      listsAt: s.bridge ? listsAt : null,
    };
  }
  const publish = (): void => {
    const next = state();
    for (const listener of listeners) listener(next);
  };
  const setHealth = (next: HueState["health"]): void => {
    if (health === next) return;
    health = next;
    publish();
    if (next === "connected") void flushMissed();
  };

  // ---------------------------------------------------------------- the paired bridge

  function closeLink(reason: string): void {
    const was = link;
    link = null;
    was?.sender.clear(reason);
    was?.link.close();
  }

  /** The link to the kept bridge, opened again when its address or certificate changed. */
  function linkOf(bridge: HueBridgeKept): { link: BridgeLink; sender: Sender } {
    const name = `${bridge.address}|${bridge.fingerprint}`;
    if (link?.for === name) return link;
    closeLink("The bridge changed.");
    const address = parseBridgeAddress(bridge.address)!;
    const opened = openBridgeLink(address, { pem: bridge.certPem, fingerprint: bridge.fingerprint });
    const sender = createSender({
      put: (path, body) => opened.request("PUT", `/clip/v2/resource/${path}`, { body, key: keyInHand(bridge) ?? "" }),
      schedule: later,
      now: steady,
    });
    link = { link: opened, sender, for: name };
    return link;
  }

  const keyInHand = (bridge: BridgeKnown): string | null => (key && isFor(key, bridge) ? key.key : null);
  function inTurn<T>(run: () => Promise<T>): Promise<T> {
    const mine = store.then(run);
    store = mine.catch(() => undefined);
    return mine;
  }

  /** This bridge's key; null when there is none, or the one kept is another bridge's. */
  function readKey(bridge: HueBridgeKept): Promise<string | null> {
    const inHand = keyInHand(bridge);
    if (inHand !== null) return Promise.resolve(inHand);
    return inTurn(async () => {
      const raw = await deps.secrets.get(HUE_SECRET);
      const held = raw === null ? null : heldKey(raw);
      if (!held) return null;
      deps.registerSecret(held.key);
      if (held.bridge === null) {
        if (bridge.fromBackup || !isFor(kept().bridge, bridge)) {
          log.warn("the Hue key kept on this PC names no bridge, and this one came with a backup, so the key wasn't sent");
          return null;
        }
        await deps.secrets
          .set(HUE_SECRET, keepKey(bridge, held.key))
          .catch((err: unknown) => log.warn("couldn't note which bridge the Hue key is for", { reason: reasonOf(err) }));
      } else if (!isFor(held.bridge, bridge)) {
        log.warn("the Hue key kept on this PC is another bridge's, so it wasn't sent");
        return null;
      }
      key = { id: bridge.id, fingerprint: bridge.fingerprint, key: held.key };
      return held.key;
    });
  }

  /** What a failed request means for the bridge's health, and the words a step says. */
  function failed(err: unknown): Error {
    if (!(err instanceof BridgeError)) return err instanceof Error ? err : new Error(String(err));
    switch (err.kind) {
      case "different":
        setHealth("different");
        void lookAgain();
        return new Error(DIFFERENT, { cause: err });
      case "certificate-ended":
      case "certificate-early":
        // Looked at again later: this PC's clock may be put right.
        setHealth(err.kind);
        recheckLater();
        return new Error(err.kind === "certificate-ended" ? CERTIFICATE_ENDED : CERTIFICATE_EARLY, { cause: err });
      case "unreachable":
        setHealth("not-answering");
        recheckLater();
        void lookAgain();
        return new Error(NOT_ANSWERING, { cause: err });
      case "key":
        setHealth("key-refused");
        return new Error(KEY_REFUSED, { cause: err });
      case "busy":
      case "refused":
        return err;
    }
  }

  function recheckLater(): void {
    if (!started || cancelRecheck) return;
    cancelRecheck = later(() => {
      cancelRecheck = null;
      void check();
    }, RECHECK_MS);
  }

  async function get(bridge: HueBridgeKept, path: string): Promise<unknown> {
    const answer = await linkOf(bridge).link.request("GET", `/clip/v2/resource/${path}`, { key: keyInHand(bridge) ?? "" });
    if (answer.status === 401 || answer.status === 403) throw new BridgeError("key", "The bridge didn't accept ShowSteward's key.");
    if (answer.status !== 200) throw new BridgeError("refused", `The bridge couldn't list its ${path}s (error ${answer.status}).`);
    return answer.json;
  }

  async function readLists(mine = checkTurn): Promise<void> {
    const bridge = kept().bridge;
    if (!bridge) return;
    const answers = {
      room: await get(bridge, "room"),
      zone: await get(bridge, "zone"),
      light: await get(bridge, "light"),
      scene: await get(bridge, "scene"),
      device: await get(bridge, "device"),
    };
    if (mine !== checkTurn || kept().bridge?.id !== bridge.id) return;
    const read = listsOf(answers);
    lists = read.lists;
    mirek = read.mirek;
    listsAt = now();
    publish();
  }

  /** Is the kept bridge there, with the key? Reads its lists when it is. Never throws. */
  async function check(): Promise<void> {
    const bridge = kept().bridge;
    if (!bridge || !deps.available) return;
    const mine = ++checkTurn;
    let got: string | null;
    try {
      got = await readKey(bridge);
    } catch (err) {
      log.warn("couldn't read the Hue Bridge's key from the secure store", { reason: reasonOf(err) });
      if (mine === checkTurn) {
        setHealth("not-answering");
        recheckLater();
      }
      return;
    }
    if (mine !== checkTurn) return;
    if (got === null) {
      setHealth("missing-key");
      return;
    }
    try {
      const answer = await linkOf(bridge).link.request("GET", "/clip/v2/resource/bridge", { key: got });
      if (mine !== checkTurn) return;
      if (answer.status === 401 || answer.status === 403) {
        setHealth("key-refused");
        return;
      }
      if (answer.status !== 200) {
        setHealth("not-answering");
        recheckLater();
        return;
      }
      setHealth("connected");
      await readLists(mine);
    } catch (err) {
      if (mine !== checkTurn) return;
      log.info("the Hue Bridge didn't answer", { reason: reasonOf(err) });
      failed(err);
    }
  }

  /** The paired bridge, looked for on the network at a new address. Only one with its own certificate is taken. */
  async function lookAgain(): Promise<void> {
    const bridge = kept().bridge;
    if (!bridge || !deps.browse || looking || !started) return;
    looking = true;
    try {
      const services = await deps.browse("_hue._tcp", FIND_MS);
      for (const s of services) {
        if ((s.txt.bridgeid ?? "").toLowerCase() !== bridge.id || !s.addresses[0]) continue;
        const address = { host: s.addresses[0], port: s.port || 443 };
        const p = await probeBridge(address);
        if (!p.ok || p.bridge.id !== bridge.id || p.bridge.cert.fingerprint !== bridge.fingerprint) continue;
        if (addressText(address) !== bridge.address) {
          log.info("found the Hue Bridge at a new address");
          await update((v) => (v.bridge?.id === bridge.id ? { ...v, bridge: { ...v.bridge, address: addressText(address) } } : v));
          await check();
        }
        return;
      }
    } catch (err) {
      log.warn("looking for the Hue Bridge again failed", { reason: reasonOf(err) });
    } finally {
      looking = false;
    }
  }

  // ---------------------------------------------------------------- finding and pairing

  function addFound(p: Probed, via: HueFound["via"], into: HueFound[]): void {
    probed.set(p.id, p);
    const found: HueFound = { id: p.id, name: p.name, address: addressText(p.address), via };
    const at = into.findIndex((f) => f.id === p.id);
    if (at >= 0) into[at] = found;
    else into.push(found);
  }

  async function probeAll(addresses: BridgeAddress[], via: HueFound["via"], into: HueFound[]): Promise<void> {
    const seen = new Set<string>();
    const unique = addresses.filter((a) => {
      const t = addressText(a);
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    });
    const results = await Promise.all(unique.map(async (address) => ({ address, p: await probeBridge(address) })));
    for (const { address, p } of results) if (p.ok) addFound({ id: p.bridge.id, name: p.bridge.name, address, cert: p.bridge.cert }, via, into);
  }

  async function askFinder(): Promise<BridgeAddress[]> {
    if (!deps.finder) return [];
    const s = kept();
    if (s.finderAskedAt !== null && now() - s.finderAskedAt < FINDER_EVERY_MS) return [];
    await update((v) => ({ ...v, finderAskedAt: now() }));
    let answer: unknown;
    try {
      answer = await fetch(deps.finder, { signal: AbortSignal.timeout(FINDER_TIMEOUT_MS), headers: { accept: "application/json" } }).then((r) =>
        r.ok ? r.json() : [],
      );
    } catch (err) {
      log.info("Signify's bridge finder didn't answer", { reason: reasonOf(err) });
      return [];
    }
    if (!Array.isArray(answer)) return [];
    return answer
      .slice(0, 20)
      .map((entry: unknown) => {
        const e = entry as { internalipaddress?: unknown; port?: unknown } | null;
        if (typeof e?.internalipaddress !== "string") return null;
        const parsed = parseBridgeAddress(e.internalipaddress);
        if (!parsed) return null;
        return typeof e.port === "number" && Number.isInteger(e.port) && e.port > 0 && !e.internalipaddress.includes(":")
          ? { ...parsed, port: e.port }
          : parsed;
      })
      .filter((a): a is BridgeAddress => a !== null);
  }

  /** With a bridge paired: the same bridge found, with its own certificate, is taken at its new address. */
  async function matchPaired(found: HueFound[]): Promise<boolean> {
    const bridge = kept().bridge;
    if (!bridge || health === "missing-key" || health === "key-refused") return false;
    const p = probed.get(bridge.id);
    if (!p || !found.some((f) => f.id === bridge.id) || p.cert.fingerprint !== bridge.fingerprint) return false;
    if (addressText(p.address) !== bridge.address) await update((v) => (v.bridge ? { ...v, bridge: { ...v.bridge, address: addressText(p.address) } } : v));
    finding = { phase: "idle", found: [], problem: null };
    await check();
    return true;
  }

  async function finishPair(p: Probed, got: string, mine: number): Promise<void> {
    // HUE5-3: pairing cancelled, or the bridge disconnected, as the key came: it doesn't overwrite the one kept.
    if (mine !== pairTurn) return;
    const previous = await deps.secrets.get(HUE_SECRET).catch(() => null);
    if (mine !== pairTurn) return;
    try {
      await inTurn(() => deps.secrets.set(HUE_SECRET, keepKey({ id: p.id, fingerprint: p.cert.fingerprint }, got)));
    } catch (err) {
      log.warn("couldn't keep the Hue Bridge's key", { reason: reasonOf(err) });
      if (mine !== pairTurn) return;
      pairing = null;
      pairFailed = { kind: "trouble", reason: "This PC's secure store couldn't keep the bridge's key, so ShowSteward can't stay paired. Nothing was kept." };
      publish();
      return;
    }
    deps.registerSecret(got);
    if (mine !== pairTurn) {
      // Cancelled or disconnected while the key was being written: the kept bridge keeps its own key, and none stays after Disconnect.
      await inTurn(() => (kept().bridge && previous !== null ? deps.secrets.set(HUE_SECRET, previous) : deps.secrets.delete(HUE_SECRET))).catch(
        (err: unknown) => log.warn("couldn't put the Hue Bridge's key back", { reason: reasonOf(err) }),
      );
      return;
    }
    for (const w of putBacks.splice(0)) w.cancel();
    missed = [];
    void persist();
    closeLink("Paired with a bridge again.");
    key = { id: p.id, fingerprint: p.cert.fingerprint, key: got };
    const before = kept().bridge;
    await update((v) => ({
      ...v,
      bridge: { id: p.id, name: p.name, address: addressText(p.address), pairedAt: now(), certPem: p.cert.pem, fingerprint: p.cert.fingerprint },
    }));
    if (before?.id !== p.id) {
      lists = null;
      listsAt = null;
    }
    pairing = null;
    pairFailed = null;
    finding = { phase: "idle", found: [], problem: null };
    health = "connected";
    log.info("paired with a Hue Bridge");
    publish();
    await check();
  }

  /** One ask for a key, of each bridge waited for. */
  async function pairTick(mine: number, bridges: Probed[], endsAt: number): Promise<void> {
    if (mine !== pairTurn) return;
    if (now() >= endsAt) {
      pairing = null;
      pairFailed = { kind: "no-press", reason: NO_PRESS };
      publish();
      return;
    }
    const answers = await Promise.all(
      bridges.map(async (p) => {
        const once = openBridgeLink(p.address, p.cert);
        try {
          const answer = await once.request("POST", "/api", { body: { devicetype: deviceType(deps.computerName) }, timeoutMs: 3_000 });
          const first = Array.isArray(answer.json)
            ? (answer.json[0] as { success?: { username?: unknown }; error?: { type?: unknown; description?: unknown } })
            : null;
          if (typeof first?.success?.username === "string" && first.success.username.length > 0) return { p, key: first.success.username };
          if (first?.error?.type === 101) return { p };
          const said = typeof first?.error?.description === "string" ? first.error.description.slice(0, 150) : `error ${answer.status}`;
          return { p, trouble: `The bridge refused to pair (${said}).` };
        } catch (err) {
          return { p, trouble: err instanceof BridgeError ? PAIR_TROUBLE[err.kind] : undefined };
        } finally {
          once.close();
        }
      }),
    );
    if (mine !== pairTurn) return;
    const won = answers.find((a) => "key" in a && a.key);
    if (won && "key" in won && won.key) {
      await finishPair(won.p, won.key, mine);
      return;
    }
    const trouble = answers.find((a) => "trouble" in a && a.trouble);
    if (trouble && "trouble" in trouble && trouble.trouble && answers.every((a) => "trouble" in a)) {
      pairing = null;
      pairFailed = { kind: "trouble", reason: trouble.trouble };
      publish();
      return;
    }
    later(() => void pairTick(mine, bridges, endsAt), PAIR_EVERY_MS);
  }

  // ---------------------------------------------------------------- put back

  /**
   * Sends the lights back. True when it was done, or can't ever be (no bridge paired); false when any of them didn't
   * reach the bridge: those are left in `wait`, and tried again when the bridge answers (LIGHT5-3). Opens the link if it
   * was closed (LIGHT5-1).
   */
  async function putBack(wait: PutBackWait): Promise<boolean> {
    const bridge = kept().bridge;
    if (!bridge || !deps.available) {
      log.warn("couldn't put the lights back: no bridge is paired", { lights: wait.lights.size });
      return true;
    }
    if ((await readKey(bridge).catch(() => null)) === null) {
      log.warn("couldn't put the lights back: the bridge's key isn't there", { lights: wait.lights.size });
      return false;
    }
    let sender: Sender;
    try {
      sender = linkOf(bridge).sender;
    } catch (err) {
      log.warn("couldn't put the lights back", { reason: reasonOf(err) });
      return false;
    }
    const sends: { lights: Iterable<string>; sent: Promise<unknown> }[] = [];
    const { scene } = wait;
    try {
      if (scene)
        sends.push({
          lights: scene.lights,
          sent: sender.send(`scene/${pathId(scene.id)}`, { recall: { action: scene.action, duration: PUT_BACK_FADE_MS } }),
        });
      for (const [id, snap] of wait.lights)
        if (!scene?.lights.has(id)) sends.push({ lights: [id], sent: sender.send(`light/${pathId(id)}`, restoreBody(snap)) });
    } catch (err) {
      log.warn("couldn't put the lights back", { reason: reasonOf(err) });
      return true;
    }
    const results = await Promise.allSettled(sends.map(({ sent }) => sent));
    let missing: unknown = null;
    for (const [i, result] of results.entries()) {
      if (result.status === "rejected") {
        log.warn("couldn't put a light back", { reason: reasonOf(result.reason) });
        // The bridge had it and said no: it would say so again.
        if (!(result.reason instanceof BridgeError && result.reason.kind === "refused")) {
          missing ??= result.reason;
          continue;
        }
      }
      // Done with, so only what is left goes again: the lights may be changed by then.
      for (const id of sends[i]!.lights) wait.lights.delete(id);
      if (i === 0 && scene) wait.scene = null;
    }
    if (missing === null) return true;
    // Not answering: the page says so, and the bridge is checked again, which tries this again (LIGHT5-3).
    if (started) failed(missing);
    return false;
  }

  /** Writes what waits to be put back, so a restart still does it (LIGHT5-3). Never throws. */
  function persist(): Promise<void> {
    const list = [...putBacks, ...missed].map(keptOf);
    return Promise.resolve()
      .then(() => deps.settings.update(lightsPutBackArea, (v) => ({ ...v, hue: list })))
      .catch((err: unknown) => log.warn("couldn't keep the lights to put back", { reason: reasonOf(err) }));
  }

  /** The put backs that fell while the bridge wasn't answering, now that it is. */
  async function flushMissed(): Promise<void> {
    if (flushing || missed.length === 0) return;
    flushing = true;
    try {
      const due = missed;
      missed = [];
      const still: PutBackWait[] = [];
      for (const w of due) if (!(await putBack(w))) still.push(w);
      missed.push(...still);
      await persist();
    } finally {
      flushing = false;
    }
  }

  /** Everything waiting, put back now, at most STOP_MS; what couldn't be stays on disk for the next start (LIGHT5-1). */
  async function putBackAllNow(): Promise<void> {
    const waiting = [...putBacks, ...missed];
    putBacks = [];
    missed = [];
    for (const w of waiting) w.cancel();
    if (waiting.length === 0) return;
    const done = new Set<PutBackWait>();
    let cancelWait: () => void = () => undefined;
    await Promise.race([
      Promise.all(waiting.map(async (w) => void ((await putBack(w)) && done.add(w)))),
      new Promise<void>((resolve) => (cancelWait = later(resolve, STOP_MS))),
    ]);
    cancelWait();
    missed = waiting.filter((w) => !done.has(w));
    await persist();
  }

  /** What an earlier run left to put back: due now, or at its time (LIGHT5-3). */
  function takeUpKept(): void {
    if (keptTaken) return;
    keptTaken = true;
    let saved: KeptHuePutBack[];
    try {
      saved = deps.settings.get(lightsPutBackArea).hue;
    } catch {
      return;
    }
    const at = now();
    for (const k of saved) {
      if (at - k.due > PUT_BACK_STALE_MS) continue;
      const w = waitOf(k);
      if (k.due <= at) missed.push(w);
      else putBackAfter(w, k.due - at);
    }
    if (missed.length > 0 && health === "connected") void flushMissed();
  }

  /** Earlier put backs for these lights: taken over (`keep`) into one, or the lights dropped from them. */
  function takeOver(lights: readonly string[], keep: boolean): PutBackWait | null {
    const touched = putBacks.filter((w) => lights.some((l) => w.lights.has(l)));
    if (touched.length === 0) return null;
    if (!keep) {
      for (const w of touched) {
        for (const l of lights) w.lights.delete(l);
        // A scene would set the lights the later step changed again, so they are put back one by one.
        if (w.scene && lights.some((l) => w.scene!.lights.has(l))) w.scene = null;
        if (w.lights.size === 0 && !w.scene) {
          w.cancel();
          putBacks = putBacks.filter((x) => x !== w);
        }
      }
      void persist();
      return null;
    }
    putBacks = putBacks.filter((w) => !touched.includes(w));
    for (const w of touched) w.cancel();
    const merged: PutBackWait = { lights: new Map(), scene: touched.find((w) => w.scene)?.scene ?? null, cancel: () => undefined, due: 0 };
    for (const w of touched) for (const [id, snap] of w.lights) if (!merged.lights.has(id)) merged.lights.set(id, snap);
    return merged;
  }

  async function preparePutBack(step: HueStep, aim: Aim, bridge: HueBridgeKept): Promise<PutBackWait | null> {
    // LIGHT5-2: a flash ends as the lights were, so an earlier put back of them still stands.
    if (step.do === "flash") return null;
    const wanted = step.putBack.on;
    const lights = aim.lights;
    const taken = takeOver(lights, wanted);
    if (!wanted) return null;
    const wait: PutBackWait = taken ?? { lights: new Map(), scene: null, cancel: () => undefined, due: 0 };
    const fresh = lights.filter((l) => !wait.lights.has(l));
    if (fresh.length > 0) {
      const read = await get(bridge, "light");
      for (const l of dataOf(read)) if (typeof l.id === "string" && fresh.includes(l.id)) wait.lights.set(l.id, lightNowOf(l));
      // The room's scene only when nothing was taken over: otherwise it may be a scene a step set.
      if (!taken && aim.group) wait.scene = activeSceneOf(await get(bridge, "scene"), aim.group);
    }
    return wait.lights.size > 0 || wait.scene ? wait : null;
  }

  function putBackAfter(wait: PutBackWait, ms: number): void {
    wait.due = now() + ms;
    wait.cancel = later(() => {
      putBacks = putBacks.filter((w) => w !== wait);
      void putBack(wait).then((ok) => {
        if (!ok) missed.push(wait);
        return persist();
      });
    }, ms);
    putBacks.push(wait);
    void persist();
  }

  // ---------------------------------------------------------------- the step

  /** The kept bridge, or why a step can't run. Never waits: nothing else waits for the lights. */
  function ready(): HueBridgeKept {
    if (!deps.available) throw new Error(OFF);
    const s = kept();
    if (!s.bridge) throw new Error(NOT_CONNECTED);
    if (!s.effectsNoteSeen) throw new Error(NOTE_FIRST);
    switch (health) {
      case "different":
        throw new Error(DIFFERENT);
      case "certificate-ended":
      case "certificate-early":
        // Look again now, as below: this PC's clock may have been put right.
        void check();
        throw new Error(health === "certificate-ended" ? CERTIFICATE_ENDED : CERTIFICATE_EARLY);
      case "missing-key":
        throw new Error(KEY_MISSING);
      case "key-refused":
        throw new Error(KEY_REFUSED);
      case "not-answering":
        // Look again now, so the next step has a chance; this one is skipped.
        void check();
        throw new Error(NOT_ANSWERING);
      case "checking":
      case "connected":
      case null:
        return s.bridge;
    }
  }

  /** Stops a step whose bridge has no key on this PC, before anything is sent. */
  async function needKey(bridge: HueBridgeKept): Promise<void> {
    let held: string | null;
    try {
      held = await readKey(bridge);
    } catch (err) {
      throw new Error(KEY_UNREADABLE, { cause: err });
    }
    if (held !== null) return;
    setHealth("missing-key");
    throw new Error(KEY_MISSING);
  }

  async function aimOf(target: HueTarget | null): Promise<Aim> {
    if (!target) throw new Error("The step isn't finished: choose the lights.");
    if (!lists) {
      try {
        await readLists();
      } catch (err) {
        throw failed(err);
      }
    }
    const all = lists;
    const range = (ids: readonly string[]): { min: number; max: number } => {
      const known = ids.map((id) => mirek.get(id)).filter((m): m is { min: number; max: number } => m !== undefined);
      return known.length === 0 ? { min: 153, max: 500 } : { min: Math.max(...known.map((m) => m.min)), max: Math.min(...known.map((m) => m.max)) };
    };
    const about = (ids: readonly string[]): Pick<Aim, "colour" | "signals"> => {
      const known = ids.map((id) => all?.lights.find((l) => l.id === id)).filter((l) => l !== undefined);
      if (known.length === 0) return { colour: true, signals: null };
      const signals = known.map((l) => new Set(l.signals)).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
      return { colour: known.some((l) => l.colour), signals };
    };
    // By its id, or else by its name (S-53: after pairing again, steps keep their rooms and lights the new bridge has).
    const found = all ? findHueTarget(all, target) : null;
    const byName = found?.byName === true ? { byName: true } : {};
    if (target.kind === "light") {
      if (all && !found) throw new Error(`The light ${target.name} isn't on your Hue Bridge any more.`);
      const id = found?.id ?? target.id;
      return { path: `light/${id}`, lights: [id], group: null, name: found?.name ?? target.name, mirek: range([id]), ...about([id]), ...byName };
    }
    const group = (target.kind === "room" ? all?.rooms : all?.zones)?.find((g) => g.id === found?.id);
    if (!group) throw new Error(`The ${target.kind} ${target.name} isn't on your Hue Bridge any more.`);
    if (!group.groupedLight || group.lights.length === 0) throw new Error(`The ${target.kind} ${group.name} has no lights.`);
    return {
      path: `grouped_light/${group.groupedLight}`,
      lights: group.lights,
      group: group.id,
      name: group.name,
      mirek: range(group.lights),
      ...about(group.lights),
      ...byName,
    };
  }

  /** The step's Hue scene on the bridge now: by its id, or by its name in the room or zone found. */
  function sceneOf(step: HueStep, aim: Aim): Aim {
    if (step.do !== "scene" || !step.scene || !lists) return aim;
    const scene = findHueScene(lists, step.scene, aim.group);
    if (!scene) throw new Error(`The Hue scene ${step.scene.name} isn't on your Hue Bridge any more.`);
    return { ...aim, scene: { id: scene.id, name: scene.name }, ...(scene.byName ? { byName: true } : {}) };
  }

  const action: ActionDefinition<HueStep> = {
    name: HUE_ACTION,
    label: "Philips Hue lights",
    timeoutMs: 10_000,
    outsideEffects: true,
    parse(params) {
      const parsed = hueStepSchema.safeParse(params);
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        throw new Error(`${issue?.path.join(".") || "The step"}: ${issue?.message ?? "it can't be read."}`);
      }
      return parsed.data;
    },
    problem: () => (deps.available && kept().bridge ? null : NOT_CONNECTED),
    async run(step: HueStep, ctx: ActionContext) {
      const bridge = ready();
      await needKey(bridge);
      const aim = sceneOf(step, await aimOf(step.target));
      const command = commandOf(step, aim);
      let wait: PutBackWait | null;
      try {
        wait = await preparePutBack(step, aim, bridge);
      } catch (err) {
        throw failed(err);
      }
      let partly: boolean;
      try {
        partly = (await linkOf(bridge).sender.send(command.path, command.body)).partly;
      } catch (err) {
        // Whether it changed is not known after no answer (lesson 11): what was noted is still put back.
        if (wait) putBackAfter(wait, putBackMs(step.putBack));
        throw failed(err);
      }
      if (wait) putBackAfter(wait, putBackMs(step.putBack));
      ctx.note(
        `Philips Hue ${command.words}${aim.byName ? " (found by its name on the bridge paired now)" : ""}${partly ? " (the bridge did only some of it)" : ""}${wait ? `, put back after ${step.putBack.after} ${step.putBack.unit}` : ""}`,
      );
    },
  };

  // ---------------------------------------------------------------- the page

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      started = true;
      const off = deps.settings.subscribe(hueArea, () => publish());
      takeUpKept();
      void check();
      return async () => {
        started = false;
        off();
        // LIGHT5-1: the lights go back before the link closes, whichever of this and stop() comes first.
        await putBackAllNow();
        pairTurn++;
        checkTurn++;
        cancelRecheck?.();
        cancelRecheck = null;
        closeLink("ShowSteward is closing.");
      };
    },

    async stop() {
      await putBackAllNow();
      started = false;
      pairTurn++;
      checkTurn++;
      cancelRecheck?.();
      cancelRecheck = null;
      closeLink("ShowSteward is closing.");
    },

    async find(typed) {
      if (!deps.available) return state();
      const mine = ++findTurn;
      if (typed !== undefined) {
        const address = parseBridgeAddress(typed);
        if (!address) {
          finding = { ...finding, phase: "done", problem: BAD_ADDRESS };
          publish();
          return state();
        }
        finding = { ...finding, phase: "looking", problem: null };
        publish();
        const p = await probeBridge(address);
        if (mine !== findTurn) return state();
        if (!p.ok) {
          finding = { ...finding, phase: "done", problem: p.why === "unreachable" ? nothingAt(addressText(address)) : NOT_A_BRIDGE };
          publish();
          return state();
        }
        const found = [...finding.found];
        addFound({ id: p.bridge.id, name: p.bridge.name, address, cert: p.bridge.cert }, "typed", found);
        finding = { phase: "done", found: found.slice(0, 20), problem: null };
        if (!(await matchPaired(finding.found))) publish();
        return state();
      }
      finding = { phase: "looking", found: [], problem: null };
      publish();
      const found: HueFound[] = [];
      if (deps.browse) {
        try {
          const services = await deps.browse("_hue._tcp", FIND_MS);
          await probeAll(
            services.filter((s) => s.addresses[0]).map((s) => ({ host: s.addresses[0]!, port: s.port || 443 })),
            "network",
            found,
          );
        } catch (err) {
          log.warn("looking for a Hue Bridge on the network failed", { reason: reasonOf(err) });
        }
      }
      // The address it was paired at is asked too, so Pair again works when the finder was asked lately.
      const pairedAt = kept().bridge?.address;
      const lastAddress = found.length === 0 && pairedAt ? parseBridgeAddress(pairedAt) : null;
      if (lastAddress) await probeAll([lastAddress], "network", found);
      if (mine !== findTurn) return state();
      if (found.length === 0) await probeAll(await askFinder(), "finder", found);
      if (mine !== findTurn) return state();
      finding = { phase: "done", found: found.slice(0, 20), problem: null };
      if (!(await matchPaired(finding.found))) publish();
      return state();
    },

    async adult() {
      if (!kept().adult) await update((v) => ({ ...v, adult: true }));
      return state();
    },

    pair(ids) {
      if (!deps.available) return Promise.reject(new HueRefusal(OFF));
      if (!kept().adult) return Promise.reject(new HueRefusal(ADULT_FIRST));
      const bridges = ids.map((id) => probed.get(id)).filter((p): p is Probed => p !== undefined);
      if (bridges.length === 0) return Promise.reject(new HueRefusal("Look for the bridge again first."));
      const mine = ++pairTurn;
      const endsAt = now() + (deps.pairMs?.() ?? LIGHTS_LIMITS.pairSeconds * 1000);
      pairing = { bridges: bridges.map((b) => b.id), endsAt };
      pairFailed = null;
      publish();
      void pairTick(mine, bridges, endsAt);
      return Promise.resolve(state());
    },

    cancelPair() {
      pairTurn++;
      if (pairing) {
        pairing = null;
        publish();
      }
      return Promise.resolve(state());
    },

    async disconnect() {
      pairTurn++;
      checkTurn++;
      pairing = null;
      for (const w of putBacks.splice(0)) w.cancel();
      missed = [];
      void persist();
      cancelRecheck?.();
      cancelRecheck = null;
      closeLink("Disconnected.");
      key = null;
      try {
        await inTurn(() => deps.secrets.delete(HUE_SECRET));
      } catch (err) {
        log.warn("couldn't delete the Hue Bridge's key", { reason: reasonOf(err) });
      }
      // Again: a read already waiting its turn may have found it before it went.
      key = null;
      await update((v) => ({ ...v, bridge: null }));
      health = null;
      lists = null;
      listsAt = null;
      mirek = new Map();
      finding = { phase: "idle", found: [], problem: null };
      publish();
      return state();
    },

    async refresh() {
      if (deps.available && kept().bridge) await check();
      return state();
    },

    async noteSeen() {
      if (!kept().effectsNoteSeen) await update((v) => ({ ...v, effectsNoteSeen: true }));
      return state();
    },

    async tryTarget(target) {
      try {
        const bridge = ready();
        await needKey(bridge);
        const aim = await aimOf(target);
        try {
          await linkOf(bridge).sender.send(aim.path, { alert: { action: "breathe" } });
        } catch (err) {
          throw failed(err);
        }
        return { ok: true, reason: null };
      } catch (err) {
        return { ok: false, reason: reasonOf(err).replace(", so this step was skipped", "") };
      }
    },

    action,
  };
}
