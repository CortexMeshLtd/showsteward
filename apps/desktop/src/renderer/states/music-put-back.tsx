/**
 * X-05's music variant (states.html): "ShowSteward Music is missing from the scene "Gameplay"", what "Put it back"
 * will do (add it, point it at ShowSteward with its audio on, its mixer volume as it was), then "Back in place"
 * with the overlay's sources and the music's, and Test: a five-second tone through the source, which says whether
 * OBS's meter moved. Opened from D-18's Put it back (and S-05's), for the whole source or for scenes it was taken out
 * of; for those, "Not in this scene" says the music is not for them.
 */
import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import type { MusicRouting } from "@showsteward/protocol";
import { autofocus, Button, Chip, Dialog, Icon, useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { errorWords, useAlertsCanCome, useChatWorks } from "../connections/twitch-shared.js";
import type { LayoutsData } from "../overlays/overlay-frame.js";
import { dbWords, MUSIC_NAME, musicPutBackLook, musicPutBackWorks, musicTestFailed, sceneList, type MusicPutBack } from "./music-source-format.js";
import { sourcesChip } from "./layout-overlay-format.js";

export const MUSIC_TONE_SECONDS = 5;

export function MusicPutBackDialog({
  what,
  routing,
  layouts,
  onClose,
}: {
  what: MusicPutBack;
  routing: MusicRouting | null;
  layouts: LayoutsData | null;
  onClose: () => void;
}): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  // What was asked about, kept while the routing changes under it.
  const [look] = useState(() => musicPutBackLook(what, routing));
  const [stage, setStage] = useState<"ask" | "done">("ask");
  const [busy, setBusy] = useState<"put-back" | "leave-out" | "test" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const testButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (stage === "done") testButton.current?.focus();
  }, [stage]);

  const putItBack = async (): Promise<void> => {
    setBusy("put-back");
    setProblem(null);
    try {
      const { ok, message } = await bridge.request("music.repairSource", { scenes: look.repair });
      if (ok) setStage("done");
      else setProblem(message ?? "Check that OBS is open, then try again.");
    } catch (err) {
      setProblem(errorWords(err));
    } finally {
      setBusy(null);
    }
  };

  const leaveOut = async (): Promise<void> => {
    setBusy("leave-out");
    setProblem(null);
    try {
      for (const scene of look.leaveOut) {
        const { ok, message } = await bridge.request("music.leaveOutScene", { scene });
        if (!ok) {
          setProblem(message ?? "Try again.");
          return;
        }
      }
      toaster.show({ kind: "done", title: `Music left out of ${sceneList(look.leaveOut)}` });
      dialog.current?.close("left-out");
    } catch (err) {
      setProblem(errorWords(err));
    } finally {
      setBusy(null);
    }
  };

  const test = async (): Promise<void> => {
    setBusy("test");
    toaster.show({ kind: "done", title: "Test sound playing · watch the OBS mixer" });
    try {
      const tested = await bridge.request("music.testTone", { output: "stream", seconds: MUSIC_TONE_SECONDS });
      toaster.show(
        tested.ok
          ? { kind: "done", title: tested.message ?? "It reached OBS" }
          : { kind: "problem", title: "The test didn't reach OBS", text: musicTestFailed(tested) },
      );
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not play the test", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  const overlays = layouts?.state?.perLayout ? layouts.state.layouts : null;
  const overlayChip = layouts?.state?.perLayout ? sourcesChip(layouts.state) : null;
  const works = musicPutBackWorks(layouts?.state ?? null, { chat: useChatWorks(), alerts: useAlertsCanCome() });
  const scenesNow = routing?.scenes ?? [];
  const volume = routing?.volumeDb ?? null;

  return (
    <Dialog ref={dialog} className="dialog x05-music" question labelledBy={`mpb-${id}`} onClose={() => onClose()}>
      {stage === "ask" ? (
        <>
          <div className="row top">
            <Icon name="obs" size="lg" className="conn-warn" />
            <h2 className="grow" id={`mpb-${id}`}>
              {look.title}
            </h2>
          </div>
          <p>{look.text}</p>
          {works.length > 0 && (
            <div className="conn-works">
              <b>Still working:</b>
              {works.map((w) => (
                <Chip key={w} tone="good" icon="check">
                  {w}
                </Chip>
              ))}
            </div>
          )}
          <div className="col conn-steps">
            <div className="label">"Put it back" will:</div>
            <ol>
              {look.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <span className="small dim">Nothing else in your scenes is moved or changed.</span>
          </div>
          {problem && (
            <p className="small conn-warn-text" role="alert">
              {problem}
            </p>
          )}
          <div className="row end">
            {look.leaveOut.length > 0 && (
              <Button
                label={look.leaveOut.length === 1 ? "Not in this scene" : "Not in these scenes"}
                variant="ghost"
                busy={busy === "leave-out"}
                disabled={busy !== null}
                onClick={() => void leaveOut()}
              />
            )}
            <button type="button" className="btn ghost" ref={autofocus} onClick={() => dialog.current?.close("not-now")}>
              Not now
            </button>
            <Button label="Put it back" icon="wand" variant="primary" busy={busy === "put-back"} disabled={busy !== null} onClick={() => void putItBack()} />
          </div>
          <MusicDetails text={look.details} />
        </>
      ) : (
        <>
          <div className="row">
            <Icon name="check" size="lg" className="conn-good" />
            <h2 className="grow" id={`mpb-${id}`}>
              Back in place
            </h2>
          </div>
          <p>
            {MUSIC_NAME} is in {look.repair === "before" ? "its scenes" : sceneList(look.repair)} again and has its own slider in the OBS mixer.
          </p>
          <ul className="list conn-placed">
            {overlays && overlays.length > 0 && overlayChip && (
              <li className="item">
                <Icon name="layers" size="sm" />
                <div className="grow">
                  <div className="t">ShowSteward Overlay: {overlays.map((l) => l.name).join(", ")}</div>
                  <div className="s">{overlays.length === 1 ? "In its own scenes" : "Each in its own scenes"}</div>
                </div>
                <Chip
                  tone={overlayChip.tone === "good" ? "good" : overlayChip.tone === "warn" ? "warn" : undefined}
                  icon={overlayChip.tone === "good" ? "check" : undefined}
                >
                  {overlayChip.tone === "good" ? "In place" : overlayChip.label}
                </Chip>
              </li>
            )}
            <li className="item">
              <Icon name="music" size="sm" />
              <div className="grow">
                <div className="t">{MUSIC_NAME}</div>
                <div className="s">{[scenesNow.join(", "), volume === null ? null : dbWords(volume)].filter(Boolean).join(" · ")}</div>
              </div>
              <Chip tone="good" icon="check">
                Back in place
              </Chip>
            </li>
          </ul>
          <div className="row end">
            <button type="button" className="btn ghost" onClick={() => dialog.current?.close("done")}>
              Close
            </button>
            <button type="button" className="btn primary" ref={testButton} disabled={busy === "test"} onClick={() => void test()}>
              <Icon name="volume" size="sm" />
              Test
            </button>
          </div>
          <p className="small">Test plays a five-second sound through the source so you can see the meter move in OBS.</p>
        </>
      )}
    </Dialog>
  );
}

function MusicDetails({ text }: { text: string }): ReactElement {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <div className="row conn-actions">
        <Button label="Details" size="sm" variant="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} />
      </div>
      <div className="details mono conn-details" id={id} hidden={!open}>
        {text}
      </div>
    </>
  );
}
