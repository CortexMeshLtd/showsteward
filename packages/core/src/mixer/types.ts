/** The mixer as the rest of the Core uses it (decision 81). What it does and says is in packages/protocol/src/mixer.ts. */
import type {
  MixerAddResult,
  MixerChannel,
  MixerChoices,
  MixerDevice,
  MixerLevels,
  MixerOutcome,
  MixerPageLink,
  MixerRemoved,
  MixerSampleWhat,
  MixerState,
  MixerUpdateParams,
  MixerAddParams,
} from "@showsteward/protocol";

export interface Mixer {
  start(): Promise<void>;
  /** Puts the streamer's own OBS sources back first, then stops the engine: a step of app/closing.ts. */
  stop(): Promise<void>;
  state(): MixerState;
  subscribe(listener: (state: MixerState) => void): () => void;
  levels(): MixerLevels;
  /** The engine measures only while somebody listens. */
  onLevels(listener: (levels: MixerLevels) => void): () => void;
  switch(on: boolean): Promise<MixerOutcome>;
  restart(): Promise<MixerOutcome>;
  repair(): Promise<MixerOutcome>;
  /** Throws an IpcMethodError ("bad_request") for a channel that has gone, or something its kind doesn't have. */
  update(params: MixerUpdateParams): Promise<MixerChannel>;
  add(params: MixerAddParams): Promise<MixerAddResult>;
  remove(id: string): Promise<MixerRemoved>;
  restore(removed: MixerRemoved): Promise<MixerAddResult>;
  setScene(id: string, scene: string, heard: boolean): Promise<MixerChannel>;
  setSplit(on: boolean): Promise<MixerOutcome>;
  setHeadphones(device: MixerDevice | null): Promise<MixerOutcome>;
  choices(): Promise<MixerChoices>;
  sample(what: MixerSampleWhat): Promise<MixerOutcome>;
  /** Where the overlay's or the music's page sends its sound now; null: it plays it itself. */
  pageLink(page: "alerts" | "music"): MixerPageLink;
  onPageLink(listener: () => void): () => void;
}
