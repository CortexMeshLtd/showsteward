/**
 * What the dashboard shows once (the `guidance` settings area):
 *
 *   X-09 "Updated: here's what's new"  once, the first time the window runs as a newer version.
 *                                      "All changes" opens showsteward.com/whats-new.
 *   X-11 tips                          three tips pointing at the status pill, Test and Studio, the
 *                                      first time the dashboard opens (and after "Show tips again"
 *                                      in Studio, App, General). Next, Skip tips, Done.
 *
 * The tips never take focus by themselves or block the screen: each sits beside what it points at,
 * and its buttons are reached with Tab (they come last) or the pointer. Esc inside one skips them.
 */
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactElement } from "react";
import { createPortal } from "react-dom";
import { DEFAULT_GUIDANCE, parseGuidance, type GuidanceSettings } from "@showsteward/protocol";
import { autofocus, Chip, Dialog, Icon, useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useSettingsArea, type ChangeArea } from "./settings-area.js";
import { isNewerVersion, TIPS } from "./shell-format.js";

const read = (value: unknown): GuidanceSettings => {
  try {
    return parseGuidance(value);
  } catch {
    return DEFAULT_GUIDANCE;
  }
};

/** The `guidance` area (null until it is read), and how to change part of it. It says so when a change can't be saved. */
export function useGuidance(connection: ConnectionState | null): [GuidanceSettings | null, (change: Partial<GuidanceSettings>) => void] {
  const toaster = useToaster();
  const [guidance, change] = useGuidanceArea(connection);
  const save = useCallback(
    (what: Partial<GuidanceSettings>) =>
      void change(what).then((problem) => problem && toaster.show({ kind: "problem", title: "Could not save that", text: problem })),
    [change, toaster],
  );
  return [guidance, save];
}

/** The same, for a screen that says itself how a change went. */
export const useGuidanceArea = (connection: ConnectionState | null): [GuidanceSettings | null, ChangeArea<GuidanceSettings>] =>
  useSettingsArea("guidance", read, connection);

/** X-09: whether to show "What's new" for `version`; records the version either way. */
export function useWhatsNew(
  guidance: GuidanceSettings | null,
  version: string | null,
  save: (change: Partial<GuidanceSettings>) => void,
): [boolean, () => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!guidance || !version || guidance.lastVersion === version) return;
    if (isNewerVersion(version, guidance.lastVersion)) setOpen(true);
    save({ lastVersion: version });
  }, [guidance, version, save]);
  return [open, () => setOpen(false)];
}

export function WhatsNewDialog({ version, onClose }: { version: string; onClose: () => void }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <Dialog ref={dialog} className="dialog whats-new" labelledBy={`${id}-title`} describedBy={`${id}-body`} onClose={onClose}>
      <div className="row">
        <Icon name="check" size="lg" className="whats-new-icon" />
        <h2 className="grow" id={`${id}-title`}>
          Updated: here's what's new
        </h2>
        <Chip>{version}</Chip>
      </div>
      <p id={`${id}-body`}>
        ShowSteward is now version {version}. Your layout, alerts, queue and sign-ins were kept. The full list of what changed is on the ShowSteward website.
      </p>
      <div className="row end">
        <button
          type="button"
          className="btn ghost"
          onClick={() => void bridge.appPages.openLink("whatsNew").catch(() => toaster.show({ kind: "problem", title: "Could not open the page" }))}
        >
          <Icon name="external" size="sm" /> All changes
        </button>
        <button type="button" className="btn primary" ref={autofocus} onClick={() => dialog.current?.close("done")}>
          Got it
        </button>
      </div>
    </Dialog>
  );
}

interface Place {
  ring: { top: number; left: number; width: number; height: number };
  tip: { top?: number; bottom?: number; right: number };
}

const GAP = 6;
const TIP_GAP = 12;
/** A tip is passed over once its target has been missing this many looks in a row (one each half second). */
const TIP_MISSES = 3;

/** Where the ring and tip go for the element `target`, or null if it is not on screen. */
function placeFor(target: string): Place | null {
  const el = document.querySelector(target);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return null;
  const ring = { top: r.top - GAP, left: r.left - GAP, width: r.width + GAP * 2, height: r.height + GAP * 2 };
  const right = Math.max(8, Math.min(window.innerWidth - (r.right + GAP), window.innerWidth - 308));
  // Below the target when there is room; above it near the bottom of the window (the rail's Studio button).
  const below = r.bottom + GAP + TIP_GAP;
  return below + 160 < window.innerHeight
    ? { ring, tip: { top: below, right } }
    : { ring, tip: { bottom: window.innerHeight - (r.top - GAP - TIP_GAP), right } };
}

/** X-11: the three tips, one at a time. `onDone` when the last is done or they are skipped. */
export function Tips({ onDone }: { onDone: () => void }): ReactElement | null {
  const [step, setStep] = useState(0);
  const [place, setPlace] = useState<Place | null>(null);
  const id = useId();
  const tip = TIPS[step];
  const done = useRef(onDone);
  done.current = onDone;

  useLayoutEffect(() => {
    if (!tip) return;
    let missed = 0;
    const measure = (): void => {
      const at = placeFor(tip.target);
      setPlace(at);
      missed = at ? 0 : missed + 1;
      // What it points at is not on the dashboard (its panel is off or folded): on to the next tip that has something to point at.
      if (missed < TIP_MISSES) return;
      const next = TIPS.findIndex((t, i) => i > step && placeFor(t.target) !== null);
      if (next > 0) setStep(next);
      else if (step > 0) done.current();
    };
    measure();
    window.addEventListener("resize", measure);
    // The pill and the top bar can change size as states come and go.
    const timer = setInterval(measure, 500);
    return () => {
      window.removeEventListener("resize", measure);
      clearInterval(timer);
    };
  }, [tip, step]);

  // Escape puts the tips away wherever the keyboard is: they don't take it. What had a use for the key keeps it from here.
  const shows = tip !== undefined && place !== null;
  useEffect(() => {
    if (!shows) return;
    const pressed = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented) done.current();
    };
    document.addEventListener("keydown", pressed);
    return () => document.removeEventListener("keydown", pressed);
  }, [shows]);

  if (!tip || !place) return null;
  const last = step === TIPS.length - 1;
  const next = (): void => (last ? onDone() : setStep(step + 1));
  // The rail's Studio button is near the left: its tip sits to its right instead.
  const rightSide = place.ring.left < window.innerWidth / 3;
  const tipStyle = rightSide
    ? { left: place.ring.left + place.ring.width + TIP_GAP, bottom: window.innerHeight - (place.ring.top + place.ring.height) }
    : place.tip;

  return createPortal(
    <div className="coach-layer">
      <div className="coach-ring" style={place.ring} aria-hidden="true" />
      <section
        className="tip coachtip"
        style={tipStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby={`${id}-t`}
        aria-describedby={`${id}-d`}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onDone();
          }
        }}
      >
        <b id={`${id}-t`}>
          <span className="n" aria-hidden="true">
            {step + 1}
          </span>
          {tip.title}
        </b>
        <span id={`${id}-d`}>{spell(tip.text)}</span>
        <div className="acts">
          <button type="button" className="go" onClick={next}>
            {last ? "Done" : "Next"}
          </button>
          {!last && (
            <button type="button" onClick={onDone}>
              Skip tips
            </button>
          )}
          <span className="spacer" />
          <span>
            {step + 1} of {TIPS.length}
          </span>
        </div>
      </section>
    </div>,
    document.body,
  );
}
