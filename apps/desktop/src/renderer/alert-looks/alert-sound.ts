/** The sound of the alert a look is tried as (S-O67 "Play the sound too"), in this window only: a made-up alert is never sent anywhere. */
import { useEffect, useRef, useState } from "react";
import { assetPath, type Alert, type AlertsCatalogue } from "@showsteward/protocol";
import { listenAsset, soundChoice, type AnimationOption } from "../alerts/alerts-format.js";
import { useSoundPlayer } from "../assets/media.js";
import { useBridge } from "../bridge.js";
import type { AlertClock } from "./alert-clock.js";
import { useClockCommand } from "./time-line.js";
import type { AlertTry } from "./alert-view.js";

const KEY = "alert-look-sound";
const LONGEST_MS = 120_000;

export const optionIn = (catalogue: AlertsCatalogue | null, id: string | undefined): AnimationOption | undefined =>
  catalogue?.groups.flatMap((g) => g.animations).find((a) => a.id === id);

/** Every animation there is, for its sound and how long it is. Null until it is read. */
export function useAlertCatalogue(): AlertsCatalogue | null {
  const bridge = useBridge();
  const [read, setRead] = useState<AlertsCatalogue | null>(null);
  useEffect(() => {
    let here = true;
    bridge.request("alerts.catalogue", {}).then(
      (catalogue) => here && setRead(catalogue),
      () => undefined, // The look can still be tried in its alert's own animation, without its sound.
    );
    return () => {
      here = false;
    };
  }, [bridge]);
  return read;
}

/**
 * Plays it with the clock while `on`, from wherever the time line is. `ask` names the animation it plays, as which one that is is
 * the theme's. `quiet`: the play nobody asked for as the screen opened.
 */
export function useAlertSound(clock: AlertClock, ask: AlertTry, catalogue: AlertsCatalogue | null, on: boolean, quiet: () => number | null): void {
  const bridge = useBridge();
  const player = useSoundPlayer();
  const command = useClockCommand(clock);
  const [alert, setAlert] = useState<Alert | null>(null);
  const { id } = ask;
  useEffect(() => {
    setAlert(null);
    if (id === undefined) return;
    let here = true;
    bridge.request("alerts.get", { id }).then(
      (next) => here && setAlert(next),
      () => undefined,
    );
    return () => {
      here = false;
    };
  }, [bridge, id]);
  const option = optionIn(catalogue, ask.animation);
  const asset = alert ? listenAsset(soundChoice(alert.sound), option) : null;
  const now = useRef({ player, asset, volume: 1 });
  now.current = { player, asset, volume: alert?.volume ?? 1 };
  useEffect(() => {
    const { player, asset, volume } = now.current;
    player.stop();
    if (!on || !command.playing || asset === null || command.turn === quiet()) return;
    player.toggle(KEY, assetPath(asset), volume, { startMs: command.at, endMs: LONGEST_MS });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `quiet` is only read as a command starts
  }, [command, on]);
}
