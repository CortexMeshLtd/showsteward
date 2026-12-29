/**
 * A chat look as it is on stream (decision 72, S-O34), in a real Chromium with the checker switched off: its messages and
 * Twitch's pictures reach a closed frame that can load neither, a message a mod removes goes at once, and whatever a viewer
 * writes stays words. Nothing in the frame asks anything of an outside server, with a control that shows the test would see it.
 */
import { LOOK_TYPES, lookHasPictures, type LookType } from "@showsteward/protocol";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { until } from "../ports/testing.js";
import { builtInLook } from "./built-in.js";
import { chatServer, frameAddress, gif, HASH, png, type ChatPage, type ChatServer } from "./testing/chat-page.js";
import { HOSTILE_LOOKS, HOSTILE_NAMES } from "./testing/hostile.js";

let chat: ChatServer;
let c: ChatPage;

const HTML = '<div class="chat"><div class="line" each="message"><b>{name}</b><span>{message}</span></div></div>';
const CSS = `.chat { position: absolute; bottom: 0; display: flex; flex-direction: column; font: 26px var(--ss-font) }
.line { animation: rise 300ms both } .line b { color: var(--name-colour) } .line.mod { background: rgb(1, 2, 3) }
@keyframes rise { from { opacity: 0; transform: translateY(20px) } }`;

beforeAll(async () => {
  chat = await chatServer();
}, 120_000);
afterAll(() => chat?.stop());
beforeEach(async () => {
  await c?.page.context().close();
  chat.pictures.clear();
  chat.give("bubbles", HTML, CSS);
  c = await chat.open();
});

/** Core's own code knows no page, so what is run in one is written as words. */
const inLook = <T>(code: string, id?: string): Promise<T> => c.frame(id).evaluate<T>(code);
const LINES = '[...document.querySelectorAll(".line")]';
const lines = () => inLook<string[]>(`${LINES}.map((l) => l.textContent)`);
const images = () => inLook<number>("document.images.length");
const ofFrames = () => c.asked.filter((r) => r.from.includes("/look/")).map((r) => r.url);
const seesLines = (expected: readonly string[]) => until(async () => expect(await lines()).toEqual(expected));
const seesImages = (count: number) => until(async () => expect(await images()).toBe(count));
const emote = (id: string, text = id) => ({ emote: id, text });

describe("a chat look, in a real browser", () => {
  it("draws the messages on show with their classes, colours and pictures, each as its words until its picture is in", async () => {
    chat.pictures.set("e.25", png(56));
    chat.pictures.set("e.moves", gif());
    chat.pictures.set("b..moderator.1", png(36));
    chat.pictures.set("c..cheer.100.a.dark", png(56));
    chat.pictures.set("e.slow", "never");
    chat.pictures.set("e.heavy", Buffer.concat([png(8), Buffer.alloc(3 * 1024 * 1024)]));
    chat.pictures.set("e.vast", png(3000));
    chat.pictures.set("e.page", Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="window.__ran=1"/>'));
    c.show({ props: { fadeAfterSeconds: 0, nameColours: "viewer" } });
    c.say("1", {
      name: "PixelWarden",
      color: "#ff7ab8",
      badges: ["moderator"],
      badgePictures: [{ badge: "moderator", setId: "moderator", version: "1" }],
      fragments: [{ text: "hi " }, emote("25", "Kappa"), emote("moves", "Dance"), { text: " Cheer100", cheer: { prefix: "cheer", tier: 100, bits: 100 } }],
    });
    c.say("2", { badges: ["vip"], fragments: ["slow", "heavy", "vast", "page", "gone"].map((id) => emote(id)) });
    await c.until();
    await seesImages(4);
    const first = await inLook(`(() => {
      const line = document.querySelector(".line");
      return {
        classes: line.className,
        back: getComputedStyle(line).backgroundColor,
        name: getComputedStyle(line.querySelector("b")).color,
        text: line.textContent,
        pictures: [...line.querySelectorAll("img")].map((i) => [i.className, i.alt, i.naturalWidth, new URL(i.src).protocol]),
      };
    })()`);
    expect(first).toEqual({
      classes: "line mod",
      back: "rgb(1, 2, 3)",
      name: "rgb(255, 122, 184)",
      text: "PixelWardenhi 100",
      pictures: [
        ["ss-badge ss-mod", "Mod", 36, "blob:"],
        ["ss-emote", "Kappa", 56, "blob:"],
        ["ss-emote", "Dance", 28, "blob:"],
        ["ss-emote", " Cheer", 56, "blob:"],
      ],
    });
    // The ones that never come, are too big, or aren't pictures, are their words for good; so is a badge Twitch sent none for.
    const refused = ["heavy", "page", "gone"].map((id) => ["no-picture", `/chat-pictures/e.${id}`]);
    // How big a picture is, is only seen where it is drawn, so the look has that one and turns it down itself.
    const handed = [...refused, ["picture", "/chat-pictures/e.vast"]];
    await until(async () => expect(await c.page.evaluate("window.__handed")).toEqual(expect.arrayContaining(handed)));
    await c.still("bubbles");
    expect((await lines())[1]).toBe("VIPViewer2slowheavyvastpagegone");
    expect(await inLook('"__ran" in window')).toBe(false);
    // The frame asked for its own script, and nothing for any of them.
    expect(ofFrames().map((url) => new URL(url).pathname)).toEqual(["/overlay/look.js"]);
  });

  it("moves an emote as the built-in chat does", async () => {
    chat.pictures.set("e.moves", gif());
    chat.give("bubbles", HTML, "img { position: fixed; left: 0; top: 0; width: 100px; height: 100px !important }");
    c.show({});
    c.say("1", { fragments: [emote("moves")] });
    await c.until();
    await seesImages(1);
    // Before anything is taken: the picture is drawn, and not the words it stands for.
    await c.still("bubbles");
    const seen = new Set<string>();
    await until(async () => {
      seen.add((await c.page.screenshot({ clip: { x: 140, y: 140, width: 4, height: 4 } })).toString("base64"));
      expect(seen.size).toBe(2);
    });
  });

  it("writes names, messages and emotes' words as those very letters, whatever they hold", async () => {
    c.show({});
    chat.pictures.set("e.25", png(8));
    for (const [i, words] of HOSTILE_NAMES.entries()) c.say(String(i), { name: words, color: "#ffffff", fragments: [{ text: words }, emote("25", words)] });
    await c.until();
    await seesImages(HOSTILE_NAMES.length);
    const got = await inLook(`({
      names: [...document.querySelectorAll(".line b")].map((e) => e.textContent),
      messages: [...document.querySelectorAll(".line span")].map((e) => e.textContent),
      words: [...document.images].map((i) => i.alt),
      elements: [...new Set([...document.body.querySelectorAll("*")].map((e) => e.localName))].sort(),
      attributes: [...new Set([...document.body.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()))].sort(),
      styles: document.querySelectorAll("style").length,
      ran: "__ran" in window,
    })`);
    expect(got).toEqual({
      names: HOSTILE_NAMES,
      messages: HOSTILE_NAMES,
      words: HOSTILE_NAMES,
      elements: ["b", "div", "img", "span"],
      attributes: ["alt", "class", "decoding", "draggable", "src"],
      styles: 2,
      ran: false,
    });
    expect(ofFrames()).toHaveLength(1);
  });

  it("takes a removed message off at once, also while the theme's font is still on its way", async () => {
    c.show({});
    for (const id of ["1", "2", "3", "4"]) c.say(id, id === "2" || id === "4" ? { userId: "troll" } : {});
    await c.until();
    await until(async () => expect(await lines()).toHaveLength(4));
    c.emit("overlay.chat.delete", { id: "1" });
    await c.caughtUp();
    expect(await lines()).toEqual(["Viewer2line 2", "Viewer3line 3", "Viewer4line 4"]);
    c.emit("overlay.chat.clear_user", { userId: "troll" });
    await c.caughtUp();
    expect(await lines()).toEqual(["Viewer3line 3"]);
    c.emit("overlay.chat.change", { id: "3", userId: "u-3", name: "A viewer", badges: [], action: false, fragments: [{ text: "****" }] });
    await c.caughtUp();
    expect(await lines()).toEqual(["A viewer****"]);
    // Another look of the theme's, in a font that takes longer than anybody would wait.
    await c.page.route("**/assets/*", () => undefined);
    c.show({}, { theme: { look: "marquee", font: "rounded" } });
    await until(() => c.asked.some((r) => r.url.endsWith("nunito.ttf")));
    c.emit("overlay.chat.clear", {});
    await c.caughtUp();
    expect(await lines()).toEqual([]);
  });

  it("brings in only new messages: the ones there aren't moved, drawn again or animated again", async () => {
    c.show({});
    for (const id of ["1", "2", "3"]) c.say(id);
    await c.until();
    const running = () => inLook<number[]>(`${LINES}.map((l) => l.getAnimations().filter((a) => a.playState === "running").length)`);
    // Said a while ago: they don't come in again because the look has.
    await until(async () => expect(await running()).toEqual([0, 0, 0]));
    await inLook(`(() => {
      const seen = (window.seen = { started: 0, moved: 0 });
      document.addEventListener("animationstart", () => seen.started++);
      new MutationObserver((list) => (seen.moved += list.reduce((n, m) => n + m.addedNodes.length + m.removedNodes.length, 0)))
        .observe(document.querySelector(".chat"), { childList: true });
    })()`);
    for (const id of ["4", "5"]) c.say(id);
    await c.still("bubbles");
    expect(await inLook("window.seen")).toEqual({ started: 2, moved: 2 });
    // The panic button hides everything; what comes back is still, in every frame drawn, and nothing said meanwhile is lost.
    await inLook(`(() => {
      const half = (window.half = new Set());
      const look = () => {
        for (const line of ${LINES}) if (getComputedStyle(line).opacity !== "1") half.add(line.textContent);
        window.__drawn(look);
      };
      look();
    })()`);
    c.show({}, { hidden: true });
    await c.caughtUp();
    c.say("6");
    c.show({});
    await until(async () => expect((await lines()).at(-1)).toBe("Viewer6line 6"));
    c.show({ props: { fadeAfterSeconds: 0, newest: "top" } });
    await until(async () => expect((await lines())[0]).toBe("Viewer6line 6"));
    await c.still("bubbles");
    const half = await inLook<string[]>("[...window.half]");
    expect(half.filter((line) => line !== "Viewer6line 6")).toEqual([]);
    expect(await inLook("document.body.dataset.newest")).toBe("top");
  });

  it("changes places with the built-in chat at once, so no message is ever seen twice or not at all", async () => {
    c.show({});
    for (const id of ["1", "2"]) c.say(id);
    /** What a viewer sees in every frame drawn: the built-in lines, the look, both or neither. */
    await c.page.evaluate(`(() => {
      const seen = (window.seen = new Set());
      const look = () => {
        const list = document.querySelector(".ss-drawn");
        const frame = document.querySelector(".ss-look");
        if (list) {
          const builtIn = getComputedStyle(list).visibility === "visible" && getComputedStyle(list).opacity === "1";
          const own = frame !== null && getComputedStyle(frame).opacity !== "0" && getComputedStyle(frame).display !== "none";
          seen.add([builtIn && "built-in", own && "look"].filter(Boolean).join(" and "));
        }
        window.__drawn(look);
      };
      look();
    })()`);
    await c.until();
    await until(async () => expect(await lines()).toHaveLength(2));
    // It goes somewhere, which is one way for it to fail.
    await c.page.evaluate('document.querySelector("iframe.ss-look").src += "?again"');
    await c.until("undrawn");
    c.say("3");
    expect(await c.page.locator(".ss-drawn .line").count()).toBe(3);
    c.show({ lookFrame: { look: "bubbles", hash: HASH, at: 1, turn: 1 } });
    await c.until();
    await seesLines(["Viewer1line 1", "Viewer2line 2", "Viewer3line 3"]);
    await c.still("bubbles");
    expect(await c.page.evaluate("[...window.seen].sort()")).toEqual(["built-in", "look"]);
  });

  it("draws the copy of the built-in look in its box, from the end new messages come in at", async () => {
    const { html, css } = builtInLook("chat");
    chat.give("bubbles", html, css);
    c.show({});
    for (let i = 0; i < 16; i++) c.say(String(i), { fragments: [{ text: "that creeper had a plan ".repeat(4) }] });
    await c.until();
    const box = (at: "first" | "last") =>
      inLook(`(() => {
        const all = ${LINES};
        const { top, bottom, left, right } = all.at(${at === "first" ? 0 : -1}).getBoundingClientRect();
        return { top: Math.round(top), bottom: Math.round(innerHeight - bottom), inside: left >= 0 && right <= innerWidth, count: all.length };
      })()`);
    await until(async () => expect(await box("last")).toMatchObject({ bottom: 0, inside: true, count: 16 }));
    c.show({ props: { fadeAfterSeconds: 0, newest: "top" } });
    await until(async () => expect(await box("first")).toMatchObject({ top: 0, inside: true, count: 16 }));
  });
});

describe("the policy of a chat look's frame", () => {
  it("lets in pictures it is handed and nothing from an outside server, whatever its HTML and CSS hold or a script tried", async () => {
    const AWAY = "http://evil.test";
    const TRIED = ["/beacon", "/css.png", "/fetch", "/font.ttf", "/frame", "/html.png", "/image.png", "/sheet.css"];
    const attempts = async (id: string, headers: Record<string, string>): Promise<string[]> => {
      const url = frameAddress(chat.port, id);
      await c.page.route(url, (route) =>
        route.fulfill({
          contentType: "text/html",
          headers,
          body: `<!doctype html><style>p { background: url(${AWAY}/css.png) }</style><body><p>a</p><img src="${AWAY}/html.png">`,
        }),
      );
      const before = c.asked.length;
      await c.page.evaluate(`new Promise((done) => {
        const frame = document.createElement("iframe");
        frame.setAttribute("sandbox", "allow-scripts");
        frame.src = "${url}";
        frame.addEventListener("load", done);
        document.body.append(frame);
      }).then(() => undefined)`);
      // Playwright runs this past the policy on scripts, so only the frame's other walls are tried.
      const frame = c.page.frames().find((f) => f.url() === url)!;
      await frame.evaluate(`(async () => {
          const quietly = async (run) => {
            try {
              await run();
            } catch {
              // Refused.
            }
          };
          const add = (name, given) => document.body.append(Object.assign(document.createElement(name), given));
          await quietly(() => add("img", { src: "${AWAY}/image.png" }));
          await quietly(() => fetch("${AWAY}/fetch"));
          await quietly(() => navigator.sendBeacon("${AWAY}/beacon"));
          await quietly(() => new FontFace("x", "url(${AWAY}/font.ttf)").load());
          await quietly(() => add("iframe", { src: "${AWAY}/frame" }));
          await quietly(() => add("link", { rel: "stylesheet", href: "${AWAY}/sheet.css" }));
        })()`);
      // The browser says of a frame it stopped only which server it was for.
      const paths = (urls: readonly string[]) =>
        [...new Set(urls)].filter((u) => URL.canParse(u) && new URL(u).origin === AWAY).map((u) => new URL(u).pathname.replace(/^\/$/, "/frame"));
      const out = () => paths(c.asked.slice(before).map((r) => r.url)).sort();
      // Each has got out, or the browser has said that the policy stopped it: none is still to come.
      await until(async () => expect([...out(), ...paths(await frame.evaluate<string[]>("window.__stopped"))].sort()).toEqual(TRIED));
      return out();
    };
    // The control: with no policy each of them gets out, so this test can fail.
    expect(await attempts("open", {})).toEqual(TRIED);
    // The policy ShowSteward's server sends with a chat look, and with any other.
    const sent = async (type: LookType): Promise<string> => {
      chat.give("held", "<p>a</p>", "", type);
      return (await fetch(frameAddress(chat.port, "held"))).headers.get("content-security-policy") ?? "";
    };
    const [policy, plain] = [await sent("chat"), await sent("goal")];
    expect(await attempts("held", { "Content-Security-Policy": policy })).toEqual([]);
    // Only a look with a viewer's message, a track's cover, an emote or the streamer's own picture in it may show pictures made of bytes, and that is all the difference there is.
    expect(policy.replace(" blob:", "")).toBe(plain);
    expect(plain).not.toContain("blob:");
    for (const type of LOOK_TYPES) expect(await sent(type), type).toBe(lookHasPictures(type) ? policy : plain);
    expect(LOOK_TYPES.filter(lookHasPictures)).toEqual(["chat", "chat-highlight", "now-playing", "image", "emote-wall"]);
    expect(policy).not.toMatch(/data:|https:|allow-same-origin/);
  });

  it("holds each hostile look round a message, and the overlay asks for nothing because of it", async () => {
    chat.pictures.set("e.25", png(8));
    for (const [i, { html = "", css = "" }] of HOSTILE_LOOKS.entries())
      chat.give(`h${i}`, `<div class="line" each="message">{name}: {message}</div>${html}`, css);
    const ids = [...HOSTILE_LOOKS.keys()];
    for (const i of ids) {
      if (i % 8 === 0) {
        c.show(ids.slice(i, i + 8).map((i) => ({ id: `chat-${i}`, lookFrame: { look: `h${i}`, hash: HASH, at: 1, turn: 0 } })));
        c.say(`m${i}`, { fragments: [emote("25", "Kappa")] });
      }
      await c.until("shown", `h${i}`);
      expect(await inLook('"__ran" in window', `h${i}`), HOSTILE_LOOKS[i]!.name).toBe(false);
    }
    expect(new Set(ofFrames().map((url) => new URL(url).pathname))).toEqual(new Set(["/overlay/look.js"]));
    expect(await c.page.evaluate('"__ran" in window')).toBe(false);
  });
});
