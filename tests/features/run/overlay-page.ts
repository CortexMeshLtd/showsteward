/**
 * One overlay page as OBS has it open: the app's own player (packages/player), on the scenario's clock and the Core's real feed, with
 * no browser. What it draws goes into a page that only keeps it: which widgets are there, and the words that can be read in the theme's
 * HTML (html-seen.ts). How it looks, moves and fits isn't known here: that takes a browser.
 */
import { openObsSocket } from "../../../packages/core/src/overlay-server/testing.js";
import { fakePages, FakeAnimDocument, type DrawnPage, type FakeAnimElement } from "../../../packages/player/src/animation/testing.js";
import { builtInLibrary } from "../../../packages/player/src/animation-packs/index.js";
import { parseCardSample } from "../../../packages/player/src/animation/card-sample.js";
import type { DrawPage } from "../../../packages/player/src/animation/html-page.js";
import { animationStage } from "../../../packages/player/src/animation/stage-widget.js";
import { createAudioGraph } from "../../../packages/player/src/audio/audio-graph.js";
import { styleOf, type Draw } from "../../../packages/player/src/looks/drawings.js";
import type { LookNow } from "../../../packages/player/src/looks/look-now.js";
import { createTeller } from "../../../packages/player/src/looks/teller.js";
import { readPageOptions } from "../../../packages/player/src/page-options.js";
import { createPlayer, defaultRegistry, type Player } from "../../../packages/player/src/player.js";
import { FakeElement, FakeText, fakeDomSurface } from "../../../packages/player/src/testing/fake-dom.js";
import { FakeAudioContext, type FakeGain } from "../../../packages/player/src/testing/fakes.js";
import { themeOfWidget } from "../../../packages/player/src/widgets/look.js";
import { themeHtml, type ThemeKind } from "../../../packages/player/src/themes/index.js";
import {
  builtInAnimation,
  drawnProps,
  isEffects,
  widgetLabel,
  widgetTypeOf,
  type AnimationPlayPayload,
  type CardSample,
  type LookItem,
  type LookPlay,
  type LookState,
  type OverlayThemeId,
  type MixerPageLink,
  type PlayerState,
  type PlayerTheme,
  type PlayerWidget,
} from "../../../packages/protocol/src/index.js";
import { everyTag, filled, itemsIn, lookAt, readHtml, tag, type Look, type Tag } from "./html-seen.js";
import { OwnLooks, type OwnLook, type Troubles } from "./own-looks.js";

/** A picture of a real page is drawn sixty times a second. Here a tenth of a second is as near as anything is looked at. */
const FRAME_MS = 100;

/** A line of a list on show: a chat message, an event, a person. */
export interface Line {
  list: string;
  words: string;
  it: LookItem;
}
/** One thing on show: a widget, an alert or another animation, a name tag, a sound's small alert, a replay. */
export interface OnShow {
  /** A widget's own type; "play" for an animation, an alert's too. */
  type: string;
  /** Everything a scenario may call it. */
  names: string[];
  words: string;
  lines: Line[];
  /** The file of the video that plays in it. */
  video?: string | null;
  /** The bar in it, whether or not it can be seen: null where its theme draws none. */
  bar?: { shows: boolean } | null;
  /** What it was told, for what its words don't say. */
  now: (Pick<LookNow, "texts" | "classes"> & Partial<LookNow>) | null;
  widget: PlayerWidget | null;
  play: AnimationPlayPayload | null;
  /** The side an animation comes in from; none where that is the animation's own way. */
  comesFrom?: string | undefined;
  /** The last time it said something new, and for how long the theme moves it then, in ms. */
  moved?: { at: number; for: number } | null;
  /** How many effects an alert or another animation has round it: confetti, sparks. */
  effects?: number;
  /** What falls or bursts round it, by what is drawn on its canvases. */
  falls?: string[];
  /** An alert's built-in card is kept out of sight, for HTML of mine to be over it. */
  covered?: boolean;
  /** When it came on, where its theme or my HTML moves it as it does. */
  came?: number | null;
  /** What draws it, where that is a theme's HTML or HTML of mine. */
  drawnWith?: DrawnWith | null;
  /** What it has of the theme's settings, or of what is tried over them. */
  style?: Readonly<Record<string, string | undefined>>;
  /** The theme of ShowSteward's that it is drawn from. */
  from?: OverlayThemeId;
  /** An alert on its time line. */
  time?: { play: LookPlay; at: number; held: boolean } | null;
  /** Which corner a sound's small alert is in: "bottom-right". */
  place?: string | undefined;
  /** In HTML of mine: the lines that moved, by their list and key. */
  moves?: ReadonlyMap<string, { at: number; how: readonly string[] }>;
}
export interface DrawnWith {
  html: string;
  css: string;
  files: readonly string[];
  /** Which of mine it is; null for the theme's own. */
  look: string | null;
}
/** Hearts are the only ones made of curves, and strips of confetti are square. */
const fallsRound = (element: FakeElement): string[] => {
  const calls = new Set(element.all().flatMap((one) => (one.tagName === "canvas" ? (one as FakeAnimElement).context.calls : [])));
  return [...(calls.has("bezierCurveTo") ? ["hearts"] : []), ...(calls.has("fillRect") ? ["confetti"] : [])];
};
/** A made-up alert for a preview: it comes with its widget, and is never played. */
export const sampleOf = (widget: PlayerWidget | null): CardSample | null => widget && parseCardSample(drawnProps(widget).cardSample);
export interface Playing {
  /** Its file on the page's server. */
  asset: string;
  /** 0 to 1, after every volume it goes through. */
  loud: number;
  at: number;
}

/** What a scenario calls some of them, when it isn't what they are called where they are picked. */
const ALSO: Readonly<Record<string, string[]>> = {
  "text-label": ["Text", "Text label"],
  "giveaway-card": ["Giveaway"],
  "sound-alert": ["Sound alert"],
  "name-tag": ["Name tag"],
  replay: ["Instant replay"],
};
/** A widget by where it is added, and by the other words a scenario has for it. */
export const kindNames = (type: string): string[] => [widgetTypeOf(type)?.name ?? type, ...(ALSO[type] ?? [])];
export function namesOf(widget: PlayerWidget): string[] {
  const { type, props } = widget;
  const label = props.label ?? props.name;
  const kind = isEffects(widget) ? ["Full-screen effects", "Effects"] : kindNames(type);
  return [...new Set([...kind, widgetLabel(widget), ...(typeof label === "string" && label ? [label] : [])])];
}

/** The page's sound: the numbers a real one would have, and nothing that is heard. */
class PageSound extends FakeAudioContext {
  /** Where each file goes in. */
  readonly routes = new Map<unknown, FakeGain>();
  constructor(now: () => number) {
    super();
    Object.defineProperty(this, "currentTime", { get: () => now() / 1_000 });
  }
  createMediaElementSource(element: unknown): { connect(node: object): void; disconnect(): void } {
    return { connect: (node) => void this.routes.set(element, node as FakeGain), disconnect: () => void this.routes.delete(element) };
  }
  /** What is left of a file's sound at the end of the way it goes, now or a moment ago. */
  through(element: unknown, at = this.currentTime): number {
    let loud = 1;
    for (let node = this.routes.get(element); node; node = node.connections.find((next) => "gain" in next) as FakeGain | undefined) loud *= node.gain.at(at);
    return loud;
  }
}

/** A video of an animation's has it as an attribute. */
const addressOf = (element: FakeAnimElement): string => element.src || (element.attributes.get("src") ?? "");

/** A sound or a video of the page's: it tells that it plays, and that it is over where how long it is was said. */
class PageDocument extends FakeAnimDocument {
  readonly media: { element: FakeAnimElement; began: number; from: number }[] = [];
  /** By its address, in seconds. */
  readonly lengths = new Map<string, number>();
  /** Each that has played and is over. */
  readonly over: Playing[] = [];
  constructor(
    private readonly now: () => number,
    private readonly sound: PageSound,
  ) {
    super();
  }
  override createElement(name: string): FakeAnimElement {
    const element = super.createElement(name);
    if (!/^(?:audio|video)$/i.test(name)) return element;
    const play = element.play.bind(element);
    const pause = element.pause.bind(element);
    element.pause = () => {
      const run = this.media.find((one) => one.element === element);
      // As loud as it was half way: it is turned down as it ends.
      if (run && !element.paused) this.over.push(this.playing(run, (run.began + this.now()) / 2));
      pause();
    };
    element.play = async () => {
      if (!element.paused) return;
      await play();
      const run = { element, began: this.now(), from: element.currentTime };
      this.media.splice(0, Infinity, ...this.media.filter((one) => one.element !== element), run);
      element.dispatch("playing");
      const long = this.lengths.get(addressOf(element));
      if (long !== undefined)
        setTimeout(
          () => {
            if (element.paused || !this.media.includes(run)) return;
            element.pause();
            element.dispatch("ended");
          },
          Math.max(0, long - run.from) * 1_000,
        );
    };
    return element;
  }
  /** What is heard of one, now or a moment ago. */
  playing({ element, began, from }: PageDocument["media"][number], at = this.now()): Playing {
    const loud = element.muted ? 0 : element.volume * this.sound.through(element, at / 1_000);
    return { asset: decodeURIComponent(addressOf(element).replace(/^.*\/assets\//, "")), loud, at: from + (at - began) / 1_000 };
  }
}

/** The page's elements of an animation as what html-seen.ts reads. */
function asTags(from: FakeElement, parent: Tag | null = null): Tag {
  const said = (from as { said?: readonly { name: string; value: string }[] }).said ?? [];
  const its = tag(from.tagName, parent, new Map(said.map(({ name, value }) => [name, value])));
  for (const child of from.children)
    if (child instanceof FakeText) its.children.push(child.data);
    else asTags(child, its);
  return its;
}
/** A line by itself was told nothing of its own. */
const NO_ITEM: LookItem = { key: "", texts: {}, vars: {}, classes: [], pulse: [] };
/** What an animation says, each thing that stands by itself: a line of the card, one of a list in it. */
function linesIn(it: Tag, look: Look): Line[] {
  if (!look.shows(it)) return [];
  const isOne = it.item !== undefined || it.children.some((child) => typeof child === "string" && child.trim() !== "");
  const words = isOne ? look.words(it) : "";
  if (words !== "") return [{ list: it.item?.list ?? "", words, it: it.item?.it ?? NO_ITEM }];
  return it.children.flatMap((child) => (typeof child === "string" ? [] : linesIn(child, look)));
}
/** What the page of an animation puts under its own CSS: a line with no words in it, and what is no words, isn't there. */
const NO_WORDS = "[data-blank], ss-effect, ss-sound, ss-video { display: none; }";

interface Drawn {
  container: FakeElement;
  kind: ThemeKind;
  theme: PlayerTheme | null;
  now: LookNow | null;
  /** The widget's own elements in its HTML: a video. */
  places: Map<string, unknown>;
  /** When it last said something new, and what it moves for. */
  moved: { at: number; css: string } | null;
  came: number | null;
}
/** How long the theme moves its words for when something of it is new, in ms: 0 for not at all. */
const movesFor = (css: string): number => {
  const moves = [...css.matchAll(/\.new\b[^{}]*\{[^}]*?\banimation:\s*([^;}]+)/g)].map(([, how = ""]) => /([\d.]+)(ms|s)\b/.exec(how));
  return Math.max(0, ...moves.map((found) => (found ? Number(found[1]) * (found[2] === "s" ? 1_000 : 1) : 0)));
};
const htmlOf = new Map<string, Tag>();
const tagsOf = (html: string): Tag => {
  let read = htmlOf.get(html);
  if (!read) htmlOf.set(html, (read = readHtml(html)));
  return read;
};

const withOwn = ({ document, look }: OwnLook): DrawnWith => ({ html: document!.html, css: document!.css, files: document!.files, look });

export class OverlayPage {
  state: PlayerState | null = null;
  /** Where in the mixer it sends its sound; null: it plays it itself. */
  mixer: MixerPageLink = null;
  /** Everything it was told to play, by its id. */
  private readonly plays = new Map<string, AnimationPlayPayload>();
  private readonly drawn = new Set<Drawn>();
  private readonly doc: PageDocument;
  private readonly surface;
  private readonly pages = fakePages();
  /** Where on its time line each page of an animation was put last, and when. */
  private readonly moments = new Map<DrawnPage, { at: number; held: boolean; since: number }>();
  private readonly drawPage: DrawPage = (container, page) => {
    const look = this.pages.draw(container, page);
    const it = this.pages.last();
    const put = (at: number, held: boolean): void => void this.moments.set(it, { at, held, since: this.now() });
    return {
      ...look,
      play: (play) => (put(play.at, play.held), look.play(play)),
      seek: (at, held) => (put(at, held), look.seek(at, held)),
    };
  };
  private timeOf(play: LookPlay | null | undefined, put: { at: number; held: boolean; since: number } | null | undefined): OnShow["time"] {
    return play && put ? { play, at: Math.min(play.lengthMs, put.at + (put.held ? 0 : this.now() - put.since)), held: put.held } : null;
  }
  private readonly sound: PageSound;
  private readonly own: OwnLooks;
  private readonly player: Player;
  private hidden = false;
  private seen = true;
  private readonly watching = new Set<() => void>();
  /** OBS has told the page that it is on air. */
  private toldOnAir = false;
  private readonly comes = new Set<() => void>();

  constructor(
    readonly address: string,
    private readonly now: () => number,
    private readonly tell: (event: { type: string; payload: unknown }) => void,
    troubles: Troubles,
    /** What has it open, where that isn't OBS. */
    browser?: string,
    private readonly wasSent: (text: string) => void = () => undefined,
  ) {
    this.sound = new PageSound(now);
    this.doc = new PageDocument(now, this.sound);
    this.surface = fakeDomSurface(this.doc);
    const timers = {
      now,
      set: (run: () => void, ms: number) => setTimeout(() => troubles.once(now(), run), ms),
      clear: (handle: number | object) => clearTimeout(handle as NodeJS.Timeout),
    };
    this.own = new OwnLooks(new URL(address).origin, timers, troubles, () => this.seen);
    const frames = new Map<number, NodeJS.Timeout>();
    let frame = 0;
    const usual = defaultRegistry();
    const stage = animationStage({ library: builtInLibrary, drawPage: this.drawPage });
    const registry = { ...usual, get: (type: string) => (type === stage.type ? stage : usual.get(type)) };
    const { overlay, view, feedUrl, problems } = readPageOptions(address);
    this.player = createPlayer({
      timers,
      frames: {
        request: (onFrame) => {
          frames.set(
            ++frame,
            setTimeout(() => troubles.once(now(), () => onFrame(now())), FRAME_MS),
          );
          return frame;
        },
        cancel: (handle) => clearTimeout(frames.get(handle)),
      },
      surface: this.surface,
      stage: { show: () => undefined, hide: (hidden) => void (this.hidden = hidden) },
      registry,
      visibility: {
        visible: () => this.seen,
        subscribe: (onChange) => {
          this.watching.add(onChange);
          return () => void this.watching.delete(onChange);
        },
      },
      comesOnAir: (onComes) => {
        this.comes.add(onComes);
        return () => void this.comes.delete(onComes);
      },
      audio: createAudioGraph({ createContext: () => this.sound, timers }),
      draw: this.draw,
      looks: this.own,
      view,
      problems,
      feed: {
        url: feedUrl,
        overlay,
        onMixer: (link) => void (this.mixer = link),
        openSocket: (_url, handlers) =>
          openObsSocket(address, { ...handlers, message: (data) => (this.hears(String(data)), troubles.once(now(), () => handlers.message(data))) }, browser),
      },
    });
  }

  /** How much ShowSteward has told it. */
  heard = 0;
  /** What comes on the feed, before the player has it. */
  private hears(text: string): void {
    this.heard++;
    this.wasSent(text);
    const message = JSON.parse(text) as { kind: string; state?: PlayerState; event?: { type: string; payload: unknown } };
    if (message.kind === "state") this.state = message.state ?? null;
    if (!message.event) return;
    const { type, payload } = message.event;
    if (type === "overlay.animation.play" || type === "overlay.animation.resume") {
      const play = payload as AnimationPlayPayload;
      this.plays.set(play.id, play);
    }
    if (type === "overlay.read_aloud.play") {
      const { asset, durationMs } = payload as { asset: string; durationMs: number };
      this.doc.lengths.set(`/assets/${encodeURIComponent(asset)}`, durationMs / 1_000);
    }
    this.tell(message.event);
  }

  private readonly draw: Draw = (container, kind) => {
    const drawn: Drawn = { container: container as unknown as FakeElement, kind, theme: null, now: null, places: new Map(), moved: null, came: null };
    this.drawn.add(drawn);
    const teller = createTeller();
    let isFirst = true;
    return {
      theme: (theme) => void (drawn.theme = theme),
      say: (now, lists) => {
        const { pulse } = teller.tell(now, lists ?? (() => ({})), () => ({}));
        if (pulse.some((one) => one.startsWith("coming"))) drawn.came = this.now();
        // What is there as a page loads has been on show for a while, so nothing comes in (look-frame/view.ts).
        if (pulse.includes("new") && !isFirst)
          drawn.moved = { at: this.now(), css: (this.own.over(drawn.container, kind)?.document ?? this.htmlFor(drawn)).css };
        isFirst = false;
        drawn.now = now && { ...now, lists: now.lists ?? lists?.() ?? {} };
      },
      play: (now) => void (drawn.now = now),
      vars: (vars) => void (drawn.now &&= { ...drawn.now, vars: { ...drawn.now.vars, ...vars } }),
      place: (name, element) => void (element ? drawn.places.set(name, element) : drawn.places.delete(name)),
      remove: () => void this.drawn.delete(drawn),
    };
  };

  private htmlFor({ theme, kind }: Drawn): DrawnWith {
    const { html, css } = themeHtml((theme ?? this.state?.theme)?.look ?? "marquee", kind);
    return { html, css, files: [], look: null };
  }

  /** OBS has it on air, or not. */
  isOnAir(seen: boolean): void {
    const comes = seen && !this.toldOnAir;
    this.toldOnAir = seen;
    if (comes) for (const listener of this.comes) listener();
    if (this.seen === seen) return;
    this.seen = seen;
    for (const listener of this.watching) listener();
  }
  get ready(): boolean {
    return this.state !== null;
  }
  /** How large the picture is that its places are counted in. */
  get canvas(): { width: number; height: number } {
    return this.state!.layout.canvas;
  }
  /** What the page itself found wrong: why something isn't there. */
  problems(): readonly string[] {
    return this.player.status().errors;
  }
  close(): void {
    this.player.dispose();
  }

  private isThere(element: FakeElement): boolean {
    for (let one: FakeElement | null = element; one; one = one.parent) {
      if (one.hidden) return false;
      if (one === this.surface.stage) return true;
    }
    return false;
  }
  private widgetOf(element: FakeElement): PlayerWidget | null {
    let one: FakeElement | null = element;
    while (one && one.parent !== this.surface.stage) one = one.parent;
    return this.state?.layout.widgets.find(({ id }) => id === one?.dataset.widget) ?? null;
  }

  /** All that is on show on it now, from the back to the front as the layout has it. */
  shows(): OnShow[] {
    if (this.hidden || !this.state) return [];
    const widgets = [...this.drawn].flatMap((drawn): OnShow[] => {
      const { container, kind, moved, came, places } = drawn;
      if (!drawn.now || !this.isThere(container)) return [];
      const own = kind === "sound-alert" ? this.own.playingFor(container, kind) : this.own.over(container, kind);
      // The built-in alert of a sound is out of sight while mine is to be over it.
      if (kind === "sound-alert" && !own && container.dataset.covered !== undefined) return [];
      const now = own ? { ...drawn.now, ...own.state } : drawn.now;
      const drawnWith = own ? withOwn(own) : this.htmlFor(drawn);
      const { html, css } = drawnWith;
      const root = filled(tagsOf(html), now, tag("html", null));
      const look = lookAt(css);
      const widget = this.widgetOf(container);
      const bars = everyTag(root).filter((one) => look.fills(one));
      return [
        {
          bar: bars.length === 0 ? null : { shows: bars.some((one) => look.shows(one)) },
          video: ((own?.places ?? places).get("video") as { src?: string } | undefined)?.src?.split("/").at(-1) ?? null,
          type: kind,
          // A counter goes by the name I gave it, too.
          names: [
            ...(kind === "counter" ? [now.texts.name ?? "", `Counter: ${now.texts.name ?? ""}`] : []),
            ...(widget && widget.type === kind ? namesOf(widget) : (ALSO[kind] ?? [kind])),
          ],
          words: look.words(root),
          lines: itemsIn(root)
            .filter((one) => look.shows(one))
            .map((one) => ({ list: one.item!.list, words: look.words(one), it: one.item!.it })),
          now,
          widget,
          play: null,
          came,
          moved: moved && { at: moved.at, for: movesFor(moved.css) },
          drawnWith,
          ...(widget ? { from: themeOfWidget(widget, this.state?.theme ?? null).look } : {}),
          style: own?.state?.style ?? styleOf((drawn.theme ?? this.state?.theme)!, drawn.now, null),
          ...(own ? { moves: own.moves } : {}),
          ...(kind === "sound-alert" ? { place: container.parent?.dataset.place, time: own && this.timeOf(own.playing, own.put) } : {}),
        },
      ];
    });
    // What is no HTML of the theme's: a picture, the emotes.
    const others = this.surface.stage.children.flatMap((child): OnShow[] => {
      const widget = child instanceof FakeElement && !child.hidden ? this.widgetOf(child) : null;
      if (
        !widget ||
        !(child instanceof FakeElement) ||
        widget.type === "animation-stage" ||
        [...this.drawn].some((one) => this.widgetOf(one.container) === widget)
      )
        return [];
      if (child.children.length === 0) return [];
      return [{ type: widget.type, names: namesOf(widget), words: child.textContent, lines: [], now: null, widget, play: null }];
    });
    const plays = this.surface.stage.find("ss-anim").flatMap((element): OnShow[] => {
      const play = this.plays.get(element.dataset.play ?? "") ?? sampleOf(this.widgetOf(element))?.play;
      if (!play || !this.isThere(element)) return [];
      const document = play.document ?? builtInAnimation(play.animation);
      const own = this.own.playingFor(element, "alert");
      const drawn = this.pages.live().flatMap((page) => {
        let one: FakeElement | null = page.box;
        while (one && one !== element) one = one.parent;
        if (!one) return [];
        if (own?.state) {
          const look = lookAt(own.document!.css);
          const root = filled(tagsOf(own.document!.html), own.state, tag("html", null));
          return [{ now: own.state, words: look.words(root), lines: linesIn(root, look), time: this.timeOf(own.playing, own.put) }];
        }
        const now = page.said.at(-1) ?? { texts: {}, classes: [] };
        const look = lookAt(`${page.html.css}\n${NO_WORDS}`);
        const tags = page.box.children.flatMap((child) => (child instanceof FakeElement ? [filled(asTags(child), now)] : []));
        const time = this.timeOf(page.plays.at(-1), this.moments.get(page));
        return tags.map((root) => ({ now, words: look.words(root), lines: linesIn(root, look), time }));
      });
      return [
        {
          type: "play",
          names: [...(document ? [document.name] : []), ...(play.lane === "alerts" ? ["Alerts"] : ["Full-screen effects", "Effects"])],
          words: drawn.map(({ words }) => words).join(" "),
          lines: drawn.flatMap(({ lines }) => lines),
          now: drawn[0]?.now ?? null,
          widget: this.widgetOf(element),
          play,
          comesFrom: element.dataset.enter,
          drawnWith: own ? withOwn(own) : null,
          effects: element.find("ss-anim__tag").length,
          falls: fallsRound(element),
          covered: element.find("ss-anim__under").some((under) => under.dataset.covered !== undefined),
          from: themeOfWidget(this.widgetOf(element)!, this.state?.theme ?? null).look,
          time: drawn[0]?.time ?? null,
        },
      ];
    });
    // A card of mine whose alert is over, and that was left there.
    const alerts = this.surface.stage.find("ss-anim").map((element) => this.own.playingFor(element, "alert"));
    const left = this.own.alertsDrawn().flatMap((own): OnShow[] => {
      if (alerts.includes(own)) return [];
      const look = lookAt(own.document!.css);
      const root = filled(tagsOf(own.document!.html), own.state ?? { texts: {}, classes: [] }, tag("html", null));
      return [
        { type: "play", names: ["Alerts"], words: look.words(root), lines: linesIn(root, look), now: null, widget: null, play: null, drawnWith: withOwn(own) },
      ];
    });
    return [...widgets, ...others, ...plays, ...left];
  }

  /** What HTML of mine for this kind of widget has been told since then, whether it shows or not. */
  toldSince(kind: string, since: number): LookState[] {
    return this.own.toldSince(kind, since);
  }
  /** The ids of the plays that have begun their way out, over by now or not. */
  left(): string[] {
    return this.pages.all.flatMap((page) => {
      let one: FakeElement | null = page.left > 0 ? page.box : null;
      while (one && !one.dataset.play) one = one.parent;
      return one?.dataset.play ? [one.dataset.play] : [];
    });
  }

  /** Every sound that plays on it now, one with no loudness too. */
  sounds(): Playing[] {
    return this.doc.media.flatMap((run) => (run.element.paused ? [] : [this.doc.playing(run)]));
  }
  /** Every one that has played on it and is over. */
  over(): readonly Playing[] {
    return this.doc.over;
  }
}
