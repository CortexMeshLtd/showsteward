/** OBS in a scenario: made up, and closed until a sentence opens it. What the streamer does in it goes through here. */
import { randomUUID } from "node:crypto";
import { expect } from "vitest";
import { createFakeObs, makeScene, type FakeInput, type FakeObs, type FakeScene } from "../../../packages/core/src/obs/testing.js";
import { EventSubscription, OpCode } from "../../../packages/core/src/obs/protocol.js";
import { ObsProgram } from "./obs-program.js";
import type { Client, World } from "./world.js";

export const MUSIC = "ShowSteward Music";

/** Sources of mine with a sound of their own, by what OBS calls their kind. */
const WITH_SOUND: Record<string, string> = { "Voice chat": "wasapi_process_output_capture" };
export const OVERLAY = "ShowSteward Overlay";
const isOverlay = ({ kind, settings }: FakeInput): boolean => kind === "browser_source" && /\/overlay\b/.test(String(settings?.url));
type FakeItem = FakeScene["items"][number];
/** Where a source is, and how large, in the picture's own pixels. */
export type Box = Record<"Across" | "Down" | "Width" | "Height", number>;
/** How large a picture of mine is, where a story doesn't say. */
const MY_SIZE = { width: 640, height: 360 };
const isBounded = (transform: FakeItem["transform"]): boolean => typeof transform?.boundsType === "string" && transform.boundsType !== "OBS_BOUNDS_NONE";

/** Where no OBS answers. */
const NOWHERE = "ws://127.0.0.1:1";

/** The music's source, whatever I call it: by the page it opens. */
export const isMusic = ({ kind, settings }: FakeInput): boolean => kind === "browser_source" && String(settings?.url).includes("/music/");

interface AskedOfObs {
  requestType: string;
  requestData?: Record<string, unknown>;
}
const { InputVolumeMeters: METERS } = EventSubscription;
const { Request: REQUEST, RequestBatch: BATCH } = OpCode;

const OLD_VIEW = /^ShowSteward: (?!Music)(.+)$/;
export const isOldOverlay = (name: string): boolean => name === "ShowSteward Overlay" || OLD_VIEW.test(name);

export class ObsWorld {
  readonly it: FakeObs = createFakeObs();
  /** Told after anything has changed in OBS, whoever changed it. */
  private readonly changed: (() => void)[] = [];
  /** A sentence has said how OBS is: nothing else opens it. */
  spokenOf = false;
  /** A sentence has said which scenes there are, and what is in each: nothing else puts anything in them. */
  isLaidOut = false;
  /** It runs, and ShowSteward can't connect to it. */
  private outOfReach = false;

  constructor(private readonly world: World) {
    this.it.running = false;
    this.program = new ObsProgram(world);
    const setStreaming = this.it.setStreaming.bind(this.it);
    // Twitch hears of a stream that ShowSteward began or ended in OBS a moment later. What I do in OBS myself, a story says by itself.
    this.it.setStreaming = (on) => {
      setStreaming(on);
      const byShowSteward = this.asked.some(({ requestType }) => requestType === (on ? "StartStream" : "StopStream")) && !this.byMe;
      if (byShowSteward) world.time.schedule(() => world.streamIs(on), 1_000);
    };
  }
  /** The program itself, on this computer. */
  readonly program: ObsProgram;
  /** The port its remote control is on. */
  port = 4455;
  /** I am doing it myself. */
  private byMe = false;

  /** The way ShowSteward reaches it. */
  readonly socket: FakeObs["socket"] = (url, handlers) => {
    const socket = this.it.socket(this.outOfReach || Number(new URL(url).port) !== this.port ? NOWHERE : `ws://127.0.0.1:${this.it.port}`, {
      ...handlers,
      message: (text) => (this.answers(text), handlers.message(text)),
    });
    return {
      ...socket,
      send: (text) => {
        this.hears(text);
        if (this.it.running && !this.answersNothing) socket.send(this.asAnswered(text));
        // It is done a moment after it is asked.
        queueMicrotask(() => this.tell());
      },
    };
  };
  /** What ShowSteward asks of it, with what it asks for. */
  private hears(text: string): void {
    const { op, d } = JSON.parse(text) as {
      op: number;
      d: { requestType?: string; requestData?: Record<string, unknown>; requests?: AskedOfObs[] } & Record<string, unknown>;
    };
    // InputVolumeMeters: only while something in ShowSteward listens to them.
    if (typeof d.eventSubscriptions === "number") this.metersWanted = (d.eventSubscriptions & METERS) !== 0;
    if (this.metersWanted) this.meter();
    const asked = op === REQUEST ? [d as unknown as AskedOfObs] : op === BATCH ? (d.requests ?? []) : [];
    this.asked.push(...asked);
    if (asked.length > 0) this.unanswered.set(String(d.requestId), asked);
    if (this.closesWhenTold !== null && d.requestType === this.closesWhenTold) this.it.quit();
  }
  /** By the id it has with OBS. */
  private readonly unanswered = new Map<string, AskedOfObs[]>();
  /** What OBS says it has done. To look at something is no change; whatever else it did is one, a recording or a stream too. */
  private answers(text: string): void {
    type Done = { requestStatus?: { result: boolean } };
    const { d } = JSON.parse(text) as { d: Done & { requestId?: string; results?: Done[] } };
    const asked = this.unanswered.get(String(d.requestId)) ?? [];
    this.unanswered.delete(String(d.requestId));
    const done = asked.filter((_, i) => (d.results ? d.results[i] : d)?.requestStatus?.result === true);
    for (const { requestType, requestData } of done)
      if (!requestType.startsWith("Get")) this.changes.push(`${requestType} ${JSON.stringify(requestData ?? {})}`);
  }
  /** It hears nothing of what it is asked, and says nothing, until it answers again. */
  answersNothing = false;
  /** What it is asked and gives no answer to: it says that it can't. */
  unsaid: ((asked: AskedOfObs) => boolean) | null = null;
  private asAnswered(text: string): string {
    if (!this.unsaid) return text;
    const said = JSON.parse(text) as { op: number; d: AskedOfObs };
    return said.op === REQUEST && this.unsaid(said.d) ? JSON.stringify({ ...said, d: { ...said.d, requestType: "NotSaid" } }) : text;
  }
  /** It crashes, or I close it, just as it is asked for this. */
  closesWhenTold: string | null = null;
  private metersWanted = false;
  readonly asked: AskedOfObs[] = [];
  /** How many of those were before what I did last. */
  private askedBefore = 0;
  askedSince(): AskedOfObs[] {
    return this.asked.slice(this.askedBefore);
  }
  onChange(listener: () => void): void {
    this.changed.push(listener);
  }
  /** The scenes that have been on air since what I did last. */
  readonly aired: string[] = [];
  private lastAired = "";
  private tell(): void {
    const { uuid, name, items } = this.it.scenes.find((scene) => scene.uuid === this.it.programSceneUuid)!;
    // One that is in a scene is only heard and seen with it; OBS's own microphone and desktop sound always are.
    for (const input of this.it.inputs)
      if (this.it.scenes.some((scene) => scene.items.some(({ sourceName }) => sourceName === input.name)))
        input.active = items.some((item) => item.sourceName === input.name && item.enabled);
    if (uuid !== this.lastAired) this.aired.push(name);
    this.lastAired = uuid;
    for (const listener of this.changed) listener();
  }

  /** What the microphone picks up: how loud it is at each reading of OBS's meter, twenty a second. */
  private sound: ((reading: number) => number) | null = null;
  private readings = 0;
  get isHeard(): boolean {
    return this.sound !== null;
  }
  picksUp(sound: (reading: number) => number, { pushToTalk = false } = {}): void {
    this.sound = sound;
    this.readings = 0;
    for (const input of this.microphones()) input.pushToTalk = pushToTalk;
    this.meter();
  }
  /** Every one there is, whichever OBS calls its own. */
  private microphones(): FakeInput[] {
    return this.it.inputs.filter(({ kind }) => /_input_capture$/.test(kind));
  }
  /** Nothing comes in, however long anybody listens. */
  get isSilent(): boolean {
    const { sound } = this;
    return sound !== null && Array.from({ length: 100 }, (_, n) => sound(n)).every((loud) => loud === 0);
  }
  private measuring = false;
  private meter(): void {
    if (this.measuring || !this.metersWanted || !this.sound || !this.it.running) return;
    this.measuring = true;
    this.world.time.schedule(() => {
      this.measuring = false;
      this.readings++;
      for (const { name, active } of this.microphones()) if (active) this.it.sendMeters(name, this.sound!(this.readings));
      this.meter();
    }, 50);
  }

  /** What ShowSteward has had it do, since what I did last. */
  readonly changes: string[] = [];
  /** How the scenes and the sources were just before that. */
  asTheyWere: FakeScene[] = [];
  sourcesThen: FakeInput[] = [];
  /** I am about to do something. */
  marks(): void {
    this.program.marks();
    this.changes.length = 0;
    this.askedBefore = this.asked.length;
    this.aired.length = 0;
    this.asTheyWere = structuredClone(this.it.scenes);
    this.sourcesThen = structuredClone(this.it.inputs);
  }

  /** The scenes there are, and the sources of mine in each, top first; the first is on air. OBS is open afterwards. */
  async scenes(scenes: readonly { scene: string; sources: string[] }[]): Promise<void> {
    // With OBS closed: to ShowSteward they are simply there, as with another scene collection.
    if (this.it.running) await this.closes();
    this.isLaidOut = true;
    this.it.scenes = scenes.map(({ scene, sources }) => makeScene(scene, [...sources].reverse()));
    this.it.programSceneUuid = this.it.scenes[0]!.uuid;
    this.it.inputs = this.it.inputs.filter((input) => !isMusic(input));
    for (const name of new Set(scenes.flatMap(({ sources }) => sources)))
      if (WITH_SOUND[name] && !this.it.inputs.some((input) => input.name === name))
        this.it.inputs.push({ name, uuid: randomUUID(), kind: WITH_SOUND[name], muted: false, active: true });
    if (this.world.part === "overlays") this.hasOldOverlay();
    await this.opens();
  }
  /** A scene the story names is in OBS, whether it has said so before or not. */
  async hasScene(name: string): Promise<void> {
    if (!this.it.scenes.some((scene) => scene.name === name)) await this.does((obs) => obs.addScene(name));
  }
  /** This source is in a scene of its own, and nowhere else: not one of OBS's global sounds either. */
  async isOnlyIn(source: string, scene: string): Promise<void> {
    await this.closes();
    const { it } = this;
    it.micNames = it.micNames.filter((name) => name !== source);
    for (const { items } of it.scenes) items.splice(0, items.length, ...items.filter(({ sourceName }) => sourceName !== source));
    it.scenes.push(makeScene(scene, [source]));
    await this.opens();
  }
  scene(name: string): FakeScene {
    const found = this.it.scenes.find((scene) => scene.name === name);
    if (!found) throw new Error(`OBS has no scene "${name}". It has: ${this.it.scenes.map((scene) => scene.name).join(" · ")}`);
    return found;
  }
  /** What it is called in OBS: my overlay's source has its layout in its name, and a story says "ShowSteward Overlay". */
  named(source: string): string {
    if (source !== OVERLAY || this.it.inputs.some((input) => input.name === source)) return source;
    return this.it.inputs.find(isOverlay)?.name ?? source;
  }
  source(called: string): FakeInput {
    const name = this.named(called);
    const found = this.it.inputs.find((input) => input.name === name);
    if (!found) throw new Error(`OBS has no source "${name}". It has: ${this.it.inputs.map((input) => input.name).join(" · ")}`);
    return found;
  }
  /** A source of mine that a story does something with: one that is only a name in a scene so far becomes a picture. */
  mine(name: string): FakeInput {
    const found = this.it.inputs.find((input) => input.name === name);
    if (found) return found;
    const { uuid } = makeScene(name);
    for (const { items } of this.it.scenes) for (const item of items) if (item.sourceName === name) item.sourceUuid = uuid;
    const input: FakeInput = { name, uuid, kind: "image_source", muted: false, active: false, settings: {} };
    this.it.inputs.push(input);
    return input;
  }
  /** Where a source is in a scene, as OBS's Edit Transform has it. */
  boxOf({ sourceUuid, transform = {} }: FakeItem): Box {
    const number = (key: string, otherwise: number): number => (typeof transform[key] === "number" ? transform[key] : otherwise);
    const settings = this.it.inputs.find(({ uuid }) => uuid === sourceUuid)?.settings ?? {};
    const isScene = this.it.scenes.some(({ uuid }) => uuid === sourceUuid);
    const own = (side: "width" | "height"): number => (isScene ? this.it.canvas[side] : typeof settings[side] === "number" ? settings[side] : MY_SIZE[side]);
    const bounded = isBounded(transform);
    return {
      Across: Math.round(number("positionX", 0)),
      Down: Math.round(number("positionY", 0)),
      Width: Math.round(bounded ? number("boundsWidth", 0) : own("width") * number("scaleX", 1)),
      Height: Math.round(bounded ? number("boundsHeight", 0) : own("height") * number("scaleY", 1)),
    };
  }
  /** I drag it to this place and this size. */
  places(item: FakeItem, box: Partial<Box>): void {
    const { Across, Down, Width, Height } = { ...this.boxOf(item), ...box };
    const usual = this.boxOf({ ...item, transform: {} });
    item.transform = {
      ...item.transform,
      alignment: 5,
      positionX: Across,
      positionY: Down,
      ...(isBounded(item.transform) ? { boundsWidth: Width, boundsHeight: Height } : { scaleX: Width / usual.Width, scaleY: Height / usual.Height }),
    };
  }
  /** The streamer opens OBS, and ShowSteward has found it, or knows why it can't. */
  async opens(): Promise<void> {
    this.spokenOf = true;
    // One that the story starts itself later finds it then.
    if (!this.world.isRunning && this.world.toCome.includes("I start ShowSteward")) {
      this.it.launch();
      return this.tell();
    }
    const client = await this.world.client();
    if (!this.program.isOpen) this.program.opens();
    this.tell();
    if (await this.takes(client)) return this.isFound(client);
    await this.world.time.sees(async () => {
      const { status, problem } = await client.request("obs.getState", {});
      // What was wrong before it opened is no answer.
      expect({ status, why: problem !== null && problem.code !== "not-running" }).toEqual({ status: "waiting", why: true });
    });
  }
  /** Whether ShowSteward can connect to it as it is now. */
  private async takes(client: Client): Promise<boolean> {
    if (!this.it.running || this.it.portHeldBy === "other" || Number(this.it.obsVersion.split(".")[0]) < 32) return false;
    if (this.it.password === null || this.program.settings()?.server_password === this.it.password) return true;
    return (await client.request("obs.getState", {})).connection?.passwordSource === "typed";
  }
  private isFound(client: Client): Promise<void> {
    return this.world.time.sees(async () => expect((await client.request("obs.getState", {})).status).toBe("connected"));
  }
  /** The connection to it goes, and it carries on. */
  async losesTouch(): Promise<void> {
    this.outOfReach = true;
    await this.does((obs) => obs.drop());
  }
  /** ShowSteward finds it the next time it looks. */
  isThereAgain(): void {
    this.outOfReach = false;
  }
  async isBack(): Promise<void> {
    this.isThereAgain();
    await this.isFound(await this.world.client());
  }
  /** While this is done, ShowSteward has no way to OBS. Then OBS is as it was, and can be found again. */
  async unheard(done: () => Promise<void>): Promise<void> {
    this.outOfReach = true;
    if (this.it.running) await this.does((obs) => obs.drop());
    await done();
    this.outOfReach = false;
  }
  async closes(): Promise<void> {
    this.spokenOf = true;
    await this.does(() => this.program.closes());
  }
  /** My scene collections, each with its own scenes and sources, and my profiles, each with its own settings: those that aren't open. */
  private readonly collections = new Map<string, { scenes: FakeScene[]; inputs: FakeInput[] }>();
  private readonly profiles = new Map<string, Record<string, string>>();
  /** `own`: its microphone and the like, in place of those I have in this one. */
  hasCollection(name: string, scenes: readonly string[], own?: FakeInput[]): void {
    const ofOBS = this.it.inputs.filter((input) => !this.it.scenes.some(({ items }) => items.some(({ sourceUuid }) => sourceUuid === input.uuid)));
    this.collections.set(name, { scenes: scenes.map((scene) => makeScene(scene)), inputs: own ?? ofOBS });
  }
  hasThe(collection: string): boolean {
    return this.collections.has(collection);
  }
  async opensCollection(name: string): Promise<void> {
    const next = this.collections.get(name);
    if (!next) throw new Error(`OBS has no scene collection "${name}" beside the open one, "${this.it.sceneCollection}"`);
    const { sceneCollection, scenes, inputs } = this.it;
    this.collections.set(sceneCollection, { scenes, inputs });
    this.collections.delete(name);
    await this.does((obs) => obs.startCollectionChange());
    await this.does((obs) => {
      obs.inputs = next.inputs;
      obs.endCollectionChange(name, next.scenes);
    });
    // It is read once OBS has been still for a moment.
    await this.world.time.advance(3_000);
  }
  async opensProfile(name: string): Promise<void> {
    const { profile, profileParameters } = this.it;
    this.profiles.set(profile, profileParameters);
    await this.does((obs) => obs.openProfile(name, this.profiles.get(name) ?? {}));
    await this.world.time.advance(3_000);
  }
  /**
   * The overlay's sources from before each layout had one of its own: "ShowSteward Overlay", the one that every scene shared, and
   * "ShowSteward: Chat", a view of it. `also`: a source of mine that I gave the old address.
   */
  hasOldOverlay(also?: string): void {
    const { it } = this;
    const names = new Set(it.scenes.flatMap(({ items }) => items.map(({ sourceName }) => sourceName)));
    for (const name of names) {
      const view = OLD_VIEW.exec(name)?.[1]?.toLowerCase();
      if (name !== also && !isOldOverlay(name)) continue;
      if (it.inputs.some((input) => input.name === name)) continue;
      const url = `http://127.0.0.1:${this.world.overlayPort}/overlay/${view ? `?view=${view}` : ""}`;
      const uuid = randomUUID();
      it.inputs.push({ name, uuid, kind: "browser_source", muted: false, active: false, settings: { url, width: 1920, height: 1080 } });
      for (const { items } of it.scenes) for (const item of items) if (item.sourceName === name) item.sourceUuid = uuid;
    }
  }
  /** Something the streamer does in OBS itself. */
  async does(action: (obs: FakeObs) => unknown): Promise<void> {
    this.byMe = true;
    const before = JSON.stringify(this.it.profileParameters);
    const { profile } = this.it;
    try {
      action(this.it);
    } finally {
      this.byMe = false;
    }
    // What I change there myself is how it was, for "as they were".
    if (this.it.profile !== profile) this.program.marks();
    else if (JSON.stringify(this.it.profileParameters) !== before) this.program.marks(true);
    this.tell();
    await this.world.time.settle();
  }
  /** Is this source in the scene on air, and not hidden there? */
  onAir(source: string): boolean {
    const scene = this.it.scenes.find(({ uuid }) => uuid === this.it.programSceneUuid);
    return this.it.running && scene?.items.some((item) => item.sourceName === source && item.enabled) === true;
  }
}
