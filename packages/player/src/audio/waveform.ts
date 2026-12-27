/**
 * The waveform S-A09 draws under a sound's trim handles. Pure: give it the decoded samples
 * (AudioBuffer.getChannelData for each channel, from decodeAudioData in the Studio) and it gives
 * back one peak per bar.
 */

/** Loudest sample (0 to 1, across all channels) in each of `bars` equal slices of [from, to) (sample indexes). */
export function waveformPeaks(channels: readonly ArrayLike<number>[], bars: number, from = 0, to?: number): number[] {
  const count = Math.max(0, Math.floor(bars));
  const length = Math.min(...channels.map((c) => c.length), Number.POSITIVE_INFINITY);
  const end = Math.min(Number.isFinite(length) ? length : 0, to ?? Number.POSITIVE_INFINITY);
  const start = Math.max(0, Math.min(end, Math.floor(from)));
  const peaks = new Array<number>(count).fill(0);
  if (count === 0 || end <= start) return peaks;
  const span = (end - start) / count;
  for (let bar = 0; bar < count; bar++) {
    const a = start + Math.floor(bar * span);
    const b = Math.max(a + 1, Math.min(end, start + Math.floor((bar + 1) * span)));
    let peak = 0;
    for (const channel of channels) {
      for (let i = a; i < b; i++) {
        const v = Math.abs(channel[i] ?? 0);
        if (v > peak) peak = v;
      }
    }
    peaks[bar] = Math.min(1, peak);
  }
  return peaks;
}
