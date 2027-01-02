/**
 * Where the small alert of a sound shows on an alerts stage (O-30): the real one while a sound's shows, else the Studio
 * previews' made-up one. The theme's HTML draws it. In a theme with the streamer's own HTML for it (decision 72) that is a
 * closed frame laid over the theme's, which is drawn all the same and shown at once whenever the frame can't be: the sound
 * never waits for it.
 *
 * The frame is played as an alert's look is (../looks/alert-cards.ts), so it is ready before the first sound, is used again for the
 * next, and stays away once it was too slow or stopped answering. Its frame can't be moved in the page without starting
 * again, so there is one box for good, which player.css puts in the corner the sound names (`data-place`).
 */
import { SOUND_ALERT_WAY, type LookFrame } from "@showsteward/protocol";
import type { CardRun, CardStage } from "../looks/alert-cards.js";
import type { Drawing } from "../looks/drawings.js";
import { plainTheme, type OverlayLook } from "../widgets/look.js";
import type { WidgetContext } from "../widgets/types.js";
import type { SoundAlertSpot } from "./board.js";
import { soundAlertNow, type SoundAlertShown } from "./small-alert.js";

export interface SoundAlertProps {
  readonly look: OverlayLook;
  /** The streamer's own HTML for it; null for the theme's. */
  readonly soundLook: LookFrame | null;
  readonly soundSample: SoundAlertShown | null;
}

export interface SoundAlerts {
  readonly show: SoundAlertSpot["show"];
  /** New settings, or another theme. */
  set(props: SoundAlertProps): void;
  remove(): void;
}

interface Drawn {
  readonly shown: SoundAlertShown;
  readonly element: HTMLElement;
  readonly drawing: Drawing | null;
  run: CardRun | null;
  /** The streamer's is what shows, and not the theme's. */
  covered: boolean;
}

/** As long as the previews' says it is, for CSS that goes by `--alert-length`. */
const SAMPLE_MS = 5_000;
const keyOf = (look: LookFrame | null): string => (look ? `${look.look}/${look.hash}/${look.turn}` : "");

export function mountSoundAlerts(ctx: Pick<WidgetContext, "element" | "cards" | "draw" | "playerTheme">, first: SoundAlertProps): SoundAlerts {
  const stage = ctx.element;
  const doc = stage.ownerDocument;
  let props = first;
  /** What it is drawn in, from the first one on. */
  let box: HTMLElement | null = null;
  let own: CardStage | null = null;
  let real: Drawn | null = null;
  let sample: Drawn | null = null;

  const theBox = (): HTMLElement => {
    if (!box) {
      box = doc.createElement("div");
      box.className = "ss-sound-look";
      stage.append(box);
    }
    return box;
  };
  const ready = (): void => {
    if (props.soundLook && ctx.cards) own ??= ctx.cards.stage(theBox(), "sound-alert", () => ctx.playerTheme?.() ?? plainTheme(props.look));
    own?.ready(props.soundLook ? [props.soundLook] : [], () => {
      // The previews' waits for its look; a real one never does.
      if (sample && !sample.covered) drawSample();
    });
  };

  /** `at`: how far in it is. `stays`: the previews', which stands until another takes its place. */
  function draw(shown: SoundAlertShown, showMs: number, at: number, stays: boolean): Drawn {
    const { soundLook } = props;
    const now = soundAlertNow(shown);
    const times = { lengthMs: showMs, ...SOUND_ALERT_WAY, stays };
    const element = doc.createElement("div");
    element.className = "ss-sound-alert";
    element.dataset.play = shown.id;
    if (shown.test) element.dataset.test = "true";
    const around = theBox();
    around.dataset.place = shown.alert.place;
    around.append(element);
    const drawn: Drawn = { shown, element, drawing: ctx.draw?.(element, "sound-alert") ?? null, run: null, covered: false };
    drawn.drawing?.play(now, times, at);
    if (soundLook && own) {
      drawn.run = own.take({
        play: shown.id,
        look: soundLook,
        now,
        times,
        kind: "",
        more: false,
        quiet: true,
        takeOver(atOnce) {
          drawn.covered = false;
          if (atOnce) element.dataset.atOnce = "";
          delete element.dataset.covered;
        },
      });
      if (drawn.run) {
        drawn.covered = true;
        element.dataset.covered = "";
      }
    }
    drawn.run?.begin(at);
    return drawn;
  }
  const drop = (drawn: Drawn | null): void => {
    drawn?.run?.end();
    drawn?.drawing?.remove();
    drawn?.element.remove();
  };

  function drawSample(): void {
    drop(sample);
    sample = null;
    if (!props.soundSample || real) return;
    sample = draw(props.soundSample, SAMPLE_MS, 0, true);
    sample.element.dataset.sample = "true";
  }

  ready();
  drawSample();
  return {
    show(play) {
      if (!play.alert) return () => undefined;
      drop(real);
      // Never beside the made-up one.
      drop(sample);
      sample = null;
      const drawn = draw({ ...play, alert: play.alert }, play.alert.showMs, play.startAtMs ?? 0, false);
      real = drawn;
      return () => {
        drop(drawn);
        if (real !== drawn) return;
        real = null;
        drawSample();
      };
    },
    set(next) {
      const before = props;
      props = next;
      ready();
      if (JSON.stringify(before.soundSample) !== JSON.stringify(next.soundSample) || keyOf(before.soundLook) !== keyOf(next.soundLook)) return drawSample();
      if (!sample) return drawSample();
      // The same one, maybe in other colours.
      sample.run?.say(soundAlertNow(sample.shown));
    },
    remove() {
      drop(real);
      drop(sample);
      real = sample = null;
      own?.remove();
      box?.remove();
      own = box = null;
    },
  };
}
