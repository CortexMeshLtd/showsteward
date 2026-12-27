import { describe, expect, it } from "vitest";
import { ICON_NAMES } from "@showsteward/ui";
import {
  MIXER_CHANNEL_KINDS,
  MIXER_DEFAULTS,
  MIXER_VOICE_SOUNDS,
  MIXER_VOICES,
  mixerAppSchema,
  mixerFineSchema,
  mixerStateSchema,
  type MixerState,
} from "@showsteward/protocol";
import {
  appFromFile,
  appWords,
  channelIcon,
  duckWords,
  FINE_ROWS,
  fineOf,
  heardNow,
  inputWords,
  isWindowsSlider,
  missingWords,
  muteIcon,
  nameProblem,
  gameWords,
  inOrder,
  offer,
  onAirWords,
  replacesWords,
  rowLine,
  sampleWords,
  shortName,
  stoppedWords,
  talkingWords,
  VOICES,
  withApp,
  withFine,
  type ChannelView,
} from "./mixer-format.js";

const ok = { state: "ok" as const, why: null, open: [] };
const channels: ChannelView[] = MIXER_DEFAULTS.channels.map((c) => ({ ...c, status: { ...ok, from: "ShowSteward" } }));
const discord: ChannelView = {
  ...channels[2]!,
  id: "app-1",
  kind: "app",
  name: "Discord",
  duck: 20,
  apps: [{ exe: "discord.exe", name: "Discord" }],
  status: { ...ok, from: "Discord", open: ["discord.exe"] },
};
const state: MixerState = mixerStateSchema.parse({
  supported: true,
  on: true,
  setUp: true,
  running: "running",
  why: null,
  channels: [...channels, discord],
  splitMusic: true,
  headphones: null,
  headphonesMissing: false,
  game: null,
  scenes: [
    { uuid: "s1", name: "Gameplay" },
    { uuid: "s2", name: "BRB" },
  ],
  onAir: "s1",
  replaces: [],
  missingScenes: [],
  obs: true,
  sample: { doing: null, kept: false },
});
const [mic, game, , music] = channels as [ChannelView, ChannelView, ChannelView, ChannelView];

describe("a sound's row (S-64)", () => {
  it("says where it comes from, or why nobody hears it, in that order", () => {
    const from = { ...game, status: { ...ok, from: "Minecraft" } };
    expect(rowLine(from, "s1", false)).toEqual({ text: "Minecraft", tone: "quiet" });
    expect(rowLine(from, "s1", true)).toEqual({ text: "Lower while you talk", tone: "low" });
    // Not lowered by talking, so nothing is said.
    expect(rowLine({ ...from, duck: 0 }, "s1", true).text).toBe("Minecraft");
    expect(rowLine({ ...from, silentIn: ["s1"] }, "s1", true)).toEqual({ text: "Not in this scene", tone: "quiet" });
    expect(rowLine({ ...from, silentIn: ["s1"], muted: true }, "s1", true).text).toBe("Muted");
  });

  it("says what is wrong in the Core's words", () => {
    const away = { ...mic, status: { ...ok, state: "missing" as const, from: "Shure MV7+", why: "Not plugged in" } };
    expect(rowLine(away, "s1", false)).toEqual({ text: "Not plugged in", tone: "warn" });
    expect(rowLine({ ...away, status: { ...away.status, why: null } }, "s1", false).text).toBe("Shure MV7+");
  });

  it("counts as heard while no scene is known", () => {
    expect([heardNow({ ...game, silentIn: ["s1"] }, null), heardNow({ ...game, silentIn: ["s1"] }, "s1"), heardNow(game, "s1")]).toEqual([true, false, true]);
  });

  it("shares its headphone volume with Windows only when it is a program's", () => {
    const picked = [{ exe: "spotify.exe", name: "Spotify" }];
    expect([mic, game, music, discord].map(isWindowsSlider)).toEqual([false, false, false, true]);
    expect([
      isWindowsSlider({ kind: "music", apps: picked }),
      isWindowsSlider({ kind: "game", apps: picked }),
      isWindowsSlider({ kind: "rest", apps: [] }),
    ]).toEqual([true, true, true]);
  });

  it("has an icon for what it is, and its mute shows a crossed-out one", () => {
    expect([mic, game, music, discord].map(channelIcon)).toEqual(["mic", "monitor", "music", "users"]);
    for (const kind of MIXER_CHANNEL_KINDS) expect(ICON_NAMES).toContain(channelIcon({ kind, apps: [] }));
    const app = (exe: string) => channelIcon({ kind: "app", apps: [{ exe, name: exe }] });
    expect([app("chrome.exe"), app("blender.exe")]).toEqual(["globe", "grid"]);
    expect([muteIcon(mic), muteIcon({ ...mic, muted: true }), muteIcon(game), muteIcon({ ...game, muted: true })]).toEqual([
      "mic",
      "micoff",
      "volume",
      "volumeoff",
    ]);
  });
});

describe("the Dashboard's panel (D-59)", () => {
  it("shortens ShowSteward's own names and leaves the streamer's", () => {
    expect([shortName(mic), shortName({ ...mic, name: "My mic" }), shortName(game)]).toEqual(["Mic", "My mic", "Game"]);
  });

  it("names what is lower while the streamer talks, and only what viewers would hear", () => {
    expect(talkingWords(state)).toBe("You're talking: game, music and Discord are lower");
    const only = { ...state, channels: state.channels.map((c) => (c.id === "game" ? c : { ...c, muted: true })) };
    expect(talkingWords(only)).toBe("You're talking: game is lower");
    expect(talkingWords({ ...state, channels: [mic] })).toBeNull();
  });

  it("names the scene on air, and doesn't make one up", () => {
    expect(onAirWords(state)).toBe("On air: Gameplay");
    expect(gameWords(state)).toBeNull();
    expect(gameWords({ game: { id: null, name: "Default" } })).toBe("Mix for Default");
    expect(onAirWords({ ...state, onAir: null })).toBe("On air: not known yet");
    expect(onAirWords({ scenes: [], onAir: null, obs: false })).toBe("OBS isn't connected");
  });
});

describe("the banners and the set-up", () => {
  it("says OBS uses the microphone only when OBS is there to do it", () => {
    expect(stoppedWords({ obs: true, why: null })).toEqual({
      title: "The mixer stopped, so OBS is using your microphone directly",
      text: "Viewers can hear you. Game sound and alerts are back on their own sources too.",
    });
    expect(stoppedWords({ obs: true, why: "It closed by itself." }).text).toMatch(/too\. It closed by itself\.$/);
    expect(stoppedWords({ obs: false, why: null })).toEqual({ title: "The mixer stopped", text: "OBS isn't connected, so nothing could be checked there." });
  });

  it("names the scenes without ShowSteward Mix", () => {
    expect(missingWords([])).toBeNull();
    expect(missingWords(["BRB"])).toEqual({
      title: `"BRB" doesn't have ShowSteward Mix`,
      text: "Your microphone and the rest of the mixer aren't heard in it.",
      fix: "Put it in",
    });
    expect(missingWords(["BRB", "Raid"])).toEqual({
      title: "2 scenes don't have ShowSteward Mix",
      text: `Your microphone and the rest of the mixer aren't heard in "BRB" and "Raid".`,
      fix: "Put it in them",
    });
  });

  it("names what goes quiet in OBS, and nothing when it isn't known", () => {
    expect(replacesWords(["Mic/Aux", "Desktop Audio"])).toBe('Muted in OBS while the mixer is on: "Mic/Aux" and "Desktop Audio".');
    expect(replacesWords([])).toBeNull();
  });
});

describe("the microphone's voices and Fine-tune…", () => {
  it("has every voice, in the contract's order", () => {
    expect(VOICES.map((v) => v.id)).toEqual([...MIXER_VOICES]);
  });

  it("starts from the voice's own numbers, and a change back to them is no change", () => {
    const voice = { preset: "clear" as const, noise: true, breaths: true, fine: null };
    expect(fineOf(voice)).toEqual(MIXER_VOICE_SOUNDS.clear);
    const richer = withFine(voice, { richness: 70 });
    expect(richer).toEqual({ ...voice, fine: { ...MIXER_VOICE_SOUNDS.clear, richness: 70 } });
    expect(withFine(richer, { bassDb: 2 }).fine).toMatchObject({ richness: 70, bassDb: 2 });
    expect(withFine(richer, { richness: MIXER_VOICE_SOUNDS.clear.richness }).fine).toBeNull();
  });

  it("has a slider for each number of the contract, inside its limits, and each voice's number on it", () => {
    expect(FINE_ROWS.map((r) => r.key).sort()).toEqual(Object.keys(mixerFineSchema.shape).sort());
    for (const { key, min, max, step } of FINE_ROWS) {
      const one = mixerFineSchema.shape[key];
      expect([one.safeParse(min).success, one.safeParse(max).success, one.safeParse(min - 1).success, one.safeParse(max + 1).success], key).toEqual([
        true,
        true,
        false,
        false,
      ]);
      for (const voice of MIXER_VOICES) expect(((MIXER_VOICE_SOUNDS[voice][key] - min) / step) % 1, `${voice} ${key}`).toBe(0);
    }
  });

  it("says each number in words", () => {
    const words = (key: string, value: number): string => FINE_ROWS.find((r) => r.key === key)!.words(value);
    expect([words("lowCutHz", 0), words("lowCutHz", 90), words("gateDb", -80), words("gateDb", -55), words("bassDb", 1.5), words("bassDb", -1.5)]).toEqual([
      "Off",
      "90 Hz",
      "Off",
      "−55 dB",
      "+1.5 dB",
      "−1.5 dB",
    ]);
    expect([duckWords(35), duckWords(0)]).toEqual(["By 35%, back when you stop", "Stays as it is"]);
  });
});

describe("hearing it first", () => {
  it("says on each button what is going on, and holds the other one back", () => {
    const both = (doing: MixerState["sample"]["doing"]): string[][] =>
      (["mic", "mix"] as const).map((of) => [sampleWords(doing, of).stage, sampleWords(doing, of).label]);
    expect(both(null)).toEqual([
      ["ready", "Record 5 seconds and listen"],
      ["ready", "Preview mix"],
    ]);
    expect(both("recording-mic")).toEqual([
      ["recording", "Recording… say something"],
      ["other", "Preview mix"],
    ]);
    expect(both("playing-mic")[0]).toEqual(["playing", "Stop"]);
    expect(both("recording-mix")).toEqual([
      ["other", "Record 5 seconds and listen"],
      ["recording", "Recording what viewers hear…"],
    ]);
    expect(both("playing-mix")[1]).toEqual(["playing", "Stop"]);
  });
});

describe("choosing where a sound comes from", () => {
  const app = (name: string, playing = false) => ({ exe: `${name.toLowerCase()}.exe`, name, playing });
  const choices = {
    outputs: [],
    apps: [app("Minecraft"), app("Discord", true), app("Spotify", true), app("Chrome")],
    devices: [
      { id: "m", name: "Webcam microphone" },
      { id: "c", name: "Elgato HD60 X" },
    ],
  };

  it("offers nothing another sound has, what is playing first, capture cards before microphones", () => {
    const offered = offer(state, inOrder(choices, null));
    expect(offered.apps.map((a) => a.name)).toEqual(["Spotify", "Chrome", "Minecraft"]);
    expect(offered.devices.map((d) => d.name)).toEqual(["Elgato HD60 X", "Webcam microphone"]);
    const used = { ...state, channels: state.channels.map((c) => (c.id === "mic" ? { ...c, device: choices.devices[0]! } : c)) };
    expect(offer(used, choices).devices.map((d) => d.id)).toEqual(["c"]);
    expect(offer(state, null)).toEqual({ apps: [], devices: [] });
    // Followed on Music's Sources page: in Music by itself.
    const followed = [{ exe: "spotify.exe", name: "Spotify" }];
    const following = { ...state, channels: state.channels.map((c) => (c.kind === "music" ? { ...c, status: { ...c.status, followed } } : c)) };
    expect(offer(following, choices).apps.map((a) => a.name)).toEqual(["Minecraft", "Chrome"]);
  });

  it("while somebody is choosing, what is new goes at the end, what has gone goes, and nothing else moves", () => {
    const held = inOrder(choices, null);
    expect(held.apps.map((a) => a.name)).toEqual(["Discord", "Spotify", "Chrome", "Minecraft"]);
    const later = {
      outputs: [],
      apps: [app("Audacity", true), app("Minecraft", true), app("Chrome"), app("Discord")],
      devices: [{ id: "n", name: "AVerMedia capture" }, ...choices.devices],
    };
    const now = inOrder(later, held);
    expect(now.apps).toEqual([app("Discord"), app("Chrome"), app("Minecraft", true), app("Audacity", true)]);
    expect(now.devices.map((d) => d.id)).toEqual(["c", "m", "n"]);
    expect(inOrder(later, null).apps.map((a) => a.name)).toEqual(["Audacity", "Minecraft", "Chrome", "Discord"]);
  });

  it("calls a device a capture card only when its name says so", () => {
    expect(choices.devices.map(inputWords)).toEqual(["Another input: Webcam microphone", "A capture card: Elgato HD60 X"]);
  });

  it("takes a program by its file's name, as the contract wants it, and refuses anything else", () => {
    const picked = appFromFile("Hollow Knight.exe");
    expect(picked).toEqual({ exe: "hollow knight.exe", name: "Hollow Knight" });
    expect(mixerAppSchema.safeParse(picked).success).toBe(true);
    expect([appFromFile("notes.txt"), appFromFile("run.bat"), appFromFile(".exe"), appFromFile(`${"a".repeat(120)}.exe`)]).toEqual([null, null, null, null]);
    expect([appWords({ exe: "javaw.exe", name: "Minecraft" }), appWords({ exe: "game.exe", name: "game.exe" })]).toEqual(["Minecraft (javaw.exe)", "game.exe"]);
  });

  it("puts a pick in front once, and keeps to the limit", () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ exe: `g${i}.exe`, name: `G${i}` }));
    expect(withApp(many, { exe: "g3.exe", name: "Third" }).slice(0, 2)).toEqual([{ exe: "g3.exe", name: "Third" }, many[0]]);
    expect(withApp(many, { exe: "g3.exe", name: "Third" })).toHaveLength(30);
    expect(withApp(many, { exe: "new.exe", name: "New" })).toHaveLength(30);
  });

  it("wants a name when a sound is renamed", () => {
    expect([nameProblem("  "), nameProblem("Browser")]).toEqual(["Give it a name.", null]);
  });
});
