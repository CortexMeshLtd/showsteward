import { describe, expect, it } from "vitest";
import { SOUNDS_STARTING_SETTINGS, type ActionNode, type Sound, type SoundFileFacts, type SoundStarter, type SoundView } from "@showsteward/protocol";
import {
  addedWords,
  alertParts,
  chatCell,
  duckStep,
  editorStatus,
  factsLine,
  fileLine,
  fileParts,
  movedWords,
  movePart,
  newSound,
  noneFound,
  offText,
  onlySoundStep,
  playsLine,
  problemParts,
  readCount,
  renamed,
  soundNameFrom,
  soundsPageOf,
  starterGroups,
  videosLine,
  visibleSounds,
  waitWords,
} from "./sounds-format.js";

const sound = (over: Partial<Sound> = {}): Sound => ({
  id: "abc123",
  name: "airhorn",
  on: true,
  asset: "a1",
  fileName: "airhorn.mp3",
  kind: "sound",
  fileMs: 2100,
  startMs: 0,
  endMs: 2100,
  volumePercent: 80,
  waitSeconds: 30,
  chat: true,
  price: { on: false, amount: 100, currency: "coins" },
  reward: { on: false, id: null, title: "#airhorn", cost: 500 },
  alert: { on: true, text: "{user} played {sound}" },
  origin: { kind: "own" },
  addedAt: 1,
  ...over,
});
const view = (s: Partial<Sound>, plays = 0): SoundView => ({ sound: sound(s), plays, last: null, problem: null, rewardSent: false });

const facts = (over: Partial<SoundFileFacts> = {}): SoundFileFacts => ({
  asset: "f1",
  fileName: "big wow.mp4",
  kind: "video",
  durationMs: 20_000,
  bytes: 3_100_000,
  width: 1280,
  height: 720,
  refused: null,
  trimmed: null,
  name: "big-wow",
  ...over,
});

describe("Sounds' routes and words (S-56)", () => {
  it("reads each page from the address, and anything else is the list", () => {
    expect(["#sounds", "#sounds/settings", "#sounds/new", "#sounds/k3j9x2a1", "#sounds/NOPE"].map(soundsPageOf)).toEqual([
      { page: "list" },
      { page: "settings" },
      { page: "new" },
      { page: "edit", id: "k3j9x2a1" },
      { page: "list" },
    ]);
  });

  it("words waits, prices, files and whole numbers as the list draws them", () => {
    expect([0, 30, 60, 90, 7200].map(waitWords)).toEqual(["None", "30 s", "1 min", "1 min 30 s", "2 h"]);
    expect([chatCell(sound(), () => "Coins"), chatCell(sound({ price: { on: true, amount: 1500, currency: "coins" } }), () => "Coins")]).toEqual([
      { text: "Free", dim: false },
      { text: "1,500 Coins", dim: false },
    ]);
    expect(chatCell(sound({ chat: false }), () => "Coins").dim).toBe(true);
    expect([
      fileLine(sound()),
      fileLine(sound({ origin: { kind: "command", word: "rimshot" }, fileName: "rimshot.mp3" })),
      fileLine(sound({ origin: { kind: "starter", name: "bonk" } })),
    ]).toEqual(["airhorn.mp3", "rimshot.mp3 · was !rimshot", "Starter sound"]);
    expect([readCount("1,000", 1, 5000), readCount("0", 1, 10), readCount("2.5", 0, 10), readCount("", 0, 10)]).toEqual([1000, null, null, null]);
  });

  it("finds, filters and orders, and says what a search found nothing for", () => {
    const views = [
      view({ id: "a00001", name: "bonk", addedAt: 3 }, 5),
      view({ id: "a00002", name: "airhorn", kind: "video", addedAt: 1 }, 9),
      view({ id: "a00003", name: "boo", on: false, addedAt: 2 }, 5),
    ];
    const names = (v: SoundView[]): string[] => v.map((x) => x.sound.name);
    expect(names(visibleSounds(views, { filter: "all", search: "", order: "played" }))).toEqual(["airhorn", "bonk", "boo"]);
    expect(names(visibleSounds(views, { filter: "all", search: "#BO", order: "newest" }))).toEqual(["bonk", "boo"]);
    expect(names(visibleSounds(views, { filter: "videos", search: "", order: "az" }))).toEqual(["airhorn"]);
    expect(names(visibleSounds(views, { filter: "off", search: "", order: "az" }))).toEqual(["boo"]);
    expect([noneFound("#yeet"), noneFound("no way!")]).toEqual([
      { title: "No sound is called #yeet", add: "yeet" },
      { title: "No sound is called #no way!", add: null },
    ]);
  });

  it("shows the music's own dip as the nearest of its three steps (S-58)", () => {
    expect([0.1, 0.3, 0.45, 0.6, 0.7, 1].map(duckStep)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("says what Sounds off pauses, and what the moved commands became", () => {
    expect(offText([view({})])).toBe("A #name in chat does nothing and #sounds gets no answer.");
    expect(offText([view({ reward: { on: true, id: "r1", title: "#a", cost: 5 } }), view({ reward: { on: true, id: "r2", title: "#b", cost: 5 } })])).toContain(
      "The 2 rewards for sounds are paused",
    );
    const one = { moved: [{ word: "rimshot", name: "rimshot", note: "", warn: false }] };
    const three = { moved: ["a", "b", "c"].map((w) => ({ word: w, name: w, note: "", warn: false })) };
    expect(movedWords(one as never).title).toBe("1 command that only played a sound is now a sound");
    expect(movedWords(three as never).text).toBe("Viewers type # instead of ! to play them. The commands were removed, so !a and the others no longer answer.");
  });
});

describe("a new sound and its part (S-57)", () => {
  it("starts from the file and Settings: free, by #, reward off named after it, a too-long file cut to its first part", () => {
    const made = newSound(facts(), SOUNDS_STARTING_SETTINGS, "coins");
    expect(made).toMatchObject({
      name: "big-wow",
      kind: "video",
      fileMs: 20_000,
      startMs: 0,
      endMs: 15_000,
      volumePercent: 80,
      waitSeconds: 30,
      chat: true,
      price: { on: false, amount: 100, currency: "coins" },
      reward: { on: false, id: null, title: "#big-wow", cost: 500 },
      alert: { on: true, text: "{user} played {sound}" },
      origin: { kind: "own" },
    });
    expect(fileParts(facts({ kind: "sound", durationMs: 2100 })).endMs).toBe(2100);
  });

  it("takes a command's name, wait, price and volume when made from it (S-13)", () => {
    const made = newSound(facts({ kind: "sound", durationMs: 1000 }), SOUNDS_STARTING_SETTINGS, "coins", {
      name: "rimshot",
      waitSeconds: 10,
      volumePercent: 60,
      price: { on: true, amount: 50, currency: "gems" },
      origin: { kind: "command", word: "rimshot" },
    });
    expect(made).toMatchObject({
      name: "rimshot",
      waitSeconds: 10,
      volumePercent: 60,
      price: { on: true, amount: 50, currency: "gems" },
      reward: { title: "#rimshot" },
    });
    expect([soundNameFrom("Air_Horn!!"), soundNameFrom("__")]).toEqual(["air-horn", ""]);
  });

  it("renames the reward with the sound only while it still has the name made from it", () => {
    expect(renamed(sound(), "horn").reward.title).toBe("#horn");
    expect(renamed(sound({ reward: { on: true, id: null, title: "Honk!", cost: 5 } }), "horn").reward.title).toBe("Honk!");
  });

  it("keeps the part inside the file, at least 0.1 s and at most what its kind may play", () => {
    const part = { startMs: 1000, endMs: 3000 };
    expect(movePart("start", 2950, part, 40_000, "sound")).toEqual({ startMs: 2900, endMs: 3000 });
    expect(movePart("start", -50, part, 40_000, "sound")).toEqual({ startMs: 0, endMs: 3000 });
    expect(movePart("end", 39_000, part, 40_000, "sound")).toEqual({ startMs: 1000, endMs: 31_000 });
    expect(movePart("end", 39_000, part, 40_000, "video")).toEqual({ startMs: 1000, endMs: 16_000 });
    expect(movePart("end", 99_000, { startMs: 0, endMs: 500 }, 2000, "sound")).toEqual({ startMs: 0, endMs: 2000 });
  });

  it("makes the Core's refusal words into links: the clashing sound, the command, and the name that would work", () => {
    const parts = problemParts("#airhorn is already a sound: open #airhorn, or use #airhorn-2.", {
      clash: { id: "abc123", name: "airhorn" },
      command: null,
      suggest: "airhorn-2",
    });
    expect(parts).toEqual([
      { text: "#airhorn is already a sound: " },
      { text: "open #airhorn", href: "#sounds/abc123" },
      { text: ", or use " },
      { text: "#airhorn-2", suggest: "airhorn-2" },
      { text: "." },
    ]);
    expect(problemParts("!hype is a command. Rename !hype first.", { clash: null, command: "r9", suggest: null })).toContainEqual({
      text: "!hype",
      href: "#commands/r9",
    });
    expect(problemParts("Taken.", { clash: null, command: null, suggest: "x" }).at(-1)).toEqual({ text: "Use #x", suggest: "x" });
  });

  it("words the file, where it plays, and the footer", () => {
    expect(factsLine(facts({ durationMs: 4500 }), () => "3.1 MB")).toBe("Video with sound · 4.5 s · 1280 × 720 · 3.1 MB");
    const layouts = [{ name: "Gameplay", widget: "bottom right", onAir: true }];
    expect(playsLine({ kind: "video", alert: { on: true, text: "" } }, "top-left", layouts)).toBe(
      "Plays in its turn: the sound, the small alert at the top left and the video in Gameplay's Sounds widget.",
    );
    expect(playsLine({ kind: "sound", alert: { on: false, text: "" } }, "top", [])).toBe("Plays in its turn: the sound.");
    expect(videosLine([...layouts, { name: "Chatting", widget: null, onAir: false }])).toContain("1 of your 2 layouts has one (Gameplay)");
    expect([
      editorStatus({ saving: false, problem: "No.", rewardOn: true, rewardSent: false }).tone,
      editorStatus({ saving: true, problem: null, rewardOn: false, rewardSent: false }).text,
      editorStatus({ saving: false, problem: null, rewardOn: true, rewardSent: false }).tone,
      editorStatus({ saving: false, problem: null, rewardOn: false, rewardSent: false }).text,
    ]).toEqual(["bad", "Saving…", "warn", "All changes saved"]);
    expect(alertParts("{user} played {sound} ({count})", { user: "mossy_owl", sound: "#bonk", count: 1200 })).toEqual([
      { text: "mossy_owl", kind: "user" },
      { text: " played ", kind: "plain" },
      { text: "#bonk", kind: "sound" },
      { text: " (", kind: "plain" },
      { text: "1,200", kind: "plain" },
      { text: ")", kind: "plain" },
    ]);
  });
});

describe("the starter sounds (S-59) and a command that only plays a sound (S-13)", () => {
  const starter = (name: string, group: SoundStarter["group"], addedAs: string | null = null): SoundStarter => ({
    name,
    group,
    asset: `starter-${name}.ogg`,
    durationMs: 1000,
    added: false,
    addedAs,
  });

  it("groups the starters in S-59's order, narrowed by group and search", () => {
    const all = [starter("moo", "Animals"), starter("applause", "Reactions"), starter("boo", "Reactions", "boo-2")];
    expect(starterGroups(all, null, "").map((g) => [g.group, g.starters.map((s) => s.name)])).toEqual([
      ["Reactions", ["applause", "boo"]],
      ["Animals", ["moo"]],
    ]);
    expect(starterGroups(all, "Animals", "").map((g) => g.group)).toEqual(["Animals"]);
    expect(starterGroups(all, null, "#boo-2").flatMap((g) => g.starters.map((s) => s.name))).toEqual(["boo"]);
    expect(addedWords(["a", "b", "c", "d", "e"], 30)).toEqual({ title: "5 sounds added", text: "They're on, free, with a 30 s wait. #a, #b, #c and 2 more." });
  });

  it("finds the one Play a sound step, as a file, and nothing else", () => {
    const play = (params: Record<string, unknown>): ActionNode => ({ type: "action", action: "sound.play", params });
    expect(onlySoundStep([play({ sound: { source: "file", asset: "x1" }, volume: 0.5 })])).toEqual({ asset: "x1", volumePercent: 50 });
    expect(onlySoundStep([play({ sound: { source: "library", id: "airhorn" } })])).toEqual({ asset: "airhorn.ogg", volumePercent: 100 });
    expect(onlySoundStep([play({ sound: { source: "file", asset: "x1" } }), play({ sound: { source: "file", asset: "x2" } })])).toBeNull();
    expect(onlySoundStep([{ type: "action", action: "chat.send", params: {} }])).toBeNull();
  });
});
