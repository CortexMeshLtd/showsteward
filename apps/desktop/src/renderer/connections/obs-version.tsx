/**
 * X-16 OBS version (decision record 21): what ShowSteward says when it finds an OBS older than 33.
 * Shown on the OBS page (S-04), and in the first-run wizard when that is built.
 *
 *   OBS 32       allowed. A card says what may not work, with Carry on; after that a one-line
 *                reminder stays until OBS is updated.
 *   older still  refused. A card says what to do, with Check again (ShowSteward also checks by itself).
 */
import { useEffect, useState, type ReactElement } from "react";
import type { ObsWindowState } from "@showsteward/protocol";
import { Banner, Button, Icon, useToaster } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { useGuidance } from "../shell/guidance.js";
import { obsVersionLook } from "./connections-format.js";
import { errorWords } from "./twitch-shared.js";

/** Opens OBS's own download page in the browser. */
export function GetObs({ label = "Get the latest OBS", size, variant }: { label?: string; size?: "sm"; variant?: "primary" }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  const open = (): void =>
    void bridge.appPages.openLink("obsDownload").then(
      () => toaster.show({ kind: "done", title: "OBS download page opened in your browser" }),
      () => toaster.show({ kind: "problem", title: "Could not open the page", text: "It is at obsproject.com/download." }),
    );
  return <Button label={label} icon="external" size={size} variant={variant} onClick={open} />;
}

/** The streamer's answer about an OBS that is allowed but not tested: what to show, and Carry on. */
export function useObsVersion(obs: ObsWindowState | null, connection: ConnectionState | null) {
  const [guidance, save] = useGuidance(connection);
  // Until the answer is known, nothing is asked: the card would flash up for someone who has answered.
  const found = obsVersionLook(obs, guidance?.carryOnWithObs ?? null);
  const look = found?.kind === "older" && !guidance ? null : found;
  return { look, carryOn: () => look?.kind === "older" && save({ carryOnWithObs: look.major }) };
}

/** The one-line reminder for OBS 32. */
export function OlderObsBanner({ major, onCarryOn }: { major: number; onCarryOn?: () => void }): ReactElement {
  return (
    <Banner
      tone="warn"
      title={`OBS ${major}: some things may not work`}
      text="ShowSteward is tested on OBS 33 and later."
      actions={
        <>
          {onCarryOn && <Button label="Carry on" size="sm" variant="ghost" onClick={onCarryOn} />}
          <GetObs label="Update OBS" size="sm" />
        </>
      }
    />
  );
}

export function ObsVersionNotice({ obs, connection }: { obs: ObsWindowState | null; connection: ConnectionState | null }): ReactElement | null {
  const { look, carryOn } = useObsVersion(obs, connection);
  if (!look) return null;
  if (look.kind === "too-old") return <TooOld version={look.version} nextAttemptAt={obs?.nextAttemptAt ?? null} />;
  if (!look.asked) return <OlderObsBanner major={look.major} />;
  return (
    <section id="X-16" className="dialog static" aria-labelledby="x16-title">
      <div className="row">
        <Icon name="alert" size="lg" className="warn" />
        <h2 id="x16-title" className="grow">{`You are on OBS ${look.major}`}</h2>
      </div>
      <p>ShowSteward is connected and will work as far as it can. It is built and tested for OBS 33 and later, so some things may not work on this version.</p>
      <div className="col obs-version-points">
        <div className="row">
          <Icon name="check" size="sm" className="good" />
          <span>{`Connected to OBS ${look.version}`}</span>
        </div>
        <div className="row">
          <Icon name="alert" size="sm" className="warn" />
          <span>Overlay animations and the web player are the most likely to have problems</span>
        </div>
      </div>
      <p className="small">Updating OBS is free and keeps your scenes and settings. This reminder stays on the OBS screen in Studio until you update.</p>
      <div className="row end">
        <Button label="Carry on" variant="ghost" onClick={carryOn} />
        <GetObs variant="primary" />
      </div>
    </section>
  );
}

function TooOld({ version, nextAttemptAt }: { version: string; nextAttemptAt: number | null }): ReactElement {
  const bridge = useBridge();
  const toaster = useToaster();
  /** Check again was pressed: the time of the try that was waiting then. A later one means it has been checked. */
  const [checking, setChecking] = useState<{ since: number | null } | null>(null);
  useEffect(() => {
    if (!checking || nextAttemptAt === null || nextAttemptAt === checking.since) return;
    setChecking(null);
    toaster.show({ kind: "info", title: `Checked: OBS ${version} is still running` });
  }, [checking, nextAttemptAt, version, toaster]);
  const check = (): void => {
    setChecking({ since: nextAttemptAt });
    bridge.request("obs.retry", {}).catch((err: unknown) => {
      setChecking(null);
      toaster.show({ kind: "problem", title: "ShowSteward could not check OBS", text: errorWords(err) });
    });
  };
  return (
    <section id="X-16" className="dialog static" aria-labelledby="x16-title">
      <div className="row">
        <Icon name="alert" size="lg" className="bad" />
        <h2 id="x16-title" className="grow">
          Your OBS is too old
        </h2>
      </div>
      <p>{`You have OBS ${version}. ShowSteward needs OBS 32 or later, and works best with OBS 33 or later. Update OBS to use ShowSteward with it.`}</p>
      <div className="col obs-version-points">
        <div className="row">
          <Icon name="check" size="sm" className="good" />
          <span>Updating is free and keeps your scenes and settings</span>
        </div>
        <div className="row">
          <Icon name="check" size="sm" className="good" />
          <span>Chat, commands and music controls in ShowSteward still work without OBS</span>
        </div>
      </div>
      <p className="small">After updating, open OBS again and press Check again.</p>
      <div className="row end">
        <Button label="Check again" variant="ghost" busy={checking !== null} onClick={check} />
        <GetObs variant="primary" />
      </div>
    </section>
  );
}
