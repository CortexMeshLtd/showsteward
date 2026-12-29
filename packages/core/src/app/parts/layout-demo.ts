/** Decision 90: the layout open in the editor, playing in OBS. What it goes by is told here of every change. And its drawing in the editor itself (decision 93). */
import { randomUUID } from "node:crypto";
import { animationHasCard, type StreamEvent } from "@showsteward/protocol";
import type { AlertCatalogue, Alerts } from "../../alerts/index.js";
import { createLayoutDemo, createLayoutDrawing, type LayoutDemoDeps, type LayoutDrawingDeps } from "../../layout-demo/index.js";
import type { Obs } from "../../obs/index.js";
import type { PretendObs } from "../../obs-actions/index.js";
import { findAnimation, overlayLayoutArea, type createOverlay, type FindCard, type SceneLayouts } from "../../overlay/index.js";
import { systemSchedule } from "../../ports/index.js";
import type { Rehearsal } from "../../rehearsal/index.js";
import { appArea } from "../areas.js";
import { partTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

export interface LayoutDemoNeeds {
  overlayLayout: ReturnType<typeof createOverlay>;
  sceneLayouts: SceneLayouts;
  obs: Obs | null;
  /** The scene changes it asks for, which obs-actions/events.ts keeps from the rules. */
  quiet: PretendObs;
  live: { now: () => boolean; subscribe: (listener: () => void) => () => void };
  panic: { on: () => boolean; subscribe: (listener: () => void) => () => void };
  rehearsal: Rehearsal;
  alerts: Alerts;
  catalogue: AlertCatalogue;
  card: FindCard;
  nowPlaying: LayoutDemoDeps["nowPlaying"];
  /** To one overlay page, by its name. */
  toPage: (event: StreamEvent, page: string) => unknown;
  /** What the drawing needs of the theme and of what the overlay shows. */
  drawing: Pick<LayoutDrawingDeps, "theme" | "ownThemes" | "mainIn" | "live" | "looks" | "alertLook">;
}

export function assembleLayoutDemo({ settings, clock, logger, cleanups }: Shared, needs: LayoutDemoNeeds) {
  const { overlayLayout, sceneLayouts, obs, quiet, live, panic, rehearsal, alerts, catalogue, card, nowPlaying, toPage, drawing } = needs;
  const hasCard = (animation: string): boolean => {
    const entry = findAnimation(animation, catalogue)?.entry;
    return entry !== undefined && animationHasCard(entry);
  };
  const demo = createLayoutDemo({
    on: () => settings.get(appArea).layoutDemo,
    overlay: overlayLayout,
    scenes: sceneLayouts,
    obs,
    quiet,
    live: live.now,
    panic: panic.on,
    rehearsal: () => rehearsal.active(),
    alerts,
    card,
    hasCard,
    nowPlaying,
    publish: toPage,
    clock,
    schedule: systemSchedule,
    newId: randomUUID,
    logger,
  });
  const draw = createLayoutDrawing({ ...drawing, overlay: overlayLayout, alerts, hasCard, nowPlaying, now: () => clock.now().getTime(), logger });
  return {
    fill: demo.fill,
    makeWay: demo.makeWay,
    look: demo.look,
    follow: demo.follow,
    handlers: {
      "layoutDemo.show": ({ layout }: { layout: string }) => {
        demo.show(layout);
        return null;
      },
      "layoutDemo.setOn": async ({ on }: { on: boolean }) => {
        await settings.update(appArea, (app) => ({ ...app, layoutDemo: on }));
        return null;
      },
      "layoutDemo.drawing": ({ layout, theme }: { layout: string; theme: string | null }) => draw(layout, theme),
    },
    topics: [partTopic("layoutDemo.state", demo)],
    start(): void {
      // First to stop, while OBS is still there to go back to the scene from before.
      cleanups.unshift(() => demo.stop());
      cleanups.push(
        settings.subscribe(appArea, demo.look),
        settings.subscribe(overlayLayoutArea, demo.look),
        live.subscribe(demo.look),
        panic.subscribe(demo.look),
        rehearsal.subscribe(demo.look),
        ...(obs ? [obs.subscribe(demo.look)] : []),
      );
    },
  };
}
