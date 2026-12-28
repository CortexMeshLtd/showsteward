/**
 * What a deck's read-only strip is given of chat (K-03): never a message a chat filter caught (D-40), or one AutoMod holds.
 * And what decks are told of the mixer (decision 81).
 */
import { MIXER_CHANNEL_ICONS, remoteChoicesSchema, remoteStateSchema, type ChatPanelEntry, type MixerState } from "@showsteward/protocol";
import { expect, it } from "vitest";
import { createFakeTime } from "../twitch-fake/index.js";
import { createFakeMixer } from "../mixer-fake/index.js";
import type { CallCore } from "./runner.js";
import { collectDeckRecent, collectRemoteChoices, collectRemoteState } from "./state.js";

it("decks get the mixer's sounds with their volumes and mutes, on or off, and none where the mixer can't run", async () => {
  const mixer = createFakeMixer({ on: false });
  await mixer.update({ id: "mic", change: { muted: true } });
  const nothing = (() => Promise.reject(new Error("not now"))) as unknown as CallCore;
  const state = async (read: () => MixerState | null) =>
    remoteStateSchema.parse(
      await collectRemoteState({
        call: nothing,
        music: () => ({
          nowPlaying: { status: "stopped", track: null, positionSec: 0, durationSec: 0, onStream: false },
          settings: { streamVolume: 0.5, listenVolume: 0.5 },
          playlist: null,
        }),
        lowered: () => false,
        show: () => null,
        warnings: () => ({ count: 0, first: null }),
        overlay: () => null,
        mixer: read,
        filters: () => [],
        clock: createFakeTime().clock,
      }),
    ).mixer;
  const choices = async (read: () => MixerState | null) =>
    remoteChoicesSchema.parse(
      await collectRemoteChoices({ call: nothing, commands: () => [], rules: () => [], playlists: () => [], layouts: () => [], mixer: read }),
    ).mixerChannels;
  const got = await state(() => mixer.state());
  expect(got?.on).toBe(false);
  expect(got?.channels.map((c) => [c.id, c.volume, c.muted, c.ears.volume])).toEqual([
    ["mic", 80, true, 60],
    ["game", 65, false, 100],
    ["alerts", 75, false, 60],
    ["music", 45, false, 100],
  ]);
  expect(got?.channels[0]).toEqual({
    id: "mic",
    name: "Microphone",
    icon: MIXER_CHANNEL_ICONS.mic,
    volume: 80,
    muted: true,
    ears: { volume: 60, muted: true },
  });
  expect((await choices(() => mixer.state())).map((c) => c.name)).toEqual(["Microphone", "Game", "Alerts", "Music"]);

  mixer.set({ supported: false });
  for (const read of [() => mixer.state(), () => null]) expect([await state(read), await choices(read)]).toEqual([null, []]);
});

it("a caught message never reaches a deck", async () => {
  const line = (key: string, over: Partial<ChatPanelEntry> = {}) => ({
    key,
    messageIds: [key],
    user: { id: "5", login: "alexplays", displayName: "alexplays", roles: [] },
    text: `words of ${key}`,
    at: 1,
    display: null,
    deleted: false,
    ...over,
  });
  const entries = [
    line("ok"),
    line("caught", { caught: { filter: "links", status: "deleted" } as ChatPanelEntry["caught"] }),
    line("not-deleted", { caught: { filter: "links", status: "failed" } as ChatPanelEntry["caught"] }),
    line("held", { held: { state: "held" } as ChatPanelEntry["held"] }),
  ];
  const call = ((method: string) => Promise.resolve(method === "chat.getLog" ? { entries, limit: 200 } : { entries: [], limit: 500 })) as unknown as CallCore;
  expect((await collectDeckRecent(call)).chat.map((c) => c.text)).toEqual(["words of ok"]);
});
