/**
 * Run in every page: a microphone that hears what the scenario says it does, by its clock. Nothing of this computer's is asked for or
 * opened. What it hears, whether it may be used and how many are open now is in `showstewardMicrophone`.
 */
export interface Hears {
  /** Of talking, over and over for as long as it is open: words of a second, each with a breath of a quarter of one after it. */
  loud: number;
  /** What there is behind it all the time. */
  behind: number;
}
export interface Microphone {
  hears: Hears;
  /** Windows keeps it from ShowSteward. */
  refused: boolean;
  /** Asked for, it opens only when this is called. */
  slow: boolean;
  opens: (() => void) | null;
  open: number;
}
/** Loud enough and quiet enough for a voice: as a person who talks near a microphone in a quiet room. */
export const A_GOOD_ONE: Hears = { loud: 0.2, behind: 0.001 };

export function microphoneInPage(good: Hears): void {
  const RATE = 48_000;
  const SIZE = 4_096;
  const NAME = { kind: "audioinput", deviceId: "desk", groupId: "desk", label: "Desk microphone" };
  const page = globalThis as unknown as {
    showstewardMicrophone: Microphone;
    AudioContext: unknown;
    DOMException: new (words: string, name: string) => Error;
    navigator: { mediaDevices: Record<string, unknown> };
    setInterval: (run: () => void, ms: number) => number;
    clearInterval: (id: number) => void;
  };
  const it: Microphone = { hears: good, refused: false, slow: false, opens: null, open: 0 };
  page.showstewardMicrophone = it;
  page.navigator.mediaDevices.enumerateDevices = () => Promise.resolve([{ ...NAME, deviceId: "default" }, NAME]);
  page.navigator.mediaDevices.getUserMedia = async () => {
    if (it.slow) await new Promise<void>((resolve) => (it.opens = resolve));
    if (it.refused) throw new page.DOMException("Permission denied by system", "NotAllowedError");
    it.open++;
    let live = true;
    const stop = (): void => {
      if (live) it.open--;
      live = false;
    };
    return { getTracks: () => [{ stop }] };
  };
  const tone = (at: number, hertz: number): number => Math.sin((2 * Math.PI * hertz * at) / RATE);
  const part = { connect: () => undefined, disconnect: () => undefined };
  page.AudioContext = class {
    readonly sampleRate = RATE;
    readonly destination = {};
    private timer = 0;
    createMediaStreamSource = () => ({ ...part });
    createGain = () => ({ ...part, gain: { value: 1 } });
    createScriptProcessor = () => {
      let from = 0;
      const processor = { ...part, onaudioprocess: null as ((event: unknown) => void) | null };
      this.timer = page.setInterval(
        () => {
          const { loud, behind } = it.hears;
          const samples = Float32Array.from({ length: SIZE }, (_, i) => {
            const at = from + i;
            return behind * tone(at, 90) + (at % (RATE * 1.25) < RATE ? loud * tone(at, 180) : 0);
          });
          from += SIZE;
          processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
        },
        (SIZE / RATE) * 1_000,
      );
      return processor;
    };
    close = () => {
      page.clearInterval(this.timer);
      return Promise.resolve();
    };
  };
}
