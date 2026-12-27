import type { ChatPanelEntry, ChatStateMessage, TwitchAuthState, TwitchSlotState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  applyChatLog,
  automaticLine,
  composerLook,
  contrast,
  defaultNameColour,
  displayName,
  emptyChatLines,
  heldNote,
  heldSystemLine,
  heldWhy,
  channelNames,
  hiddenWords,
  otherCommandNote,
  shieldBarWho,
  shieldButtonLook,
  hidesIn,
  isOnStream,
  isPinned,
  notOnStream,
  pinnedLine,
  pretendLine,
  lineBadges,
  lineHighlight,
  lineGround,
  lineMarks,
  lineNote,
  lineParts,
  nameColour,
  readableColour,
  sendFailureText,
  sentAsNote,
  stripChips,
  tintedRow,
  TWITCH_DEFAULT_COLOURS,
} from "./chat-format.js";

const PANEL = "#1d1a22";

const entry = (over: Partial<ChatPanelEntry> = {}): ChatPanelEntry => ({
  key: "m:1",
  messageIds: ["1"],
  user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: [] },
  text: "hello",
  at: 0,
  fromShowSteward: false,
  typedInApp: false,
  status: "delivered",
  failure: null,
  deleted: false,
  test: false,
  display: null,
  ...over,
});

const slot = (over: Partial<TwitchSlotState>): TwitchSlotState => ({
  slot: "broadcaster",
  status: "signed-in",
  account: { userId: "1", login: "bonesy", displayName: "Bonesy" },
  signIn: null,
  reason: null,
  granted: ["chat-send"],
  missing: [],
  validatedAt: 0,
  ...over,
});
const auth = (broadcaster: Partial<TwitchSlotState> = {}, bot: Partial<TwitchSlotState> = { status: "signed-out", account: null }): TwitchAuthState => ({
  available: true,
  unavailableReason: null,
  broadcaster: slot(broadcaster),
  bot: slot({ slot: "bot", ...bot }),
});
const chatState = (over: Partial<ChatStateMessage> = {}): ChatStateMessage => ({
  canSendTyped: true,
  automaticFrom: "broadcaster",
  reason: null,
  notice: null,
  canRetryBot: false,
  waiting: 0,
  ...over,
});

describe("chat names and lines", () => {
  it("draws the name in the viewer's own colour, made lighter only when it would be hard to read", () => {
    expect(nameColour(entry({ display: { color: "#FF69B4", isAction: false, fragments: [], reply: null } }), PANEL)).toBe("#ff69b4");
    const navy = readableColour("#0000FF", PANEL);
    expect(navy).not.toBe("#0000ff");
    expect(contrast(navy, PANEL)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readableColour("#FFFF00", "#ffffff"), "#ffffff")).toBeGreaterThanOrEqual(4.5); // light theme goes darker
    // On a tinted row (AutoMod's amber, an announcement's pink) the names still read: the tints as the two themes draw them.
    for (const colour of ["#8A2BE2", "#1E90FF", "#B22222", "#00FF7F"]) {
      for (const tint of ["#3b3028", "#3d2435"]) expect(contrast(readableColour(colour, tintedRow(PANEL)), tint)).toBeGreaterThanOrEqual(4.5);
      for (const tint of ["#f0eae0", "#fbeaf2"]) expect(contrast(readableColour(colour, tintedRow("#ffffff")), tint)).toBeGreaterThanOrEqual(4.5);
    }
    expect(lineGround(["first"], PANEL)).toBe(tintedRow(PANEL));
    expect(lineGround(["sys", "event"], PANEL)).toBe(PANEL);
    // No colour chosen: one of Twitch's defaults, the same every time for the same viewer.
    expect(TWITCH_DEFAULT_COLOURS).toContain(defaultNameColour("mossy_owl"));
    expect(defaultNameColour("mossy_owl")).toBe(defaultNameColour("Mossy_Owl"));
    expect(contrast(nameColour(entry(), PANEL), PANEL)).toBeGreaterThanOrEqual(4.5);

    expect(displayName(entry())).toBe("mossy_owl");
    expect(displayName(entry({ user: { id: "1", login: "mossy_owl", displayName: "Mossy_Owl", roles: [] } }))).toBe("Mossy_Owl");
    expect(displayName(entry({ user: { id: "1", login: "kumo", displayName: "雲", roles: [] } }))).toBe("雲 (kumo)");
    expect(displayName(entry({ user: null, typedInApp: true }))).toBe("You");
  });

  it("labels roles, marks ShowSteward's automatic messages, splits emotes and says what happened to a line", () => {
    expect(lineBadges(entry({ user: { id: "1", login: "a", displayName: "a", roles: ["subscriber", "moderator"] } })).map((b) => b.label)).toEqual([
      "mod",
      "sub",
    ]);
    expect(lineBadges(entry({ fromShowSteward: true })).map((b) => b.label)).toEqual(["ShowSteward"]);
    expect(
      lineBadges(entry({ fromShowSteward: true, typedInApp: true, user: { id: "1", login: "b", displayName: "B", roles: ["broadcaster"] } })).map(
        (b) => b.label,
      ),
    ).toEqual(["you"]);

    expect(lineParts(entry({ text: "hi Kappa" }))).toEqual([{ kind: "text", text: "hi Kappa" }]);
    const fragments = [
      { type: "mention" as const, text: "@bonesy" },
      { type: "text" as const, text: " hi " },
      { type: "emote" as const, text: "Kappa", id: "25", animated: false },
      { type: "cheermote" as const, text: "Cheer100", prefix: "cheer", bits: 100, tier: 100 },
    ];
    expect(lineParts(entry({ display: { color: "", isAction: false, fragments, reply: null } }))).toEqual([
      { kind: "mention", text: "@bonesy" },
      { kind: "text", text: " hi " },
      { kind: "emote", text: "Kappa", id: "25", animated: false },
      { kind: "cheermote", text: "Cheer100", prefix: "cheer", bits: 100, tier: 100 },
    ]);

    expect(lineNote(entry({ deleted: true }))).toEqual({ text: "Removed by a moderator", tone: "muted" });
    expect(lineNote(entry({ typedInApp: true, status: "pending" }))).toEqual({ text: "Sending…", tone: "muted" });
    expect(lineNote(entry({ typedInApp: true, status: "failed", failure: "Twitch could not be reached." }))).toEqual({
      text: "Not sent. Twitch could not be reached.",
      tone: "bad",
    });
    expect(lineNote(entry())).toBeNull();
  });

  it("keeps a capped list keyed by line, updating lines in place and starting again on replace", () => {
    const lines = emptyChatLines();
    const many = Array.from({ length: 5 }, (_, i) => entry({ key: `m:${i}` }));
    expect(applyChatLog(lines, { replace: true, entries: many.slice(0, 3) }, 4)).toMatchObject({ replaced: true, added: [], removed: [] });
    expect(applyChatLog(lines, { replace: false, entries: [entry({ key: "m:1", deleted: true }), many[3]!, many[4]!] }, 4)).toEqual({
      replaced: false,
      added: ["m:3", "m:4"],
      updated: ["m:1"],
      removed: ["m:0"],
    });
    expect(lines.order).toEqual(["m:1", "m:2", "m:3", "m:4"]);
    expect(lines.byKey.get("m:1")!.deleted).toBe(true);
    applyChatLog(lines, { replace: true, entries: [many[0]!] }, 4);
    expect(lines.order).toEqual(["m:0"]);
  });
});

describe("held, pinned and on-stream lines (D-29, D-30)", () => {
  const held = (over: Partial<NonNullable<ChatPanelEntry["held"]>> = {}): NonNullable<ChatPanelEntry["held"]> => ({
    state: "held",
    reason: { kind: "automod", category: "Bullying" },
    by: null,
    byYou: false,
    answering: null,
    tried: null,
    failure: null,
    ...over,
  });

  it("says why a message was held and what became of it, and keeps a waiting one in a full list", () => {
    expect(heldWhy(held())).toBe("Held by AutoMod · Bullying");
    expect(heldWhy(held({ reason: { kind: "blocked-term", term: "the ending", own: true, owner: null } }))).toBe('Held by your blocked term "the ending"');
    expect(heldWhy(held({ reason: { kind: "blocked-term", term: null, own: false, owner: "OtherChannel" } }))).toBe("Held by OtherChannel's blocked term");
    expect(heldSystemLine(entry({ held: held({ state: "denied", byYou: true }) }))).toBe("You denied a message from mossy_owl.");
    expect(heldSystemLine(entry({ held: held({ state: "denied", by: "PixelWarden" }) }))).toBe("PixelWarden denied a message from mossy_owl.");
    expect(heldSystemLine(entry({ held: held({ state: "expired", tried: "allow" }) }))).toBe(
      "Twitch had already let mossy_owl's message go, so it couldn't be allowed.",
    );
    expect(heldSystemLine(entry({ held: held() }))).toBeNull();
    expect(heldNote(held({ state: "allowed", by: "PixelWarden" }))).toBe("allowed by PixelWarden");
    expect(heldNote(held())).toBeNull();

    const lines = emptyChatLines();
    applyChatLog(lines, { replace: true, entries: [entry({ key: "m:h", held: held() }), entry({ key: "m:a" }), entry({ key: "m:b" })] }, 2);
    expect(lines.order).toEqual(["m:h", "m:b"]);
  });

  it("knows the pinned line and the one on stream, and words the bars", () => {
    const pinnedEntry = entry({ key: "m:5", messageIds: ["5"] });
    expect(pinnedLine({ by: "rule", rule: "Pin first-timers", pinnedAt: Date.UTC(2026, 11, 18, 20, 31) })).toMatch(
      /^Pinned by your rule "Pin first-timers" at \d\d:\d\d · everyone in chat sees it at the top$/,
    );
    expect(isPinned(pinnedEntry, { entry: pinnedEntry, pinnedAt: 0, by: "you", rule: null })).toBe(true);
    expect(isPinned(entry(), { entry: pinnedEntry, pinnedAt: 0, by: "you", rule: null })).toBe(false);
    expect(isOnStream(pinnedEntry, { current: { entry: pinnedEntry, shownAt: 0, hideAt: null, test: false }, hasSpot: true })).toBe(true);
    expect(isOnStream(pinnedEntry, { current: null, hasSpot: true })).toBe(false);
    expect(hidesIn(null, 0)).toBe("Stays until you hide it");
    expect(hidesIn(24_000, 0)).toBe("Hides in 0:24");
    expect(hidesIn(83_500, 0)).toBe("Hides in 1:24");

    const obs = { status: "connected", currentScene: { uuid: "s1", name: "Gameplay" } } as never;
    const sources = (inScenes: { sceneUuid: string }[]) => ({ connected: true, overlay: { name: "ShowSteward overlay" }, inScenes }) as never;
    // Before the swap to a source for each layout, the one shared source's check says it.
    const before = { perLayout: false } as never;
    expect(notOnStream(obs, sources([{ sceneUuid: "s2" }]), before)).toEqual({
      title: "Not on stream: your overlay isn't in OBS",
      text: '"ShowSteward overlay" is missing from the current scene, so viewers can\'t see it.',
      look: null,
    });
    expect(notOnStream(obs, sources([{ sceneUuid: "s1" }]), before)).toBeNull();
    expect(notOnStream(null, sources([]), before)).toBeNull();
    // The layouts not read yet: not known, so nothing is said.
    expect(notOnStream(obs, sources([{ sceneUuid: "s2" }]), null)).toBeNull();
    // After it, the layouts' state: the scene on air has no layout's source (overlay-scene-format.unit.test.ts has the rest).
    const after = {
      perLayout: true,
      obsOpen: true,
      defaultLayout: "main",
      layouts: [],
      scenes: [
        {
          name: "Chat with guests",
          uuid: "s1",
          layout: null,
          inObs: true,
          hasOverlay: false,
          onAir: true,
          holds: [],
          through: null,
          leftOut: false,
          bothKept: false,
        },
      ],
    } as never;
    expect(notOnStream(obs, sources([]), after)).toMatchObject({
      title: "Not on stream: this scene has no overlay",
      text: "\"Chat with guests\" has no layout's source in OBS, so viewers can't see it.",
      look: { problem: { kind: "no-overlay" } },
    });
  });
});

describe("chat message box", () => {
  it("can send only when connected with permission, and says plainly why not", () => {
    expect(composerLook("connected", chatState(), auth())).toEqual({ canSend: true, reason: null });
    expect(composerLook("connecting", chatState(), auth()).canSend).toBe(false);
    const cases: [Parameters<typeof composerLook>[2], string][] = [
      [auth({ status: "signed-out", account: null }), "Connect your Twitch account on the Twitch page in the Studio to send chat messages."],
      [auth({ status: "needs-sign-in" }), "Your Twitch sign-in has ended. Connect Twitch again on the Twitch page in the Studio to send messages."],
      [
        auth({ missing: ["chat-send"], granted: [] }),
        "ShowSteward does not have Twitch's permission to send chat messages yet. Connect Twitch again on the Twitch page in the Studio and allow it.",
      ],
    ];
    for (const [a, reason] of cases) expect(composerLook("connected", chatState({ canSendTyped: false }), a)).toEqual({ canSend: false, reason });
    expect(sendFailureText({ ok: false, reason: "The chat is in slow mode." })).toBe("Your message was not sent. The chat is in slow mode.");
    expect(sendFailureText({ ok: true })).toBeNull();
  });

  it("says which account automatic messages come from", () => {
    expect(
      automaticLine(
        chatState({ automaticFrom: "bot" }),
        auth({}, { status: "signed-in", account: { userId: "2", login: "bonesybot", displayName: "BonesyBot" } }),
      ),
    ).toBe("Automatic messages (command replies, timed messages and rule messages) are sent from your bot account, BonesyBot.");
    expect(automaticLine(chatState(), auth())).toBe(
      "Automatic messages (command replies, timed messages and rule messages) are sent from your own account, Bonesy. You can connect a bot account on the Twitch page in the Studio.",
    );
    expect(automaticLine(chatState({ automaticFrom: null }), auth())).toMatch(/cannot be sent until Twitch is connected/);
    expect(automaticLine(null, null)).toBeNull();
  });
});

describe("shield mode and shared chat in the chat panel (D-34, D-35)", () => {
  it("shows the Shield button's state and who turned it on, and marks other channels' lines", () => {
    const looks = [
      null,
      { active: null, changing: null },
      { active: false, changing: "on" },
      { active: true, changing: "off" },
      { active: true, changing: null },
    ] as const;
    expect(looks.map((s) => shieldButtonLook(s))).toEqual(["off", "off", "turning-on", "turning-off", "on"]);
    const at = new Date(2026, 11, 18, 21, 4).getTime();
    expect(shieldBarWho({ by: "Bonesy", byYou: true, at })).toBe("turned on by you at 21:04");
    expect(shieldBarWho({ by: "PixelWarden", byYou: false, at: null })).toBe("turned on by PixelWarden");

    const source = { id: "77", login: "kettle_kat", name: "Kettle_Kat" };
    expect(channelNames([{ name: "Kettle_Kat" }, { name: "Rookwood_live" }, { name: "Ash" }])).toBe("Kettle_Kat, Rookwood_live and Ash");
    expect(hiddenWords([{ source }, { source: null }, { source }])).toBe("2 messages from their chats hidden");
    expect(hiddenWords([{ source: null }])).toBe("Nothing from their chats is hidden yet");
    expect(otherCommandNote({ source, text: "!lurk" })).toBe("commands only run for your own chat");
    expect(otherCommandNote({ source: null, text: "!lurk" })).toBeNull();
    // Their streamer is "streamer", never "you", and nothing from them counts as ShowSteward's own.
    const theirs = entry({ source, fromShowSteward: true, user: { id: "77", login: "kettle_kat", displayName: "Kettle_Kat", roles: ["broadcaster"] } });
    expect(lineBadges(theirs).map((b) => b.label)).toEqual(["streamer"]);
  });
});

describe("UX-103 the note under the chat box, and UX-012 the strip of chips", () => {
  it("is one short line naming the account, with the whole sentence for its tip; nothing before Twitch is connected", () => {
    expect(sentAsNote(chatState(), auth())).toEqual({
      text: "Sent as Bonesy. Automatic replies too, until you connect a bot account.",
      full: "Automatic messages (command replies, timed messages and rule messages) are sent from your own account, Bonesy. You can connect a bot account on the Twitch page in the Studio.",
      bot: false,
    });
    const bot = sentAsNote(
      chatState({ automaticFrom: "bot" }),
      auth({}, { status: "signed-in", account: { userId: "2", login: "bonesybot", displayName: "BonesyBot" } }),
    );
    expect(bot).toMatchObject({ text: "Sent as Bonesy. Automatic replies come from BonesyBot.", bot: true });
    expect(sentAsNote(chatState({ automaticFrom: null }), auth())).toBeNull();
    expect(sentAsNote(null, null)).toBeNull();
  });

  it("folds the bars into chips only when two or more are on, in the bars' order, with short words for a narrow panel", () => {
    const pinned = entry({ text: "Reminder: no spoilers", user: { id: "3", login: "pixelwarden", displayName: "PixelWarden", roles: ["moderator"] } });
    const said = entry({ text: "llama", user: { id: "4", login: "lurker", displayName: "TheQuietestLurker", roles: [] } });
    const none = { shield: false, shared: null, pinned: null, onStream: null };
    expect(stripChips(none)).toEqual([]);
    // One on: its bar shows as it always has.
    expect(stripChips({ ...none, shield: true })).toEqual([]);
    const all = stripChips({ shield: true, shared: [{ name: "BlockByBlockBea" }, { name: "FernAndFlint" }], pinned, onStream: { entry: said, test: false } });
    expect(all.map((c) => [c.key, c.full, c.short])).toEqual([
      ["shield", "Shield mode on", "Shield"],
      ["shared", "Shared with BlockByBlockBea and FernAndFlint", "Shared · 2"],
      ["pinned", "Pinned: PixelWarden: Reminder: no spoilers", "Pinned"],
      ["onstream", "On stream: TheQuietestLurker", "On stream"],
    ]);
    expect(stripChips({ ...none, pinned, onStream: { entry: said, test: true } }).map((c) => c.full)).toEqual([
      "Pinned: PixelWarden: Reminder: no spoilers",
      "On stream (test): TheQuietestLurker",
    ]);
  });
});

describe("line marks (D-05, gap fixes 2026-12-22)", () => {
  it("marks a first message in blue with its badge first, an event or announcement as highlighted, and a follow as a quiet line", () => {
    const first = entry({ firstTime: true, user: { id: "42", login: "mossy_owl", displayName: "mossy_owl", roles: ["subscriber"] } });
    expect(lineMarks(first)).toEqual(["first"]);
    expect(lineBadges(first).map((b) => b.label)).toEqual(["first message", "sub"]);
    // Another channel's line in shared chat is never "first" in yours.
    expect(lineMarks(entry({ firstTime: true, source: { id: "9", login: "other", name: "Other" } }))).toEqual([]);
    expect(lineMarks(entry({ event: { kind: "follow", words: "followed" }, messageIds: [] }))).toEqual(["sys", "event"]);
    expect(lineMarks(entry({ event: { kind: "resub", words: "subscribed for 3 months" }, messageIds: [] }))).toEqual(["hl", "event"]);
    const announced = entry({ display: { color: "", isAction: false, fragments: [], reply: null, announcement: { colour: "blue" } } });
    expect(lineMarks(announced)).toEqual(["hl"]);
    expect(lineHighlight(announced)?.label).toBe("Announcement");
    expect(lineHighlight(entry({ display: { color: "", isAction: false, fragments: [], reply: null, pointsHighlight: true } }))?.label).toBe("Highlighted");
    expect(lineHighlight(entry())).toBeNull();
  });

  it("knows a test or rehearsal viewer's line, and not ShowSteward's own reply to it", () => {
    expect(pretendLine(entry({ test: true }))).toBe(true);
    expect(pretendLine(entry({ rehearsal: true }))).toBe(true);
    expect(pretendLine(entry({ test: true, fromShowSteward: true }))).toBe(false);
    expect(pretendLine(entry())).toBe(false);
  });
});
