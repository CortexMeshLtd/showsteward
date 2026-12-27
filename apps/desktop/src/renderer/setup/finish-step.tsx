/**
 * You are ready to go live (mock-up W-16): what is set up, read from the Core now, what was not chosen
 * with a way to set it up, and three things to try before going live.
 */
import { useId, type ReactElement, type ReactNode } from "react";
import { SETUP_STEP_WORDS } from "@showsteward/protocol";
import { Banner, Button, buttonClass, Icon, type IconName } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { FactRow } from "./fact-row.js";
import type { SetupPage } from "./routes.js";
import { countedSteps } from "./setup-facts.js";
import { SetupFrame } from "./setup-frame.js";
import type { SetupStepProps } from "./setup-step.js";
import { useSetupFacts } from "./use-setup-facts.js";
import { useTryIt } from "./use-try-it.js";

const OTHER_APP = "Show what another app is playing";

export function FinishStep({ connection, setup, back, done, go }: SetupStepProps): ReactElement {
  const bridge = useBridge();
  const facts = useSetupFacts(setup, connection, true);
  const tries = useTryIt(connection, facts.obs, facts.overlayPage);
  const needed = [facts.steps.twitch.state, facts.steps.obs.state];
  const heading = needed.every((s) => s === "ok")
    ? "You are ready to go live"
    : needed.every((s) => s === "ok" || s === "wait")
      ? "Checking what is set up"
      : "Nearly ready to go live";
  const review = (name: string, route: string): ReactElement => (
    <Button label="Review" size="sm" variant="ghost" aria-label={`Review ${name}`} onClick={() => void bridge.windows.open("studio", route)} />
  );
  const setUp = (name: string, page: SetupPage): ReactElement => (
    <Button label="Set up" size="sm" variant="ghost" aria-label={`Set up ${name}`} onClick={() => go(page)} />
  );
  const { track } = tries;
  const steps = countedSteps(setup.leftOut);
  const music = steps.includes("music");
  return (
    <SetupFrame
      step="finish"
      heading={heading}
      lead="Here is what is set up. Anything skipped is waiting for you in Studio whenever you want it."
      onBack={back}
      primary={
        <button type="button" className={buttonClass({ variant: "primary", size: "lg" })} onClick={() => void done()}>
          Open the dashboard
          <Icon name="right" size="sm" />
        </button>
      }
    >
      <div className="grid g2 setup-finish">
        <div className="card tick-list setup-list" role="group" aria-label="What is set up">
          {facts.imported && (
            <FactRow name="Brought across" fact={{ state: "ok", text: facts.imported }} action={review("what was brought across", "#import-export/last")} />
          )}
          {steps.map((step) => {
            const fact = facts.steps[step];
            const name = SETUP_STEP_WORDS[step];
            return (
              <FactRow
                key={step}
                name={name}
                fact={fact}
                action={
                  (fact.state === "no" && !(step === "twitch" && facts.auth?.available === false)) ||
                  (fact.state === "look" && (step === "twitch" || step === "obs"))
                    ? setUp(name, step)
                    : step === "music" && (fact.state === "ok" || fact.state === "look")
                      ? review(name, "#music")
                      : step === "family" && fact.state === "look"
                        ? review(name, "#chat-filters")
                        : undefined
                }
              />
            );
          })}
          {music && facts.otherApp && (
            <FactRow name={OTHER_APP} fact={facts.otherApp} action={facts.otherApp.state === "no" ? setUp(OTHER_APP, "music") : undefined} />
          )}
        </div>
        <div className="col setup-tries">
          <h2 className="setup-h">Try it before you go live</h2>
          <Try
            icon="bell"
            name="Send a test alert"
            text="Plays a follow alert in OBS. Nothing goes to Twitch."
            why={tries.alertWhy}
            button={(p) => <Button {...p} label="Test alert" busy={tries.busy === "alert"} onClick={() => void tries.testAlert()} />}
          />
          {music && (
            <Try
              icon="music"
              name="Play a track"
              text={
                track
                  ? `"${track.title}"${track.artist ? ` by ${track.artist}` : ""}, through ShowSteward Music.`
                  : "Plays one of yours, through ShowSteward Music."
              }
              why={tries.trackWhy}
              button={(p) => (
                <Button
                  {...p}
                  label={tries.playing ? "Pause" : "Play"}
                  icon={tries.playing ? "pause" : "play"}
                  busy={tries.busy === "track"}
                  onClick={() => void tries.playOrPause()}
                />
              )}
            />
          )}
          <Try
            icon="obs"
            name="Check OBS"
            text="Confirms both sources are in place and responding."
            why={tries.obsWhy}
            button={(p) => <Button {...p} label="Check OBS" busy={tries.busy === "obs"} onClick={() => void tries.checkObs()} />}
          />
          <p className="small dim">
            There is plenty more in Studio, such as decks, timers and channel point rewards. Open it from the cog on the dashboard, then choose Add features.
          </p>
          <p className="small dim">
            Everything ShowSteward keeps is stored locally on this computer. We, Cortex Mesh, who make ShowSteward, have no access to it, and there is no
            ShowSteward account.
          </p>
          <Banner
            title="What you put on stream is up to you"
            text="ShowSteward doesn't check the rights to the music, sounds, pictures, videos or fonts you add. Use things you made, or have permission to use on stream."
          />
        </div>
      </div>
    </SetupFrame>
  );
}

/** One thing to try. While it can't be, its button is off and the line under its name says why. */
function Try({
  icon,
  name,
  text,
  why,
  button,
}: {
  icon: IconName;
  name: string;
  text: string;
  why: string | null;
  button: (props: { disabled: boolean; "aria-describedby": string }) => ReactNode;
}): ReactElement {
  const id = useId();
  return (
    <div className="card row">
      <Icon name={icon} size="lg" />
      <div className="grow">
        <b>{name}</b>
        <div className="muted small" id={id}>
          {why ?? text}
        </div>
      </div>
      {button({ disabled: why !== null, "aria-describedby": id })}
    </div>
  );
}
