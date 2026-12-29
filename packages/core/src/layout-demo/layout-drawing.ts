/**
 * One layout as Overlay layouts draws it (decision 93): what the overlay would be sent of it, with a sample in every widget,
 * a few of the streamer's alerts beside it, and any theme. Asked for and answered; nothing is kept, saved or sent anywhere,
 * and nothing in it has a sound.
 */
import {
  isBuiltInOverlayTheme,
  LAYOUT_DRAWING_ALERTS,
  withoutAnimationSound,
  withoutSoundTags,
  withWidgetSamples,
  type LayoutDrawing,
  type LayoutDrawingAlert,
  type LookFrame,
  type MadeUpAt,
  type OwnTheme,
  type PlayerState,
  type PlayerWidget,
} from "@showsteward/protocol";
import type { Alerts } from "../alerts/index.js";
import { everyLayout, groupOfLayout, groupRef, hasStage, OverlayError, playerLayoutOf, type Overlay, type SavedOverlay } from "../overlay/index.js";
import type { Logger } from "../ports/index.js";
import { alertLengthOn, sampleAlerts } from "./sample-alerts.js";

export interface LayoutDrawingDeps {
  overlay: Pick<Overlay, "saved">;
  /** The theme in use, and the streamer's own ones. */
  theme: () => string;
  ownThemes: () => readonly Pick<OwnTheme, "id">[];
  /** The animation each alert itself plays in a theme, by the alert's id. */
  mainIn: (theme: string) => ReadonlyMap<string, string>;
  /** The state as the overlay is sent it, in this theme: its live values, and the streamer's own HTML. */
  live: (state: PlayerState, theme: string) => PlayerState;
  looks: (state: PlayerState, theme: string) => PlayerState;
  alerts: Pick<Alerts, "list" | "sampleCard">;
  /** The streamer's own HTML this alert has in this theme; null for the theme's card. */
  alertLook: (alert: string, theme: string) => LookFrame | null;
  hasCard: (animation: string) => boolean;
  nowPlaying: () => MadeUpAt["card"];
  now: () => number;
  logger: Logger;
}

/**
 * The theme a layout has on stream. While its group is in use, that is the theme in use; otherwise it is that of the first
 * game with those layouts, or for Default's the one there is with no game picked. One that has been deleted counts for nothing.
 */
export function themeOnStream(saved: SavedOverlay, layout: string, inUse: string, isThere: (theme: string) => boolean): string {
  if (saved.layouts.some((l) => l.id === layout)) return inUse;
  const group = groupOfLayout(saved, layout);
  const game = saved.games?.find((g) => group !== null && g.group === groupRef(group));
  return [game?.theme, saved.themeWithoutGame].find((theme) => theme !== undefined && isThere(theme)) ?? inUse;
}

export function createLayoutDrawing(deps: LayoutDrawingDeps) {
  const log = deps.logger.child("layout-drawing");

  /** The first of each kind that is switched on. */
  function alertsOn(widgets: readonly PlayerWidget[], theme: string): LayoutDrawingAlert[] {
    if (!hasStage(widgets, "alerts")) return [];
    const length = alertLengthOn(widgets);
    const drawn: LayoutDrawingAlert[] = [];
    const kinds = new Set<string>();
    const plays = deps.mainIn(theme);
    for (const { id, kind, name } of sampleAlerts(deps.alerts)) {
      if (kinds.has(kind) || drawn.length === LAYOUT_DRAWING_ALERTS) continue;
      try {
        const made = deps.alerts.sampleCard({ kind, id, animation: plays.get(id) }, length);
        const { document } = made.play;
        const own = deps.hasCard(made.play.animation) ? deps.alertLook(id, theme) : null;
        const look = own?.tags === undefined ? own : { ...own, tags: withoutSoundTags(own.tags) };
        drawn.push({ id, name, sample: { ...made, play: { ...made.play, document: document && withoutAnimationSound(document), sound: null }, look } });
        kinds.add(kind);
      } catch (err) {
        // One changed in the rule editor, or whose animation has gone: there are others.
        log.debug("an alert can't be drawn on the layout", { alert: id, error: err instanceof Error ? err.message : String(err) });
      }
    }
    return drawn;
  }

  return (id: string, wanted: string | null): LayoutDrawing => {
    const saved = deps.overlay.saved();
    const layout = everyLayout(saved).find((l) => l.id === id);
    if (!layout) throw new OverlayError("unknown-layout", "That layout isn't there any more. It may have been deleted in another window.");
    const isThere = (theme: string): boolean => isBuiltInOverlayTheme(theme) || deps.ownThemes().some((t) => t.id === theme);
    const onStream = themeOnStream(saved, id, deps.theme(), isThere);
    const theme = wanted ?? onStream;
    const at = deps.now();
    const live = deps.live({ layout: playerLayoutOf(saved, layout) }, theme);
    const filled = withWidgetSamples(live, { steps: [], pressed: [], since: at, began: at, now: at, card: deps.nowPlaying(), still: true }, { keep: false });
    // Never the panic button's "Hide the overlay", and no volumes: it is a picture.
    const { layout: drawn, theme: colours } = deps.looks(filled, theme);
    return { at, theme, onStream, state: { layout: drawn, ...(colours ? { theme: colours } : {}) }, alerts: alertsOn(layout.widgets, theme) };
  };
}
