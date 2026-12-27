/**
 * The streamer's own sound in OBS while the mixer has it (decision 81): the sources it replaces are muted, never changed
 * otherwise, and unmuted again.
 *
 * - Which ones: OBS's audio input, audio output and application audio captures that aren't muted. ShowSteward's own sources are
 *   browser sources, so none of them is ever one of these.
 * - What is muted is written down before it is muted, so whatever happens next (a crash, a power cut), the next start can put it
 *   back. One in another scene collection stays written down until that collection is open again.
 * - One the streamer unmutes by hand in OBS while the mixer is on is theirs: it isn't muted again until they switch the mixer on
 *   themselves.
 */
import type { MixerSettings } from "@showsteward/protocol";
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";

const REPLACED = /^wasapi_(input_capture|output_capture|process_output_capture)$/;
const MAX_MUTED = 50;

type Muted = MixerSettings["mutedInObs"];

/** Microphones and other inputs, among them. */
const INPUT = "wasapi_input_capture";

export interface TheirSourcesDeps {
  obs: Pick<Obs, "call" | "state" | "onEvent">;
  /** `mutedInObs`. `set` is done once it is saved. */
  muted: { get(): Muted; set(next: Muted): Promise<void> };
  /**
   * The streamer has muted their microphone in the mixer. Then it stays muted in OBS as well when the rest are unmuted: "never silent"
   * is about what they want heard. It stays written down, and is unmuted once they unmute it in the mixer.
   */
  micMuted: () => boolean;
  /** The microphone that was kept muted for that has been unmuted in OBS, or by a button that does it there. */
  micUnmuted: () => void;
  onChange: () => void;
  logger: Logger;
}

export interface TheirSources {
  start(): () => void;
  /** Reads OBS for `names`. */
  look(): Promise<void>;
  /** Off: those that would be muted, by name. On: those that are. */
  names(): string[];
  /** By UUID or name, one the mixer has muted: "input" is a microphone, "output" the sound of programs. */
  replaced(input: string): "input" | "output" | null;
  /** Mutes them. `still` is asked again after each wait: what is no longer wanted isn't done. Throws an ObsError. */
  mute(still: () => boolean): Promise<void>;
  /** Unmutes all it muted, at once. True: none that is in OBS now is left muted. */
  unmute(): Promise<boolean>;
  /** Something is written down as muted, in OBS now or not. */
  any(): boolean;
  /** Every microphone in OBS is muted, and not by the mixer: the streamer doesn't want to be heard. Reads OBS; false when it can't. */
  micsMutedByHand(): Promise<boolean>;
  /** The streamer switched the mixer on: what they had unmuted by hand is muted again. */
  forgetByHand(): void;
}

interface Input {
  uuid: string;
  name: string;
  muted: boolean;
  kind: "input" | "output";
}

export function createTheirSources(deps: TheirSourcesDeps): TheirSources {
  const { obs } = deps;
  const log = deps.logger.child("mixer");
  /** Muted now, by the mixer in this run or the one before. */
  const now = new Set<string>();
  const byHand = new Set<string>();
  /** Being unmuted here: OBS's event for it isn't the streamer's doing. */
  const giving = new Set<string>();
  let inputs: Input[] = [];

  async function read(): Promise<Input[]> {
    const list = (await obs.call("GetInputList")).inputs;
    const theirs = (Array.isArray(list) ? (list as ObsData[]) : []).filter(
      (i) => typeof i.inputUuid === "string" && typeof i.inputName === "string" && REPLACED.test(String(i.unversionedInputKind ?? i.inputKind)),
    );
    const found = await Promise.all(
      theirs.map(async (i): Promise<Input | null> => {
        const uuid = i.inputUuid as string;
        try {
          return {
            uuid,
            name: i.inputName as string,
            kind: String(i.unversionedInputKind ?? i.inputKind).startsWith(INPUT) ? "input" : "output",
            muted: (await obs.call("GetInputMute", { inputUuid: uuid })).inputMuted === true,
          };
        } catch (err) {
          if (err instanceof ObsError && err.code === "not-found") return null; // it has just gone
          throw err;
        }
      }),
    );
    return (inputs = found.filter((i) => i !== null));
  }

  function onEvent(type: string, data: ObsData): void {
    const uuid = data.inputUuid;
    if (typeof uuid !== "string") return;
    if (type === "InputMuteStateChanged") {
      const muted = data.inputMuted === true;
      const known = inputs.find((i) => i.uuid === uuid);
      if (known) known.muted = muted;
      if (!muted && !giving.has(uuid) && (now.has(uuid) || deps.muted.get().some((m) => m.uuid === uuid))) {
        const keptMuted = !now.delete(uuid) && known?.kind === "input";
        byHand.add(uuid);
        log.info("A source the mixer had muted was unmuted in OBS: it is left as it is");
        const left = deps.muted.get().filter((m) => m.uuid !== uuid);
        void deps.muted.set(left).catch(() => undefined); // said by the settings themselves
        // With two of them, one still being muted says that the mute goes on.
        if (keptMuted && !left.some((m) => inputs.find((i) => i.uuid === m.uuid)?.kind === "input")) deps.micUnmuted();
      }
      if (known) deps.onChange();
    } else if (type === "InputNameChanged") {
      const known = inputs.find((i) => i.uuid === uuid);
      if (known && typeof data.inputName === "string") known.name = data.inputName;
      if (known) deps.onChange();
    } else if (type === "InputRemoved") {
      inputs = inputs.filter((i) => i.uuid !== uuid);
      deps.onChange();
    }
  }

  return {
    start: () => obs.onEvent(onEvent),
    async look() {
      await read();
      deps.onChange();
    },
    names() {
      if (obs.state().status !== "connected") return [];
      const kept = new Set(deps.muted.get().map((m) => m.uuid));
      return inputs.filter((i) => (now.size > 0 ? now.has(i.uuid) : !i.muted || kept.has(i.uuid))).map((i) => i.name);
    },
    replaced: (input) => inputs.find((i) => now.has(i.uuid) && (i.uuid === input || i.name === input))?.kind ?? null,
    async mute(still) {
      const found = await read();
      if (!still()) return;
      const written = deps.muted.get();
      const kept = new Set(written.map((m) => m.uuid));
      const next = found.filter((i) => !i.muted && !byHand.has(i.uuid));
      // Muted by the run before this one, which ended without putting it back.
      for (const { uuid, muted } of found) if (muted && kept.has(uuid)) now.add(uuid);
      const add = next.filter((i) => !kept.has(i.uuid)).map(({ uuid, name }) => ({ uuid, name: name.slice(0, 256) }));
      // Before anything is muted.
      if (add.length > 0) await deps.muted.set([...add, ...written].slice(0, MAX_MUTED));
      for (const { uuid } of next) {
        if (!still()) return;
        await obs.call("SetInputMute", { inputUuid: uuid, inputMuted: true });
        now.add(uuid);
      }
      if (next.length > 0) log.info("Muted the sources in OBS that the mixer replaces", { sources: next.length });
    },
    async unmute() {
      const written = deps.muted.get();
      if (written.length === 0) return true;
      now.clear();
      const keepMics = deps.micMuted();
      // Which are microphones is only known once OBS has been read. A failure is as for the rest: it is tried again.
      if (keepMics && written.some(({ uuid }) => !inputs.some((i) => i.uuid === uuid)) && !(await read().catch(() => null))) return false;
      const left = await Promise.all(
        written.map(async ({ uuid }): Promise<"done" | "elsewhere" | "failed"> => {
          if (keepMics && inputs.find((i) => i.uuid === uuid)?.kind === "input") return "elsewhere";
          giving.add(uuid);
          try {
            await obs.call("SetInputMute", { inputUuid: uuid, inputMuted: false });
            return "done";
          } catch (err) {
            if (err instanceof ObsError && err.code === "not-found") return "elsewhere";
            log.warn("A source the mixer muted could not be unmuted yet", { error: err });
            return "failed";
          } finally {
            // OBS says it was unmuted just before or just after it answers.
            setTimeout(() => giving.delete(uuid), 1_000).unref();
          }
        }),
      );
      const done = new Set(written.filter((_, i) => left[i] === "done").map((m) => m.uuid));
      if (done.size > 0) {
        log.info("Unmuted the streamer's own sources in OBS", { sources: done.size });
        await deps.muted.set(deps.muted.get().filter((m) => !done.has(m.uuid)));
      }
      return !left.includes("failed");
    },
    any: () => deps.muted.get().length > 0,
    async micsMutedByHand() {
      const mics = ((await read().catch(() => null)) ?? []).filter((i) => i.kind === "input");
      const written = new Set(deps.muted.get().map((m) => m.uuid));
      return mics.length > 0 && mics.every((i) => i.muted && !written.has(i.uuid));
    },
    forgetByHand: () => byHand.clear(),
  };
}
