/**
 * S-04's "If OBS can't be reached" (decision 53): what OBS needs, the steps by hand while that is what is wrong, and
 * "Run the OBS helper", W-05's switch offered here too. It asks first, naming everything it does; the Core refuses it
 * while live, while OBS streams or records, and with more than one OBS open, and says why. While it runs, its steps
 * show here with Stop, and leaving the page stops it while OBS has not closed yet (as W-05 does).
 *
 * Offered only where the Core can do it (`canSwitch`: Windows and macOS, with the process entry's OBS program) and while
 * ShowSteward is not connected to OBS.
 */
import type { ReactElement } from "react";
import type { ObsWindowState } from "@showsteward/protocol";
import { Banner, Button, Icon, useConfirm } from "@showsteward/ui";
import { switchUnderWay, switchWords } from "../setup/obs-words.js";
import { ObsGuideSteps, ObsSwitchProgress, useObsGuide, useObsInstall, useServerSwitchCall, useStopSwitchOnLeave } from "./obs-parts.js";
import { useTopic } from "../bridge.js";

export function ObsHelpBanner({ obs, offline }: { obs: ObsWindowState; offline: boolean }): ReactElement {
  const guide = useObsGuide(obs);
  const sw = useTopic("obs.serverSwitch");
  const connected = obs.status === "connected";
  const install = useObsInstall(!offline && obs.available && !connected && obs.status !== "off", sw?.stage);
  const { busy, refused, call } = useServerSwitchCall();
  const [confirm, confirmDialog] = useConfirm();
  useStopSwitchOnLeave(sw?.stage);

  const underWay = sw !== null && switchUnderWay(sw);
  const offered = !connected && obs.status !== "off" && install?.canSwitch === true;
  const failed = sw?.stage === "failed" ? (sw.message ?? "Nothing was changed.") : refused;

  const run = async (): Promise<void> => {
    const words = switchWords(install);
    const sure = await confirm({
      title: words.question,
      body: `${words.told} Nothing else in OBS is changed. ShowSteward won't do it while you are live on Twitch, or while OBS is streaming or recording.`,
      confirmLabel: words.action,
      cancelLabel: "Not now",
    });
    if (sure) await call("obs.turnOnServer");
  };

  return (
    <div className="banner conn-help" data-testid="s04-help">
      <Icon name="info" />
      <div className="grow">
        <b>If OBS can't be reached</b>
        <span>
          {offered
            ? "OBS 32 or newer is needed. Its remote control (the WebSocket server) is off until someone switches it on, and ShowSteward can only do that while OBS is closed. Run the OBS helper: it closes OBS, switches it on, then opens OBS again."
            : "OBS 32 or later is needed, and OBS 33 or later works best. Its remote control (the WebSocket server) is off until someone switches it on: in OBS, open Tools, WebSocket Server Settings, and tick Enable WebSocket server."}
        </span>
        {underWay ? (
          <section className="conn-helper" aria-label="Switching on OBS's remote control">
            <b>Switching on OBS's remote control</b>
            <ObsSwitchProgress sw={sw} busy={busy} onStop={() => void call("obs.cancelServerSwitch")} />
          </section>
        ) : (
          failed && (
            <div className="conn-helper">
              <Banner tone="warn" title="OBS's remote control is not switched on yet" text={failed} asWritten />
            </div>
          )
        )}
        {guide && !underWay && (
          <div className="conn-guide">
            <b>{offered ? "Or do it by hand" : guide.title}</b>
            <ObsGuideSteps guide={guide} />
          </div>
        )}
      </div>
      {offered && !underWay && <Button label="Run the OBS helper" size="sm" variant="ghost" busy={busy} disabled={offline} onClick={() => void run()} />}
      {confirmDialog}
    </div>
  );
}
