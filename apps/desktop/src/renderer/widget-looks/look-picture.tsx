/**
 * A look that isn't one of the streamer's own yet, drawn by the Studio's own preview (overlays/look-preview.tsx): the
 * overlay's page draws it in its closed frame, and this window is given the picture. Where the look is on stream now it is
 * drawn as the streamer's own widget with its own values; a look no widget has is drawn with one made up. It fills the box
 * it is put in, which needs a height of its own.
 */
import { useEffect, useRef, useState, type ReactElement } from "react";
import { isLookWidgetType, LOOK_MADE_UP, NEW_LOOK_WIDGETS, type LookTest, type LookType } from "@showsteward/protocol";
import { ALERT_WIDGET } from "../alert-looks/alert-stage.js";
import { useBridge } from "../bridge.js";
import { LookStage, type PreviewedItem } from "../overlays/look-preview.js";
import { afterTest, alwaysShown, isFull, undrawnWords } from "../overlays/looks-format.js";
import type { LookPreviewProps, LookSample } from "./look-preview.js";

/** What each button is in the preview's own tests (looks-format.ts). */
const TESTS: Readonly<Partial<Record<LookSample, string>>> = {
  usual: "reset",
  donation: "more",
  follow: "more",
  count: "more",
  reached: "reached",
  long: "long",
  message: "more",
  mod: "mod",
};
/** The steps of the other kinds go by their own names. */
const testOf = (type: LookType, sample: LookSample): string => (sample !== "usual" && LOOK_MADE_UP[type] ? sample : (TESTS[sample] ?? sample));
/** A made-up goal bar has something in it. */
const madeUp = (type: LookType): LookTest | null => (type === "goal" ? { current: 35 } : null);

export function LookPicture({
  type,
  frame,
  widget: usedBy,
  sample = "usual",
  turn = 0,
  label,
  small = false,
  whole,
  theme,
  onDrawn,
}: LookPreviewProps): ReactElement {
  const bridge = useBridge();
  // What uses a sound alert's is the Alerts widget: it is drawn by itself.
  const widget = isLookWidgetType(type) ? usedBy : null;
  const [size, setSize] = useState<{ width: number; height: number; props?: Readonly<Record<string, unknown>> } | null>(widget ? null : NEW_LOOK_WIDGETS[type]);
  const [item, setItem] = useState<PreviewedItem | null>(null);
  const [test, setTest] = useState<LookTest | null>(null);
  const played = useRef(turn);

  const layout = widget?.layout;
  const id = widget?.widget;
  useEffect(() => {
    if (layout === undefined) return setSize(NEW_LOOK_WIDGETS[type]);
    let here = true;
    bridge.request("overlayWidgets.list", { layout }).then(
      ({ widgets }) => here && setSize(widgets.find((w) => w.id === id) ?? NEW_LOOK_WIDGETS[type]),
      () => here && setSize(NEW_LOOK_WIDGETS[type]),
    );
    return () => {
      here = false;
    };
  }, [bridge, layout, id, type]);

  // Each press once, and only when it is known what it adds to.
  useEffect(() => {
    if (!item || played.current === turn) return;
    played.current = turn;
    const test = testOf(type, sample);
    setTest((now) => afterTest(type, test === "more" && isFull(type, item.props) ? "reset" : test, item.props, now));
  }, [item, turn, sample, type]);

  if (type === "alert")
    return (
      <LookStage
        widget={ALERT_WIDGET}
        look={frame ? { id: frame.look, hash: frame.hash } : "built-in"}
        label={label}
        measure={!small}
        small={small}
        view={whole ? "whole" : "close"}
        theme={theme}
        className="wl-fill"
        onItem={(now) => onDrawn?.(now)}
      />
    );
  if (!size) return <div className="stage game wl-stage wl-fill" role="img" aria-label={label} />;
  const undrawn = undrawnWords(item?.drawn);
  return (
    <LookStage
      layout={layout}
      widget={{ ...size, id, type }}
      look={frame ? { id: frame.look, hash: frame.hash } : "built-in"}
      label={label}
      test={{ ...alwaysShown(type, item?.props ?? {}), ...(widget ? null : madeUp(type)), ...test }}
      measure={!small}
      small={small}
      theme={theme}
      fit={0.88}
      whole={whole}
      className="wl-fill"
      onItem={(now) => {
        setItem(now);
        onDrawn?.(now);
      }}
    >
      {undrawn && !small && <span className="wl-stage-note">{undrawn}, so this is the built-in one</span>}
    </LookStage>
  );
}
