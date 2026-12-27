import { describe, expect, it } from "vitest";
import { FakeElement, FakeText, widgetHarness } from "../testing/fake-dom.js";
import { chat, CHAT_FADE_OUT_MS } from "./chat.js";
import { contrastRatio, MIN_NAME_CONTRAST, parseHex, readableNameColour, SURFACE_BACKGROUND } from "./chat-colour.js";
import { WIDGET_EVENTS } from "./feed-events.js";

type Line = { id: string; userId?: string; name?: string; text?: string; fragments?: unknown[]; badges?: string[]; color?: string; action?: boolean };

function setup(props: Record<string, unknown> = {}) {
  const h = widgetHarness([chat]);
  h.place("chat", "chat", props);
  const lines = () => h.root("chat").find("ss-chat__line");
  const texts = () => lines().map((l) => l.one("ss-chat__text")?.textContent);
  const say = ({ id, userId = `u-${id}`, name = `Viewer${id}`, text = `line ${id}`, fragments, badges = [], color, action = false }: Line) =>
    h.emit(WIDGET_EVENTS.chatMessage, { id, userId, name, badges, action, fragments: fragments ?? [{ text }], ...(color ? { color } : {}) });
  return { ...h, lines, texts, say };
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

  it("draws a line on show anew where it stands, with the time it has left, and takes off one that is hidden now (O-23)", () => {
    const h = setup({ fadeAfterSeconds: 3, hiddenNames: ["streambot"] });
    for (const id of ["1", "2", "3"]) h.say({ id });
    const change = (id: string, name: string, text: string) =>
      h.emit(WIDGET_EVENTS.chatChange, { id, userId: `u-${id}`, name, badges: [], action: false, fragments: [{ text }] });
    h.timers.advance(2000);
    change("2", "A viewer", "what the ****");
    change("3", "StreamBot", "hello");
    change("9", "A viewer", "never shown");
    expect(h.texts()).toEqual(["line 1", "what the ****"]);
    expect(h.lines()[1]?.one("ss-chat__name")?.textContent).toBe("A viewer");
    h.timers.advance(1000);
    expect(h.lines().map((l) => l.classList.contains("is-fading"))).toEqual([true, true]);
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
    expect(h.lines()[0]?.classList.contains("is-fading")).toBe(true);
    h.timers.advance(CHAT_FADE_OUT_MS);
    expect(h.lines()).toHaveLength(0);
    expect(h.timers.pending()).toBe(0);
    expect(h.frames.running()).toBe(false); // chat never asks for frames
  });

  it("draws badges, emotes as Twitch images and every feed string as text", () => {
    const h = setup({ fontSize: 40, align: "right" });
    h.say({
      id: "1",
      name: "<b>Pixel</b>",
      badges: ["moderator", "subscriber"],
      fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }, { text: " <script>x</script>" }],
    });
    h.say({ id: "2", fragments: [{ emote: "../../evil", text: "bad" }] }); // not an emote id: the line is refused
    const [line] = h.lines();
    expect(h.lines()).toHaveLength(1);
    expect(line?.find("ss-chat__badge").map((b) => b.textContent)).toEqual(["Mod", "Sub"]);
    expect(line?.one("ss-chat__name")?.textContent).toBe("<b>Pixel</b>");

    const body = line?.one("ss-chat__text");
    const [before, emote, after] = body?.children ?? [];
    expect(before).toBeInstanceOf(FakeText);
    expect(emote).toBeInstanceOf(FakeElement);
    expect((emote as FakeElement).src).toBe("https://static-cdn.jtvnw.net/emoticons/v2/25/default/dark/2.0");
    expect((emote as FakeElement).alt).toBe("Kappa");
    expect(after?.textContent).toBe(" <script>x</script>");
    expect(h.doc.created.filter((e) => e.tagName === "img")).toHaveLength(1);

    (emote as FakeElement).dispatch("error"); // the image would not load: its text stands in
    expect(body?.textContent).toBe("hi Kappa <script>x</script>");
    expect(body?.children.some((c) => c instanceof FakeElement)).toBe(false);

    expect(h.root("chat").dataset.align).toBe("right");
    expect(h.root("chat").styles.get("--ss-chat-font-size")).toBe("40px");
  });

  it("draws in a look with the S-O03 options: badges and emotes off, newest at the top, the theme's or the viewer's name colours", () => {
    const h = setup({ look: "cosy", showBadges: false, showEmotes: false, newest: "top", fadeAfterSeconds: 0 });
    const root = h.root("chat");
    expect(root.dataset).toMatchObject({ look: "cosy", surface: "light", newest: "top" }); // paper cards: names need the light surface
    h.say({ id: "1", badges: ["moderator"], color: "#0000ff", fragments: [{ text: "hi " }, { emote: "25", text: "Kappa" }] });
    h.say({ id: "2" });
    expect(h.texts()).toEqual(["line 2", "hi Kappa"]);
    expect(root.find("ss-chat__badge")).toHaveLength(0);
    expect(h.doc.created.filter((e) => e.tagName === "img")).toHaveLength(0);
    expect(h.lines()[1]?.one("ss-chat__name")?.styles.has("color")).toBe(false); // the look's colour, from player.css

    // Back to newest at the bottom with each viewer's own colour: the lines turn round at once.
    h.place("chat", "chat", { look: "neon", newest: "bottom", nameColours: "viewer", fadeAfterSeconds: 0 });
    expect(h.texts()).toEqual(["hi Kappa", "line 2"]);
    expect(root.dataset).toMatchObject({ look: "neon", surface: "dark" });
    h.say({ id: "3", color: "#ff7ab8", badges: ["vip"] });
    expect(h.lines()[2]?.one("ss-chat__name")?.styles.get("color")).toBe("#ff7ab8");
    expect(
      h
        .lines()[2]
        ?.find("ss-chat__badge")
        .map((b) => b.textContent),
    ).toEqual(["VIP"]);

    h.place("chat", "chat", { look: "plain" });
    expect(h.reports.at(-1)).toContain("look must be marquee, clean, neon, cosy");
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
    expect(h.lines()).toHaveLength(1);
    const [line] = h.lines();
    expect(line?.classList.contains("is-other")).toBe(true);
    expect(line?.one("ss-chat__source")?.textContent).toBe("Kettle_Kat");
    expect(line?.one("ss-chat__source-pic")?.src).toBe(picture);
  });

  it("draws Twitch's badge and cheermote pictures from ShowSteward's own server, with the words until each is in and after one fails (Stage 2)", () => {
    const h = setup({ fadeAfterSeconds: 0, look: "cosy" });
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
    const [shown] = h.lines();
    const [mod, vip, sub] = shown!.find("ss-chat__badge");
    // Until the pictures are in: the words, and the picture waiting hidden inside.
    expect([mod, vip, sub].map((b) => b?.textContent)).toEqual(["Mod", "VIP", "Sub"]);
    expect(mod?.dataset.picture).toBe("/chat-pictures/b.2101.moderator.1");
    expect(sub?.dataset.picture).toBe("/chat-pictures/b.2101.founder.0");
    expect(vip?.dataset.picture).toBeUndefined(); // Twitch sent no badge for it: the word only
    const modPic = mod!.one("ss-chat__badge-pic")!;
    expect(modPic).toMatchObject({ src: "/chat-pictures/b.2101.moderator.1", alt: "Mod", hidden: true });
    const cheer = shown!.one("ss-chat__cheer")!;
    expect(cheer.textContent).toBe("Cheer100");
    // The cosy look draws on paper: Twitch's cheermote for a light chat.
    expect(cheer.dataset.picture).toBe("/chat-pictures/c.2101.cheer.100.a.light");

    modPic.dispatch("load");
    expect(mod!.children).toHaveLength(1);
    expect(mod!.children[0]).toBe(modPic);
    expect(mod!.classList.contains("is-picture")).toBe(true);
    expect(modPic.hidden).toBe(false);
    sub!.one("ss-chat__badge-pic")!.dispatch("error"); // no picture: the word stays
    expect(sub!.textContent).toBe("Sub");
    expect(sub!.one("ss-chat__badge-pic")).toBeUndefined();
    expect(sub!.classList.contains("is-picture")).toBe(false);

    cheer.one("ss-chat__cheer-pic")!.dispatch("load");
    expect(cheer.one("ss-chat__cheer-pic")?.alt).toBe("Cheer");
    expect(cheer.one("ss-chat__cheer-bits")?.textContent).toBe("100");
    expect(shown!.one("ss-chat__text")?.textContent).toBe("100 <i>nice</i>");

    // Show emotes off: the cheer is its words; Show badges off: no badges at all.
    h.place("chat", "chat", { fadeAfterSeconds: 0, showEmotes: false, showBadges: false });
    h.emit(WIDGET_EVENTS.chatMessage, { ...line, id: "2" });
    const plain = h.lines().at(-1)!;
    expect(plain.find("ss-chat__badge")).toHaveLength(0);
    expect(plain.one("ss-chat__cheer")).toBeUndefined();
    expect(plain.one("ss-chat__text")?.textContent).toBe("Cheer100 <i>nice</i>");
  });
});
