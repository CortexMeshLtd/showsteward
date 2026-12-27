/**
 * The streamer's microphone in OBS: which input it is, whether it is muted, and how loud it
 * is. The last is asked of OBS only while something listens, and never kept.
 * Also how any input is set (InputSound): the overlay's and the music's are looked at the same way.
 */
import { MONITORING, readMonitoring, type Obs, type ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";

/** Inputs that can be a microphone: OBS's audio input on each system, and a capture card or webcam with sound. */
const SOUND_IN = /_input_capture$/;
const PICTURE_AND_SOUND = /^(dshow_input|av_capture_input)/;

export type MicrophoneObs = Pick<Obs, "state" | "subscribe" | "onEvent" | "call" | "getInputs" | "watchMeters">;

export interface MicrophoneDeps {
  obs: MicrophoneObs | null;
  /** S-39's choice; null: the one found in OBS. */
  chosen: () => string | null;
  /** The chosen one has another name in OBS now. */
  renamed: (name: string) => void;
  onChange: () => void;
  logger: Logger;
}

export interface Reading {
  /** As viewers hear it, 0 to 1: nothing while it is muted. */
  peak: number;
  /** Before OBS's slider and its mute. */
  peakIn: number;
}

/** How an input is set in OBS. */
export interface InputSound {
  muted: boolean;
  /** Its slider, as OBS multiplies by it: 1 is 0 dB, 0.01 is -40 dB. */
  volume: number;
  /** "Monitor Only (mute output)": the streamer hears it, and viewers don't. */
  monitorOnly: boolean;
}

export interface Microphone {
  start(): () => void;
  /** Asks OBS which inputs it has now. Throws an ObsError in plain words. */
  read(): Promise<void>;
  list(): readonly string[];
  found(): string | null;
  /** The one in use: the chosen one, else the one found. Null: none. */
  name(): string | null;
  /** What OBS last said of an input by this name; what it hasn't is left out. */
  sound(name: string): Partial<InputSound>;
  /** Asks OBS now. Throws an ObsError in plain words. */
  readSound(name: string): Promise<void>;
  /** Another number each time OBS is connected: what was heard before that says nothing about now. */
  session(): number;
  /** Each reading of the one in use, until the returned function is called. OBS sends none for one that is not in the scene on now. */
  listen(onReading: (reading: Reading) => void): () => void;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function createMicrophone(deps: MicrophoneDeps): Microphone {
  const log = deps.logger.child("preshow");
  const { obs } = deps;
  let list: string[] = [];
  let found: string | null = null;
  let session = 0;
  let connected = false;
  const sounds = new Map<string, Partial<InputSound>>();
  const note = (of: string, sound: Partial<InputSound>): void => void sounds.set(of, { ...sounds.get(of), ...sound });

  const name = (): string | null => deps.chosen() ?? found;

  async function read(): Promise<void> {
    if (!obs) return;
    const [special, inputs] = await Promise.all([obs.call("GetSpecialInputs"), obs.getInputs()]);
    const has = new Set(inputs.map((i) => i.name));
    const first = ["mic1", "mic2", "mic3", "mic4"].map((slot) => str(special[slot])).filter((n) => has.has(n));
    const ofKind = (kind: RegExp): string[] => inputs.filter((i) => kind.test(i.kind)).map((i) => i.name);
    const sound = [...new Set([...first, ...ofKind(SOUND_IN)])];
    const next = [...new Set([...sound, ...ofKind(PICTURE_AND_SOUND)])].filter((n) => n !== "" && n.length <= 256).slice(0, 100);
    // One that is only in a scene is taken for the microphone when there is no other to mistake it for.
    const nextFound = first[0] ?? (sound.length === 1 ? sound[0]! : null);
    const changed = nextFound !== found || JSON.stringify(next) !== JSON.stringify(list);
    list = next;
    found = nextFound;
    if (changed) deps.onChange();
  }
  const readQuietly = (): void => void read().catch((err: unknown) => log.debug("could not read OBS's microphones", { error: err }));

  function onEvent(type: string, data: ObsData): void {
    switch (type) {
      case "InputMuteStateChanged":
        return note(str(data.inputName), { muted: data.inputMuted === true });
      case "InputVolumeChanged":
        return note(str(data.inputName), { volume: Number(data.inputVolumeMul) });
      case "InputAudioMonitorTypeChanged":
        return note(str(data.inputName), { monitorOnly: data.monitorType === MONITORING.only });
      case "InputNameChanged": {
        const was = str(data.oldInputName);
        const is = str(data.inputName);
        if (is !== "" && deps.chosen() === was) deps.renamed(is);
        return readQuietly();
      }
      case "InputCreated":
      case "InputRemoved":
      case "CurrentSceneCollectionChanged":
        return readQuietly();
    }
  }

  return {
    start() {
      if (!obs) return () => undefined;
      const follow = (): void => {
        const now = obs.state().status === "connected";
        if (now === connected) return;
        connected = now;
        sounds.clear();
        if (!now) return;
        session++;
        readQuietly();
      };
      const off = [obs.subscribe(follow), obs.onEvent(onEvent)];
      follow();
      return () => off.forEach((stop) => stop());
    },
    read,
    list: () => list,
    found: () => found,
    name,
    sound: (of) => sounds.get(of) ?? {},
    async readSound(of) {
      if (!obs) return;
      const input = { inputName: of };
      const [{ inputMuted }, { inputVolumeMul }, monitoring] = await Promise.all([
        obs.call("GetInputMute", input),
        obs.call("GetInputVolume", input),
        readMonitoring(obs, input).catch(() => null),
      ]);
      note(of, { muted: inputMuted === true, volume: Number(inputVolumeMul), monitorOnly: monitoring === MONITORING.only });
    },
    session: () => session,
    listen(onReading) {
      if (!obs) return () => undefined;
      return obs.watchMeters((levels) => {
        const mine = levels.find((level) => level.name === name());
        if (mine) onReading({ peak: mine.peak, peakIn: mine.peakIn });
      });
    },
  };
}
