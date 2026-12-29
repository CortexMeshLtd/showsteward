/** The page a theme sheet is drawn on: one scene at a time, by the overlay player itself (tools/theme-sheet/shoot.mjs drives it). */
import { applyStageTheme, builtInLibrary, mountPlayer, playAnimation, type AnimationPlayback, type Player } from "@showsteward/player";
import * as protocol from "@showsteward/protocol";
import type { AnyAlertKey, OverlayThemeId, PlayerTheme } from "@showsteward/protocol";
import { alertScenes, USUAL_LAYOUT, WIDGET_SCENES, type AlertScene, type Scene } from "./scenes.js";

const { alertCardValues, builtInThemeParts, scratchThemeParts } = protocol;
/** Only the code before decision 91 has it, for the pictures of it. */
const { ownAlertCard } = protocol as { readonly ownAlertCard?: (own: NonNullable<PlayerTheme["own"]>) => unknown };
const COVER = "/music-art/sample-cover";
/** No video is ever loaded: each is a still picture that never plays, or fails. */
HTMLMediaElement.prototype.play = () => Promise.resolve();
Object.defineProperty(HTMLMediaElement.prototype, "src", {
  set(this: HTMLMediaElement) {
    if (this instanceof HTMLVideoElement) this.poster = "/assets/sheet.png";
  },
});
/** Chance is the same every time, so where an emote comes up is too. */
let chance = 0;
Math.random = () => (++chance * 0.618034) % 1;
let player: Player | null = null;
let playback: AnimationPlayback | null = null;

/** A built-in theme by its id, one with its accent and font changed ("neon+"), a copy of one ("own:cosy"), and one from scratch ("own"). */
function themeOf(name: string): PlayerTheme {
  const own = (look: OverlayThemeId, parts = builtInThemeParts(look)): PlayerTheme => ({
    look,
    accent: null,
    font: "theme",
    own: { parts, picture: null, font: null },
  });
  if (name === "own") return own("marquee", scratchThemeParts());
  if (name.startsWith("own-")) return own(name.slice(4) as OverlayThemeId);
  if (name.endsWith("+")) return { look: name.slice(0, -1) as OverlayThemeId, accent: "#6fa88a", font: "typewriter" };
  return { look: name as OverlayThemeId, accent: null, font: "theme" };
}

const deepRoots = (root: Document | ShadowRoot): (Document | ShadowRoot)[] => [
  root,
  ...[...root.querySelectorAll("*")].flatMap((e) => (e.shadowRoot ? deepRoots(e.shadowRoot) : [])),
];

/** Everything that comes in has come, and what goes on for ever stands at its start. */
function still(): void {
  for (const root of deepRoots(document))
    for (const animation of root.getAnimations()) {
      const end = Number(animation.effect?.getComputedTiming().endTime ?? 0);
      if (Number.isFinite(end)) animation.finish();
      else {
        animation.pause();
        animation.currentTime = 0;
      }
    }
}

/** Everything stands where it is `ms` after it began, and nothing the page meant to do later is done. */
function holdAt(ms: number): void {
  for (const root of deepRoots(document))
    for (const animation of root.getAnimations()) {
      animation.pause();
      animation.currentTime = ms;
    }
  // The newest ones: Playwright's clock gives numbers far too high to count down from to nothing.
  const last = Number(setTimeout(() => undefined, 0));
  for (let id = last; id > last - 500; id--) clearTimeout(id);
}

const withCover = (live: Record<string, unknown>, cover: boolean): Record<string, unknown> => {
  const playing = live.playing as { artwork?: unknown } | null | undefined;
  return playing ? { ...live, playing: { ...playing, artwork: cover ? COVER : null } } : live;
};

const layoutOf = (theme: PlayerTheme, width: number, height: number, widget: Record<string, unknown>) => ({
  layout: { canvas: { width, height }, widgets: [{ x: 0, y: 0, width, height, id: "one", ...widget }] },
  theme,
});

function show(theme: PlayerTheme, width: number, height: number, widget: Record<string, unknown>, alongside?: Scene["alongside"]): Player {
  player?.dispose();
  document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "player" }));
  player = mountPlayer(document.getElementById("player")!, { feed: false, audio: false });
  const state = layoutOf(theme, width, height, widget);
  if (alongside) state.layout.widgets.push({ x: 0, y: 0, width, height, id: "two", ...alongside });
  const result = player.applyState(state);
  if (!result.ok) throw new Error(result.error);
  return player;
}

/** The rectangle round all a widget draws, cut to its box: glows and shadows aside. Null for nothing. */
function drawnIn(widget: Element): { width: number; height: number; left: number; top: number } | null {
  const box = widget.getBoundingClientRect();
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (r: DOMRect): void => {
    const [l, t, e, b] = [Math.max(r.left, box.left), Math.max(r.top, box.top), Math.min(r.right, box.right), Math.min(r.bottom, box.bottom)];
    if (e - l < 0.5 || b - t < 0.5) return;
    [left, top, right, bottom] = [Math.min(left, l), Math.min(top, t), Math.max(right, e), Math.max(bottom, b)];
  };
  for (const root of deepRoots(document))
    for (const element of root instanceof ShadowRoot && widget.contains(root.host) ? root.querySelectorAll("body *") : []) {
      const s = getComputedStyle(element);
      if (s.display === "none" || element.localName === "style") continue;
      if (
        s.backgroundColor !== "rgba(0, 0, 0, 0)" ||
        s.backgroundImage !== "none" ||
        s.borderTopWidth !== "0px" ||
        s.borderLeftWidth !== "0px" ||
        element.localName === "img"
      )
        add(element.getBoundingClientRect());
      for (const node of element.childNodes)
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
          const words = document.createRange();
          words.selectNodeContents(node);
          add(words.getBoundingClientRect());
        }
    }
  return left < right ? { left, top, width: right - left, height: bottom - top } : null;
}

const later = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));

/** When a base animation's pictures are taken, as a share of its length. */
const MOMENTS: Readonly<Record<string, number>> = { in: 0.09, mid: 0.5, out: 0.94 };

const sheet = {
  /** Every built-in animation that is no theme's own. */
  base: protocol.BUILT_IN_ANIMATIONS.filter((a) => !a.set).map((a) => a.id),
  /** One of them at one moment, in a theme's colours, with words in every line it has. */
  async animation(name: string, id: string, moment: string | number): Promise<string[]> {
    const theme = themeOf(name);
    const errors: string[] = [];
    playback?.stop();
    player?.dispose();
    player = null;
    const box = Object.assign(document.createElement("div"), { id: "player" });
    box.style.cssText = "position:absolute;inset:0";
    document.body.replaceChildren(box);
    applyStageTheme(box, theme);
    const animation = builtInLibrary().get(id)!;
    const entry = protocol.BUILT_IN_ANIMATIONS.find((a) => a.id === id)!;
    playback = playAnimation(box, animation, {
      variables: { ...animation.samples },
      text: {
        ...(entry.lines.second && !id.startsWith("ad-") ? { second: "Thank you for watching with us tonight" } : {}),
        ...(entry.group === "celebrations" ? { main: "New follower" } : {}),
      },
      timers: { now: () => 0, steady: () => 0, set: (run, ms) => setTimeout(run, ms), clear: (h) => clearTimeout(h as number) },
      frames: () => () => undefined,
      autoplay: false,
      report: (problem) => errors.push(problem),
    });
    await playback.ready;
    await document.fonts.ready;
    playback.seek((typeof moment === "number" ? moment : MOMENTS[moment]!) * animation.durationMs);
    await later(60);
    return errors;
  },
  /** How wide and high what the widget on show draws is. */
  size(): readonly [number, number] | null {
    const r = drawnIn(document.querySelector("#player [data-widget]")!);
    return r && [Math.round(r.width), Math.round(r.height)];
  },
  /** A usual stream in this theme, and the share of the picture each widget of it covers, per cent. */
  async layout(name: string): Promise<Record<string, number>> {
    const theme = themeOf(name);
    player?.dispose();
    document.documentElement.style.background = document.body.style.background = "none";
    document.body.replaceChildren(Object.assign(document.createElement("div"), { id: "player" }));
    player = mountPlayer(document.getElementById("player")!, { feed: false, audio: false });
    const widgets = USUAL_LAYOUT.map(({ type, x, y, width, height, props, live }) => ({
      ...{ id: type, type, x, y, width, height, props },
      live: { look: theme.look, ...withCover(live, true) },
    }));
    const result = player.applyState({ layout: { canvas: { width: 1920, height: 1080 }, widgets }, theme });
    if (!result.ok) throw new Error(result.error);
    for (const event of USUAL_LAYOUT.flatMap((s) => s.events ?? [])) player.emit(event);
    await document.fonts.ready;
    await later(150);
    still();
    await later(30);
    return Object.fromEntries(
      [...document.querySelectorAll<HTMLElement>("#player [data-widget]")].flatMap((element) => {
        const r = drawnIn(element);
        return r ? [[element.dataset.widget!, ((r.width * r.height) / (1920 * 1080)) * 100]] : [];
      }),
    );
  },
  scenes: WIDGET_SCENES.map(({ id, width, height }) => ({ id, width, height })),
  alerts: (name: string) => alertScenes(themeOf(name).look).map(({ id }) => ({ id, width: 1920, height: 1080 })),
  async widget(name: string, id: string, moving = false): Promise<string[]> {
    const theme = themeOf(name);
    const scene = WIDGET_SCENES.find((s) => s.id === id) as Scene;
    const { type, width, height, props } = scene;
    const live = { look: theme.look, ...withCover(scene.live, !id.endsWith("no-cover")) };
    chance = 0;
    const p = show(theme, width, height, { type, props, live }, scene.alongside);
    for (const event of scene.events ?? []) p.emit(event);
    await document.fonts.ready;
    await later(scene.wait ?? 120);
    if (scene.then) {
      p.applyState(layoutOf(theme, width, height, { type, props, live: { look: theme.look, ...scene.then } }));
      await later(120);
    }
    for (const event of scene.after ?? []) p.emit(event);
    if (scene.at !== undefined) {
      await later(20);
      holdAt(scene.at);
    } else if (!moving) still();
    await later(30);
    return p.status().errors as string[];
  },
  async alert(name: string, id: string, at?: number): Promise<string[]> {
    const theme = themeOf(name);
    const scene = alertScenes(theme.look).find((s) => s.id === id) as AlertScene;
    const alert = scene.alert as AnyAlertKey;
    const cardSample = {
      play: { id: "sheet", animation: scene.animation, lane: "alerts", variables: scene.variables },
      alert,
      values: alertCardValues(alert, scene.variables),
      variation: null,
      look: null,
      at: Math.round((at ?? scene.at) * scene.lengthMs),
      playing: false,
      turn: 1,
    };
    const p = show(theme, 1920, 1080, {
      type: "animation-stage",
      props: { lane: "alerts" },
      live: { look: theme.look, cardSample, ...(theme.own && ownAlertCard ? { ownCard: ownAlertCard(theme.own) } : {}) },
    });
    await document.fonts.ready;
    await later(250);
    return p.status().errors as string[];
  },
};
export type Sheet = typeof sheet;
(window as unknown as { sheet: Sheet }).sheet = sheet;
