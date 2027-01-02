/** MV-20 (decision 88): the mixer in Live controls, and MV-13's blocked words behind "Show them". */
import { describe, expect, it } from "vitest";
import { all, buttonNamed, buttons, page, useFakeDom, words, type FakeElement } from "../fake-dom.js";
import { filtersScreen } from "./filters.js";
import { liveScreen } from "./live.js";

useFakeDom();

const sound = (id: string, name: string, more: object = {}): object => ({
  id,
  name,
  icon: "bell",
  volume: 70,
  muted: false,
  mustAsk: false,
  asked: null,
  ...more,
});
const LIVE = {
  view: "live",
  alerts: { playing: null, waiting: 0, paused: false, lastEntryId: null },
  readAloud: { reading: null, paused: false },
  music: { title: "Lantern Light", detail: "", playing: true, positionSeconds: 1, lengthSeconds: 9, volume: 60 },
  counters: [],
  show: null,
  panic: { on: false, by: null },
};
const live = (ticks: string[], sounds: object[] | null) =>
  page(liveScreen, ticks, { live: structuredClone({ ...LIVE, ...(sounds ? { mixer: { sounds } } : {}) }) });
const sliders = (root: FakeElement): (string | null)[] => all(root, (e) => e.getAttribute("type") === "range").map((e) => e.getAttribute("aria-label"));

describe("blocked words", () => {
  it("are shown only when asked for, and taken away one by one", () => {
    const blockedWords = [
      { id: "1", word: "badword" },
      { id: "2", word: "worse" },
    ];
    const p = page(filtersScreen, ["chat.blockedWords"], { filters: { view: "filters", caught: [], blockedWords, familyFriendly: false } });
    expect(words(p.now())).not.toContain("badword");
    buttonNamed(p.now(), "Show them").click();
    buttons(p.now())
      .find((b) => b.getAttribute("aria-label") === "Take away worse")!
      .click();
    expect(p.acted).toEqual([{ type: "blockedWords.remove", id: "2" }]);
  });
});

describe("the mixer in Live controls", () => {
  it("asks before a silent microphone is heard, by its button or its mute, and says what became of it", async () => {
    const mic = (more: object) => live(["live.mixer"], [sound("mic", "Microphone", { muted: true, mustAsk: true, ...more })]);
    const p = mic({});
    expect(sliders(p.now())).toEqual([]);
    buttonNamed(p.now(), "Ask to unmute").click();
    await new Promise((resolve) => setImmediate(resolve));
    expect(words(p.now())).toContain("Waiting for comedymonkey to say yes on their PC");
    const again = mic({ asked: "not-now" });
    expect(words(again.now())).toContain("comedymonkey said not now");
    buttons(again.now())
      .find((b) => b.getAttribute("aria-label") === "Mute Microphone")!
      .click();
    expect([p.acted, again.acted]).toEqual(Array(2).fill([{ type: "mixer.askUnmute", soundId: "mic" }]));
  });

  it("sends the volume a slider is let go at", () => {
    const p = live(["live.mixer"], [sound("game", "Minecraft")]);
    const slider = all(p.now(), (e) => e.dataset.key === "live.mixer.game")[0]!;
    for (const [type, value] of Object.entries({ input: "50", change: "40" })) for (const heard of slider.listeners.get(type)!) heard({ target: { value } });
    expect(p.acted).toEqual([{ type: "mixer.volume", soundId: "game", percent: 40 }]);
  });

  it("leaves the music its own slider while the scene on air has none of it", () => {
    expect(sliders(live(["live.mixer", "live.music"], [sound("game", "Minecraft")]).now())).toEqual(["Minecraft: volume on stream", "The volume on stream"]);
  });
});
