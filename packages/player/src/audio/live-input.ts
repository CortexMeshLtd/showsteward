/**
 * The web player's sound (S-M17) arriving at a music output: a live WebRTC stream from the window
 * process on this computer, played through the same volume and duck stages as everything else.
 *
 *   Core "live" { key, sdp } -> answer "live" -> connected -> stream -> fade -> `input` (the music bus)
 *
 * The page only ever has one, and only while the Core offers it: "live-end", or a new "live", lets go
 * of the one before. No outside server is used, and the answer names no address (the Core would take
 * it out): the window process hears from this page first and answers to where that came from.
 *
 * "connected" is said only when the sound is really on its way out: the connection is up and the audio
 * runs (a browser tab that was never clicked may not make sound). "lost" makes the Core offer it again.
 */
import type { WebSoundPageMessage, WebSoundServerMessage } from "@showsteward/protocol";

/** Where it comes out. */
export interface LiveOutput {
  readonly context: AudioContext;
  /** The music's volume stage: everything after it (ducking, the master) then applies to this as well. */
  readonly input: AudioNode;
  /** Called when the stream has gone, if the audio was held awake for it. */
  release?(): void;
}

export interface LiveInputDeps {
  /** Called for each stream that starts. It should also wake the audio. */
  open(): LiveOutput;
  say(message: WebSoundPageMessage): void;
  /** Sound from it plays, or no longer does: the page may hold off reloading meanwhile. */
  onPlaying?(playing: boolean): void;
  createConnection?: () => RTCPeerConnection;
  /** The muted element that keeps the browser decoding a stream used in Web Audio. */
  createElement?: () => HTMLAudioElement;
  report?(message: string): void;
}

export interface LiveInput {
  message(message: WebSoundServerMessage): void;
  playing(): boolean;
  /** The page has lost the Core: the sound stays up to the window process, so it is let go of here. */
  stop(): void;
}

/** In and out without a click. */
const FADE_SEC = 0.08;
/** Wi-Fi changing or the computer waking: a short break that mends itself. */
const MEND_MS = 3_000;
/** Steady sound rather than the shortest delay, which is for talking to somebody. */
const BUFFER_MS = 100;
const BITRATE = 256_000;

/** Opus in stereo at a rate for music: left alone, a browser takes it for speech. */
export function musicQuality(sdp: string): string {
  const opus = /^a=rtpmap:(\d+) opus\/48000\/2\r?$/im.exec(sdp)?.[1];
  if (opus === undefined) return sdp;
  const wanted = `stereo=1;sprop-stereo=1;maxaveragebitrate=${BITRATE}`;
  const line = new RegExp(`^a=fmtp:${opus} (.*?)\\r?$`, "m");
  if (!line.test(sdp)) return sdp.replace(new RegExp(`^(a=rtpmap:${opus} .*?)\\r?$`, "m"), `$1\r\na=fmtp:${opus} ${wanted}\r`);
  return sdp.replace(line, (_all, given: string) => {
    const others = given.split(";").filter((p) => !/^\s*(stereo|sprop-stereo|maxaveragebitrate)=/.test(p));
    return `a=fmtp:${opus} ${[...others, wanted].join(";")}\r`;
  });
}

export function createLiveInput(deps: LiveInputDeps): LiveInput {
  const create = deps.createConnection ?? (() => new RTCPeerConnection({ iceServers: [] }));
  const element = deps.createElement ?? (() => new Audio());
  let now: { key: string; end(): void } | null = null;
  let sounding = false;

  const setPlaying = (on: boolean): void => {
    if (on === sounding) return;
    sounding = on;
    deps.onPlaying?.(on);
  };

  function take({ key, sdp }: Extract<WebSoundServerMessage, { kind: "live" }>): void {
    now?.end();
    const connection = create();
    let over = false;
    let said = false;
    let mend: ReturnType<typeof setTimeout> | undefined;
    let play: { output: LiveOutput; stop(): void } | null = null;

    const end = (): void => {
      if (over) return;
      over = true;
      clearTimeout(mend);
      if (now?.key === key) now = null;
      setPlaying(false);
      play?.stop();
      connection.close();
    };
    const lost = (why: string): void => {
      if (over) return;
      deps.report?.(`The web player's sound was lost: ${why}`);
      end();
      deps.say({ kind: "live-state", key, state: "lost" });
    };
    const look = (): void => {
      if (over) return;
      const { connectionState } = connection;
      if (connectionState === "failed" || connectionState === "closed") return lost(connectionState);
      if (connectionState === "disconnected") mend ??= setTimeout(() => lost("no sound arrived"), MEND_MS);
      else {
        clearTimeout(mend);
        mend = undefined;
      }
      if (said || connectionState !== "connected" || play?.output.context.state !== "running") return;
      said = true;
      setPlaying(true);
      deps.say({ kind: "live-state", key, state: "connected" });
    };

    connection.addEventListener("connectionstatechange", look);
    connection.addEventListener("track", (event) => {
      if (over || play) return;
      const receiver = event.receiver as RTCRtpReceiver & { jitterBufferTarget?: number | null };
      if ("jitterBufferTarget" in receiver) receiver.jitterBufferTarget = BUFFER_MS;
      const stream = new MediaStream([event.track]);
      const pull = element();
      pull.muted = true;
      pull.srcObject = stream;
      void pull.play().catch(() => undefined);
      const output = deps.open();
      const { context } = output;
      const source = context.createMediaStreamSource(stream);
      const fade = context.createGain();
      fade.gain.value = 0;
      source.connect(fade).connect(output.input);
      fade.gain.setTargetAtTime(1, context.currentTime, FADE_SEC / 3);
      context.addEventListener("statechange", look);
      play = {
        output,
        stop() {
          context.removeEventListener("statechange", look);
          fade.gain.cancelScheduledValues(context.currentTime);
          fade.gain.setTargetAtTime(0, context.currentTime, FADE_SEC / 3);
          setTimeout(() => {
            source.disconnect();
            fade.disconnect();
            pull.srcObject = null;
            output.release?.();
          }, FADE_SEC * 1000);
        },
      };
      look();
    });
    now = { key, end };

    const answer = async (): Promise<void> => {
      await connection.setRemoteDescription({ type: "offer", sdp });
      const made = await connection.createAnswer();
      const ours = musicQuality(made.sdp ?? "");
      await connection.setLocalDescription({ type: "answer", sdp: ours });
      if (!over) deps.say({ kind: "live", key, sdp: ours });
    };
    answer().catch((error: unknown) => lost(String(error)));
  }

  return {
    message(message) {
      if (message.kind === "live") take(message);
      else now?.end();
    },
    playing: () => sounding,
    stop: () => now?.end(),
  };
}
