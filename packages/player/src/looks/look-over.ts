/**
 * Looks at a streamer's HTML out of sight, on the page the Studio has for its previews: it is laid out as every kind of alert there is,
 * with each sub tier and each size the streamer has, so the Core knows which of them it shows nothing for before one comes. Never on a
 * page in OBS: the Core sends `lookOver` to no other, and nothing is opened here without it.
 */
import {
  ALERT_LOOK_BOX,
  lookOverSchema,
  lookPath,
  ownWayIn,
  SOUND_ALERT_BOX,
  SOUND_ALERT_WAY,
  type LookOver,
  type LookOverReport,
} from "@showsteward/protocol";
import type { Timers } from "../ports.js";
import { parseSoundAlertSample, soundAlertNow } from "../sounds/small-alert.js";
import { startTrial, type Try } from "./alert-trial.js";
import type { LookFrames } from "./looks.js";

/** As long as the built-in cards take to come and go, about, for a look that comes and goes with its animation. */
const BY_ANIMATION = { inMs: 600, outMs: 600 };
const SOUND_MS = 5_000;

/** From the Core; anything else is nothing to look at. */
export const parseLookOver = (raw: unknown): LookOver | null => (raw === undefined ? null : (lookOverSchema.safeParse(raw).data ?? null));

export interface LookOverDeps {
  readonly timers: Timers;
  readonly frames: LookFrames;
  readonly changed: () => void;
}
export interface LooksOver {
  /** Null: nothing, and what is under way stops. */
  look(container: HTMLElement, over: LookOver | null): void;
  report(): LookOverReport | undefined;
  dispose(): void;
}

function triesOf({ look, alerts, sound }: LookOver, style: LookFrames["style"], theme: LookOver["theme"]): Try[] {
  const small = parseSoundAlertSample(sound);
  if (small) {
    const { texts, vars, classes, lists = {}, align } = soundAlertNow(small);
    const state = { texts, vars, classes, pulse: [], lists, style: style(theme, { size: null, align, part: "alerts" }) };
    return [{ kind: "", play: { lengthMs: SOUND_MS, ...SOUND_ALERT_WAY, stays: false, at: 0, held: true, state } }];
  }
  const drawn = style(theme, { size: null, align: "center", part: "alerts", alert: true });
  return alerts.map(({ kind, lengthMs, now }) => ({
    kind,
    play: { lengthMs, ...ownWayIn(look.ownWay ?? BY_ANIMATION, lengthMs), stays: false, at: 0, held: true, state: { ...now, pulse: [], style: drawn } },
  }));
}

export function createLooksOver({ timers, frames, changed }: LookOverDeps): LooksOver {
  let now: LookOverReport | undefined;
  let trial: { stop(): void } | null = null;
  const stop = (): void => {
    trial?.stop();
    trial = null;
    now = undefined;
  };

  return {
    look(container, over) {
      if (over?.turn === now?.turn && over?.look.hash === now?.hash) return;
      const had = now !== undefined;
      stop();
      const tries = over ? triesOf(over, (...asked) => frames.style(...asked), over.theme) : [];
      if (!over || tries.length === 0) {
        if (had) changed();
        return;
      }
      const { hash, look } = over.look;
      const { width, height } = tries[0]!.kind === "" ? SOUND_ALERT_BOX : ALERT_LOOK_BOX;
      const box = container.ownerDocument.createElement("div");
      box.style.cssText = `position:absolute;left:0;top:0;width:${width}px;height:${height}px;visibility:hidden;pointer-events:none`;
      container.append(box);
      const report = { hash, turn: over.turn };
      now = { ...report, done: false, whole: true, hides: [] };
      trial = startTrial({
        timers,
        frames,
        container: box,
        url: lookPath(look, hash),
        tries,
        told: () => undefined,
        over(hides, whole) {
          now = { ...report, done: true, whole, hides };
          changed();
        },
      });
      changed();
    },
    report: () => now,
    dispose: stop,
  };
}
