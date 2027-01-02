/**
 * The web deck's layouts (S-22) and presses (K-02 to K-04): the starting set is valid, a layout
 * that can't work says why, a press runs only what is on the deck, and buttons light from the feed.
 */
import { describe, expect, it } from "vitest";
import {
  deckButtonFor,
  deckButtonLook,
  deckButtonProblem,
  deckDefaults,
  deckLayoutProblem,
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
  it("says why a page of music with buttons, or a poll with one choice, can't be saved", () => {
    const d = deckDefaults();
    expect(deckLayoutProblem("phone", { ...d.phone, columns: 6 })).toBe("A phone deck has 2, 3 or 4 buttons across.");
    const music = { ...newDeckPage("music", "m2"), buttons: [deckButtonFor("alerts.pause")] };
    expect(deckLayoutProblem("phone", { ...d.phone, pages: [...d.phone.pages, music] })).toContain("shows the music, not buttons");
    expect(deckButtonProblem(deckButtonFor("obs.scene"))).not.toBeNull();
    expect(
      deckButtonProblem(deckButtonFor("polls.start", { poll: { question: "Which map?", choices: ["Docks", ""], seconds: 60, pointsPerVote: null } })),
    ).toBe("A poll needs at least 2 choices.");
    // A slider gets its level from the finger, not from the button.
    expect(deckButtonProblem(deckButtonFor("music.stream-volume"))).toBeNull();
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
    expect(resolveDeckPress(settings, onMain(3, { value: 5, confirmed: true }))).toEqual({
      ok: true,
      call: { action: "twitch.ad", input: { value: 90 }, confirmed: true },
    });
  });

  it("asks before it runs a button that I said should ask", () => {
    const asking = deckDefaults();
    asking.phone.pages[0]!.buttons[1]!.askFirst = true;
    expect(resolveDeckPress(asking, onMain(1))).toEqual({ ok: false, reason: '"Skip alert" asks before it runs.', needsConfirm: true });
    expect(resolveDeckPress(asking, onMain(1, { confirmed: true }))).toMatchObject({ ok: true });
  });

  it("refuses a press that doesn't say what the button showed, or changed only its number, and lets go of what has gone", () => {
    const changed = { ok: false, reason: "The deck has changed. Look at it, then press again." };
    expect(resolveDeckPress(settings, onMain(3, { shown: { action: "twitch.ad", input: { value: 30 } }, confirmed: true }))).toEqual(changed);
    // A page from before presses said what was shown.
    expect(resolveDeckPress(settings, { form: "phone", page: "main", slot: 0 })).toMatchObject({
      ok: false,
      reason: expect.stringContaining("Reload") as string,
    });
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
  it("stays dark when I said it shouldn't show whether it is on", () => {
    expect(deckButtonLook({ ...deckButtonFor("shield.toggle"), showState: false }, state({ shield: true }))).toEqual({ lit: false, note: null });
  });

  it("keeps 'for me' however long the sound's name, and says when it was taken out or the mixer is off (decision 81)", () => {
    const channels = [{ id: "mic", name: "Microphone", icon: "mic", volume: 80, muted: true, ears: { volume: 60, muted: true } }];
    const mute = deckButtonFor("mixer.mute", { target: "mic" }, "Microphone");
    expect(deckButtonFor("mixer.ears-mute", { target: "app-1" }, "A very long name for a program").label).toMatch(/^Mute A very.* for me$/);
    const on = state({ mixer: { on: true, channels } });
    expect(deckButtonLook(mute, on)).toEqual({ lit: true, note: "Muted" });
    expect(deckButtonLook(deckButtonFor("mixer.ears-louder", { target: "mic" }), on).note).toBe("Muted");
    expect(deckButtonLook(deckButtonFor("mixer.mute", { target: "gone" }), on)).toEqual({ lit: false, note: "Taken out" });
    expect(deckButtonLook(mute, state({ mixer: { on: false, channels } }))).toEqual({ lit: false, note: "Mixer is off" });
    expect(deckButtonProblem(deckButtonFor("mixer.mute"))).toBe('"Mute a sound" needs a sound chosen.');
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
