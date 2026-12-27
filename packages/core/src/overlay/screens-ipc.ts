/**
 * The overlay settings screens' methods (S-O01 themes, S-O03 widget settings): `overlayTheme.*` and
 * `overlayWidgets.*` in the app contract.
 *
 * - Widget settings are checked by the player's own rules for the widget's type (the same code
 *   the overlay page runs), so a setting the page would refuse is refused here, with its words.
 *   Values the Core fills in when it publishes (a counter's number, the latest follower, the
 *   theme's look) are never saved. Each layout has its own settings for a widget (decision record 47);
 *   only what it is showing (a countdown's end, a goal's amount) goes to every layout where it is the same one.
 */
import { ownProps, type AppMethodHandlers } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { COUNTDOWN_WIDGET_TYPE, type Countdowns } from "./countdowns.js";
import { OverlayError } from "./errors.js";
import { everyLayout } from "./groups.js";
import { layoutOf } from "./layouts.js";
import type { Overlay } from "./overlay.js";
import { createSettingsCheck } from "./settings-check.js";
import type { OverlayTheme } from "./theme.js";

export type OverlayScreensMethod =
  "overlayTheme.get" | "overlayTheme.use" | "overlayTheme.tweak" | "overlayWidgets.list" | "overlayWidgets.setProps" | "overlayWidgets.setCountdown";

// ---------------------------------------------------------------- handlers

export interface OverlayScreensDeps {
  overlay: Pick<Overlay, "saved" | "updateWidget">;
  theme: OverlayTheme;
  countdowns: Pick<Countdowns, "set">;
  clock: Clock;
  logger: Logger;
}

const bad = (message: string) => new IpcMethodError("bad_request", message);
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createOverlayScreensHandlers(deps: OverlayScreensDeps): Pick<AppMethodHandlers, OverlayScreensMethod> {
  const log = deps.logger.child("overlay-screens");
  const problemWith = createSettingsCheck();

  /** A layout of any group (decision 77). */
  const layoutBy = (id: string) => everyLayout(deps.overlay.saved()).find((l) => l.id === id) ?? layoutOf(deps.overlay.saved(), id);
  const widgetOf = (layout: string, id: string) => {
    const widget = layoutBy(layout).widgets.find((w) => w.id === id);
    if (!widget) throw bad("That widget is not in this layout any more. It may have been removed in another window.");
    return widget;
  };

  /** Overlay and countdown errors are the streamer's to fix: plain bad requests. */
  async function guarded<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      if (err instanceof OverlayError) throw bad(err.message);
      throw bad(messageOf(err));
    }
  }

  return {
    "overlayTheme.get": () => deps.theme.get(),
    "overlayTheme.use": ({ theme }) => guarded(() => deps.theme.use(theme)),
    "overlayTheme.tweak": ({ theme, accent, font }) =>
      guarded(() => deps.theme.tweak(theme, { ...(accent !== undefined ? { accent } : {}), ...(font !== undefined ? { font } : {}) })),

    "overlayWidgets.list": ({ layout }) =>
      guarded(() => {
        const saved = deps.overlay.saved();
        return Promise.resolve({
          widgets: layoutBy(layout).widgets.map((w) => ({ ...w, props: ownProps(w.type, w.props) })),
          canvas: saved.canvas,
          theme: deps.theme.get(),
          now: deps.clock.now().getTime(),
        });
      }),

    "overlayWidgets.setProps": ({ layout, id, props, merge, remove = [] }) =>
      guarded(async () => {
        const widget = widgetOf(layout, id);
        // Read, checked and saved in one go, so nothing that lands meanwhile is written over.
        const next = merge ? Object.fromEntries(Object.entries({ ...widget.props, ...props }).filter(([key]) => !remove.includes(key))) : props;
        const own = ownProps(widget.type, next);
        // A counter's number is the counter's: the widget keeps saying which counter it shows.
        if (widget.type === "counter" && own.counter === undefined && widget.props.counter !== undefined) own.counter = widget.props.counter;
        const problem = problemWith(widget.type, own);
        if (problem) throw bad(problem);
        const saved = await deps.overlay.updateWidget(id, { props: own }, layout);
        log.info("widget settings changed", { widget: id, type: widget.type });
        return { ...saved, props: ownProps(saved.type, saved.props) };
      }),

    "overlayWidgets.setCountdown": ({ layout, id, seconds }) =>
      guarded(async () => {
        const widget = widgetOf(layout, id);
        if (widget.type !== COUNTDOWN_WIDGET_TYPE) throw bad(`"${id}" is not a countdown.`);
        const saved = await deps.countdowns.set(id, seconds, layout);
        return { ...saved, props: ownProps(saved.type, saved.props) };
      }),
  };
}
