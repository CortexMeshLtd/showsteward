/**
 * Tries an alert's look as every kind of alert there is, in the Studio's preview (decision 72): a look may be quick as a
 * cheer and never finish as a donation, or show its words in all but one. It has a frame of its own that nobody sees, and is
 * laid out there as one alert after another. One it never finishes ends the trial, and is all there is to say. It is only over
 * when every kind has been tried: a frame that another look stopped, or that says nothing, is opened again.
 *
 * It is also how HTML is looked at out of sight (look-over.ts).
 */
import { LOOK_LIMITS } from "@showsteward/protocol";
import type { AlertsTried, LookPlay } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";
import { BESIDE_MS, type LookFrames, type OpenLook } from "./looks.js";
import { createHidden } from "./not-shown.js";

type Kind = AlertsTried["blank"][number];
export interface Try {
  /** "": a sound's small alert, which is no kind of alert. */
  readonly kind: Kind | "";
  readonly play: LookPlay;
}

/** With no word for this long, it is opened again: longer than it takes to say that a look never finishes. */
const SILENT_MS = 2 * LOOK_LIMITS.readyMs;
/** Before a frame of its own is opened again: the first few at once, and then not as often. */
const AGAIN_MS = [BESIDE_MS, BESIDE_MS, 2_000, 10_000] as const;

export interface TrialDeps {
  readonly timers: Timers;
  readonly frames: Pick<LookFrames, "open">;
  /** Its own, which goes when it is over. */
  readonly container: HTMLElement;
  readonly url: string;
  readonly tries: readonly Try[];
  /** At the start, and once it is over. */
  readonly told: (tried: AlertsTried) => void;
  /** Once it is over: the alerts it shows no words of at any moment (not-shown.ts). `whole`: false where it couldn't be drawn. */
  readonly over?: (hides: string[], whole: boolean) => void;
}

export function startTrial({ timers, frames, container, url, tries, told, over: finished }: TrialDeps): { stop(): void } {
  /** Each kind counts as seen until it is seen in none of its tries. */
  const seen = new Map<Try["kind"], boolean>();
  const hidden = createHidden();
  let at = 0;
  let opened = 0;
  let stopped = false;
  let frame: OpenLook | null = null;
  let timer: TimerHandle | null = null;

  const wait = (run: () => void, ms: number): void => {
    if (timer !== null) timers.clear(timer);
    timer = timers.set(() => {
      timer = null;
      run();
    }, ms);
  };
  const again = (): void => {
    frame?.close();
    frame = null;
    wait(open, AGAIN_MS[Math.min(opened, AGAIN_MS.length) - 1]!);
  };

  const over = (stuck: Try["kind"] | null, whole = true): void => {
    if (stopped) return;
    stop();
    told({ done: true, stuck: stuck || null, blank: [...seen].flatMap(([kind, was]) => (was || kind === "" ? [] : [kind])) });
    finished?.(hidden.all(), whole);
  };
  const next = (): void => {
    const trying = tries[at];
    if (!trying) return over(null);
    wait(again, SILENT_MS);
    frame?.tryAs(trying.play, (blank, never) => {
      if (stopped) return;
      // Out of sight with a long name or a large amount is out of sight.
      seen.set(trying.kind, (seen.get(trying.kind) ?? true) && !blank);
      hidden.saw(trying.kind, trying.play.state.classes, !never);
      at++;
      next();
    });
  };
  const open = (): void => {
    if (stopped) return;
    opened++;
    wait(again, SILENT_MS);
    const mine: OpenLook = frames.open(container, url, () => tries[0]!.play.state, {
      ready: () => frame === mine && next(),
      failed(why) {
        if (stopped || frame !== mine) return;
        mine.close();
        frame = null;
        if (why === "stuck") over(tries[at]?.kind ?? null);
        else if (why === "beside") again();
        // Then the one on show can't be drawn either, and says why.
        else over(null, false);
      },
      late: () => undefined,
    });
    frame = mine;
  };
  const stop = (): void => {
    stopped = true;
    if (timer !== null) timers.clear(timer);
    frame?.close();
    frame = null;
    container.remove();
  };

  told({ done: false, stuck: null, blank: [] });
  open();
  return { stop };
}
