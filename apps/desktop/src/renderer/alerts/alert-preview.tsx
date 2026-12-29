/**
 * S-10's preview stage: the real animation player (@showsteward/player, loaded on demand by
 * preview-player.ts) playing what the Core says the alert would send to the overlay
 * (`alerts.preview`), over a game picture or a see-through checkerboard. Before Play it shows one
 * still moment, once the card has landed. The command editor's preview is the same stage.
 *
 * It tells the editor how far it has got with the animation (`onStatus`), so the editor's Play
 * (PlayButton) is disabled, with the reason, while there is nothing to play.
 *
 * Nothing here plays sound: the window has no audio route to the overlay's sound files.
 */
import { useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from "react";
import type { AlertPreview, PlayerTheme } from "@showsteward/protocol";
import { Button, Stage } from "@showsteward/ui";
import { CANNOT_LOAD_NOTE, fetchDocumentById } from "../animations/library-stage.js";
import { useBridge } from "../bridge.js";
import type { AlertClock } from "../alert-looks/alert-clock.js";
import type { LineFit, PreviewStatus } from "./alerts-format.js";
import type { PreviewRun, startPreview } from "./preview-player.js";

type PlayerModule = { startPreview: typeof startPreview };
let loading: Promise<PlayerModule> | null = null;
const loadPlayer = (): Promise<PlayerModule> => (loading ??= import("./preview-player.js"));

export interface PreviewStageProps {
  preview: AlertPreview | null;
  backdrop: "game" | "plain";
  /** Each new value plays the animation from the start. */
  playCount: number;
  /** Shown on the stage instead of a picture. */
  note: string | null;
  /** Whether it has an animation that Play can play: "loading" until the first is ready, "missing" when it could not be loaded. */
  onStatus?: (status: PreviewStatus) => void;
  /** How the card's main and second lines fit once the player has laid them out (UX-062); [] while loading or with none. */
  onFit?: (fits: LineFit[]) => void;
  /** Goes where this time line says, in place of `playCount` (S-O64). */
  clock?: AlertClock;
  /** What it is drawn in. Left out: the animation's own look. */
  theme?: PlayerTheme | undefined;
  /** What else is on the stream, behind the alert. */
  behind?: ReactNode;
}

export function PreviewStage({ preview, backdrop, playCount, note, onStatus, onFit, clock, theme, behind }: PreviewStageProps): ReactElement {
  const bridge = useBridge();
  const box = useRef<HTMLDivElement>(null);
  const run = useRef<PreviewRun | null>(null);
  const [missing, setMissing] = useState(false);
  const status = useRef(onStatus);
  status.current = onStatus;
  const fitTo = useRef(onFit);
  fitTo.current = onFit;

  const themed = theme ? JSON.stringify(theme) : null;

  const stop = (): void => {
    run.current?.stop();
    run.current = null;
  };
  // A new preview: the still moment of its animation, a built-in or one of the streamer's own (Mine
  // or one of their sets), fetched as the library fetches it. The last one stays on show until the
  // next is ready, so a change to the alert does not blink the stage.
  useEffect(() => {
    const container = box.current;
    if (!container || !preview) {
      stop();
      return;
    }
    let current = true;
    // The last animation stays playable while the next loads; with none yet, Play waits for it.
    if (!run.current) status.current?.("loading");
    void Promise.all([loadPlayer(), fetchDocumentById(bridge, preview.animation)]).then(
      ([{ startPreview }, doc]) => {
        if (!current) return;
        stop();
        const started = doc ? startPreview(container, preview, doc, themed === null ? null : (JSON.parse(themed) as PlayerTheme)) : null;
        run.current = started;
        if (started && clock) {
          clock.setTimes(started.times);
          started.follow(clock.now());
        }
        setMissing(started === null);
        status.current?.(started ? "ready" : "missing");
        if (!started) fitTo.current?.([]);
        // The lines' fit, once the text is laid out; a newer preview's answer replaces it.
        else
          void started.fits.then((fits) => {
            if (current && run.current === started) fitTo.current?.(fits);
          });
      },
      () => {
        if (!current) return;
        stop();
        setMissing(true);
        status.current?.("missing");
        fitTo.current?.([]);
      },
    );
    return () => {
      current = false;
    };
  }, [bridge, preview, clock, themed]);
  useEffect(() => stop, []);

  // The time line moves its own hand on every frame; only its commands are followed.
  useEffect(() => {
    if (!clock) return;
    let last = clock.command();
    return clock.subscribe(() => {
      const next = clock.command();
      if (next === last) return;
      last = next;
      run.current?.follow(next);
    });
  }, [clock]);

  useEffect(() => {
    if (playCount > 0) run.current?.play();
  }, [playCount]);

  const shown = note ?? (preview && missing ? CANNOT_LOAD_NOTE : null);
  const words = preview ? [preview.text.main, preview.variables.user, preview.text.second].filter(Boolean).join(" · ") : "";
  return (
    <Stage backdrop={backdrop} className="alerts-stage" label={shown ?? (words ? `Preview: ${words}` : "Preview")}>
      {behind}
      {/* The card's own pictures and words: the stage says what they are. */}
      <div ref={box} className="alerts-stage-box" aria-hidden="true" />
      {shown && <p className="alerts-stage-note">{shown}</p>}
    </Stage>
  );
}

/**
 * The preview's Play. With nothing to play (`why`, alerts-format playBlocked) it is disabled but
 * keeps its place in the Tab order, and says why: a screen reader reads the reason with the button,
 * and the pointer gets it as a tooltip.
 */
export function PlayButton({ why, onPlay }: { why: string | null; onPlay: () => void }): ReactElement {
  const whyId = useId();
  return (
    <>
      <Button
        label="Play"
        icon="play"
        aria-disabled={why ? "true" : undefined}
        aria-describedby={why ? whyId : undefined}
        title={why ?? undefined}
        onClick={() => !why && onPlay()}
      />
      {why && (
        <span id={whyId} className="sr-only">
          {why}
        </span>
      )}
    </>
  );
}
