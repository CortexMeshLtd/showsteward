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

/** What the preview asks of the alerts themselves: their animations, and which set they have. */
export function useAlertSets(): { readonly catalogue: AlertsCatalogue | null; readonly set: string | null } {
  const bridge = useBridge();
  const [read, setRead] = useState<{ catalogue: AlertsCatalogue | null; set: string | null }>({ catalogue: null, set: null });
  useEffect(() => {
    let here = true;
    Promise.all([bridge.request("alerts.catalogue", {}), bridge.request("alerts.list", {})]).then(
      ([catalogue, { set }]) => here && setRead({ catalogue, set }),
      () => undefined, // The look can still be tried in its alert's own animation, without its sound.
    );
    return () => {
      here = false;
    };
  }, [bridge]);
  return read;
}

/** Plays it with the clock while `on`, from wherever the time line is. `quiet`: the play nobody asked for as the screen opened. */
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
  // The variation's animation isn't asked for here: its sound is the alert's unless it comes with the animation.
  const option = optionIn(catalogue, ask.animation ?? alert?.animation);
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
