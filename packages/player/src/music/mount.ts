/**
 * Puts the music page together in a browser: the sound graph, the engine, the connection, and (for the
 * Listen player) the device. In OBS the page draws nothing; opened by hand in a browser that will not
 * make sound by itself, it asks for a click.
 */
import { MUSIC_FEED_PATH, MUSIC_LISTEN_PARAM } from "@showsteward/protocol";
import { createLiveInput } from "../audio/live-input.js";
import { browserTimers, onFirstGesture, openWebSocket } from "../browser.js";
import { createMixerOutlet, MIXER_CONTEXT } from "../mixer-link/outlet.js";
import { takePageKey } from "../page-key.js";
import { createPageReloader } from "../page-reload.js";
import { createMusicClient } from "./client.js";
import { createMusicEngine } from "./engine.js";
import { createMusicGraph } from "./graph.js";
import { createOutputChooser, listOutputs } from "./output.js";

export interface MusicPageOptions {
  /** The build baked into this page by scripts/build-page.mjs, or null. */
  pageBuild: string | null;
}

const WAKE_AGAIN_MS = 1_000;

export function mountMusicPage(note: HTMLElement | null, options: MusicPageOptions): void {
  const timers = browserTimers();
  const key = new URLSearchParams(location.search).get(MUSIC_LISTEN_PARAM);
  // The Listen player is the app's own, and never goes to the mixer.
  const outlet = key === null ? createMixerOutlet({ timers, report: (message) => console.warn(message) }) : null;
  const context = new AudioContext({ latencyHint: "playback", ...(outlet ? MIXER_CONTEXT : {}) });
  const graph = createMusicGraph(context, { quiet: key !== null, ...(outlet ? { connectOut: (last, to, full) => outlet.connect(last, to, full) } : {}) });
  /** Other programs' music comes back from the mixer to be played here, so the page stays awake with nothing of its own playing. */
  let mixing = false;
  function stayAwake(): void {
    if (mixing) void graph.wake().then((awake) => !awake && timers.set(stayAwake, WAKE_AGAIN_MS));
  }

  const engine = createMusicEngine({
    graph,
    timers,
    report: (report) => client.send({ kind: "report", report }),
    onBlocked(blocked) {
      if (!note) return;
      note.hidden = !blocked;
      if (blocked) onFirstGesture()(() => engine.clicked());
    },
  });
  const reloader = createPageReloader({
    ownBuild: options.pageBuild,
    href: () => location.href,
    reload: (target) => location.replace(target),
    busy: () => engine.busy() || web.playing(),
    timers,
  });
  // The web player's sound (S-M17) joins before the volume, so volume, duck and mute are the same as a track's.
  const web = createLiveInput({
    open() {
      void graph.wake();
      return { context: graph.context, input: graph.input };
    },
    say: (message) => client.send(message),
  });
  const output = createOutputChooser({
    devices: () => listOutputs(),
    setOutput: (id) => graph.setOutput(id),
    onChange: (name, fallback) => client.send({ kind: "output", name, fallback }),
    timers,
  });
  const client = createMusicClient({
    url: `ws://${location.host}/${MUSIC_FEED_PATH}`,
    open: openWebSocket(takePageKey(window)),
    timers,
    client: key === null ? "stream" : "listen",
    key,
    page: crypto.randomUUID(),
    onCommand: (command) => engine.command(command),
    onTone: (id, ms) =>
      void graph.tone(ms).then(
        (ok) => client.send({ kind: "tone", id, ok }),
        () => client.send({ kind: "tone", id, ok: false }),
      ),
    onOutput: (device) => output.choose(device),
    onWebSound: (message) => web.message(message),
    onLost: () => web.stop(),
    onMixer(link) {
      outlet?.link(link);
      const was = mixing;
      mixing = outlet !== null && link !== null;
      if (!was) stayAwake();
    },
    onHello: (build) => reloader.serverBuild(build),
    onSilence: () => engine.silence(),
  });
  if (key !== null) navigator.mediaDevices.addEventListener("devicechange", () => output.devicesChanged());
  client.start();
}
