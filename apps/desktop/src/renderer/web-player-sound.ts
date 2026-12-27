/**
 * The web player's sound, on its way out of the window process (S-M17): a page nobody sees, which takes
 * the panel's sound (and only the panel's) and sends it to each music page that may have it now, over
 * WebRTC on this computer. The window process calls it (web-player/sound-host.ts); it has no bridge.
 */
import type { WebSoundLink } from "@showsteward/protocol";
import type { SoundEvent, SoundPage } from "../web-player/sound-protocol.js";

interface Link {
  readonly key: string;
  readonly connection: RTCPeerConnection;
  readonly sender: RTCRtpSender;
  answered: boolean;
}

/** Longest wait for this computer's own addresses, which come at once: no outside server is asked. */
const GATHER_MS = 2_000;

const links = new Map<string, Link>();
let track: MediaStreamTrack | null = null;

const events: SoundEvent[] = [];
let waiting: ((event: SoundEvent) => void) | null = null;
function tell(event: SoundEvent): void {
  if (!waiting) return void events.push(event);
  const done = waiting;
  waiting = null;
  done(event);
}

const gathered = (connection: RTCPeerConnection): Promise<void> =>
  new Promise((resolve) => {
    const look = (): void => {
      if (connection.iceGatheringState === "complete") resolve();
    };
    connection.addEventListener("icegatheringstatechange", look);
    setTimeout(resolve, GATHER_MS);
    look();
  });

function open(id: string, key: string, sound: MediaStreamTrack): void {
  const connection = new RTCPeerConnection({ iceServers: [] });
  const transceiver = connection.addTransceiver(sound, { direction: "sendonly" });
  // Only Opus: music, and a short answer.
  const opus = RTCRtpSender.getCapabilities("audio")?.codecs.filter((c) => c.mimeType === "audio/opus") ?? [];
  if (opus.length > 0) transceiver.setCodecPreferences(opus);
  const link: Link = { key, connection, sender: transceiver.sender, answered: false };
  links.set(id, link);
  const failed = (): void => {
    if (links.get(id) !== link) return;
    links.delete(id);
    connection.close();
    tell({ type: "offer", id, key, sdp: null });
  };
  connection.addEventListener("connectionstatechange", () => {
    if (connection.connectionState === "failed") failed();
  });
  void (async () => {
    await connection.setLocalDescription(await connection.createOffer());
    await gathered(connection);
    const sdp = connection.localDescription?.sdp;
    if (links.get(id) !== link) return;
    if (sdp) tell({ type: "offer", id, key, sdp });
    else failed();
  })().catch(failed);
}

function close(id: string): void {
  links.get(id)?.connection.close();
  links.delete(id);
}

const page: SoundPage = {
  async capture() {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: false,
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
      });
      const next = stream.getAudioTracks()[0];
      if (!next) return "there was no sound to take";
      const before = track;
      track = next;
      next.contentHint = "music";
      next.addEventListener("ended", () => {
        if (track !== next) return;
        track = null;
        tell({ type: "lost" });
      });
      before?.stop();
      await Promise.all([...links.values()].map((link) => link.sender.replaceTrack(next)));
      return "";
    } catch (error) {
      return String(error).slice(0, 200) || "unknown";
    }
  },

  links(list: readonly WebSoundLink[]) {
    for (const [id, link] of [...links]) if (!list.some((wanted) => wanted.id === id && wanted.key === link.key)) close(id);
    if (!track) return;
    for (const { id, key, offer, answer } of list) {
      const link = links.get(id);
      if (!link) {
        // An offer that is not from here (this page was made again): the Core is asked for a new try.
        if (offer !== null) tell({ type: "offer", id, key, sdp: null });
        else open(id, key, track);
      } else if (answer !== null && !link.answered) {
        link.answered = true;
        link.connection.setRemoteDescription({ type: "answer", sdp: answer }).catch(() => {
          close(id);
          tell({ type: "offer", id, key, sdp: null });
        });
      }
    }
  },

  next: () =>
    new Promise((resolve) => {
      const event = events.shift();
      if (event) resolve(event);
      else waiting = resolve;
    }),
};

// SOUND_PAGE_GLOBAL in web-player/sound-protocol.ts.
(window as unknown as { webPlayerSound: SoundPage }).webPlayerSound = page;
