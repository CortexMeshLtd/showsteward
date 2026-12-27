/**
 * The Listen player's sound device (S-M13 "Play to"). Only the app's own player uses it.
 *
 * A browser gives each device an id of its own for every site, so the id the settings page saved is not
 * the one this page knows: the device's name is what finds it (findSoundDevice). Unplugged, the computer's default is
 * used and the Core is told; plugged in again, the music goes back to it by itself.
 */
import { findSoundDevice, type MusicOutputDevice } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";

export interface OutputChooserDeps {
  /** The sound outputs there are now, with names. */
  devices: () => Promise<readonly MusicOutputDevice[]>;
  /** "" for the computer's default. Rejects when the device can't be used. */
  setOutput: (deviceId: string) => Promise<void>;
  /** Told after each change: the device's name (null: the computer's default), and whether the chosen one is missing. */
  onChange: (name: string | null, fallback: boolean) => void;
  timers: Timers;
}

export interface OutputChooser {
  choose(device: MusicOutputDevice | null): void;
  /** Devices were plugged in or taken out. */
  devicesChanged(): void;
}

/** A device coming or going is several changes in a row. */
const SETTLE_MS = 300;
/** A device Windows has just listed may not take sound yet. */
const RETRY_MS = 2_000;

export function createOutputChooser(deps: OutputChooserDeps): OutputChooser {
  let wanted: MusicOutputDevice | null = null;
  let chosen = false;
  /** The device set last. */
  let using = "";
  let applying = false;
  let changedMeanwhile = false;
  let timer: TimerHandle | null = null;
  let retried = false;
  let said: { name: string | null; fallback: boolean } | null = null;

  /** One change at a time: each is compared with what the one before it really set. */
  async function apply(): Promise<void> {
    changedMeanwhile = true;
    if (applying) return;
    applying = true;
    try {
      while (changedMeanwhile) {
        changedMeanwhile = false;
        await applyOnce();
      }
    } finally {
      applying = false;
    }
  }

  async function applyOnce(): Promise<void> {
    const want = wanted;
    const list = want ? await deps.devices().catch(() => []) : [];
    const found = want ? findSoundDevice(list, want) : undefined;
    const id = found?.id ?? "";
    let ok = true;
    if (id !== using) {
      ok = await deps.setOutput(id).then(
        () => true,
        () => false,
      );
      using = ok ? id : "";
      // The old device may have gone and the new one will not take sound: the default always does.
      if (!ok) await deps.setOutput("").catch(() => undefined);
    }
    if (changedMeanwhile) return;
    if (!ok && !retried) {
      retried = true;
      later(RETRY_MS);
    }
    said = { name: ok && found ? found.name : null, fallback: want !== null && !(ok && found) };
    deps.onChange(said.name, said.fallback);
  }

  function later(ms: number): void {
    if (timer !== null) deps.timers.clear(timer);
    timer = deps.timers.set(() => {
      timer = null;
      void apply();
    }, ms);
  }

  return {
    choose(device) {
      if (chosen && JSON.stringify(device) === JSON.stringify(wanted)) {
        if (said) deps.onChange(said.name, said.fallback); // a Core that came back asks again
        return;
      }
      chosen = true;
      wanted = device;
      retried = false;
      void apply();
    },
    devicesChanged() {
      if (!chosen) return;
      retried = false;
      later(SETTLE_MS);
    },
  };
}

/** The computer's sound outputs, without Windows' "Default" and "Communications" entries, which repeat one of them. */
export async function listOutputs(media: MediaDevices = navigator.mediaDevices): Promise<MusicOutputDevice[]> {
  const all = await media.enumerateDevices();
  return all
    .filter((d) => d.kind === "audiooutput" && d.deviceId !== "default" && d.deviceId !== "communications" && d.deviceId !== "")
    .map((d) => ({ id: d.deviceId.slice(0, 300), name: d.label.slice(0, 200) }));
}
