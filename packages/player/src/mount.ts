import type { MixerPageLink } from "@showsteward/protocol";
import { createAudioGraph, type AudioGraph } from "./audio/audio-graph.js";
import {
  browserFrames,
  browserTimers,
  browserVisibility,
  domStage,
  domSurface,
  onFirstGesture,
  openWebSocket,
  watchComesOnAir,
  watchObsActive,
} from "./browser.js";
import { drawOnPage } from "./looks/drawings.js";
import { domLookFrames } from "./looks/frames.js";
import { createMixerOutlet, MIXER_CONTEXT } from "./mixer-link/outlet.js";
import { takePageKey } from "./page-key.js";
import { readPageOptions, reloadTarget } from "./page-options.js";
import { createPageReloader, type PageReloader } from "./page-reload.js";
import { createPlayer, defaultRegistry, type Player } from "./player.js";
import type { WidgetDefinition } from "./widgets/types.js";

export interface MountOptions {
  /** The page address to read view, overlay and feed from; default: this page's. */
  readonly href?: string;
  /** Overrides the address's old view; null shows the layout on now. */
  readonly view?: string | null;
  /** Overrides the address's overlay name. */
  readonly overlay?: string;
  /** False for a preview fed directly with applyState and emit. Default true. */
  readonly feed?: boolean;
  /** False for a page without sound. Default true. */
  readonly audio?: boolean;
  /** Widget types beyond the built-in ones. */
  readonly widgets?: readonly WidgetDefinition<unknown>[];
  /**
   * The build baked into this page by the page build script (page.ts). With it, the page reloads
   * itself once when the Core serves another build (page-reload.ts). Default: none, no reloading.
   */
  readonly pageBuild?: string | null;
}

/**
 * Starts the overlay runtime in `root` (an empty element filling the page). Returns the player;
 * call dispose() to take it down again (previews do; the OBS page never needs to).
 */
export function mountPlayer(root: HTMLElement, options: MountOptions = {}): Player {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? window;
  const page = readPageOptions(options.href ?? win.location.href);
  const timers = browserTimers(win);
  const stage = domStage(root, win);
  const registry = defaultRegistry();
  for (const widget of options.widgets ?? []) registry.register(widget);

  const report = (message: string): void => console.warn(message);
  const outlet = createMixerOutlet({ timers, report });
  const audio: AudioGraph | null =
    options.audio === false
      ? null
      : createAudioGraph({
          createContext: () => new AudioContext(MIXER_CONTEXT),
          connectOut: (last, context) => outlet.connect(last, context),
          timers,
          onFirstGesture: onFirstGesture(doc),
          report,
        });
  // Two sources in OBS can show the same overlay, each in its own scene, and only the one in the scene on air may be heard.
  // OBS sees to that for a source's own sound, so the other plays its own: it is then as silent as without a mixer.
  let told: MixerPageLink = null;
  let active = true;
  const linkOutlet = (): void => {
    const link = active ? told : null;
    // Ready before the first alert, so that one is whole. The audio sleeps again by itself, and the connection stays.
    if (link) audio?.context();
    outlet.link(link);
  };

  // Set just below: a hello only comes once the socket is open, after this function has returned.
  let reloader: PageReloader | null = null;
  const visibility = browserVisibility(doc, win);
  const player = createPlayer({
    timers,
    frames: browserFrames(win),
    surface: domSurface(stage.element),
    stage,
    registry,
    visibility,
    ...(options.feed === false ? {} : { comesOnAir: (onComes: () => void) => watchComesOnAir(onComes, win) }),
    draw: drawOnPage,
    looks: options.feed === false ? null : domLookFrames(win, visibility, timers),
    audio,
    view: options.view === undefined ? page.view : options.view,
    problems: page.problems,
    feed:
      options.feed === false
        ? null
        : {
            url: page.feedUrl,
            overlay: options.overlay ?? page.overlay,
            openSocket: openWebSocket(takePageKey(win)),
            onVersionMismatch(serverVersion) {
              const target = reloadTarget(win.location.href, serverVersion);
              if (target) win.location.replace(target);
            },
            onPageBuild: (build) => reloader?.serverBuild(build),
            onMixer(link) {
              told = link;
              linkOutlet();
            },
          },
  });
  if (options.feed !== false)
    watchObsActive((now) => {
      active = now;
      linkOutlet();
    }, win);
  if (options.pageBuild && options.feed !== false) {
    reloader = createPageReloader({
      ownBuild: options.pageBuild,
      href: () => win.location.href,
      reload: (target) => win.location.replace(target),
      busy: () => player.busy(),
      timers,
    });
  }

  return {
    ...player,
    dispose() {
      reloader?.stop();
      player.dispose();
      stage.dispose();
    },
  };
}
