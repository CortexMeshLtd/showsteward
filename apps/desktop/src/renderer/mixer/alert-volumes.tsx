/**
 * The Alert sounds and Effect sounds volumes (decisions 33 and 100). With the mixer on, Alerts is one of its sounds, and Effect sounds is a
 * row under it, muted with it and heard in the headphones with it. Both work without the mixer too, so while it is off, stopped or can't
 * run here, `AlertVolumes` has the two of them, with their mute.
 */
import { useId, type ReactElement } from "react";
import type { AlertAudio } from "@showsteward/protocol";
import { Button, Icon, Slider, useToaster } from "@showsteward/ui";
import { useBridge, useTopic } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { usePatchSaver } from "../music/patch-saver.js";

interface Volumes {
  /** What is being changed over what the Core last said; null until it has. */
  now: AlertAudio | null;
  change: (patch: Partial<AlertAudio>) => void;
}

export function useAlertVolumes(): Volumes {
  const bridge = useBridge();
  const toaster = useToaster();
  const audio = useTopic("alertAudio.state");
  const { waiting, change } = usePatchSaver<AlertAudio>(
    (patch) => bridge.request("alertAudio.set", patch),
    (err) => toaster.show({ kind: "problem", title: "That change was not made", text: failureText(err, "change") }),
  );
  return { now: audio && { ...audio, ...waiting }, change };
}

function VolumeSlider({
  volumes: { now, change },
  which,
  disabled,
}: {
  volumes: Volumes;
  which: "alertVolume" | "effectVolume";
  disabled: boolean;
}): ReactElement {
  const value = now?.[which] ?? 100;
  return (
    <>
      <span className="mx-fader">
        <Slider
          className="slider accent"
          min={0}
          max={100}
          step={1}
          value={value}
          disabled={disabled || !now}
          aria-label={`${which === "alertVolume" ? "Alert" : "Effect"} sounds volume`}
          aria-valuetext={`${value}%`}
          onChange={(event) => change({ [which]: Number(event.currentTarget.value) })}
        />
      </span>
      <span className="mx-value" aria-hidden="true">
        {value}
      </span>
    </>
  );
}

/** Effect sounds under Alerts in S-64's list. Its level is in Alerts' own. */
export function EffectRow({ quiet, disabled }: { quiet: boolean; disabled: boolean }): ReactElement {
  const volumes = useAlertVolumes();
  const muted = volumes.now?.muted ?? false;
  return (
    <li className={`mx-row mx-effects${quiet || muted ? " mx-quiet" : ""}`}>
      <Icon name="sparkle" />
      <span className="mx-name" title="The sounds of commands, rules and animations that aren't an alert">
        <b>Effect sounds</b>
        <span>{muted ? "Muted with Alerts" : "From commands and rules"}</span>
      </span>
      <Icon name="tv" size="sm" className="mx-side-icon" />
      <VolumeSlider volumes={volumes} which="effectVolume" disabled={disabled} />
      <span />
      <span className="mx-with small muted">
        <Icon name="headphones" size="sm" className="mx-side-icon" /> With Alerts
      </span>
    </li>
  );
}

/** The same on D-59 and in the Mixer icon's panel. */
export function EffectPanelRow({ quiet = false, disabled }: { quiet?: boolean; disabled: boolean }): ReactElement {
  const volumes = useAlertVolumes();
  return (
    <li className={quiet ? "mx-panel-row mx-quiet" : "mx-panel-row"}>
      <Icon name="sparkle" size="sm" className="mx-own-icon" />
      <span className="mx-panel-name" title="Effect sounds: from commands and rules">
        Effects
      </span>
      <VolumeSlider volumes={volumes} which="effectVolume" disabled={disabled} />
    </li>
  );
}

/** Both, where the mixer isn't running. */
export function AlertVolumes({ disabled }: { disabled: boolean }): ReactElement {
  const volumes = useAlertVolumes();
  const muted = volumes.now?.muted ?? false;
  return (
    <ul className="mx-panel-rows" aria-label="Alert and effect sounds">
      <li className={muted ? "mx-panel-row mx-quiet" : "mx-panel-row"}>
        <Button
          className={muted ? "mx-mute mx-muted" : "mx-mute"}
          label={muted ? "Unmute alert sounds" : "Mute alert sounds"}
          title={muted ? "Unmute" : "Mute (a sound made to play while muted still plays)"}
          icon={muted ? "volumeoff" : "bell"}
          iconOnly
          variant="ghost"
          size="sm"
          disabled={disabled || !volumes.now}
          onClick={() => volumes.change({ muted: !muted })}
        />
        <span className="mx-panel-name" title="Alert sounds">
          Alerts
        </span>
        <VolumeSlider volumes={volumes} which="alertVolume" disabled={disabled} />
      </li>
      <EffectPanelRow quiet={muted} disabled={disabled} />
    </ul>
  );
}

/** On S-64 while the mixer is off, or can't run on this computer. */
export function AlertVolumesCard({ disabled }: { disabled: boolean }): ReactElement {
  const title = useId();
  return (
    <section className="card mx-volumes" aria-labelledby={title}>
      <h2 id={title}>Alert and effect sounds</h2>
      <p className="small muted">Effects are the sounds of commands and rules. These two work without the mixer.</p>
      <AlertVolumes disabled={disabled} />
    </section>
  );
}
