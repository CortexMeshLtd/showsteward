import { deckButtonFor, deckDefaults, REMOTE_PANIC_OFF, type RemoteState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  buttonPress,
  codeDigits,
  confirmWording,
  deckForm,
  feedIsDead,
  formatCountdown,
  formatElapsed,
  giveawayButtonLook,
  homeScreenPairsAgain,
  keepPage,
  pairSecret,
  pressedWords,
  shortNote,
  showModNote,
  showSideStrip,
  swipePage,
  trackPosition,
  trimEmpties,
} from "./deck-format.js";

const state = (patch: Partial<RemoteState["stream"]> = {}): RemoteState => ({
  at: 1_000_000,
  stream: { live: true, startedAt: 0, viewers: 128, nextAdAt: null, ...patch },
  alerts: { paused: false, held: false, heldCount: 0, soundsMuted: false },
  music: {
    playing: true,
    title: "Paperweight Waltz",
    artist: "Hold Music Heroes",
    streamVolume: 62,
    listenVolume: 40,
    lowered: false,
    positionSec: 84,
    durationSec: 221,
    onStream: true,
    playlist: null,
  },
  obs: null,
  chat: null,
  shield: null,
  panic: REMOTE_PANIC_OFF,
  show: null,
  poll: null,
  prediction: null,
  readingAloud: false,
  readAloudPaused: false,
  overlay: null,
  counters: [],
  warnings: { count: 0, first: null },
  giveaway: null,
  mixer: null,
});

describe("the link to the PC", () => {
  it("takes a silent feed as a dead one, sooner when the page has just been looked at again", () => {
    expect(feedIsDead(true, 25_000, false)).toBe(false);
    expect(feedIsDead(true, 31_000, false)).toBe(true);
    expect(feedIsDead(true, 5_000, true)).toBe(false);
    expect(feedIsDead(true, 25_000, true)).toBe(true);
    expect(feedIsDead(false, 5_000, false)).toBe(false);
    expect(feedIsDead(false, 11_000, false)).toBe(true);
  });

  it("sends what a button showed, and for a toggle the other way", () => {
    const pause = deckButtonFor("alerts.pause");
    const shown = { action: "alerts.pause", input: {} };
    expect(buttonPress("main", 0, pause, state())).toEqual({ page: "main", slot: 0, shown, on: true });
    expect(buttonPress("main", 0, pause, null)).toEqual({ page: "main", slot: 0, shown });
    expect(buttonPress("main", 1, deckButtonFor("twitch.clip"), state())).not.toHaveProperty("on");
  });

  it("knows an iPhone or iPad, whose home screen copy pairs on its own", () => {
    expect(homeScreenPairsAgain("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", 5)).toBe(true);
    expect(homeScreenPairsAgain("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true);
    expect(homeScreenPairsAgain("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe(false);
    expect(homeScreenPairsAgain("Mozilla/5.0 (Linux; Android 14; Pixel 8)", 5)).toBe(false);
  });
});

describe("the deck's form and side strip", () => {
  it("is a tablet when the shorter side is at least 600 px, in either orientation", () => {
    expect(deckForm(390, 844)).toBe("phone");
    expect(deckForm(844, 390)).toBe("phone");
    expect(deckForm(820, 1180)).toBe("tablet");
    expect(deckForm(1180, 600)).toBe("tablet");
    expect(deckForm(1180, 599)).toBe("phone");
  });

  it("shows K-03's chat and events strip only on a tablet in landscape wide enough", () => {
    expect(showSideStrip("tablet", 1180, 820)).toBe(true);
    expect(showSideStrip("tablet", 820, 1180)).toBe(false);
    expect(showSideStrip("tablet", 880, 640)).toBe(false);
    expect(showSideStrip("phone", 1000, 500)).toBe(false);
  });
});

describe("times", () => {
  it("shows the time live as h:mm:ss, and countdowns as m:ss (h:mm:ss past an hour), never below zero", () => {
    expect(formatElapsed((1 * 3600 + 42 * 60 + 7) * 1000)).toBe("1:42:07");
    expect(formatElapsed(309_000)).toBe("0:05:09");
    expect(formatElapsed(-5000)).toBe("0:00:00");
    expect(formatCountdown(760_000)).toBe("12:40");
    expect(formatCountdown(76_200)).toBe("1:17");
    expect(formatCountdown(3_725_000)).toBe("1:02:05");
    expect(formatCountdown(-1)).toBe("0:00");
  });

  it("moves a playing track on from the state's time, and holds a paused one, up to its length", () => {
    const music = state().music;
    expect(trackPosition(music, 1000, 4000)).toBe(87);
    expect(trackPosition({ ...music, playing: false }, 1000, 4000)).toBe(84);
    expect(trackPosition(music, 0, 10_000_000)).toBe(221);
  });
});

describe("the grid and its pages", () => {
  it("keeps empty places inside a page as blank space but drops the trailing ones", () => {
    const a = deckButtonFor("alerts.pause");
    expect(trimEmpties([a, null, a, null, null])).toEqual([a, null, a]);
    expect(trimEmpties([null, null])).toEqual([]);
  });

  it("puts K-02's mod note under a page of moderation keys, not under Main with Slow mode among the rest", () => {
    const [main, scenes, , mod] = deckDefaults().phone.pages;
    expect(showModNote(mod!)).toBe(true);
    expect(showModNote(main!)).toBe(false);
    expect(showModNote(deckDefaults().tablet.pages[0]!)).toBe(false);
    expect(showModNote(scenes!)).toBe(false);
    expect(showModNote({ ...main!, buttons: [deckButtonFor("chat.slow"), null, deckButtonFor("shield.toggle")] })).toBe(true);
  });

  it("changes page on a sideways swipe, not on a short or mostly vertical one, and stops at the ends", () => {
    expect(swipePage(0, 4, -120, 10)).toBe(1);
    expect(swipePage(1, 4, 120, 10)).toBe(0);
    expect(swipePage(0, 4, 120, 0)).toBe(0);
    expect(swipePage(3, 4, -120, 0)).toBe(3);
    expect(swipePage(1, 4, -40, 0)).toBe(1);
    expect(swipePage(1, 4, -90, 80)).toBe(1);
  });

  it("stays on the same page when the layout changes, or goes to the first when it has gone", () => {
    const pages = deckDefaults().phone.pages;
    expect(keepPage(pages, "music")).toBe(2);
    expect(keepPage(pages, "gone")).toBe(0);
    expect(keepPage(pages, null)).toBe(0);
  });
});

describe("what a key asks and says", () => {
  it("asks about an ad in K-02's words, with when the next one was due", () => {
    const ad = deckButtonFor("twitch.ad", { value: 90 });
    expect(confirmWording(ad, state({ nextAdAt: 1_760_000 }), 1_000_000)).toEqual({
      title: "Run a 90 second ad now?",
      body: "Viewers see it straight away. The next ad was due in 12:40.",
      run: "Run ad",
    });
    expect(confirmWording(ad, state(), 1_000_000).body).toBe("Viewers see it straight away.");
    expect(confirmWording({ ...deckButtonFor("twitch.clip"), askFirst: true }, null, 0)).toEqual({ title: 'Run "Clip" now?', body: null, run: "Run" });
  });

  it("keeps a short failure as the key's note, and a long one as Not done", () => {
    expect(shortNote("OBS is not connected.")).toBe("OBS is not connected");
    expect(shortNote("The chat modes aren't known yet. Connect Twitch first.")).toBe("Not done");
  });
});

describe("K-02: what a pressed key says", () => {
  it("says each action in its own words, a toggle the way it goes, and an overlay key set to one way that way", () => {
    const clip = deckButtonFor("twitch.clip", {});
    expect(pressedWords(buttonPress("main", 0, clip, null))).toEqual({ pressing: "Saving…", done: "Asked for" });
    expect(pressedWords(buttonPress("main", 1, deckButtonFor("twitch.marker", {}), null))).toEqual({ pressing: "Adding…", done: "Added" });
    const pause = deckButtonFor("alerts.pause", {});
    expect(pressedWords(buttonPress("main", 2, pause, state()))?.done).toBe("Paused");
    expect(pressedWords(buttonPress("main", 2, pause, null))?.done).toBe("Done");
    const hide = deckButtonFor("overlay.widget", { target: "chat", show: false });
    expect(pressedWords({ ...buttonPress("main", 3, hide, null), on: true })?.done).toBe("Hidden");
    expect(pressedWords({ page: "main", control: "obs.scene", target: "BRB" })?.done).toBe("Live now");
  });
});

describe("S-22-giveaways: what the giveaway buttons show (decision 68)", () => {
  const run = deckButtonFor("giveaways.run", { target: "gv-elden01" }, "Elden Ring key");
  const open = { giveaway: "gv-elden01", phase: "open" as const, count: 214, endsAt: 1_000 + 192_000, claimUntil: null };
  it("shows the count and time left on the open giveaway's Run and on Close entries", () => {
    expect(giveawayButtonLook(run, open, 1_000)).toEqual({ lit: true, note: "214 in · 3:12 left" });
    expect(giveawayButtonLook(run, { ...open, endsAt: null }, 1_000)).toEqual({ lit: true, note: "214 in" });
    expect(giveawayButtonLook({ ...run, input: { target: "gv-sticker01" } }, open, 1_000)).toEqual({ lit: false, note: null });
    expect(giveawayButtonLook(deckButtonFor("giveaways.close"), open, 1_000)?.lit).toBe(true);
  });

  it("lights Draw once entries close, and shows a winner's claim countdown on Accept and Draw again", () => {
    const draw = deckButtonFor("giveaways.draw");
    expect(giveawayButtonLook(draw, open, 1_000)).toEqual({ lit: false, note: null });
    expect(giveawayButtonLook(draw, { ...open, phase: "closed", endsAt: null }, 1_000)).toEqual({ lit: true, note: "214 in" });
    const winner = { ...open, phase: "winner" as const, endsAt: null, claimUntil: 1_000 + 42_000 };
    expect(giveawayButtonLook(deckButtonFor("giveaways.accept"), winner, 1_000)).toEqual({ lit: true, note: "0:42 to answer" });
    expect(giveawayButtonLook(deckButtonFor("giveaways.redraw"), winner, 1_000)?.note).toBe("0:42 to answer");
    expect(giveawayButtonLook(draw, winner, 1_000)).toEqual({ lit: false, note: "Waiting for Accept" });
  });

  it("leaves other buttons, and buttons that don't show state, to the deck's usual look", () => {
    expect(giveawayButtonLook(deckButtonFor("alerts.pause"), open, 1_000)).toBeNull();
    expect(giveawayButtonLook({ ...run, showState: false }, open, 1_000)).toBeNull();
    expect(giveawayButtonLook(run, null, 1_000)).toEqual({ lit: false, note: null });
  });
});

describe("pairing input", () => {
  it("reads the QR link's secret only from /pair, and keeps only six typed digits", () => {
    expect(pairSecret("/pair", "#abcDEF_123-xyz0")).toBe("abcDEF_123-xyz0");
    expect(pairSecret("/", "#abcDEF_123-xyz0")).toBeNull();
    expect(pairSecret("/pair", "")).toBeNull();
    expect(pairSecret("/pair", "#<script>")).toBeNull();
    expect(codeDigits("48 29-13 7")).toBe("482913");
  });
});
