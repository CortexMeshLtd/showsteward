/** The voices of Read aloud in a scenario: ShowSteward's own test engine, a tone as long as the words would take, which nobody hears. */
import { createFakeEngines, type FakeEngines } from "../../../packages/core/src/read-aloud/testing.js";

export interface Said {
  text: string;
  /** "fake:Hazel", or one of mine by its id. */
  voice: string;
}
const OTHERS = ["System One", "System Two"];

export class VoicesWorld {
  /** All that a voice was given to say, oldest first. */
  readonly said: Said[] = [];
  /** What each was, by how long it lasts: no two are the same length, so what plays on the overlay is known by its own. */
  private readonly byLength = new Map<number, Said>();
  private readonly engine: FakeEngines = createFakeEngines({ system: OTHERS });
  private there: string[] = OTHERS;
  private isGone = false;

  /** What the Core has for its voices. */
  readonly engines: FakeEngines = {
    ...this.engine,
    stopped: false,
    list: async () => {
      if (!this.isGone) return this.engine.list();
      const none = { available: false, reason: "There is no voice on this computer." };
      return { voices: [], bundled: none, system: none };
    },
    speak: async (request) => {
      const { voices } = await this.engines.list();
      if (!request.reference && !voices.some(({ id }) => id === request.voice)) throw new Error(`There is no voice "${request.voice}" on this computer`);
      const { audio, retries } = await this.engine.speak(request);
      const said = { text: request.text, voice: request.voice };
      this.said.push(said);
      let ms = Math.round((audio.samples.length / audio.sampleRate) * 1_000);
      const isOther = ({ text, voice }: Said): boolean => text !== said.text || voice !== said.voice;
      while (isOther(this.byLength.get(ms) ?? said)) ms++;
      this.byLength.set(ms, said);
      const samples = new Float32Array(Math.round((ms * audio.sampleRate) / 1_000));
      samples.set(audio.samples.subarray(0, samples.length));
      return { audio: { samples, sampleRate: audio.sampleRate }, retries };
    },
  };

  /** What lasts this long. */
  lasting(ms: number): Said | undefined {
    return this.byLength.get(ms);
  }
  /** Windows has this one, and no other. */
  has(name: string): void {
    this.windowsHas([name]);
  }
  takenOff(name: string): void {
    const left = this.there.filter((one) => one !== name);
    this.windowsHas(left.length > 0 ? left : OTHERS);
  }
  allTakenOff(): void {
    this.isGone = true;
  }
  private windowsHas(names: string[]): void {
    this.there = names;
    this.engine.setSystem(names);
  }
}
