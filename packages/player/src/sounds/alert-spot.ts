/**
 * Where the small alert of a sound shows on an alerts stage (O-30): the real one while a sound's shows, else the Studio
 * previews' made-up one. In a theme with HTML of its own for it (decision 72) that is a closed frame laid over the built-in
 * one, which is drawn all the same and shown at once whenever the frame can't be: the sound never waits for it.
 *
 * It is played as an alert's look is (../looks/alert-cards.ts), so it is ready before the first sound, is used again for the
 * next, and stays away once it was too slow or stopped answering. Its frame can't be moved in the page without starting
 * again, so it has one box for good, which player.css puts in the corner the sound names (`data-place`).
 */
import { SOUND_ALERT_WAY, type LookFrame } from "@showsteward/protocol";
import type { AlertCards, CardRun, CardStage } from "../looks/alert-cards.js";
import { applyLook, type OverlayLook } from "../widgets/look.js";
import type { SoundAlertSpot } from "./board.js";
import { buildSoundAlert, soundAlertNow, type SoundAlertShown } from "./small-alert.js";

export interface SoundAlertProps {
  readonly look: OverlayLook;
  /** The theme's own HTML for it; null for the built-in one. */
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
  run: CardRun | null;
  /** Its look is what shows, and not the built-in one. */
  covered: boolean;
}

/** As long as the previews' says it is, for CSS that goes by `--alert-length`. */
const SAMPLE_MS = 5_000;
const keyOf = (look: LookFrame | null): string => (look ? `${look.look}/${look.hash}/${look.turn}` : "");

export function mountSoundAlerts(stage: HTMLElement, cards: AlertCards | null, first: SoundAlertProps): SoundAlerts {
  const doc = stage.ownerDocument;
  let props = first;
  /** The box its look is drawn in, from the first look on. */
  let own: { readonly box: HTMLElement; readonly cards: CardStage } | null = null;
  let real: Drawn | null = null;
  let sample: Drawn | null = null;

  const ready = (): void => {
    if (props.soundLook && cards && !own) {
      const box = doc.createElement("div");
      box.className = "ss-sound-look";
      stage.append(box);
      own = { box, cards: cards.stage(box) };
    }
    own?.cards.ready(props.soundLook ? [props.soundLook] : [], props.look, () => {
      // The previews' waits for its look; a real one never does.
      if (sample && !sample.covered) drawSample();
    });
  };

  /** `at`: how far in it is. `stays`: the previews', which stands until another takes its place. */
  function draw(shown: SoundAlertShown, showMs: number, at: number, stays: boolean): Drawn {
    const { look, soundLook } = props;
    const element = buildSoundAlert(doc, shown, look);
    const drawn: Drawn = { shown, element, run: null, covered: false };
    if (soundLook && own) {
      own.box.dataset.place = shown.alert.place;
      drawn.run = own.cards.take({
        play: shown.id,
        look: soundLook,
        now: soundAlertNow(shown),
        times: { lengthMs: showMs, ...SOUND_ALERT_WAY, stays },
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
    stage.append(element);
    drawn.run?.begin(at);
    return drawn;
  }
  const drop = (drawn: Drawn | null): void => {
    drawn?.run?.end();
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
      if (real) applyLook(real.element, next.look);
      if (JSON.stringify(before.soundSample) !== JSON.stringify(next.soundSample) || keyOf(before.soundLook) !== keyOf(next.soundLook)) return drawSample();
      if (!sample) return drawSample();
      // The same one, maybe in other colours.
      applyLook(sample.element, next.look);
      sample.run?.say(soundAlertNow(sample.shown));
    },
    remove() {
      drop(real);
      drop(sample);
      real = sample = null;
      own?.cards.remove();
      own?.box.remove();
      own = null;
    },
  };
}
