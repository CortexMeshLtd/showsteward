/**
 * Both sources are in OBS (mock-ups W-07): where they are and whether OBS has loaded them, a test alert, what to look
 * at in OBS, and Repair. Everything is read from OBS when the page opens and followed from then on.
 *
 * Decision record 61: the overlay source is the first layout's own ("ShowSteward Overlay: Main"), and a new
 * layout starts with just alerts, so the banner says so and offers Add widgets.
 */
import { useCallback, useEffect, useState, type ReactElement } from "react";
import { OVERLAY_THEMES, type ObsSourceCheck } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge, useTopic } from "../bridge.js";
import { ensureWords } from "../connections/connections-format.js";
import { errorWords } from "../connections/twitch-shared.js";
import { useMusicLive } from "../music/live.js";
import { useLayouts } from "../overlays/overlay-frame.js";
import { SampleAlert, ThemeStage } from "../overlays/overlay-preview.js";
import { builtInLook, ownLook } from "../overlays/own-theme-dialogs.js";
import { useThemeData } from "../overlays/own-themes-data.js";
import { repairScenes, sourcesLook, wizardOverlay } from "./obs-words.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";

const LOOK_EVERY_MS = 2_000;
/** OBS loads a source within a few seconds, and is asked to load it again once when it did not (page-watch.ts in the Core). */
const LOADED_WITHIN_MS = 25_000;

/** The check of the overlay. Asked again and again, as its page loading is in the answer but changes nothing in OBS. */
function useCheck(wanted: boolean): { check: ObsSourceCheck | null; checkNow: () => Promise<void> } {
  const bridge = useBridge();
  const [check, setCheck] = useState<ObsSourceCheck | null>(null);
  const checkNow = useCallback(async () => setCheck(await bridge.request("obs.checkSources", {})), [bridge]);
  useEffect(() => {
    if (!wanted) return setCheck(null);
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const read = async (method: "obs.checkSources" | "obs.getSourceCheck"): Promise<void> => {
      const next = await bridge.request(method, {}).catch(() => null);
      if (!live) return;
      if (next) setCheck(next);
      timer = setTimeout(() => void read("obs.getSourceCheck"), LOOK_EVERY_MS);
    };
    void read("obs.checkSources");
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [bridge, wanted]);
  return { check, checkNow };
}

export function ObsCheckStep({ connection, back, done, skip, go }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const obs = useTopic("obs.state");
  const away = connection !== null && connection !== "connected";
  const connected = obs?.status === "connected" && !away;
  const { check, checkNow } = useCheck(connected);
  const routing = useMusicLive("music.routing", connection);
  const overlay = wizardOverlay(useLayouts(connection).state);
  const [waits, setWaits] = useState(0);
  const [waitedLong, setWaitedLong] = useState(false);
  const [busy, setBusy] = useState<"test" | "repair" | null>(null);
  useEffect(() => {
    setWaitedLong(false);
    const timer = setTimeout(() => setWaitedLong(true), LOADED_WITHIN_MS);
    return () => clearTimeout(timer);
  }, [waits, connected]);

  const sources = sourcesLook(check, routing.value, waitedLong, overlay.source);
  const inScenes = connected && sources.kind !== "checking" && sources.kind !== "none";

  const test = async (): Promise<void> => {
    setBusy("test");
    try {
      const { played, message } = await bridge.request("alerts.test", { kind: "follow" });
      toaster.show(played.length > 0 ? { kind: "done", title: "Test alert sent. Look at the OBS preview." } : { kind: "problem", title: message });
    } catch (err) {
      toaster.show({ kind: "problem", title: "ShowSteward could not send the test", text: errorWords(err) });
    } finally {
      setBusy(null);
    }
  };

  const repair = async (): Promise<void> => {
    const failed = (text: string | null): void => {
      toaster.show({ kind: "problem", title: "ShowSteward could not put its sources right", text: text ?? "OBS did not accept the change." });
    };
    setBusy("repair");
    try {
      const scenes = repairScenes(check, routing.value);
      const overlay = ensureWords(await bridge.request("obs.ensureSources", { scenes: scenes.overlay.map((sceneName) => ({ sceneName })) }), "");
      const music = await bridge.request("music.repairSource", { scenes: scenes.music });
      await Promise.all([checkNow(), routing.refresh()]);
      setWaits((n) => n + 1);
      if (!overlay.ok) failed(overlay.problem);
      else if (!music.ok) failed(music.message);
      else toaster.show({ kind: "done", title: "Sources repaired" });
    } catch (err) {
      failed(errorWords(err));
    } finally {
      setBusy(null);
    }
  };

  const spinning = (title: string, text = ""): ReactElement => (
    <div className="banner">
      <span className="spin" aria-hidden="true" />
      <div className="grow">
        <b>{title}</b>
        {text && <span>{text}</span>}
      </div>
    </div>
  );

  return (
    <SetupFrame
      step="obs"
      heading={inScenes && sources.kind !== "attention" ? "Both sources are in OBS" : "ShowSteward's sources in OBS"}
      onBack={back}
      onSkip={() => void skip()}
      // With nothing in OBS the step is not done: it stays to be finished later, and setup goes on.
      primary={<Button label="Continue" variant="primary" disabled={away} onClick={() => void (inScenes ? done() : skip())} />}
    >
      <div aria-live="polite" data-sources={connected ? sources.kind : "away"}>
        {away ? (
          <Banner tone="info" title="Waiting for the background service…" />
        ) : !obs ? (
          spinning("Looking at your scenes in OBS…")
        ) : !connected ? (
          <Banner
            tone="warn"
            title="OBS is not connected"
            text="ShowSteward can't look at its sources while OBS is closed. This carries on as soon as OBS is open."
            actions={<Button label="Back to Connect OBS" size="sm" onClick={() => go("obs")} />}
          />
        ) : sources.kind === "none" ? (
          <Banner
            tone="warn"
            title={sources.title}
            text={sources.text}
            asWritten
            actions={<Button label="Choose scenes" size="sm" onClick={() => go("obs/scenes")} />}
          />
        ) : sources.kind === "checking" || sources.kind === "loading" ? (
          spinning(sources.title, sources.text)
        ) : (
          <Banner tone={sources.kind === "good" ? "good" : "warn"} title={sources.title} text={sources.text} asWritten />
        )}
      </div>
      {inScenes && (
        <div className="grid g2 so-two">
          <div className="col">
            <AlertPicture connection={connection} />
            <div className="row">
              <Button label="Send a test alert" icon="bell" variant="primary" busy={busy === "test"} onClick={() => void test()} />
              <span className="small muted">It plays in OBS, not on Twitch.</span>
            </div>
          </div>
          <div className="col">
            <h4 aria-level={2}>What to check in OBS</h4>
            <ol className="so-numbered">
              <li>
                <b>Sources list</b>
                <span className="muted small">"{overlay.source}" and "ShowSteward Music" sit at the top of each scene you ticked.</span>
              </li>
              <li>
                <b>Preview</b>
                <span className="muted small">Press "Send a test alert". A follow alert appears near the top of the picture for a few seconds.</span>
              </li>
              <li>
                <b>Audio mixer</b>
                <span className="muted small">There is a slider called "ShowSteward Music". That is how loud your music is on stream.</span>
              </li>
            </ol>
            {/* The Banner's own markup, with a name for the plan suite. */}
            <div className="banner" data-testid="w07-just-alerts">
              <Icon name="layers" />
              <div className="grow">
                <b>Just alerts to start</b>
                <span>Your overlay starts with only alerts on it. Add chat, now playing, goals and the rest whenever you want them.</span>
              </div>
              <div className="actions">
                <Button label="Add widgets" size="sm" data-testid="w07-add-widgets" onClick={() => void bridge.windows.open("studio", "#overlay-layout")} />
              </div>
            </div>
            <p className="small dim">
              Did not see the alert?{" "}
              <button type="button" className="linklike" disabled={busy !== null} onClick={() => void repair()}>
                {busy === "repair" ? "Repairing the sources…" : "Repair the sources"}
              </button>
              . ShowSteward can put them back at any time.
            </p>
          </div>
        </div>
      )}
    </SetupFrame>
  );
}

/** Where a follow alert shows, in the theme in use. */
function AlertPicture({ connection }: { connection: ConnectionState | null }): ReactElement {
  const { settings, own } = useThemeData(connection);
  const mine = own?.find((t) => t.id === settings?.theme);
  const builtIn = (OVERLAY_THEMES.find((t) => t.id === settings?.theme) ?? OVERLAY_THEMES[0]!).id;
  return (
    <ThemeStage look={mine ? ownLook(mine) : builtInLook(settings, builtIn)} label="A follow alert near the top of the picture">
      <SampleAlert />
    </ThemeStage>
  );
}
