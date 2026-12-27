/**
 * Whether the stream is on, for the running order: what OBS and Twitch say, told apart from not
 * knowing. OBS closing or Twitch not answering is never the stream ending.
 *
 * - OBS streaming means on, whatever Twitch says yet.
 * - OBS saying it stopped counts at once, and what Twitch said before is out of date from then.
 * - Twitch saying it ended counts only while OBS isn't streaming.
 */
export interface StreamWatch {
  /** OBS started or stopped streaming just now. */
  obsChanged(streaming: boolean): void;
  /** OBS's own word each time it is read; null: not connected. */
  obsReading(streaming: boolean | null): void;
  /** Twitch's state; null: not known. */
  twitch(live: boolean | null): void;
  /** true: on, false: off, null: nobody can say. */
  on(): boolean | null;
  /** It is on, and from somewhere else: OBS on this PC says it isn't streaming, so it can't end it. */
  elsewhere(): boolean;
}

export function createStreamWatch(changed: () => void): StreamWatch {
  let obs: boolean | null = null;
  let twitch: boolean | null = null;
  /** Twitch's "live" is from before OBS stopped, until Twitch says otherwise. */
  let stale = false;
  const on = (): boolean | null => {
    if (obs === true) return true;
    const said = stale ? false : twitch;
    return said ?? obs;
  };
  function change(apply: () => void): void {
    const before = on();
    apply();
    if (on() !== before) changed();
  }
  return {
    obsChanged: (streaming) =>
      change(() => {
        obs = streaming;
        stale = !streaming && twitch === true;
      }),
    obsReading: (streaming) => change(() => void (obs = streaming)),
    twitch: (live) =>
      change(() => {
        if (live !== twitch) stale = false;
        twitch = live;
      }),
    on,
    elsewhere: () => on() === true && obs === false,
  };
}
