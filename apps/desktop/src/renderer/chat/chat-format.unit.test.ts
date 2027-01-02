import type { ChatPanelEntry, ChatStateMessage, TwitchAuthState, TwitchSlotState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  applyChatLog,
  composerLook,
  contrast,
  defaultNameColour,
  emptyChatLines,
  heldWhy,
  notOnStream,
  lineBadges,
  lineMarks,
  lineNote,
  nameColour,
  readableColour,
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
    expect(contrast(readableColour("#0000FF", PANEL), PANEL)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(readableColour("#FFFF00", "#ffffff"), "#ffffff")).toBeGreaterThanOrEqual(4.5); // light theme goes darker
    // On a tinted row (AutoMod's amber, an announcement's pink) the names still read: the tints as the two themes draw them.
    for (const colour of ["#8A2BE2", "#1E90FF", "#B22222", "#00FF7F"]) {
      for (const tint of ["#3b3028", "#3d2435"]) expect(contrast(readableColour(colour, tintedRow(PANEL)), tint)).toBeGreaterThanOrEqual(4.5);
      for (const tint of ["#f0eae0", "#fbeaf2"]) expect(contrast(readableColour(colour, tintedRow("#ffffff")), tint)).toBeGreaterThanOrEqual(4.5);
    }
    // No colour chosen: one of Twitch's defaults, the same every time for the same viewer.
    expect(TWITCH_DEFAULT_COLOURS).toContain(defaultNameColour("mossy_owl"));
    expect(defaultNameColour("mossy_owl")).toBe(defaultNameColour("Mossy_Owl"));
    expect(contrast(nameColour(entry(), PANEL), PANEL)).toBeGreaterThanOrEqual(4.5);
  });

  it("says which of my own messages is still on its way, and which was not sent and why", () => {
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

  it("names another channel's blocked term, and keeps a waiting message in a full list", () => {
    expect(heldWhy(held({ reason: { kind: "blocked-term", term: null, own: false, owner: "OtherChannel" } }))).toBe("Held by OtherChannel's blocked term");
    const lines = emptyChatLines();
    applyChatLog(lines, { replace: true, entries: [entry({ key: "m:h", held: held() }), entry({ key: "m:a" }), entry({ key: "m:b" })] }, 2);
    expect(lines.order).toEqual(["m:h", "m:b"]);
  });

  it("never says a message isn't on stream before OBS and the layouts are known", () => {
    const obs = { status: "connected", currentScene: { uuid: "s1", name: "Gameplay" } } as never;
    const sources = (inScenes: { sceneUuid: string }[]) => ({ connected: true, overlay: { name: "ShowSteward overlay" }, inScenes }) as never;
    // Before the swap to a source for each layout, the one shared source's check says it.
    const before = { perLayout: false } as never;
    expect(notOnStream(obs, sources([{ sceneUuid: "s2" }]), before)).toMatchObject({ title: "Not on stream: your overlay isn't in OBS" });
    expect(notOnStream(obs, sources([{ sceneUuid: "s1" }]), before)).toBeNull();
    expect(notOnStream(null, sources([]), before)).toBeNull();
    expect(notOnStream(obs, sources([{ sceneUuid: "s2" }]), null)).toBeNull();
  });
});

describe("chat message box", () => {
  it("says plainly why nothing can be sent once the sign-in has ended or Twitch hasn't allowed it", () => {
    const cases: [Parameters<typeof composerLook>[2], string][] = [
      [auth({ status: "needs-sign-in" }), "Your Twitch sign-in has ended. Connect Twitch again on the Twitch page in the Studio to send messages."],
      [
        auth({ missing: ["chat-send"], granted: [] }),
        "ShowSteward does not have Twitch's permission to send chat messages yet. Connect Twitch again on the Twitch page in the Studio and allow it.",
      ],
    ];
    for (const [a, reason] of cases) expect(composerLook("connected", chatState({ canSendTyped: false }), a)).toEqual({ canSend: false, reason });
  });
});

describe("shield mode and shared chat in the chat panel (D-34, D-35)", () => {
  it('calls another channel\'s streamer "streamer", never "you" or ShowSteward', () => {
    const source = { id: "77", login: "kettle_kat", name: "Kettle_Kat" };
    const theirs = entry({ source, fromShowSteward: true, user: { id: "77", login: "kettle_kat", displayName: "Kettle_Kat", roles: ["broadcaster"] } });
    expect(lineBadges(theirs).map((b) => b.label)).toEqual(["streamer"]);
  });
});

describe("line marks (D-05, gap fixes 2026-12-22)", () => {
  it("never marks another channel's line in shared chat as somebody's first", () => {
    expect(lineMarks(entry({ firstTime: true, source: { id: "9", login: "other", name: "Other" } }))).toEqual([]);
  });
});
