/**
 * The web deck's layouts (S-22) and presses (K-02 to K-04): the starting set is valid, a layout
 * that can't work says why, a press runs only what is on the deck, and buttons light from the feed.
 */
import { describe, expect, it } from "vitest";
import {
  deckButtonFor,
  deckButtonLook,
  deckButtonNeverForMods,
  deckButtonProblem,
  deckDefaults,
  deckLayoutProblem,
  deckSettingsSchema,
  newDeckPage,
  resolveDeckPress,
  type DeckPress,
  type DeckSettings,
} from "./deck.js";
import { REMOTE_PANIC_OFF } from "./panic.js";
import type { RemoteState } from "./remote-actions.js";

const state = (over: Partial<RemoteState> = {}): RemoteState => ({
  at: 0,
  stream: { live: true, startedAt: 0, viewers: 128, nextAdAt: null },
  alerts: { paused: false, held: false, heldCount: 0, soundsMuted: false },
  music: {
    playing: false,
    title: null,
    artist: null,
    streamVolume: 50,
    listenVolume: 50,
    lowered: false,
    positionSec: 0,
    durationSec: 0,
    onStream: true,
    playlist: null,
  },
  obs: { scene: "Gameplay", scenes: ["Gameplay", "BRB"], mics: [], recording: false, filters: [] },
  chat: { slowSeconds: null, followersOnly: false, subsOnly: false, emotesOnly: false, unique: false },
  shield: false,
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
  ...over,
});

describe("deck layouts", () => {
  it("starts valid on phones and tablets, each with its own columns", () => {
    const defaults = deckDefaults();
    expect(deckSettingsSchema.parse(defaults)).toEqual(defaults);
    expect(deckLayoutProblem("phone", defaults.phone)).toBeNull();
    expect(deckLayoutProblem("tablet", defaults.tablet)).toBeNull();
    expect(defaults.phone.columns).toBe(3);
    expect(defaults.tablet.columns).toBe(6);
  });

  it("says why a layout or a button can't be saved", () => {
    const d = deckDefaults();
    expect(deckLayoutProblem("phone", { ...d.phone, columns: 6 })).toBe("A phone deck has 2, 3 or 4 buttons across.");
    const music = { ...newDeckPage("music", "m2"), buttons: [deckButtonFor("alerts.pause")] };
    expect(deckLayoutProblem("phone", { ...d.phone, pages: [...d.phone.pages, music] })).toContain("shows the music, not buttons");
    // An ad always asks first; a scene button needs its scene; a saved poll needs two choices.
    expect(deckButtonProblem({ ...deckButtonFor("twitch.ad", { value: 90 }), askFirst: false })).toBe("It always asks before it runs.");
    expect(deckButtonProblem(deckButtonFor("obs.scene"))).not.toBeNull();
    expect(deckButtonProblem(deckButtonFor("obs.scene", { target: "BRB" }, "BRB"))).toBeNull();
    expect(
      deckButtonProblem(deckButtonFor("polls.start", { poll: { question: "Which map?", choices: ["Docks", ""], seconds: 60, pointsPerVote: null } })),
    ).not.toBeNull();
    expect(deckButtonProblem(deckButtonFor("music.stream-volume"))).toBeNull();
    expect(deckButtonFor("counters.add", { target: "deaths" }, "Deaths").label).toBe("Deaths +");
  });
});

describe("deck presses", () => {
  const settings: DeckSettings = deckDefaults();
  /** A press on a button of the phone's main page, saying what it showed. */
  const onMain = (slot: number, over: Partial<DeckPress> = {}): DeckPress => {
    const button = settings.phone.pages[0]!.buttons[slot]!;
    return { form: "phone", page: "main", slot, shown: { action: button.action, input: button.input }, ...over };
  };

  it("runs the button at that place with the button's own input, never the device's", () => {
    expect(resolveDeckPress(settings, onMain(0, { on: true }))).toEqual({ ok: true, call: { action: "alerts.pause", input: {}, on: true } });
    expect(resolveDeckPress(settings, onMain(3, { confirmed: true }))).toEqual({
      ok: true,
      call: { action: "twitch.ad", input: { value: 90 }, confirmed: true },
    });
    // A level only reaches a slider; a button's own value stays.
    expect(resolveDeckPress(settings, onMain(3, { value: 5, confirmed: true }))).toMatchObject({ call: { input: { value: 90 } } });
  });

  it("refuses a press on a button that has changed since the device showed it, and keeps Ask before running itself", () => {
    // Slot 0 was a scene when the phone drew it; now it pauses alerts.
    const changed = { ok: false, reason: "The deck has changed. Look at it, then press again." };
    expect(resolveDeckPress(settings, onMain(0, { shown: { action: "obs.scene", input: { target: "BRB" } } }))).toEqual(changed);
    expect(resolveDeckPress(settings, onMain(3, { shown: { action: "twitch.ad", input: { value: 30 } }, confirmed: true }))).toEqual(changed);
    // A page from before presses said what was shown.
    expect(resolveDeckPress(settings, { form: "phone", page: "main", slot: 0 })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Reload") as string,
    });
    const asking: DeckSettings = deckDefaults();
    asking.phone.pages[0]!.buttons[1]!.askFirst = true;
    expect(resolveDeckPress(asking, onMain(1))).toEqual({ ok: false, reason: '"Skip alert" asks before it runs.', needsConfirm: true });
    expect(resolveDeckPress(asking, onMain(1, { confirmed: true }))).toMatchObject({ ok: true });
    // Letting go always gets through, even when the button held has gone.
    const letGo: DeckPress = { form: "phone", page: "gone", slot: 2, shown: { action: "music.lower", input: {} }, down: false };
    expect(resolveDeckPress(settings, letGo)).toEqual({ ok: true, call: { action: "music.lower", input: {}, down: false } });
  });

  it("refuses a place with no button, another page's controls, and a press that names nothing", () => {
    expect(resolveDeckPress(settings, { form: "phone", page: "main", slot: 40 })).toMatchObject({ ok: false });
    expect(resolveDeckPress(settings, { form: "phone", page: "gone", slot: 0 })).toMatchObject({ ok: false });
    // The phone's main page has no scenes or sliders; its scenes page has, and its music page has the transport.
    expect(resolveDeckPress(settings, { form: "phone", page: "main", control: "obs.scene", target: "BRB" })).toMatchObject({ ok: false });
    expect(resolveDeckPress(settings, { form: "phone", page: "main", control: "music.stream-volume", value: 80 })).toMatchObject({ ok: false });
    expect(resolveDeckPress(settings, { form: "phone", page: "scenes", control: "obs.scene", target: "BRB" })).toEqual({
      ok: true,
      call: { action: "obs.scene", input: { target: "BRB" } },
    });
    expect(resolveDeckPress(settings, { form: "phone", page: "music", control: "music.stream-volume", value: 80 })).toEqual({
      ok: true,
      call: { action: "music.stream-volume", input: { value: 80 } },
    });
    // Decision 81: the music page has the mixer's sounds, each named by the device from what it was shown.
    expect(resolveDeckPress(settings, { form: "phone", page: "music", control: "mixer.volume", target: "game", value: 30 })).toEqual({
      ok: true,
      call: { action: "mixer.volume", input: { target: "game", value: 30 } },
    });
    expect(resolveDeckPress(settings, { form: "phone", page: "music", control: "mixer.ears-mute", target: "mic", on: true })).toEqual({
      ok: true,
      call: { action: "mixer.ears-mute", input: { target: "mic" }, on: true },
    });
    expect(resolveDeckPress(settings, { form: "phone", page: "main", control: "mixer.mute", target: "mic" })).toMatchObject({ ok: false });
    expect(resolveDeckPress(settings, { form: "phone", page: "scenes", control: "music.next" })).toMatchObject({ ok: false });
    expect(resolveDeckPress(settings, { form: "phone", page: "main" })).toMatchObject({ ok: false });
  });
});

describe("how a button looks", () => {
  it("lights from the feed, says why, and shows a counter's count", () => {
    expect(deckButtonLook(deckButtonFor("alerts.pause"), state({ alerts: { paused: true, held: false, heldCount: 0, soundsMuted: false } }))).toEqual({
      lit: true,
      note: "Paused",
    });
    expect(deckButtonLook(deckButtonFor("shield.toggle"), state({ shield: true }))).toEqual({ lit: true, note: "On" });
    expect(deckButtonLook({ ...deckButtonFor("shield.toggle"), showState: false }, state({ shield: true }))).toEqual({ lit: false, note: null });
    expect(deckButtonLook(deckButtonFor("obs.scene", { target: "Gameplay" }), state())).toEqual({ lit: true, note: "Live now" });
    expect(deckButtonLook(deckButtonFor("counters.add", { target: "deaths" }), state())).toEqual({ lit: false, note: "12" });
    expect(deckButtonLook(deckButtonFor("alerts.pause"), null)).toEqual({ lit: false, note: null });
  });

  it("shows a sound of the mixer's: its volume, Mute lit while muted, and dark while the mixer is off (decision 81)", () => {
    const channels = [
      { id: "mic", name: "Microphone", icon: "mic", volume: 80, muted: true, ears: { volume: 60, muted: true } },
      { id: "game", name: "Game", icon: "monitor", volume: 64, muted: false, ears: { volume: 85, muted: false } },
    ];
    const mute = deckButtonFor("mixer.mute", { target: "mic" }, "Microphone");
    const louder = deckButtonFor("mixer.louder", { target: "game" }, "Game");
    const forMe = deckButtonFor("mixer.ears-louder", { target: "game" }, "Game");
    expect([mute.label, mute.icon, louder.label]).toEqual(["Mute Microphone", "micoff", "Game louder"]);
    expect([forMe.label, forMe.icon]).toEqual(["Game louder for me", "headphones"]);
    // However long its name is, a button for the headphones still says so.
    expect(deckButtonFor("mixer.ears-mute", { target: "app-1" }, "A very long name for a program").label).toMatch(/^Mute A very.* for me$/);
    expect(deckButtonFor("mixer.mute", { target: "game" }, "Game").icon).toBe("volumeoff");
    expect(deckButtonFor("mixer.volume", { target: "game" }, "Game")).toMatchObject({ label: "Game", icon: "sliders" });
    const on = state({ mixer: { on: true, channels } });
    expect(deckButtonLook(mute, on)).toEqual({ lit: true, note: "Muted" });
    expect(deckButtonLook(louder, on)).toEqual({ lit: false, note: "64%" });
    expect(deckButtonLook(forMe, on)).toEqual({ lit: false, note: "85%" });
    expect(deckButtonLook(deckButtonFor("mixer.mute", { target: "gone" }), on)).toEqual({ lit: false, note: "Taken out" });
    expect(deckButtonLook(mute, state({ mixer: { on: false, channels } }))).toEqual({ lit: false, note: "Mixer is off" });
    expect(deckButtonLook(mute, state())).toEqual({ lit: false, note: null });
    expect(deckButtonProblem(deckButtonFor("mixer.mute"))).toBe('"Mute a sound" needs a sound chosen.');
    expect(deckButtonNeverForMods(mute)).toBe("The mixer is never for mods.");
  });

  it("shows the part of the show that is on, and how long it has left", () => {
    const show = { name: "Friday", part: "Gameplay", number: 2, parts: 4, startedAt: 0, partStartedAt: 0, partEndsAt: 600_000, movesOn: false };
    const next = (now?: number) => deckButtonLook(deckButtonFor("shows.next"), state({ show }), now);
    expect(next()).toEqual({ lit: false, note: "10m left" });
    expect(next(590_000).note).toBe("1m left");
    expect(next(630_000).note).toBe("Time's up");
    expect(next(730_000).note).toBe("2m over");
    expect(deckButtonLook(deckButtonFor("shows.next"), state({ show: { ...show, partEndsAt: null } })).note).toBeNull();
    expect(deckButtonLook(deckButtonFor("shows.start-end"), state({ show }))).toEqual({ lit: true, note: "Gameplay" });
    expect(deckButtonLook(deckButtonFor("shows.start-end"), state())).toEqual({ lit: false, note: null });
    expect(deckButtonFor("shows.back").icon).toBe("left");
  });
});
