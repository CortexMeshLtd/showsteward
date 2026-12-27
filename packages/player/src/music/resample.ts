/**
 * Changes sound from one sample rate to another, piece by piece with nothing lost between the pieces: a file at
 * 44,100 a second on a computer whose sound runs at 48,000. Each new sample is weighed from the old ones around it
 * (a windowed sinc, as audio software does it), so nothing is heard of it.
 *
 * So a sound's edges reach a little (half a millisecond) past its first and last old sample: `lead` new samples before it,
 * and as many after it once `tail` old samples of silence have been handed in. Two tracks that follow on are laid with
 * those over each other, and together they are what the two would have been as one file. Cut off, they were a click.
 */

/** Old samples on each side of a new one. More when going down, so what the lower rate can't hold is taken out. */
const REACH = 24;
/** Places between two old samples the weights are worked out for; between those, a straight line. */
const PLACES = 256;

type Samples = Float32Array<ArrayBuffer>;

export interface Resampler {
  readonly from: number;
  /** Its first new samples come before the sound's own beginning: this many. */
  readonly lead: number;
  /** This many old samples of silence after a sound bring out all of it. */
  readonly tail: number;
  /** The new samples this piece makes possible; the last few old ones are kept for the next piece. */
  next(channels: readonly Samples[]): Samples[];
  /** How many new samples are still to come before the end of what it has been given: seldom a whole number. */
  owed(): number;
}

/** `late`: the sound begins this much of a new sample (0 to 1) after the one `lead` in, as the sound before it ended between two. */
export function createResampler(from: number, to: number, late = 0): Resampler {
  const step = from / to;
  // Just under the lower rate's limit: the window needs some room to fall away in.
  const cut = Math.min(1, to / from) * 0.95;
  const reach = Math.ceil(REACH / Math.min(1, to / from));
  /** The weight of an old sample by how far it is from the new one, in 1/PLACES of an old sample. */
  const weights = Float64Array.from({ length: reach * PLACES + 2 }, (_, i) => {
    const x = i / PLACES;
    if (x >= reach) return 0;
    const angle = Math.PI * cut * x;
    const window = 0.42 + 0.5 * Math.cos((Math.PI * x) / reach) + 0.08 * Math.cos((2 * Math.PI * x) / reach);
    return cut * (x === 0 ? 1 : Math.sin(angle) / angle) * window;
  });
  const lead = Math.floor(reach / step) - 1;
  /** What each channel still needs: at first, the silence before the sound. */
  let held: Samples[] = [new Float32Array(reach * 2)];
  /** Where the next new sample is, in `held`. */
  let at = reach * 2 - (lead + late) * step;
  return {
    from,
    lead,
    tail: reach * 2,
    owed: () => ((held[0]?.length ?? 0) - at) / step,
    next(channels) {
      const added = channels[0]?.length ?? 0;
      const whole = channels.map((piece, c) => {
        const before = held[c] ?? held[0] ?? new Float32Array(reach);
        const joined = new Float32Array(before.length + added);
        joined.set(before);
        joined.set(piece, before.length);
        return joined;
      });
      const length = whole[0]?.length ?? 0;
      const count = Math.max(0, Math.ceil((length - reach - at) / step));
      const out = whole.map((samples) => {
        const made = new Float32Array(count);
        for (let n = 0; n < count; n++) {
          const place = at + n * step;
          const first = Math.max(0, Math.ceil(place - reach));
          const last = Math.min(length - 1, Math.floor(place + reach));
          let sum = 0;
          for (let i = first; i <= last; i++) {
            const x = Math.abs(i - place) * PLACES;
            const low = Math.floor(x);
            const weight = weights[low] ?? 0;
            sum += (samples[i] ?? 0) * (weight + ((weights[low + 1] ?? 0) - weight) * (x - low));
          }
          made[n] = sum;
        }
        return made;
      });
      at += count * step;
      const spent = Math.max(0, Math.floor(at) - reach);
      held = whole.map((samples) => samples.slice(spent));
      at -= spent;
      return out;
    },
  };
}
