/**
 * The layout editor (S-O02) as windows see it: the `overlayLayout.*` methods, and `overlayPreview.sendChat` of its Test
 * menu. Each change is to the layout it names (decision
 * record 47) and goes through the `overlay-layout` settings area, so the overlay module publishes one
 * to the layout showing to OBS straight away and windows hear of them on
 * `settings.changed`. A change that would break the layout, or names a widget that has gone, fails
 * as `bad_request` with plain words.
 *
 * `overlayPreview.sendChat` puts sample chat lines on the overlay's chat, as real chat would come
 * ("Chat burst"). Nothing reaches Twitch.
 */
import {
  PRETEND_TWITCH_BADGES,
  ownProps,
  sampleFragments,
  unfitSettings,
  WIDGET_ANCHORS,
  WIDGET_TYPES,
  type AppMethodHandlers,
  type PlayerLayout,
  type PlayerWidget,
  type Result,
  type StreamEvent,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import { unsavedWords } from "../settings/index.js";
import type { Logger } from "../ports/index.js";
import { widgetEvent } from "./publish.js";
import type { OverlaySettings } from "./area.js";
import { OverlayError } from "./errors.js";
import { WIDGET_EVENTS } from "./feed-events.js";
import { everyLayout, mapLayouts } from "./groups.js";
import {
  chatHighlightSpot,
  fitView,
  fitWidgets,
  frontLayer,
  homeBox,
  liveCardSpot,
  NEW_WIDGETS,
  newWidgetBox,
  placeOf,
  placeWidgets,
  unfitWidgets,
} from "./layout-edit.js";
import { createSettingsCheck } from "./settings-check.js";
import { inStepWith, layoutOf, playerLayoutOf, sharedId, withWidgets } from "./layouts.js";
import type { Overlay } from "./overlay.js";

/** The poll and prediction cards share the top right, so the second goes beside the first (liveCardSpot). */
const LIVE_CARDS: ReadonlySet<string> = new Set(["poll", "prediction"]);

export type OverlayLayoutMethod =
  | "overlayLayout.get"
  | "overlayLayout.place"
  | "overlayLayout.add"
  | "overlayLayout.remove"
  | "overlayLayout.reset"
  | "overlayLayout.fitCanvas"
  | "overlayLayout.unfitCanvas"
  | "overlayPreview.sendChat";

export interface OverlayLayoutHandlerDeps {
  overlay: Pick<Overlay, "saved" | "edit">;
  /** Publishes to the overlay pages: how many got it, or undefined when the overlay server is not running. */
  publish: (event: StreamEvent) => Result<number> | undefined;
  newId: () => string;
  now: () => number;
  logger: Logger;
}

const WIDGET_ID = /^[A-Za-z0-9_-]{1,64}$/;
/** Above every other widget and below effects, as the first layout has it. */
const ALERTS_LAYER = 10;

/**
 * Runs a change to the overlay for a window. A broken one, or one that names a layout or a widget that
 * has gone, is the window's mistake (`bad_request`, in its own words); a failed save is `internal`.
 */
export async function windowChange<T>(run: () => Promise<T>, logger: Logger): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (err instanceof IpcMethodError) throw err;
    if (err instanceof OverlayError) throw new IpcMethodError("bad_request", err.message);
    logger.warn("could not save the overlay layouts", { error: err });
    throw new IpcMethodError("internal", unsavedWords(err) ?? "The overlay layout could not be saved. Try again.");
  }
}

export function createOverlayLayoutHandlers(deps: OverlayLayoutHandlerDeps): Pick<AppMethodHandlers, OverlayLayoutMethod> {
  const { overlay } = deps;
  const problemWith = createSettingsCheck();
  const change = <T>(run: () => Promise<T>): Promise<T> => windowChange(run, deps.logger);
  /** A layout of any group (decision 77). */
  const layoutNow = (id: string): PlayerLayout =>
    playerLayoutOf(overlay.saved(), everyLayout(overlay.saved()).find((l) => l.id === id) ?? layoutOf(overlay.saved(), id));

  const find = (layout: PlayerLayout, id: string): PlayerWidget => {
    const widget = layout.widgets.find((w) => w.id === id);
    if (!widget) throw new OverlayError("unknown-widget", `There is no widget called "${id}" in this layout. It may have been removed in another window.`);
    return widget;
  };

  return {
    "overlayLayout.get": ({ layout }) => change(() => Promise.resolve({ layout: layoutNow(layout) })),

    "overlayLayout.place": ({ layout, widgets }) =>
      change(async () => {
        await overlay.edit((now) => withWidgets(now, layout, (all) => placeWidgets(all, widgets)), layout);
        return { layout: layoutNow(layout) };
      }),

    "overlayLayout.add": ({ layout: target, widget: input }) =>
      change(async () => {
        const usual = NEW_WIDGETS[input.type].props;
        const props = ownProps(input.type, input.props ?? usual);
        // One brought back with its own id (Undo) had its settings checked when they were set.
        const [unfit] = input.id === undefined ? unfitSettings(input.type, props) : [];
        if (unfit !== undefined) {
          const problem = problemWith(input.type, { ...usual, [unfit]: props[unfit] });
          throw new OverlayError("invalid", problem ?? `That setting is not right: ${unfit}.`);
        }
        const laneOf = (w: { type: string; props?: Record<string, unknown> }): unknown => (w.type === "animation-stage" ? (w.props?.lane ?? "alerts") : null);
        const id =
          input.id ??
          sharedId(overlay.saved(), target, input.type, input.props?.lane) ??
          `w-${deps
            .newId()
            .replace(/[^A-Za-z0-9]/g, "")
            .slice(0, 12)}`;
        if (!WIDGET_ID.test(id)) throw new OverlayError("invalid", "A widget name may hold only letters, digits, '-' and '_'.");
        await overlay.edit((now: OverlaySettings) => {
          const layout = playerLayoutOf(now, layoutOf(now, target));
          if (layout.widgets.some((w) => w.id === id)) throw new OverlayError("duplicate-widget", `There is already a widget called "${id}".`);
          if (layout.widgets.some((w) => w.type === input.type && (WIDGET_TYPES[input.type].onePerLayout || (laneOf(input) && laneOf(w) === laneOf(input)))))
            throw new OverlayError(
              "duplicate-widget",
              input.type === "chat-highlight"
                ? "This layout already has a chat highlight spot. Move that one instead."
                : input.type === "animation-stage"
                  ? "This layout already has alerts."
                  : "This layout already has one of those: there is one per layout.",
            );
          // The chat highlight starts in its own spot, so "Show on stream" has one place to go.
          const box =
            input.type === "chat-highlight"
              ? chatHighlightSpot(layout).box
              : // Decision record 40: the live Twitch widgets go to their usual place (top right, or the top);
                // a poll and a prediction never on top of each other.
                LIVE_CARDS.has(input.type)
                ? liveCardSpot(layout, input.type).box
                : WIDGET_TYPES[input.type].addedAtHome
                  ? homeBox({ type: input.type, ...NEW_WIDGETS[input.type] }, layout.canvas)
                  : newWidgetBox(input.type, layout.canvas);
          const widget: PlayerWidget = {
            id,
            type: input.type,
            x: input.x ?? box.x,
            y: input.y ?? box.y,
            width: input.width ?? box.width,
            height: input.height ?? box.height,
            layer: input.layer ?? (input.type === "animation-stage" ? ALERTS_LAYER : frontLayer(layout.widgets)),
            visible: input.visible ?? true,
            props,
            ...(input.locked ? { locked: true } : {}),
            ...(input.anchor && (WIDGET_ANCHORS as readonly string[]).includes(input.anchor) ? { anchor: input.anchor } : {}),
          };
          return withWidgets(now, target, (all) => [...all, inStepWith(now, widget)]);
        }, target);
        const layout = layoutNow(target);
        return { widget: find(layout, id), layout };
      }),

    "overlayLayout.remove": ({ layout, id }) =>
      change(async () => {
        const widget = find(layoutNow(layout), id);
        if (widget.type === "animation-stage" && widget.props.lane === "effects")
          throw new OverlayError("invalid", "Effects can't be removed from a layout. Hide them instead.");
        await overlay.edit((now) => withWidgets(now, layout, (all) => all.filter((w) => w.id !== id)), layout);
        return { widget };
      }),

    "overlayLayout.reset": ({ layout: target, id }) =>
      change(async () => {
        await overlay.edit((now) => {
          const layout = playerLayoutOf(now, layoutOf(now, target));
          const widget = find(layout, id);
          const box = LIVE_CARDS.has(widget.type) ? liveCardSpot(layout, widget.type, id).box : homeBox(widget, layout.canvas);
          return withWidgets(now, target, (all) => placeWidgets(all, [{ id, ...box }]));
        }, target);
        const layout = layoutNow(target);
        return { widget: find(layout, id), layout };
      }),

    "overlayLayout.fitCanvas": ({ layout, width, height }) =>
      change(async () => {
        const was = overlay.saved();
        const before = {
          canvas: was.canvas,
          // The canvas is every group's, so all their layouts are fitted, and put back (decision 77).
          layouts: everyLayout(overlay.saved()).map((l) => ({ id: l.id, widgets: l.widgets.map(placeOf) })),
          views: (was.oldViews?.views ?? []).map((v) => ({ name: v.name, widgets: v.widgets.map(placeOf), ...(v.region ? { region: v.region } : {}) })),
        };
        await overlay.edit((now) => ({
          ...mapLayouts(now, (l) => ({ ...l, widgets: fitWidgets(l.widgets, now.canvas, { width, height }) })),
          canvas: { width, height },
          ...(now.oldViews ? { oldViews: { ...now.oldViews, views: now.oldViews.views.map((v) => fitView(v, now.canvas, { width, height })) } } : {}),
        }));
        return { layout: layoutNow(layout), before };
      }),

    "overlayLayout.unfitCanvas": ({ layout, before }) =>
      change(async () => {
        await overlay.edit((now) => ({
          ...mapLayouts(now, (l) => ({
            ...l,
            widgets: unfitWidgets(l.widgets, before.layouts.find((b) => b.id === l.id)?.widgets ?? [], fitWidgets(l.widgets, now.canvas, before.canvas)),
          })),
          canvas: before.canvas,
          ...(now.oldViews
            ? {
                oldViews: {
                  ...now.oldViews,
                  views: now.oldViews.views.map((v) => {
                    const was = before.views?.find((b) => b.name === v.name);
                    const fitted = fitView(v, now.canvas, before.canvas);
                    return { ...fitted, widgets: unfitWidgets(v.widgets, was?.widgets ?? [], fitted.widgets), ...(was?.region ? { region: was.region } : {}) };
                  }),
                },
              }
            : {}),
        }));
        return { layout: layoutNow(layout) };
      }),

    "overlayPreview.sendChat": ({ lines }) => {
      let pages = 0;
      for (const [i, line] of lines.entries()) {
        // A role once only, as Twitch gives it.
        const badges = [...new Set(line.badges ?? [])];
        const payload = {
          id: `test-${deps.newId()}`.slice(0, 64),
          userId: `test-viewer-${i + 1}`,
          name: line.name,
          badges,
          // O-03: the sample chatters wear Twitch's badges for their roles, so their pictures show when the Core has them.
          ...(badges.length > 0 ? { badgePictures: badges.map((badge) => ({ badge, ...PRETEND_TWITCH_BADGES[badge] })) } : {}),
          action: false,
          // Emotes as Twitch marks them, so that they are pictures in the chat and float up on the emote wall.
          fragments: sampleFragments(line.text),
        };
        const result = deps.publish(widgetEvent(WIDGET_EVENTS.chatMessage, payload, deps));
        if (result === undefined) throw new IpcMethodError("bad_request", "The overlay is not running, so the test could not be sent.");
        if (!result.ok) throw new IpcMethodError("bad_request", `The test could not be sent to the overlay: ${result.error}`);
        pages = result.value;
      }
      return { pages };
    },
  };
}
