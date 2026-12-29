/** D-45, S-42 and S-48 as the windows draw them. */
import { NOTICE_EVENTS, WARNINGS_STARTING_SETTINGS, type NotificationPrefs, type StreamStats, type WarningsState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { adWarning } from "../dashboard/stream-stats-format.js";
import {
  adBreaksWords,
  adsPlayingLook,
  micWords,
  minutesFrom,
  noticesWords,
  ownWarningLooks,
  pillCount,
  voiceLook,
  voiceToPlay,
  warningsPartOf,
  withWaitingScene,
} from "./warnings-format.js";

const STATE: WarningsState = {
  settings: WARNINGS_STARTING_SETTINGS,
  items: [
    {
      code: "waiting-scene",
      title: '"Be right back" has been up for 10 minutes',
      text: "Viewers are still waiting.",
      since: 1,
      scene: "Be right back",
      back: "Gameplay",
    },
    { code: "mic-silent", title: "Your microphone has gone silent", text: "OBS has heard nothing.", since: 1, mic: "Mic/Aux" },
  ],
  off: [],
  cleared: null,
  quietUntil: null,
  on: ["mic-silent", "waiting-scene"],
  found: ["Be right back"],
  voice: { name: "Stuart Bell", device: null },
  count: 2,
  ads: { playing: null, problem: null, stuck: null },
};

describe("the warnings on the dashboard (D-45, S-48)", () => {
  it("draws the Core's own warnings with their buttons, and counts them in the top bar", () => {
    const looks = ownWarningLooks(STATE);
    expect(looks.map((l) => [l.code, l.tone, l.icon, l.action, l.back])).toEqual([
      ["waiting-scene", "warn", "clock", "waiting", "Gameplay"],
      ["mic-silent", "bad", "micoff", "quiet", undefined],
    ]);
    expect(pillCount(["warn"])).toEqual({ label: "1 to look at", tone: "warn" });
    expect(pillCount(["warn", "bad"])).toEqual({ label: "1 problem", tone: "bad" });
    expect(pillCount([])).toBeNull();
  });

  it("says how long the ads have left, and tells of an ad as long before as S-48 says", () => {
    expect(adsPlayingLook({ endsAt: 73_000, scene: "Be right back", back: "Gameplay" }, 1_000)).toEqual({
      title: "Ads are playing, 1:12 left",
      text: 'Viewers see "Be right back". You go back to Gameplay by yourself.',
    });
    expect(adsPlayingLook({ endsAt: 1_000, scene: "x", back: "y" }, 1_000)).toBeNull();
    const stats = { ads: { nextAdAt: 100_000 + 110_000, breakEndsAt: null, durationSeconds: 90, snoozeCount: 1 } } as unknown as StreamStats;
    expect(adWarning(stats, true, 100_000)).toBeNull();
    expect(adWarning(stats, true, 100_000, 120)?.title).toBe("An ad starts in 2 minutes");
    expect(adWarning(stats, true, 100_000 + 90_000, 30)?.title).toBe("An ad starts in 20 seconds");
  });

  it("plays a voice once, in the window it is for, only while it is fresh", () => {
    const voice = { id: "v1", asset: "a", window: "dashboard" as const, device: "Headphones", at: 1_000 };
    expect(voiceToPlay(voice, "dashboard", new Set(), 2_000)).toBe(voice);
    expect(voiceToPlay(voice, "studio", new Set(), 2_000)).toBeNull();
    expect(voiceToPlay(voice, "dashboard", new Set(["v1"]), 2_000)).toBeNull();
    expect(voiceToPlay(voice, "dashboard", new Set(), 60_000)).toBeNull();
  });
});

describe("S-42's settings", () => {
  it("keeps the scenes found as chosen at the first change", () => {
    const added = withWaitingScene(WARNINGS_STARTING_SETTINGS, ["Be right back"], "Chat", true);
    expect(added.waitingScene.scenes).toEqual(["Be right back", "Chat"]);
    expect(withWaitingScene(added, [], "Be right back", false).waitingScene.scenes).toEqual(["Chat"]);
  });

  it("takes whole minutes within the limits", () => {
    expect(minutesFrom(" 12 ", { min: 1, max: 60 })).toBe(12);
    expect(minutesFrom("0", { min: 1, max: 60 })).toBeNull();
    expect(minutesFrom("2.5", { min: 1, max: 60 })).toBeNull();
    expect(minutesFrom("", { min: 1, max: 60 })).toBeNull();
  });
});

describe("S-42's voice line (WARN4-1, WARN4-10)", () => {
  it("says what stops the voice being heard, and never offers the default device", () => {
    expect(voiceLook({ name: null, device: "Headphones" }, false, null)).toEqual({
      text: "No Read aloud voice yet",
      missing: true,
      link: { href: "#read-aloud", label: "Choose a voice" },
      canTurnOn: false,
    });
    expect(voiceLook({ name: "Stuart Bell", device: null }, true, ["Headphones"])).toEqual({
      text: "Quiet until you choose a Listen sound device, so it is never on stream",
      missing: true,
      link: { href: "#music/routing", label: "Choose one" },
      canTurnOn: true,
    });
    expect(voiceLook({ name: "Stuart Bell", device: null }, false, null).text).toBe("Needs a Listen sound device, so it is never on stream");
    expect(voiceLook({ name: "Stuart Bell", device: "Headphones" }, true, ["Speakers"])).toMatchObject({
      text: `"Headphones" isn't plugged in, so the voice is quiet`,
      missing: true,
    });
    expect(voiceLook({ name: "Stuart Bell", device: "Headphones" }, true, ["Headphones"])).toEqual({
      text: 'Stuart Bell, on "Headphones", while a ShowSteward window is open. Never in OBS',
      missing: false,
      link: null,
      canTurnOn: true,
    });
  });
});

describe("S-42's microphone and ad break rows (UX-130, UX-070)", () => {
  it("names the microphone the pre-show check chose, or found", () => {
    expect(micWords("Mic/Aux", "Desk mic")).toBe("Listens to Mic/Aux, chosen in the pre-show check.");
    expect(micWords(null, "Mic/Aux")).toBe("Listens to Mic/Aux, found by the pre-show check.");
    expect(micWords(null, null)).toBe("No microphone found in OBS yet. Choose one in the pre-show check.");
  });

  it("says what the folded Ad breaks row is set to do", () => {
    const ads = WARNINGS_STARTING_SETTINGS.ads;
    expect(adBreaksWords(ads)).toBe("Tells you 1 minute before. Doesn't switch scene.");
    expect(adBreaksWords({ ...ads, switchScene: true })).toBe("Tells you 1 minute before. Switches scene once one is chosen.");
    expect(adBreaksWords({ ...ads, switchScene: true, scene: "Be Right Back", tellBefore: 120 })).toBe(
      "Tells you 2 minutes before. Switches to Be Right Back.",
    );
    const gone = { ...ads, switchScene: true, scene: "Be Right Back" };
    expect(adBreaksWords(gone, ["Gameplay"])).toBe('Tells you 1 minute before. Can\'t switch: there is no "Be Right Back" in OBS now.');
    expect(adBreaksWords(gone, ["Gameplay", "Be Right Back"])).toBe("Tells you 1 minute before. Switches to Be Right Back.");
  });

  it("counts what the folded Other messages show, without stream problems, which this page tells its own way", () => {
    const on = { app: true, system: true, sound: true };
    const off = { app: false, system: false, sound: false };
    const events = Object.fromEntries(NOTICE_EVENTS.map((event) => [event, event === "stream-problems" ? on : off])) as NotificationPrefs["events"];
    expect(noticesWords({ events, quietWhileLive: true }, "Windows")).toBe("0 shown in the app, 0 by Windows, 0 with a sound");
    const some = { ...events, raids: { ...on, system: false }, donations: { ...off, app: true } };
    expect(noticesWords({ events: some, quietWhileLive: true }, "macOS")).toBe("2 shown in the app, 0 by macOS, 1 with a sound");
  });

  it("opens the part a link names, and nothing for any other address", () => {
    expect(["#warnings/ad-breaks", "#warnings/notifications", "#warnings", "#warnings/else"].map(warningsPartOf)).toEqual([
      "ad-breaks",
      "notifications",
      null,
      null,
    ]);
  });
});
