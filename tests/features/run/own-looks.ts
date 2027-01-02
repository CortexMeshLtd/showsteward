/**
 * HTML of the streamer's own on the overlay's page, with no browser: what the app's player opens a closed frame for
 * (packages/player/src/looks) is fetched from the overlay's server as a frame would, and kept to be read (html-seen.ts). What it costs
 * to draw, and what goes wrong with it, is what the story says.
 */
import { createAnswers } from "../../../packages/player/src/looks/answers.js";
import type { FrameCount } from "../../../packages/player/src/looks/count-frames.js";
import { styleOf } from "../../../packages/player/src/looks/drawings.js";
import type { LookFrames, LookMeasured, OpenLook, OpenLookHandlers } from "../../../packages/player/src/looks/looks.js";
import { watchSeen } from "../../../packages/player/src/look-frame/seen.js";
import type { Timers } from "../../../packages/player/src/ports.js";
import type { LookDocument, LookPlay, LookState } from "../../../packages/protocol/src/index.js";
import type { FakeElement } from "../../../packages/player/src/testing/fake-dom.js";
import { filled, lookAt, readHtml, tag } from "./html-seen.js";

/** Frames a second of a page that has nothing slow on it. */
const SMOOTH = 60;
const TENTH_MS = 100;
/** How long one that never finishes is given. */
const STUCK_MS = 5_000;
/** One HTML from another, whichever look it is in. */
export const sourceOf = ({ html, css }: { html: string; css: string }): string => `${html}\n${css}`;

/** What the story says is wrong, by a look's id. It is so in every page OBS has open, also after one is opened again. */
export class Troubles {
  /** How many frames a second there are while this HTML is on show, and until when. */
  readonly slow = new Map<string, { fps: number; until: number }>();
  /** OBS itself is slow, by the moment it is and whether HTML of mine is on show. Null: it isn't. */
  inObs: ((at: number, onShow: ReadonlySet<string>) => number) | null = null;
  /** It goes wrong as it is drawn. */
  readonly broken = new Set<string>();
  /** It never answers again. */
  readonly stuck = new Set<string>();
  /** It is still being loaded, until when. */
  readonly loading = new Map<string, number>();
  /** And so is every other, whatever it is called. */
  allLoading = 0;
  /** Its pictures can't be read. */
  readonly noFiles = new Set<string>();
  /** What the preview finds out about it, by its HTML and CSS together: how long it takes to draw, how it moves, what its box cuts off. */
  readonly costs = new Map<string, LookMeasured>();
  /** Which kind of alert it never finishes drawing, in the same way. */
  readonly neverAs = new Map<string, string>();
  /** It never answers again once it is told of this kind of alert, by its look. */
  readonly stuckAs = new Map<string, string>();
  /** The whole page stands still until then: nothing it had to do is done, and nothing it is told is heard. */
  stillUntil = 0;
  once(now: number, run: () => void): void {
    if (now < this.stillUntil) setTimeout(() => this.once(this.stillUntil, run), this.stillUntil - now);
    else run();
  }
  private readonly drawing = new Set<(look: string) => void>();
  /** What draws hears of one that goes wrong while it is on show. */
  whenBroken(tell: (look: string) => void): () => void {
    this.drawing.add(tell);
    return () => void this.drawing.delete(tell);
  }
  breaks(look: string): void {
    this.broken.add(look);
    for (const tell of [...this.drawing]) tell(look);
  }
}

export class OwnLook {
  document: LookDocument | null = null;
  /** What it was told last. */
  state: LookState | null = null;
  /** The items of its lists that moved because something of them was new: when, and how (look-frame/build.ts). By list and key. */
  readonly moves = new Map<string, { at: number; how: readonly string[] }>();
  private readonly before = new Map<string, LookState["lists"][string][number]>();
  /** Everything it was ever told, oldest first. */
  readonly told: { at: number; state: LookState }[] = [];
  hears(state: LookState, at: number): void {
    const isFirst = this.state === null;
    this.state = state;
    this.told.push({ at, state });
    const all = Object.entries(state.lists).flatMap(([list, items]) => items.map((item) => ({ id: `${list}/${item.key}`, item })));
    for (const id of [...this.before.keys()]) if (!all.some((one) => one.id === id)) this.before.delete(id);
    for (const { id, item } of all) {
      const was = this.before.get(id);
      // A list that never says what is new, such as chat's: a line moves as it is made, and no other time.
      const isNew = item.newness === undefined ? !was : item.newness !== "" && item.newness !== was?.newness;
      // Somebody who goes up on a leaderboard has a class for it, and nothing new.
      const goesUp = item.classes.includes("up") && !was?.classes.includes("up");
      const how = [...item.pulse, ...(isNew && !isFirst ? ["new"] : []), ...(goesUp ? ["up"] : [])];
      if (!isFirst && how.length > 0) this.moves.set(id, { at, how });
      this.before.set(id, item);
    }
  }
  playing: LookPlay | null = null;
  /** Where on its time line it was put last, and when. */
  put: { at: number; held: boolean; since: number } | null = null;
  /** In the place of the built-in one. */
  on = false;
  /** A video of the page's that it holds, by its name. */
  readonly places = new Map<string, unknown>();
  constructor(
    readonly container: FakeElement,
    /** Which look it is, and which version. */
    readonly look: string,
    readonly hash: string,
  ) {}
}
/** An alert's own HTML lies on a layer of its own, which says whether it shows (alert-cards.ts). */
const layerOf = ({ container }: OwnLook): FakeElement | null => container.parent?.parent ?? null;
const hasClass = (element: FakeElement | null, name: string): boolean => element?.classList.contains(name) ?? false;
const isIn = (element: FakeElement | null, outer: FakeElement | null): boolean => {
  for (let one = element; one; one = one.parent) if (one === outer) return true;
  return false;
};

export class OwnLooks implements LookFrames {
  private readonly all = new Set<OwnLook>();
  private readonly answers;

  constructor(
    /** Where the page is from. */
    private readonly site: string,
    private readonly timers: Timers,
    private readonly troubles: Troubles,
    private readonly isSeen: () => boolean,
  ) {
    this.answers = createAnswers(timers);
  }

  readonly style: LookFrames["style"] = (theme, own, trial) => styleOf(theme, own, null, trial);
  visible(): boolean {
    return this.isSeen();
  }

  /** What HTML of this kind has been told since then, on show or not. */
  toldSince(kind: string, since: number): LookState[] {
    return [...this.all].flatMap(({ document, told }) => (document?.type === kind ? told.filter(({ at }) => at >= since).map(({ state }) => state) : []));
  }
  /** Whether viewers see it now. */
  private shows(one: OwnLook): boolean {
    const { document: its } = one;
    if (its?.type !== "alert" && its?.type !== "sound-alert") return one.on;
    return one.playing !== null && hasClass(layerOf(one), "is-on") && !hasClass(layerOf(one), "is-over");
  }
  /** The one that draws this widget, a name tag or a replay, in the place of the theme's HTML in `container`. */
  over(container: FakeElement, kind: string): OwnLook | null {
    return [...this.all].find((one) => one.document?.type === kind && isIn(container, one.container) && this.shows(one)) ?? null;
  }
  /** The one that draws what plays: an alert, by the layer it is on, or a sound's small one. */
  playingFor(element: FakeElement, kind: "alert" | "sound-alert"): OwnLook | null {
    return (
      [...this.all].find((one) => {
        const layer = layerOf(one);
        if (one.document?.type !== kind || !this.shows(one) || layer?.parent !== element.parent) return false;
        return kind === "sound-alert" || Number(layer?.styles.get("z-index")) === Number(element.styles.get("z-index")) + 1;
      }) ?? null
    );
  }

  /** Alerts of mine that are still drawn. */
  alertsDrawn(): OwnLook[] {
    return [...this.all].filter((one) => one.document?.type === "alert" && this.shows(one));
  }

  /** Frames a second now, of the page and of everything on it: one that holds up the drawing holds it all up. */
  private rate(): number {
    const now = this.timers.now();
    const onShow = new Set([...this.all].filter((one) => this.shows(one)).map(({ look }) => look));
    const slow = [...this.troubles.slow].filter(([look, { until }]) => onShow.has(look) && now < until).map(([, { fps }]) => fps);
    return Math.min(SMOOTH, ...slow, ...(this.troubles.inObs ? [this.troubles.inObs(now, onShow)] : []));
  }
  private counts(ms: number, done: (count: FrameCount) => void): void {
    let frames = 0;
    let left = Math.round(ms / TENTH_MS);
    const next = (): void => {
      if (this.isSeen()) frames += this.rate() / 10;
      if (--left > 0) this.timers.set(next, TENTH_MS);
      else done({ frames: Math.round(frames), ms });
    };
    this.timers.set(next, TENTH_MS);
  }
  readonly countPage: LookFrames["countPage"] = (ms, done) => this.counts(ms, done);

  open(container: HTMLElement, url: string, first: () => LookState, handlers: OpenLookHandlers): OpenLook {
    const { timers, troubles, answers } = this;
    const [, , look = "", hash = ""] = url.split("/");
    const it = new OwnLook(container as unknown as FakeElement, look, hash);
    this.all.add(it);
    let closed = false;
    let begun = false;
    const asking = answers.watch({
      look: url,
      ask: (id) =>
        void (
          troubles.stuck.has(look) ||
          it.state?.classes.includes(troubles.stuckAs.get(look) ?? "") ||
          queueMicrotask(() => closed || asking.heard({ kind: "here", id }))
        ),
      late: (on) => void (closed || handlers.late(on)),
      silent: (how) => void (closed || handlers.failed(how)),
    });
    const tell = (run: () => void): void => {
      if (begun && !closed) asking.tell(run);
    };
    /** An alert's words, where its HTML shows any of them. */
    const seen = watchSeen(
      {
        setTimeout: (run: () => void, ms: number) => timers.set(run, ms),
        clearTimeout: (id: number) => timers.clear(id),
        performance: { now: () => timers.now() },
      },
      {
        getAnimations: () => [],
        timeline: {
          get currentTime() {
            return timers.now();
          },
        },
      },
      () => it.document !== null && it.state !== null && lookAt(it.document.css).words(filled(readHtml(it.document.html), it.state, tag("html", null))) !== "",
      () => void (closed || handlers.unseen?.()),
    );
    const load = async (): Promise<void> => {
      const answer = await fetch(this.site + url);
      const page = answer.ok ? await answer.text() : "";
      if (closed) return;
      const data = /<script type="application\/json" id="look">([^]*?)<\/script>/.exec(page)?.[1];
      if (data === undefined) return handlers.failed("gone");
      const document = JSON.parse(data) as LookDocument;
      for (const file of document.files) {
        const { ok } = await fetch(this.site + url + file, { method: "HEAD" });
        if (closed) return;
        if (!ok || troubles.noFiles.has(look)) return handlers.failed("file", file);
      }
      if (troubles.broken.has(look)) return handlers.failed("error");
      const wait = Math.max(troubles.loading.get(look) ?? 0, troubles.allLoading) - timers.now();
      if (wait > 0) return void timers.set(() => closed || drawn(document), wait);
      drawn(document);
    };
    const drawn = (document: LookDocument): void => {
      it.document = document;
      begun = true;
      tell(() => it.hears(first(), timers.now()));
      handlers.ready();
    };
    void load().catch(() => closed || handlers.failed("gone"));
    const forget = troubles.whenBroken((broken) => void (broken === look && begun && !closed && handlers.failed("error")));

    return {
      send: (state) => tell(() => it.hears(state, timers.now())),
      vars: (vars) => void (it.state &&= { ...it.state, vars: { ...it.state.vars, ...vars } }),
      place(name, element) {
        if (!it.document?.html.includes(`{${name}}`)) return false;
        if (element) it.places.set(name, element);
        else it.places.delete(name);
        return true;
      },
      show: (on) => void (it.on = on),
      count: (ms, done) => {
        if (!begun || !this.shows(it) || !this.isSeen()) return done(null);
        this.counts(ms, (count) => done(closed ? null : count));
      },
      measure: (done) =>
        void timers.set(() => closed || !it.document || done(troubles.costs.get(sourceOf(it.document)) ?? { ms: 1, cut: 0, blank: false }), TENTH_MS),
      play: (play) => {
        it.playing = play;
        it.put = { at: play.at, held: play.held, since: timers.now() };
        tell(() => it.hears(play.state, timers.now()));
        asking.playing(!play.held);
        seen.begin(play, play.at);
      },
      seek: (at, held) => void (it.put = { at, held, since: timers.now() }),
      leave: () => undefined,
      rest() {
        it.playing = null;
        seen.stop();
        asking.playing(false);
      },
      tryAs: ({ state }, done) => {
        const { document } = it;
        if (closed || !document) return;
        const never = troubles.neverAs.get(sourceOf(document));
        if (never !== undefined && state.classes.includes(never)) return void timers.set(() => closed || handlers.failed("stuck"), STUCK_MS);
        const words = lookAt(document.css).words(filled(readHtml(document.html), state, tag("html", null)));
        timers.set(() => closed || done(words === "", words === ""), 1);
      },
      close: () => {
        if (closed) return;
        closed = true;
        forget();
        seen.stop();
        asking.end();
        this.all.delete(it);
      },
    };
  }
}
