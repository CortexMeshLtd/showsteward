// The small Music panel (D-15, UX-041) says what the wide one does. The wide one is in tests/features/music/dashboard-music-panel.feature.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { MusicStateView } from "@showsteward/protocol";
import { ToasterContext } from "@showsteward/ui";

import type { ShowStewardBridge } from "../../bridge/api.js";
import { BridgeContext } from "../bridge.js";
import { SmallPlayer } from "./music-panel.js";
import type { MusicPlayer } from "./music-player.js";

const playing: MusicStateView = {
  status: "playing",
  track: {
    provider: "local",
    id: "a",
    source: null,
    title: "Paperweight Waltz",
    artist: "Hold Music Heroes",
    album: "Evening Light",
    albumId: null,
    artistId: null,
    durationMs: 211_000,
    artwork: null,
    label: "stream",
    available: true,
    why: null,
    favourite: false,
    excluded: false,
  },
  positionSec: 72,
  durationSec: 211,
  at: 1_000,
  onStream: true,
  playingFrom: "queue",
  requestedBy: null,
  sendToStream: true,
  streamVolume: 0.45,
  listenVolume: 0.7,
  shuffle: false,
  repeat: "all",
  ducked: false,
  playlist: null,
  queueCount: 0,
  saves: { current: null, again: 0 },
  hasMusic: true,
  problem: null,
};

function draw(state: MusicStateView): string {
  const player: MusicPlayer = {
    live: { value: state, connected: true, failed: false, refresh: () => Promise.resolve() } as unknown as MusicPlayer["live"],
    state,
    connected: true,
    levels: { percent: { stream: 45, listen: 70 }, disabled: false, change: () => undefined },
    act: () => Promise.resolve(true),
    control: () => undefined,
  };
  return renderToStaticMarkup(
    <BridgeContext.Provider value={{} as ShowStewardBridge}>
      <ToasterContext.Provider value={{ show: () => 0, dismiss: () => undefined }}>
        <SmallPlayer player={player} state={state} />
      </ToasterContext.Provider>
    </BridgeContext.Provider>,
  );
}

describe("the Music panel, small", () => {
  it("says Ducking while an alert has lowered the music, beside what plays", () => {
    expect(draw(playing)).not.toContain("Ducking");
    const lowered = draw({ ...playing, ducked: true });
    expect(lowered).toContain("Ducking");
    expect(lowered).toContain('title="Music lowers itself while an alert plays"');
    expect(lowered).toContain("Paperweight Waltz");
    expect(lowered).toContain("Hold Music Heroes");
  });
});
