import type { LookItem } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { Draw } from "../looks/drawings.js";
import type { LookNow } from "../looks/look-now.js";
import { widgetHarness } from "../testing/fake-dom.js";
import { chat, CHAT_FADE_OUT_MS } from "./chat.js";
import { contrastRatio, MIN_NAME_CONTRAST, parseHex, readableNameColour, SURFACE_BACKGROUND } from "./chat-colour.js";
import { WIDGET_EVENTS } from "./feed-events.js";
import { plainTheme } from "./look.js";

type Line = { id: string; userId?: string; name?: string; text?: string; fragments?: unknown[]; badges?: string[]; color?: string; action?: boolean };

function setup(props: Record<string, unknown> = {}) {
  let now: LookNow | null = null;
  let message: readonly LookItem[] = [];
  // What is in its list when it says it has changed, and not whatever is in it when a test looks.
  const draw: Draw = () => ({
    theme: () => undefined,
    say(said, lists) {
      now = said;
      message = lists?.().message ?? [];
    },
    vars: () => undefined,
    place: () => undefined,
    play: () => undefined,
    remove: () => undefined,
  });
  const h = widgetHarness([chat], draw);
  h.place("chat", "chat", props);
  const lines = () => message;
  const texts = () => message.map((l) => l.texts.message);
  const say = ({ id, userId = `u-${id}`, name = `Viewer${id}`, text = `line ${id}`, fragments, badges = [], color, action = false }: Line) =>
    h.emit(WIDGET_EVENTS.chatMessage, { id, userId, name, badges, action, fragments: fragments ?? [{ text }], ...(color ? { color } : {}) });
  return { ...h, lines, texts, say, now: () => now };
}

describe("chat widget", () => {
  it("keeps the newest lines up to its limit and removes deleted messages, a viewer's messages and everything on clear", () => {
    const h = setup({ maxLines: 3, fadeAfterSeconds: 0 });
    for (const id of ["1", "2", "3", "4", "5"]) h.say({ id, userId: id === "3" || id === "5" ? "troll" : `u-${id}` });
    h.say({ id: "5" }); // the same message twice is shown once
    expect(h.texts()).toEqual(["line 3", "line 4", "line 5"]);

    h.emit(WIDGET_EVENTS.chatDelete, { id: "4" });
    expect(h.texts()).toEqual(["line 3", "line 5"]);
    h.say({ id: "6" });
    h.emit(WIDGET_EVENTS.chatClearUser, { userId: "troll" });
    expect(h.texts()).toEqual(["line 6"]);
    h.say({ id: "7" });
    h.emit(WIDGET_EVENTS.chatClear, {});
    expect(h.lines()).toHaveLength(0);
  });

  it("makes the line that came and no other, so a busy chat isn't drawn all over again", () => {
    const h = setup({ fadeAfterSeconds: 0 });
    for (const id of ["1", "2", "3"]) h.say({ id });
    const before = h.lines();
    h.say({ id: "4" });
    expect(h.lines()).toHaveLength(4);
    before.forEach((line, i) => expect(h.lines()[i]).toBe(line));
  });

  it("draws a line on show anew where it stands, with the time it has left, and takes off one that is hidden now (O-23)", () => {
    const h = setup({ fadeAfterSeconds: 3, hiddenNames: ["streambot"] });
    for (const id of ["1", "2", "3"]) h.say({ id });
    const change = (id: string, name: string, text: string) =>
      h.emit(WIDGET_EVENTS.chatChange, { id, userId: `u-${id}`, name, badges: [], action: false, fragments: [{ text }] });
    const { key } = h.lines()[1]!;
    h.timers.advance(2000);
    change("2", "A viewer", "what the ****");
    change("3", "StreamBot", "hello");
    change("9", "A viewer", "never shown");
    expect(h.texts()).toEqual(["line 1", "what the ****"]);
    expect(h.lines()[1]).toMatchObject({ key, texts: { name: "A viewer" } });
    h.timers.advance(1000);
    expect(h.lines().map((l) => [l.leaving, l.classes])).toEqual([
      [true, ["leaving"]],
      [true, ["leaving"]],
    ]);
    h.timers.advance(CHAT_FADE_OUT_MS);
    expect(h.lines()).toHaveLength(0);
    expect(h.timers.pending()).toBe(0);
  });

  it("fades a line out after the set time, and leaves out commands and hidden names", () => {
    const h = setup({ fadeAfterSeconds: 3, hiddenNames: ["StreamBot"] });
    h.say({ id: "1" });
    h.say({ id: "2", text: "  !hype" });
    h.say({ id: "3", name: "streambot" });
    expect(h.texts()).toEqual(["line 1"]);
    h.timers.advance(3000);
    expect(h.lines()[0]?.leaving).toBe(true);
    h.timers.advance(CHAT_FADE_OUT_MS);
    expect(h.lines()).toHaveLength(0);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false); // chat never asks for frames
  });

  it("names Twitch's pictures by the Core's own addresses, and refuses a line with an emote that has none", () => {
    const h = setup({ fontSize: 40, align: "right" });
    h.say({ id: "1", action: true, badges: ["subscriber"], fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }] });
    h.say({ id: "2", fragments: [{ emote: "../../evil", text: "bad" }] });
    expect(h.lines()).toMatchObject([
      {
        texts: { name: "Viewer1", message: "hi Kappa", source: "" },
        pieces: { name: [{ text: "Sub", badge: true, role: "sub" }, "Viewer1"], message: ["hi ", { text: "Kappa", picture: "/chat-pictures/e.25" }] },
        classes: ["sub", "action"],
      },
    ]);
    expect(h.now()).toMatchObject({ size: 1.25, align: "right", newest: "bottom", part: "chat" });
  });

  it("has S-O03's options: badges and emotes off, newest at the top, and names in the viewer's colour, readable on what the theme draws them on", () => {
    const h = setup({ showBadges: false, showEmotes: false, newest: "top", fadeAfterSeconds: 0 });
    h.say({ id: "1", badges: ["moderator"], color: "#0000ff", fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }] });
    h.say({ id: "2" });
    expect(h.texts()).toEqual(["line 2", "hi Kappa"]);
    expect([h.lines()[1]!.pieces, h.lines()[1]!.colours]).toEqual([undefined, undefined]);
    expect(h.now()).toMatchObject({ size: null, newest: "top" });

    // Newest at the bottom again: the lines turn round at once.
    h.place("chat", "chat", { nameColours: "viewer", fadeAfterSeconds: 0 });
    expect(h.texts()).toEqual(["hi Kappa", "line 2"]);
    h.say({ id: "3", color: "#ff7ab8" });
    const colour = () => h.lines()[2]!.colours!["--name-colour"];
    expect(colour()).toBe("#ff7ab8");
    // Cosy's lines are on paper: a pale name is darkened, on the lines that are there too.
    h.host.theme(plainTheme("cosy"));
    h.say({ id: "4" });
    expect(colour()).toBe(readableNameColour("#ff7ab8", "u-3", "light"));

    h.place("chat", "chat", { newest: "left" });
    expect(h.reports.at(-1)).toContain('newest must be "bottom" or "top"');
  });

  it("keeps a readable name colour, adjusts one that is not, and picks a stable one when there is none", () => {
    const ratio = (colour: string, surface: "dark" | "light") => contrastRatio(parseHex(colour)!, parseHex(SURFACE_BACKGROUND[surface])!);

    expect(readableNameColour("#FF7AB8", "1", "dark")).toBe("#ff7ab8");
    const navy = readableNameColour("#0000ff", "1", "dark");
    expect(navy).not.toBe("#0000ff");
    expect(ratio(navy, "dark")).toBeGreaterThanOrEqual(MIN_NAME_CONTRAST);
    const onPaper = readableNameColour("#ffffff", "1", "light");
    expect(ratio(onPaper, "light")).toBeGreaterThanOrEqual(MIN_NAME_CONTRAST);

    const fallback = readableNameColour(undefined, "user-42", "dark");
    expect(readableNameColour(undefined, "user-42", "dark")).toBe(fallback);
    expect(ratio(fallback, "dark")).toBeGreaterThanOrEqual(MIN_NAME_CONTRAST);
    expect(ratio(readableNameColour(undefined, "user-42", "light"), "light")).toBeGreaterThanOrEqual(MIN_NAME_CONTRAST);
  });

  it("tags another channel's line in shared chat with its name and picture, and refuses a picture from anywhere else (D-35)", () => {
    const h = setup({ fadeAfterSeconds: 0 });
    const picture = "https://static-cdn.jtvnw.net/jtv_user_pictures/kettle-profile_image-70x70.png";
    const base = { userId: "u", name: "Fern", badges: [], action: false, fragments: [{ text: "hi from over there" }] };
    h.emit(WIDGET_EVENTS.chatMessage, { ...base, id: "1", source: { name: "Kettle_Kat", picture } });
    h.emit(WIDGET_EVENTS.chatMessage, { ...base, id: "2", source: { name: "Kettle_Kat", picture: "https://evil.example/x.png" } });
    expect(h.lines()).toMatchObject([
      { texts: { source: "Kettle_Kat" }, pieces: { source: [{ text: "", picture, channel: true }, "Kettle_Kat"] }, classes: ["other"] },
    ]);
  });

  it("asks for badges and cheermotes with their words, by the channel they are from and what they are drawn on", () => {
    const h = setup({ fadeAfterSeconds: 0, surface: "light" });
    const line = {
      userId: "u",
      name: "Fern",
      badges: ["moderator", "vip", "subscriber"],
      badgePictures: [
        { badge: "moderator", setId: "moderator", version: "1" },
        { badge: "subscriber", setId: "founder", version: "0" },
      ],
      pictureChannel: "2101",
      action: false,
      fragments: [{ text: "Cheer100", cheer: { prefix: "cheer", tier: 100, bits: 100 } }, { text: " <i>nice</i>" }],
    };
    h.emit(WIDGET_EVENTS.chatMessage, { ...line, id: "1" });
    expect(h.lines()[0]!.pieces).toEqual({
      name: [
        { text: "Mod", badge: true, role: "mod", picture: "/chat-pictures/b.2101.moderator.1" },
        { text: "VIP", badge: true, role: "vip" }, // Twitch sent no badge for it: the word only
        { text: "Sub", badge: true, role: "sub", picture: "/chat-pictures/b.2101.founder.0" },
        "Fern",
      ],
      message: [{ text: "Cheer100", picture: "/chat-pictures/c.2101.cheer.100.a.light", after: "100" }, " <i>nice</i>"],
    });
  });
});
