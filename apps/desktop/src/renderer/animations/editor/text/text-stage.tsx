/**
 * S-A10's stage: the animation over a sample game, drawn by the real player at a moment when the
 * chosen text shows, with the sample values filled in; the text's box outlined; and under it what
 * the player's layout report says about its words ("Shrunk to 62% to fit the box").
 *
 * A changed document or sample builds a new player at most once a frame; the new one replaces the
 * old when its fonts have loaded and its words are measured, so the stage does not flicker.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { browserTimers, layerWindow, playAnimation, sampleLayer, shownAt, type AnimationPlayback } from "@showsteward/player";
import type { AnimationDocument, GroupLayer, TextLayer } from "@showsteward/protocol";
import { openingTime } from "../editor-simple.js";
import { fitWords, type TextFit } from "./text-format.js";

const frames = (onFrame: (time: number, delta: number) => void): (() => void) => {
  let last = performance.now();
  let id = requestAnimationFrame(function loop(time) {
    onFrame(time, time - last);
    last = time;
    id = requestAnimationFrame(loop);
  });
  return () => cancelAnimationFrame(id);
};

/** How well a moment shows a layer: on screen, as opaque as it gets. */
function seen(doc: AnimationDocument, layer: TextLayer, parent: GroupLayer | null, t: number): number {
  const on = shownAt(layer, t, doc.durationMs) && (!parent || shownAt(parent, t, doc.durationMs));
  if (!on) return 0;
  return sampleLayer(layer, t, doc).opacity * (parent ? sampleLayer(parent, t, doc).opacity : 1);
}

/** When to show the text: the playhead if it shows there, else after the entrances, else the middle of its time on screen. */
export function showTime(doc: AnimationDocument, layer: TextLayer, parent: GroupLayer | null, playhead: number): number {
  if (seen(doc, layer, parent, playhead) > 0.95) return playhead;
  const opening = openingTime(doc);
  if (seen(doc, layer, parent, opening) > 0.95) return opening;
  const w = layerWindow(layer, doc.durationMs);
  return Math.round((w.start + w.end) / 2);
}

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface TextStageProps {
  doc: AnimationDocument;
  layer: TextLayer;
  parent: GroupLayer | null;
  playhead: number;
  /** The words as they will be filled in. */
  variables: Readonly<Record<string, string>>;
  backdrop: "game" | "plain";
  /** The most the stage is drawn wide, CSS px. None: it fills its area (UX-078, UX-143). */
  maxWidth?: number;
}

export function TextStage({ doc, layer, parent, playhead, variables, backdrop, maxWidth = Infinity }: TextStageProps): ReactElement {
  const wrap = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const current = useRef<AnimationPlayback | null>(null);
  const [k, setK] = useState(0);
  const [box, setBox] = useState<Box | null>(null);
  const [fit, setFit] = useState<TextFit | null>(null);
  const [broken, setBroken] = useState(false);
  const W = doc.stage.width;
  const H = doc.stage.height;

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const size = (): void => {
      const style = getComputedStyle(el);
      const padX = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      const padY = parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
      setK(Math.max(0, Math.min((el.clientWidth - padX) / W, (el.clientHeight - padY - 28) / H, maxWidth / W)));
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(el);
    return () => observer.disconnect();
  }, [W, H, maxWidth]);

  const t = showTime(doc, layer, parent, playhead);
  const id = layer.id;

  /** Where the text's box is drawn, in CSS px from the stage's corner. */
  const measure = (): void => {
    const origin = stage.current?.getBoundingClientRect();
    const el = host.current?.querySelector<HTMLElement>(`.ss-anim__layer[data-layer="${CSS.escape(id)}"] > .ss-anim__box`);
    if (!origin || !el) {
      setBox(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setBox({
      left: r.left - origin.left,
      top: r.top - origin.top,
      width: r.width,
      height: r.height,
    });
  };

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let live = true;
    let pending: AnimationPlayback | null = null;
    const frame = requestAnimationFrame(() => {
      let next: AnimationPlayback;
      try {
        next = playAnimation(el, doc, {
          variables: { ...doc.samples, ...variables },
          timers: browserTimers(),
          frames,
          autoplay: false,
          card: null,
        });
        setBroken(false);
      } catch {
        setBroken(true);
        return;
      }
      next.seek(t);
      // Until the new one is ready, the old one stays in front.
      next.element.style.setProperty("visibility", "hidden");
      void next.ready.then(() => {
        if (!live) {
          next.stop();
          return;
        }
        current.current?.stop();
        current.current = next;
        next.element.style.removeProperty("visibility");
        const found = next.layoutReport()?.layers.find((l) => l.id === id);
        setFit(
          found
            ? {
                shrink: found.shrink,
                overflowed: found.overflowed,
                clippedLines: found.clippedLines,
              }
            : null,
        );
        requestAnimationFrame(measure);
      });
      pending = next;
    });
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      if (pending && pending !== current.current) pending.stop();
    };
    // A new player for a new document, samples, moment or text.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- measure only reads the page and id
  }, [doc, variables, t, id]);

  useEffect(() => () => current.current?.stop(), []);
  useEffect(() => {
    current.current?.fit();
    requestAnimationFrame(measure);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the stage's size changes
  }, [k]);

  const chip = fitWords(fit, layer.overflow, layer.maxLines);
  return (
    <div className="stagewrap tx-stagewrap" ref={wrap}>
      <div
        ref={stage}
        className={backdrop === "game" ? "stage game tx-stage" : "stage checker tx-stage"}
        style={{ width: W * k, height: H * k, aspectRatio: "auto" }}
        role="img"
        aria-label={`Preview of "${layer.name}" with the sample values${chip ? `. ${chip.text}` : ""}`}
      >
        <div ref={host} className="ed-host" />
        {broken && <p className="alerts-stage-note">This animation cannot be shown as it is. Undo the last change, or fix the problem the editor names.</p>}
        {box && (
          <div className="tx-overlay" aria-hidden="true">
            <div
              className="ph sel tx-sel"
              style={{
                left: box.left,
                top: box.top,
                width: box.width,
                height: box.height,
              }}
            >
              <span className="hd tl" />
              <span className="hd tr" />
              <span className="hd bl" />
              <span className="hd br" />
            </div>
          </div>
        )}
        {box && chip && (
          <span
            className={`chip ${chip.tone} tx-fit`}
            style={{
              left: box.left,
              top: Math.min(H * k - 26, box.top + box.height + 8),
            }}
          >
            {chip.text}
          </span>
        )}
      </div>
      <span className="sr-only" role="status">
        {chip?.text ?? ""}
      </span>
    </div>
  );
}
