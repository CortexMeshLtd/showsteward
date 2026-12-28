/**
 * From ShowSteward's state to what a key or dial shows (faces.ts), and from a key's settings to
 * what it sends (settings.ts): the "buttons reflect state" half of roadmap 11.4.
 */
import {
  remoteAction,
  REMOTE_PANIC_OFF,
  remoteActionLit,
  type RemoteActionInfo,
  type RemoteActionInput,
  type RemoteState,
  type RemoteStateView,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { dialFace, dialLevel, hasLight, keyFace, keySvg, turnedLevel } from "./faces.js";
import { pluginActions } from "./manifest.js";
import { actionCall, readKeySettings, type KeySettings } from "./settings.js";

const action = (id: string): RemoteActionInfo => remoteAction(id)!;

const STATE: RemoteState = {
  at: 1,
  stream: { live: true, startedAt: 1, viewers: null, nextAdAt: null },
  alerts: { paused: true, held: true, heldCount: 4, soundsMuted: false },
  music: {
    playing: false,
    title: null,
    artist: null,
    streamVolume: 0,
    listenVolume: 65,
    lowered: false,
    positionSec: 0,
    durationSec: 0,
    onStream: true,
    playlist: null,
  },
  obs: {
    scene: "Gameplay",
    scenes: ["Gameplay", "BRB"],
    mics: [{ name: "Mic", muted: true }],
    recording: false,
    filters: [{ source: "Webcam", name: "Blur", on: true }],
  },
  chat: { slowSeconds: 10, followersOnly: false, subsOnly: false, emotesOnly: false, unique: false },
  shield: null,
  panic: REMOTE_PANIC_OFF,
  show: null,
  poll: null,
  prediction: null,
  readingAloud: false,
  readAloudPaused: false,
  overlay: null,
  counters: [{ id: "deaths", name: "Deaths", value: 12 }],
  warnings: { count: 0, first: null },
  giveaway: null,
  mixer: null,
};
const live = { connection: "connected" as const, state: STATE };
const mixer = {
  on: true,
  channels: [
    { id: "mic", name: "Microphone", icon: "mic", volume: 80, muted: true, ears: { volume: 60, muted: true } },
    { id: "game", name: "Game", icon: "monitor", volume: 64, muted: false, ears: { volume: 85, muted: false } },
  ],
};
const mixed = { connection: "connected" as const, state: { ...STATE, mixer } };
const switchedOff = { connection: "connected" as const, state: { ...STATE, mixer: { ...mixer, on: false } } };

describe("keys show the state", () => {
  it("lights toggles that are on, and dims the ones that can't be known", () => {
    expect(keyFace(action("alerts.pause"), {}, live)).toMatchObject({ state: 1, art: { look: "on" } });
    expect(keyFace(action("music.play-pause"), {}, live)).toMatchObject({ state: 0, art: { look: "off" } });
    expect(keyFace(action("obs.mic"), {}, live)).toMatchObject({ state: 1, art: { look: "on" } });
    // Shield mode is null until Twitch says: the key can't tell, so it is dimmed, not shown as off.
    expect(keyFace(action("shield.toggle"), {}, live)).toMatchObject({ state: 0, art: { look: "unknown" } });
    // A scene key is lit while its scene is the one on air, and titled with the scene's name.
    expect(keyFace(action("obs.scene"), { target: "Gameplay" }, live)).toMatchObject({ state: 1, title: "Gameplay" });
    expect(keyFace(action("obs.scene"), { target: "BRB" }, live)).toMatchObject({ state: 0, art: { look: "off" } });
    // A press action is never "unknown".
    expect(keyFace(action("twitch.clip"), {}, live).art.look).toBe("off");
  });

  it("lights a widget key while it shows, in its own layout, and the whole overlay key while it is hidden", () => {
    const overlay = { hiddenBy: "panic" as const, order: ["main", "brb"], widgets: [{ id: "chat", on: ["main"], off: ["brb"] }] };
    const shown = { connection: "connected" as const, state: { ...STATE, overlay } };
    expect(keyFace(action("overlay.widget"), { target: "chat", targetName: "Chat" }, shown)).toMatchObject({ state: 1, title: "Chat", art: { glyph: "eye" } });
    expect(keyFace(action("overlay.widget"), { target: "chat", layout: "brb" }, shown)).toMatchObject({ state: 0, art: { look: "off" } });
    expect(keyFace(action("overlay.widget"), { target: "gone" }, shown).art.look).toBe("unknown");
    expect(keyFace(action("overlay.whole"), {}, shown)).toMatchObject({ state: 1, art: { look: "on" } });
    expect(keyFace(action("overlay.whole"), {}, live).art.look).toBe("unknown");
  });

  it("shows counts, levels and seconds, and names what the key points at", () => {
    expect(keyFace(action("counters.add"), { target: "deaths" }, live)).toMatchObject({ art: { value: "12", look: "off" }, title: "Deaths" });
    expect(keyFace(action("counters.add"), { target: "gone", targetName: "Wins" }, live)).toMatchObject({
      art: { value: "?", look: "unknown" },
      title: "Wins",
    });
    expect(keyFace(action("music.listen-volume"), {}, live).art.value).toBe("65%");
    expect(keyFace(action("chat.slow"), {}, live)).toMatchObject({ state: 1, art: { value: "10s", look: "on" } });
    expect(keyFace(action("alerts.hold"), {}, live).art.value).toBe("4");
    expect(keyFace(action("commands.run"), { target: "c1", targetName: "!hype" }, live).title).toBe("!hype");
    expect(keyFace(action("alerts.skip"), {}, live).title).toBeNull();
  });

  it("shows the part of the show that is on, and how long it has left", () => {
    const show = { name: "Friday", part: "Gameplay", number: 2, parts: 4, startedAt: 0, partStartedAt: 0, partEndsAt: 600_000, movesOn: false };
    const on = { ...live, state: { ...STATE, show }, now: 190_000 };
    expect(keyFace(action("shows.next"), {}, on)).toMatchObject({ art: { value: "7m left", look: "off" }, title: null });
    expect(keyFace(action("shows.start-end"), {}, on)).toMatchObject({ state: 1, art: { value: "2 of 4", look: "on" }, title: "Gameplay" });
    expect(keyFace(action("shows.start-end"), {}, live)).toMatchObject({ state: 0, art: { look: "off" }, title: null });
    expect(keyFace(action("shows.next"), {}, live).art.value).toBeUndefined();
  });

  it("says All good on the Warnings key, or turns it red with what is wrong (D-45)", () => {
    expect(keyFace(action("warnings.show"), {}, live)).toMatchObject({ state: 0, art: { glyph: "check", look: "off" }, title: "All good" });
    const one = { ...live, state: { ...STATE, warnings: { count: 1, first: { code: "mic-silent" as const, short: "Mic silent", icon: "micoff" as const } } } };
    expect(keyFace(action("warnings.show"), {}, one)).toMatchObject({
      state: 1,
      art: { glyph: "micoff", look: "alarm", caption: "Press to see" },
      title: "Mic silent",
    });
    const two = { ...live, state: { ...STATE, warnings: { count: 2, first: { code: "mic-silent" as const, short: "Mic silent", icon: "micoff" as const } } } };
    expect(keyFace(action("warnings.show"), {}, two)).toMatchObject({ art: { glyph: "alert", look: "alarm" }, title: "2 problems" });
    expect(keySvg(keyFace(action("warnings.show"), {}, two).art)).toContain("#c43333");
  });

  it("shows a sound of the mixer's by name, with its volume, Mute lit while muted, and Off while the mixer is off (decision 81)", () => {
    const key = (id: string, target: string, from: Parameters<typeof keyFace>[2] = mixed) => keyFace(action(id), { target, targetName: "Old name" }, from);
    expect(key("mixer.mute", "mic")).toMatchObject({ state: 1, title: "Microphone", art: { glyph: "micoff", look: "on", value: "Muted" } });
    expect(key("mixer.mute", "game")).toMatchObject({ state: 0, title: "Game", art: { glyph: "volumeoff", look: "off", value: "64%" } });
    expect(key("mixer.louder", "game")).toMatchObject({ state: 0, title: "Game", art: { glyph: "volume", look: "off", value: "64%" } });
    expect(key("mixer.ears-mute", "game")).toMatchObject({ state: 0, title: "Game", art: { glyph: "headphones", value: "85%" } });
    expect(key("mixer.mute", "app-1")).toMatchObject({ title: "Old name", art: { look: "unknown" } });
    expect(key("mixer.mute", "mic", switchedOff)).toMatchObject({ state: 0, title: "Microphone", art: { look: "off", value: "Off" } });
    expect(key("mixer.mute", "mic", live)).toMatchObject({ state: 0, title: "Old name", art: { look: "unknown" } });
  });

  it("shows a giveaway's count, time left and claim countdown, and dims Draw until entries close (decision 68)", () => {
    const at = (giveaway: RemoteState["giveaway"], now = 1_000) => ({ connection: "connected" as const, state: { ...STATE, giveaway }, now });
    const open = at({ giveaway: "gv-elden01", phase: "open", count: 214, endsAt: 1_000 + 192_000, claimUntil: null });
    expect(keyFace(action("giveaways.run"), { target: "gv-elden01", targetName: "Elden Ring key" }, open)).toMatchObject({
      art: { look: "on", value: "214" },
      title: "3:12 left",
    });
    // Another saved giveaway's Run key stays as it is, with its own name.
    expect(keyFace(action("giveaways.run"), { target: "gv-sticker01", targetName: "Sticker pack" }, open)).toMatchObject({
      art: { look: "off" },
      title: "Sticker pack",
    });
    expect(keyFace(action("giveaways.close"), {}, open).art).toMatchObject({ look: "on", value: "214" });
    expect(keyFace(action("giveaways.draw"), {}, open).art.look).toBe("unknown");
    expect(
      keyFace(action("giveaways.draw"), {}, at({ giveaway: "gv-elden01", phase: "closed", count: 214, endsAt: null, claimUntil: null })).art,
    ).toMatchObject({
      look: "on",
    });
    const winner = at({ giveaway: "gv-elden01", phase: "winner", count: 214, endsAt: null, claimUntil: 1_000 + 42_000 });
    expect(keyFace(action("giveaways.accept"), {}, winner)).toMatchObject({ art: { look: "on", value: "0:42" }, title: "to answer" });
    expect(keyFace(action("giveaways.redraw"), {}, winner).art.value).toBe("0:42");
    expect(keyFace(action("giveaways.draw"), {}, winner).art.look).toBe("unknown");
    // Nothing running: the keys are plain, and Draw is dimmed.
    expect(keyFace(action("giveaways.close"), {}, live)).toMatchObject({ art: { look: "off" }, title: null });
    expect(keyFace(action("giveaways.draw"), {}, live).art.look).toBe("unknown");
  });

  it("marks every key when ShowSteward isn't there, and an ad key that is asking", () => {
    for (const connection of ["offline", "refused", "connecting"] as const) {
      expect(keyFace(action("alerts.pause"), {}, { connection, state: null })).toMatchObject({ state: 0, art: { look: "offline" } });
    }
    expect(keyFace(action("twitch.ad"), {}, { ...live, asking: true }).art).toMatchObject({ look: "ask", caption: "Press again" });
  });

  it("lights a filter's key while the filter is on, and dims it only while OBS or the filter isn't there", () => {
    const look = (settings: KeySettings, state: RemoteStateView = STATE): [number, string] => {
      const { state: lit, art } = keyFace(action("obs.filter"), settings, { connection: "connected", state });
      return [lit, art.look];
    };
    const filters = [
      { source: "Webcam", name: "Blur", on: true },
      { source: "Game", name: "Blur", on: false },
    ];
    const state = { ...STATE, obs: { ...STATE.obs!, filters } };
    // Two sources can each have a filter of the same name.
    expect(look({ source: "Webcam", target: "Blur" }, state)).toEqual([1, "on"]);
    expect(look({ source: "Game", target: "Blur" }, state)).toEqual([0, "off"]);
    expect(look({ source: "Webcam", target: "Sharpen" }, state)).toEqual([0, "unknown"]);
    expect(look({ source: "Webcam", target: "Blur" }, { ...STATE, obs: null })).toEqual([0, "unknown"]);
  });

  it("gives a light (two states) to exactly the keys the state feed can light", () => {
    // A state in which everything the feed can tell is known.
    const lightable = { ...STATE, shield: true, mixer, overlay: { hiddenBy: null, order: ["main"], widgets: [{ id: "chat", on: ["main"], off: [] }] } };
    const targets: Partial<Record<string, RemoteActionInput>> = {
      scene: { target: "Gameplay" },
      widget: { target: "chat" },
      "mixer-channel": { target: "mic" },
      filter: { target: "Blur", source: "Webcam" },
    };
    for (const info of pluginActions()) {
      const known = remoteActionLit(info.id, (info.target && targets[info.target]) || {}, lightable) !== null;
      expect(hasLight(info), info.id).toBe(known);
    }
  });

  it("draws faces as SVG, with words escaped", () => {
    const svg = keySvg({ glyph: "hash", look: "on", value: "<b>&" });
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 144 144"/);
    expect(svg).toContain("&#60;b&#62;&#38;");
    expect(svg).toContain("#ff5fa8");
    expect(keySvg({ glyph: "hash", look: "offline" })).toContain('fill="#f2b84b"');
  });
});

describe("dials", () => {
  it("shows the volume, and turns it in steps kept from 0 to 100", () => {
    expect(dialFace(action("music.listen-volume"), {}, live)).toEqual({ level: 65, value: "65%", look: "off", glyph: "headphones", title: null });
    expect(dialFace(action("music.stream-volume"), {}, live)).toMatchObject({ level: 0, value: "Muted" });
    expect(dialFace(action("music.stream-volume"), {}, live, 30).value).toBe("30%");
    expect(dialFace(action("music.stream-volume"), {}, { connection: "offline", state: null }).look).toBe("offline");
    expect(turnedLevel(65, 3, 2)).toBe(71);
    expect(turnedLevel(4, -5, 2)).toBe(0);
    expect(turnedLevel(98, 4, 5)).toBe(100);
  });

  it("shows each of the mixer's sounds by its name and icon, muted with the volume it goes back to (decision 81)", () => {
    const dial = (target: string, from: Parameters<typeof dialFace>[2] = mixed, turned: number | null = null, id = "mixer.volume") =>
      dialFace(action(id), { target }, from, turned);
    expect(dial("game")).toEqual({ level: 64, value: "64%", look: "off", glyph: "monitor", title: "Game" });
    expect(dial("mic")).toEqual({ level: 80, value: "Muted", look: "unknown", glyph: "micoff", title: "Microphone" });
    expect(dial("mic", mixed, 76)).toMatchObject({ level: 76, value: "76%", look: "unknown" });
    expect(dial("game", mixed, null, "mixer.ears-volume")).toEqual({ level: 85, value: "85%", look: "off", glyph: "headphones", title: "Game" });
    expect(dial("mic", mixed, null, "mixer.ears-volume")).toMatchObject({ level: 60, value: "Muted", glyph: "volumeoff" });
    expect(dial("game", switchedOff)).toMatchObject({ level: null, value: "Off", look: "unknown", title: "Game" });
    expect(dial("gone")).toMatchObject({ level: null, value: "–" });
    expect(dialLevel(action("mixer.volume"), { target: "game" }, mixed.state)).toBe(64);
    expect(dialLevel(action("mixer.volume"), { target: "game" }, switchedOff.state)).toBeNull();
  });
});

describe("settings", () => {
  it("reads what a key keeps, dropping anything it can't use", () => {
    expect(readKeySettings({ target: "deaths", value: "ten", step: 99, poll: { question: 1 }, extra: true })).toEqual({ target: "deaths" });
    expect(readKeySettings(null)).toEqual({});
  });

  it("sends only what the action takes, with its default number", () => {
    expect(actionCall(action("twitch.ad"), {})).toEqual({ action: "twitch.ad", input: { value: 90 } });
    expect(actionCall(action("twitch.ad"), {}, { confirmed: true })).toMatchObject({ confirmed: true });
    expect(actionCall(action("alerts.skip"), { target: "x", value: 3 })).toEqual({ action: "alerts.skip", input: {} });
    expect(actionCall(action("obs.filter"), { target: "Blur", source: "Webcam" }).input).toEqual({ target: "Blur", source: "Webcam" });
    const poll = { question: "Which?", choices: ["A", "B"], seconds: 60, pointsPerVote: null };
    expect(actionCall(action("polls.start"), readKeySettings({ poll })).input).toEqual({ poll });
  });
});
