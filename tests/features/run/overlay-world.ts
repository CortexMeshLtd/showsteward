/** What viewers see and hear of the overlay in a scenario: the pages OBS has open for it, and which of them is on air. */
import { expect } from "vitest";
import { previewPage } from "../../../apps/desktop/src/look-preview/sheet.js";
import { OBS_BROWSER } from "../../../packages/core/src/overlay-server/testing.js";
import {
  ADDABLE_WIDGET_TYPES,
  DEMO_ID,
  NOW_PLAYING_WIDGET,
  widgetTypeOf,
  SOUNDS_FEED_EVENTS,
  type AnimationPlayPayload,
  type ChatLinePayload,
  type SoundsPlayPayload,
} from "../../../packages/protocol/src/index.js";
import { NOT_OBS } from "./look-previews.js";
import { OverlayPage, type OnShow, type Playing } from "./overlay-page.js";
import { Troubles } from "./own-looks.js";
import type { Client, World } from "./world.js";

/** The story is about what is on stream, so the overlay is there for it. What viewers hear is the music's too, which has no need of it. */
const ON_STREAM = /viewers (?:don't )?see|\bon stream\b|\balerts?\b(?! the| \w+ing)|the animation "|hype train/i;
const HEARD = /viewers (?:can|can't|hear)/;

/** A play, and since when it has been on its way. */
export interface Play extends AnimationPlayPayload {
  from: number;
}

/** A sound viewers play, or something read aloud, and when it began. */
export interface InTurn {
  id: string;
  asset: string;
  /** "#bonk", or the words. */
  name: string;
  /** Who reads it: null for a sound. */
  voice: string | null;
  from: number;
  /** How long it is, in ms, when nothing stops it. */
  lasts: number;
}

export class OverlayWorld {
  /** Every play sent to a page on air since the story began, oldest first. */
  readonly plays: Play[] = [];
  /** How many of them had begun before what I did last. */
  private earlier = 0;
  /** By the source's address in OBS. */
  private readonly pages = new Map<string, OverlayPage>();
  /** All that the pages were sent, for a story that says what they never are. */
  readonly sent: string[] = [];
  private wasSent(text: string): void {
    if (this.world.story.some((words) => words.startsWith("nothing sent to my overlay"))) this.sent.push(text);
  }
  /** What is wrong with HTML of mine. */
  readonly troubles = new Troubles();
  /** The story has one. */
  isSetUp = false;
  /** How often a page has loaded since what I did last. */
  loaded = 0;

  constructor(private readonly world: World) {
    world.obs.onChange(() => this.loadInObs());
  }

  /** Before what happens: OBS has the overlay, for a story about it that says nothing else of OBS. */
  async isThereForIt(): Promise<void> {
    const { obs, story, part } = this.world;
    if (this.isSetUp || obs.isLaidOut || (obs.spokenOf && !obs.it.running)) return;
    // It is what I do first, on a computer that has never had it.
    if (story.includes("I start ShowSteward") && !this.world.isRunning) return;
    if (story.some((words) => ON_STREAM.test(words) || (part !== "music" && HEARD.test(words))))
      // It was there before the story, so before its disk was full too.
      await this.world.whileThereIsRoom(() => this.ready());
    // Whoever has music has its card there.
    if (this.isSetUp && part === "music") await this.hasWidget(NOW_PLAYING_WIDGET);
  }
  /** The overlay is in every scene, and OBS is open: how it is for whoever has set it up. */
  async ready(): Promise<void> {
    this.isSetUp = true;
    if (this.pages.size > 0) return;
    await this.world.music.ready();
    await this.inEveryScene();
  }
  inEveryScene(): Promise<void> {
    return this.isInScenes(this.world.obs.it.scenes.map(({ name }) => name));
  }
  /** Only in these. */
  async isInScenes(names: readonly string[]): Promise<void> {
    this.isSetUp = true;
    const { time } = this.world;
    const client = await this.world.client();
    const scenes = names.map((name) => ({ sceneName: name }));
    expect(await time.during(client.request("obs.ensureSources", { scenes }))).toMatchObject({ ok: true });
    this.loadInObs();
    await this.isLoaded();
  }
  /** The layout on every scene has one of these. */
  async hasWidget(type: (typeof ADDABLE_WIDGET_TYPES)[number]): Promise<void> {
    const client = await this.world.client();
    const { defaultLayout } = await client.request("overlayLayouts.get", {});
    const { layout } = await client.request("overlayLayout.get", { layout: defaultLayout });
    if (!layout.widgets.some((widget) => widget.type === type)) await client.request("overlayLayout.add", { layout: defaultLayout, widget: { type } });
    await this.world.time.settle();
  }
  /** The layout of this name: a new one has just alerts. */
  async layoutCalled(name: string): Promise<string> {
    const client = await this.world.client();
    const { layouts } = await client.request("overlayLayouts.get", {});
    const found = layouts.find((layout) => layout.name === name);
    return found?.id ?? (await client.request("overlayLayouts.create", { name, start: { kind: "alerts" } })).id;
  }
  /** I have given these scenes these layouts, in ShowSteward. */
  async isIn(scenes: readonly { scene: string; layout: string }[]): Promise<void> {
    this.isSetUp = true;
    const client = await this.world.client();
    for (const { scene, layout } of scenes) {
      const it = { name: scene, uuid: this.world.obs.scene(scene).uuid };
      const id = await this.layoutCalled(layout);
      expect(await this.world.time.during(client.request("overlayLayouts.setSceneLayout", { scene: it, layout: id }))).toMatchObject({ problem: null });
    }
    // A scene that ShowSteward knows by its name, from another scene collection, has its layout already: only OBS has yet to get it.
    const { it } = this.world.obs;
    const shows = (sceneName: string): boolean =>
      this.world.obs
        .scene(sceneName)
        .items.some(({ sourceUuid }) => String(it.inputs.find(({ uuid }) => uuid === sourceUuid)?.settings?.url).includes("/overlay"));
    const without = scenes.filter(({ scene }) => !shows(scene)).map(({ scene }) => ({ sceneName: scene }));
    if (without.length > 0) expect(await this.world.time.during(client.request("obs.ensureSources", { scenes: without }))).toMatchObject({ ok: true });
    this.loadInObs();
    await this.isLoaded();
  }
  /** It is the layout of a scene with its own name. Another one of the overlay's is in the scenes there were. */
  async hasItsScene(layout: string): Promise<void> {
    if (!this.world.obs.it.running) await this.world.obs.opens();
    await this.world.obs.hasScene(layout);
    this.isSetUp = true;
    const client = await this.world.client();
    const scene = { name: layout, uuid: this.world.obs.scene(layout).uuid };
    const id = await this.layoutCalled(layout);
    expect(await this.world.time.during(client.request("overlayLayouts.setSceneLayout", { scene, layout: id }))).toMatchObject({ problem: null });
    await this.inEveryScene();
  }
  async comesOn(layout: string): Promise<void> {
    await this.hasItsScene(layout);
    await this.world.obs.does((obs) => obs.switchScene(layout));
  }
  /** Every page OBS has open has its layout. */
  async isLoaded(): Promise<void> {
    await this.world.time.sees(() => {
      if (this.pages.size === 0)
        throw new Error(`OBS has no page of the overlay open. Its sources: ${this.world.obs.it.inputs.map(({ name }) => name).join(" · ")}`);
      expect([...this.pages.values()].filter(({ ready }) => !ready).map(({ address }) => address)).toEqual([]);
    });
  }
  /** When I last did something. */
  acted = 0;
  /** I am about to do something. */
  marks(): void {
    this.acted = this.world.time.now();
    this.earlier = this.plays.length;
    this.loaded = 0;
    this.hadLeft = new Set(this.left());
    this.hadHeard = this.inTurn.length;
    this.toldBefore = this.told();
  }
  private toldBefore = 0;
  private told = (): number => [...this.pages.values()].reduce((all, page) => all + page.heard, 0);
  /** How much its pages have been told since what I did last. */
  toldSince(): number {
    return this.told() - this.toldBefore;
  }
  /** What has begun to play since what I did last, whether it is over or not. */
  since(): Play[] {
    return this.plays.slice(this.earlier);
  }
  private hadLeft = new Set<string>();
  private left(): string[] {
    return [...this.pages.values()].flatMap((page) => page.left());
  }
  /** What has begun its way out since then. */
  leftSince(): Play[] {
    const now = this.left().filter((id) => !this.hadLeft.has(id));
    return this.plays.filter(({ id }) => now.includes(id));
  }
  /** Refresh, on the browser source in OBS: the page starts from nothing. */
  async refreshes(): Promise<void> {
    for (const page of this.pages.values()) page.close();
    this.pages.clear();
    this.loadInObs();
    await this.isLoaded();
  }
  /** Another copy of the overlay that is on air, open somewhere else: another OBS, a browser. */
  async copy(): Promise<OverlayPage> {
    const page = new OverlayPage(
      this.onAir()[0]!.address,
      () => this.world.time.now(),
      () => undefined,
      this.troubles,
    );
    this.copies.push(page);
    page.isOnAir(true);
    await this.world.time.sees(() => expect(page.ready).toBe(true));
    return page;
  }
  private readonly copies: OverlayPage[] = [];
  /** In a browser of mine, and in no scene of OBS. */
  async opensInABrowser(): Promise<void> {
    const { overlayUrl: url } = await (await this.world.client()).request("obs.planSources", {});
    if (!url) throw new Error("The overlay has no address yet");
    const page = new OverlayPage(
      url,
      () => this.world.time.now(),
      () => undefined,
      this.troubles,
    );
    this.copies.push(page);
    page.isOnAir(true);
    await this.world.time.sees(() => expect(page.ready).toBe(true));
  }
  /** OBS has it in its scenes, and its page has crashed: it is there, and says nothing any more. */
  stopsRunning(): void {
    for (const page of this.pages.values()) page.close();
  }
  private outOfSight: OverlayPage | null = null;
  /** HTML of mine is looked at before a viewer sees it: the window process has a page for that (look-preview/host.ts), and shows it to nobody. */
  looksOutOfSight(client: Client): void {
    client.subscribe("widgetLooks.preview", ({ looking }) => {
      if (!looking) return this.looksNoMore();
      void client.request("app.getStatus", {}).then(({ overlay }) => {
        if (!this.isThere || this.outOfSight || !overlay?.port) return;
        this.outOfSight = new OverlayPage(
          previewPage(overlay.port),
          () => this.world.time.now(),
          () => undefined,
          this.troubles,
          NOT_OBS,
        );
      });
    });
  }
  private looksNoMore(): void {
    this.outOfSight?.close();
    this.outOfSight = null;
  }
  /** ShowSteward is there for the pages to find. */
  starts(): void {
    this.isThere = true;
  }
  private isThere = false;
  /** ShowSteward closes. Nothing answers the pages until it starts again, whatever OBS does meanwhile: one left open would find the next scenario's. */
  stops(): void {
    this.isThere = false;
    this.looksNoMore();
    for (const page of this.copies.splice(0)) page.close();
    this.closes();
  }
  private closes(): void {
    for (const [address, page] of this.pages) {
      page.close();
      this.world.realOverlay.closes(address);
    }
    this.pages.clear();
  }
  /** It has started again: OBS shows its pages, and each has found it. */
  async isBack(): Promise<void> {
    if (!this.isSetUp || !this.world.obs.it.running) return;
    this.loadInObs();
    if (this.pages.size > 0) await this.isLoaded();
  }
  async goesBlank(): Promise<void> {
    this.isStuck = true;
    this.loadInObs();
    // Long enough for ShowSteward to have missed them.
    await this.world.time.advance(60_000);
  }
  /**
   * I had ShowSteward before each layout had a source of its own: one source was in every scene, and there were views of it, each with
   * some of its widgets. `sources`: those I have in OBS.
   */
  async isFromBefore(sources: readonly string[]): Promise<void> {
    this.isSetUp = true;
    const client = await this.world.client();
    const { defaultLayout } = await client.request("overlayLayouts.get", {});
    const views = [];
    for (const name of sources.flatMap((source) => /^ShowSteward: (.+)$/.exec(source)?.[1] ?? [])) {
      const type = ADDABLE_WIDGET_TYPES.find((one) => widgetTypeOf(one)?.name === name);
      if (!type) throw new Error(`There was no view "${name}"`);
      await this.hasWidget(type);
      const { layout } = await client.request("overlayLayout.get", { layout: defaultLayout });
      views.push({ name: type, widgets: layout.widgets.filter((widget) => widget.type === type) });
    }
    // The form of the last one that had a single source.
    this.world.older("overlay-layout", 3, views.length > 0 ? { oldViews: { views } } : {});
    await this.world.startShowSteward();
  }
  /** OBS shows it: afresh, where it did already. */
  async opens(): Promise<void> {
    await this.ready();
    this.closes();
    this.loadInObs();
    await this.isLoaded();
  }
  /** The names of the sources that show this address. */
  private sourcesOf(address: string): string[] {
    return this.world.obs.it.inputs.filter(({ kind, settings }) => kind === "browser_source" && settings?.url === address).map(({ name }) => name);
  }
  /** OBS has stopped a source's page: nothing answers there until OBS loads it again. */
  async stopsPage(source: string): Promise<void> {
    const page = this.pageOf(source);
    if (!page) throw new Error(`"${source}" has no page open`);
    page.close();
    await this.world.time.settle();
  }
  /** OBS loads no page of ShowSteward's any more, until it has been closed and opened again. */
  isStuck = false;
  /** Those that show something else, by their address: the browser's own page that says there is nothing there, or one that has stopped. */
  private readonly lost = new Set<string>();
  /** Loaded again, each is asked for, and gets no further. */
  neverReady = false;
  /** How much of what OBS was asked has been seen to. */
  private seenTo = 0;
  /** OBS shows none of them any more, until it is asked to load it again. */
  losesPages(): void {
    this.world.obs.it.inputs.forEach(({ settings }) => this.lost.add(String(settings?.url)));
    this.closes();
  }
  /** What OBS is asked to load again, by its Refresh: only for a page that isn't there. */
  private loadsAgain(): void {
    const { asked, it } = this.world.obs;
    for (const { requestType, requestData } of asked.slice(this.seenTo)) {
      if (requestType !== "PressInputPropertiesButton") continue;
      const address = String(it.inputs.find(({ uuid }) => uuid === requestData?.inputUuid)?.settings?.url);
      if (!this.neverReady) this.lost.delete(address);
      else if (this.lost.has(address)) void fetch(address, { headers: { "user-agent": OBS_BROWSER } }).then((answer) => answer.arrayBuffer());
    }
    this.seenTo = asked.length;
  }
  private loadInObs(): void {
    if (!this.isThere) return;
    const { it } = this.world.obs;
    if (!it.running) this.isStuck = false;
    this.loadsAgain();
    const wanted = new Set(
      it.inputs
        .filter(({ kind }) => it.running && !this.isStuck && kind === "browser_source")
        .flatMap(({ settings }) => String(settings?.url).match(/^.*\/overlay\b.*$/) ?? [])
        .filter((address) => !this.lost.has(address)),
    );
    for (const [address, page] of this.pages)
      if (!wanted.has(address)) {
        page.close();
        this.world.realOverlay.closes(address);
        this.pages.delete(address);
      }
    for (const address of wanted) {
      let page = this.pages.get(address);
      if (!page) {
        const now = (): number => this.world.time.now();
        page = new OverlayPage(
          address,
          now,
          (event) => this.hears(address, event),
          this.troubles,
          undefined,
          (text) => this.wasSent(text),
        );
        this.pages.set(address, page);
        this.loaded++;
        const { width = 1920, height = 1080 } = (it.inputs.find(({ settings }) => settings?.url === address)?.settings ?? {}) as {
          width?: number;
          height?: number;
        };
        this.world.realOverlay.opens(address, { width, height });
      }
      page.isOnAir(this.isOnAir(address));
      this.wasOnAir ||= this.isOnAir(address);
      this.world.realOverlay.isOnAir(address, this.isOnAir(address));
    }
  }
  /** The same page, open in a tab of my own browser as well: slow where HTML of mine shows. */
  slowInATab(): void {
    const [address] = this.pages.keys();
    if (address === undefined) throw new Error("My overlay isn't open in OBS");
    const troubles = new Troubles();
    troubles.inObs = (_at, onShow) => (onShow.size > 0 ? 14 : 60);
    const tab = new OverlayPage(
      address,
      () => this.world.time.now(),
      () => undefined,
      troubles,
      "Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36",
    );
    this.world.after(() => tab.close());
  }
  /** In this story, whether it still is or not. */
  wasOnAir = false;
  private isOnAir(address: string): boolean {
    return this.sourcesOf(address).some((name) => this.world.obs.onAir(name));
  }
  /** What has been read aloud on air, by its file. */
  readonly readings = new Map<string, string>();
  /** Every sound that a viewer plays ("#bonk") and every reading that has begun on air, oldest first. */
  readonly inTurn: InTurn[] = [];
  private hadHeard = 0;
  /** Those that have begun since what I did last. */
  inTurnSince(): InTurn[] {
    return this.inTurn.slice(this.hadHeard);
  }
  /** Two pages on air play the same one. */
  private begins(one: Omit<InTurn, "from">): void {
    if (!this.inTurn.some(({ id }) => id === one.id)) this.inTurn.push({ ...one, from: this.world.time.now() });
  }
  /** Every alert (`words`: null) and chat line the demo in OBS has sent to a page since the story began, on air or not. An emote is no words. */
  readonly madeUp: { address: string; alert: string | null; who: string | null; words: string | null }[] = [];
  private demoSends(address: string, type: string, payload: unknown): void {
    const { id, card, variables, name, fragments = [] } = payload as Partial<AnimationPlayPayload & ChatLinePayload>;
    if (!id?.startsWith(DEMO_ID)) return;
    if (type === "overlay.animation.play") this.madeUp.push({ address, alert: card?.alert ?? null, who: variables?.user ?? null, words: null });
    if (type === "overlay.chat.message")
      this.madeUp.push({
        address,
        alert: null,
        who: name ?? null,
        words: fragments
          .map((one) => ("emote" in one ? "" : one.text))
          .join("")
          .trim(),
      });
  }
  /** Every replay sent to a page on air, oldest first: where its file is. */
  readonly replays: string[] = [];
  private hears(address: string, { type, payload }: { type: string; payload: unknown }): void {
    this.demoSends(address, type, payload);
    if (type === "overlay.read_aloud.play" && this.isOnAir(address)) {
      const { id, asset, durationMs: lasts } = payload as { id: string; asset: string; durationMs: number };
      const { text: name, voice } = this.world.voices.lasting(lasts) ?? { text: "words nobody gave it", voice: null };
      this.readings.set(asset, name);
      this.begins({ id, asset, name, voice, lasts });
    }
    if (type === SOUNDS_FEED_EVENTS.play && this.isOnAir(address)) {
      const { id, asset, name, durationMs: lasts } = payload as SoundsPlayPayload;
      this.begins({ id, asset, name, voice: null, lasts });
    }
    if (type === "overlay.replay.play" && this.isOnAir(address)) this.replays.push(new URL(`/assets/${(payload as { asset: string }).asset}`, address).href);
    if (type !== "overlay.animation.play" || !this.isOnAir(address)) return;
    const play = payload as AnimationPlayPayload;
    if (!this.plays.some(({ id }) => id === play.id)) this.plays.push({ ...play, from: this.world.time.now() });
  }

  /** Every page OBS has open, and those I look at myself. */
  all(): OverlayPage[] {
    return [...this.pages.values(), ...this.lookedAt.values()];
  }
  private readonly lookedAt = new Map<string, OverlayPage>();
  /** A layout's own address, open in a browser and in no scene of OBS. */
  lookAt(address: string): OverlayPage {
    const open = this.lookedAt.get(address);
    if (open) return open;
    const page = new OverlayPage(
      address,
      () => this.world.time.now(),
      ({ type, payload }) => this.demoSends(address, type, payload),
      new Troubles(),
      "Mozilla/5.0 Chrome/140.0.0.0 Safari/537.36",
    );
    this.lookedAt.set(address, page);
    this.world.after(() => page.close());
    return page;
  }
  /** The pages in the scene on air. */
  onAir(): OverlayPage[] {
    return [...this.pages].filter(([address]) => this.isOnAir(address)).map(([, page]) => page);
  }
  /** The page a source has open, on air or not. */
  pageOf(source: string): OverlayPage | undefined {
    return [...this.pages].find(([address]) => this.sourcesOf(address).includes(source))?.[1];
  }
  /** All of the overlay's that viewers see now. */
  shows(): OnShow[] {
    const all = this.onAir().flatMap((page) => page.shows());
    return all.map((one) => ({ ...one, names: [...one.names, ...(this.alsoCalled.get(one.play?.id ?? "") ?? [])] }));
  }
  /** What a story calls a play, by its id: "a follow alert with 5 seconds to go". */
  readonly alsoCalled = new Map<string, string[]>();
  get canvas(): { width: number; height: number } {
    const [page] = this.onAir();
    if (!page) throw new Error("No overlay is on air");
    return page.canvas;
  }
  /** What of it goes by this name: a widget by its kind or its own name, an animation by its name. */
  called(name: string): OnShow[] {
    return this.shows().filter(({ names }) => names.includes(name));
  }
  /** Nothing of a source that is muted in OBS is heard, unless the mixer has its sound. */
  sounds(): Playing[] {
    return this.heard().flatMap((page) => page.sounds());
  }
  /** What played and is over. */
  soundsBefore(): Playing[] {
    return this.heard().flatMap((page) => page.over());
  }
  /** A sound of the overlay's would be heard now. */
  get isHeard(): boolean {
    return this.heard().length > 0;
  }
  private heard(): OverlayPage[] {
    const { inputs } = this.world.obs.it;
    const isUnmuted = (page: OverlayPage): boolean => inputs.some(({ settings, muted }) => settings?.url === page.address && !muted);
    return this.onAir().filter((page) => (this.world.mixer.leaves("alerts", page.mixer) ?? Number(isUnmuted(page))) > 0);
  }
  /** The same in words, for what a test says when it isn't as it should be. */
  inWords(): string {
    const all = this.shows().map(({ names, words }) => `${names[0]}: ${words || "no words"}`);
    const wrong = this.onAir().flatMap((page) => page.problems().map((problem) => `(the page says: ${problem})`));
    if (this.onAir().length === 0) return "nothing: no overlay is on air";
    return [...(all.length > 0 ? all : ["nothing"]), ...wrong].join("\n  ");
  }
}
