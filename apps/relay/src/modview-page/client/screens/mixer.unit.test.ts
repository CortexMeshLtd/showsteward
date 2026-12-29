/** MV-20 (decision 88): the mixer in Live controls, and MV-13's blocked words behind "Show them". */
import { describe, expect, it } from "vitest";
import { all, buttonNamed, buttons, enabled, page, useFakeDom, words, type FakeElement } from "../fake-dom.js";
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
const labelled = (root: FakeElement, name: string): FakeElement => buttons(root).find((b) => b.getAttribute("aria-label") === name)!;
/** Every answer that is ready has been taken in: one turn of the event loop. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("the mixer in Live controls", () => {
  it("has a volume and a mute for each sound, and one slider for the music", async () => {
    const p = live(["live.mixer", "live.music"], [sound("game", "Minecraft"), sound("music", "Music")]);
    expect(words(p.now())).toContain("2 sounds");
    expect(sliders(p.now())).toEqual(["Minecraft: volume on stream", "Music: volume on stream"]);
    const slider = all(p.now(), (e) => e.dataset.key === "live.mixer.game")[0]!;
    for (const value of ["50", "40"]) for (const heard of slider.listeners.get("input")!) heard({ target: { value } });
    for (const heard of slider.listeners.get("change")!) heard({ target: { value: "40" } });
    labelled(p.now(), "Mute Minecraft").click();
    await settled();
    expect(p.acted).toEqual([
      { type: "mixer.volume", soundId: "game", percent: 40 },
      { type: "mixer.mute", soundId: "game", muted: true },
    ]);
    // Shown at once, before the next view: muted, at 40, and pressed again it is unmuted.
    expect(words(p.now())).toContain("Muted");
    expect(all(p.now(), (e) => e.dataset.key === "live.mixer.game")[0]!.value).toBe("40");
    labelled(p.now(), "Mute Minecraft").click();
    expect(p.acted.at(-1)).toEqual({ type: "mixer.mute", soundId: "game", muted: false });
  });

  it("asks before a silent microphone is heard, by its button or its mute, and waits for the answer", async () => {
    const mic = (more: object) => [sound("mic", "Microphone", { muted: true, mustAsk: true, ...more })];
    const p = live(["live.mixer"], mic({}));
    expect(sliders(p.now())).toEqual([]);
    buttonNamed(p.now(), "Ask to unmute").click();
    await settled();
    expect(p.acted).toEqual([{ type: "mixer.askUnmute", soundId: "mic" }]);
    expect(words(p.now())).toContain("Waiting for comedymonkey to say yes on their PC");
    expect(enabled(labelled(p.now(), "Mute Microphone"))).toBe(false);
    const again = live(["live.mixer"], mic({ asked: "not-now" }));
    expect(words(again.now())).toContain("comedymonkey said not now");
    labelled(again.now(), "Mute Microphone").click();
    expect(again.acted).toEqual([{ type: "mixer.askUnmute", soundId: "mic" }]);
  });

  it("isn't there without the tick or with the mixer off, and the music has its slider back", () => {
    for (const p of [live(["live.music"], [sound("music", "Music")]), live(["live.mixer", "live.music"], null)]) {
      expect(words(p.now())).not.toContain("Mixer");
      expect(sliders(p.now())).toEqual(["The volume on stream"]);
    }
    // Music kept out of the scene on air has no row, so its panel keeps the slider.
    expect(sliders(live(["live.mixer", "live.music"], [sound("game", "Minecraft")]).now())).toEqual(["Minecraft: volume on stream", "The volume on stream"]);
  });
});

describe("blocked words", () => {
  it("says how many there are, and shows them only when asked", () => {
    const list = [
      { id: "1", word: "badword" },
      { id: "2", word: "worse" },
    ];
    const p = page(filtersScreen, ["chat.blockedWords"], { filters: { view: "filters", caught: [], blockedWords: list, familyFriendly: false } });
    expect(words(p.now())).toContain("2 blocked words and phrases");
    expect(words(p.now())).not.toContain("badword");
    buttonNamed(p.now(), "Show them").click();
    expect(words(p.now())).toContain("badword");
    labelled(p.now(), "Take away worse").click();
    expect(p.acted).toEqual([{ type: "blockedWords.remove", id: "2" }]);
    buttonNamed(p.now(), "Hide them").click();
    expect(words(p.now())).not.toContain("badword");
  });
});
