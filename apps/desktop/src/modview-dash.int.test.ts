/**
 * The mod view's parts of the dashboard (decision record 64: D-49 to D-53 and MV-18's chip), used as a person would in
 * a real page: the parts page (renderer/testing/parts-page.tsx, its "modview" part) opened unseen in a browser, with
 * `window.parts` answering for the background service. The page has no network.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, type Browser, type Page } from "@playwright/test";
import { build, type Rolldown } from "vite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const src = path.dirname(fileURLToPath(import.meta.url));
const STATIC = path.resolve(src, "..", "static");
const UI = path.resolve(src, "..", "..", "..", "packages", "ui", "src");
const HTML = `<!doctype html><link rel="stylesheet" href="/js/ui/showsteward-ui.css"><link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/raids.css"><link rel="stylesheet" href="/modview-dashboard.css"><div id="root"></div><script type="module" src="/parts.js"></script>`;

let browser: Browser;
let page: Page;
let code = "";
let broken: string[] = [];

beforeAll(async () => {
  const built = (await build({
    configFile: false,
    root: path.join(src, "renderer"),
    mode: "production",
    logLevel: "error",
    publicDir: false,
    resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"], dedupe: ["react", "react-dom"] },
    oxc: { jsx: { runtime: "automatic" } },
    build: {
      write: false,
      target: "chrome140",
      minify: false,
      modulePreload: false,
      rolldownOptions: { input: path.join(src, "renderer", "testing", "parts-page.tsx"), output: { format: "es", codeSplitting: false } },
    },
  })) as Rolldown.RolldownOutput | Rolldown.RolldownOutput[];
  code = (Array.isArray(built) ? built[0]! : built).output[0].code;
  browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));
}, 120_000);
afterAll(() => browser?.close());

const parts = <T = void>(method: string, ...args: unknown[]): Promise<T> =>
  page.evaluate(([name, given]) => (globalThis as unknown as { parts: Record<string, (...a: unknown[]) => unknown> }).parts[name]!(...given), [
    method,
    args,
  ] as const) as Promise<T>;

beforeEach(async () => {
  await page?.close();
  page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.setDefaultTimeout(8_000);
  broken = [];
  page.on("pageerror", (err) => broken.push(err.message));
  await page.route("**/*", async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") return route.fulfill({ contentType: "text/html", body: HTML });
    if (pathname === "/parts.js") return route.fulfill({ contentType: "text/javascript", body: code });
    const file = pathname.startsWith("/js/ui/") ? path.join(UI, pathname.slice(7)) : path.join(STATIC, pathname);
    return route.fulfill({ contentType: "text/css", body: await readFile(file, "utf8").catch(() => "") });
  });
  await page.goto("https://parts.test/");
  await page.waitForFunction(() => "parts" in globalThis);
});

const NOW = Date.now();
const MOD = { userId: "11", login: "pixelwarden", name: "PixelWarden" };
const ROOK = { userId: "12", login: "rookwood", name: "Rookwood" };
const STATE = {
  on: true,
  ready: true,
  relay: "connected",
  relayWords: null,
  link: null,
  twitch: "ok",
  mods: [],
  modsReadAt: null,
  here: [] as unknown[],
  clashes: [] as unknown[],
  raidSuggestions: [] as unknown[],
  unmuteAsks: [] as unknown[],
  channels: { asked: true, channels: [] as unknown[], open: [] as string[] },
};
const state = (more: Partial<typeof STATE>): typeof STATE => ({ ...STATE, ...more });
const answer = (more: Partial<typeof STATE> = {}, ok = true, message: string | null = null): unknown => ({ ok, message, state: state(more) });
const line = (id: string, words: { text: string; bold?: boolean }[], mod: Record<string, unknown>, more: Record<string, unknown> = {}): unknown => ({
  id,
  at: NOW - 60_000,
  group: "mod",
  icon: "repeat",
  words,
  tone: null,
  offer: null,
  eventId: null,
  detail: null,
  mod: { by: { login: MOD.login, name: MOD.name }, how: "mod view", undoId: null, undone: false, open: null, target: null, ...mod },
  ...more,
});
const calls = (method: string): Promise<unknown[]> => parts<unknown[]>("calls", method);

describe("the mod view on the dashboard", () => {
  it("D-49: shows how many mods are here only while some are, and lists them with Take away", async () => {
    await parts("show", "modview");
    await parts("topic", "modView.state", state({}));
    await expect(page.locator("#mods-here-button").count()).resolves.toBe(0);
    // From now, not from when this file was loaded: the page has been built since.
    const now = Date.now();
    const here = [
      { ...MOD, level: "trusted", device: "phone", since: now - 48 * 60_000 },
      { ...MOD, level: "trusted", device: "computer", since: now - 5 * 60_000 },
      { ...ROOK, level: "helper", device: "computer", since: now - 12 * 60_000 },
    ];
    await parts("topic", "modView.state", state({ here }));
    const chip = page.locator("#mods-here-button");
    await expect(chip.getAttribute("aria-label")).resolves.toBe("2 mods on the mod view");
    await expect(chip.innerText()).resolves.toMatch(/2\s*mods here/);
    await chip.click();
    const list = page.getByRole("dialog", { name: "On the mod view now" });
    await expect(list.innerText()).resolves.toContain("Trusted · phone · 48 min");
    await expect(list.innerText()).resolves.toContain("Helper · computer · 12 min");
    await parts("answer", "modView.takeAway", answer({ here: here.slice(0, 2) }));
    await list.getByRole("button", { name: "Take away Rookwood's access" }).click();
    await expect.poll(() => calls("modView.takeAway")).toEqual([{ userId: "12" }]);
    await page.getByText("Rookwood's access taken away", { exact: true }).waitFor();
    // The mod view switched off: the chip goes, whoever was here.
    await parts("topic", "modView.state", state({ on: false, here }));
    await chip.waitFor({ state: "detached" });
    expect(broken).toEqual([]);
  });

  it("D-50: a mod's line has their name, Undo, and the Core's reason when it can't be put back", async () => {
    await parts("modLines", [
      line("a", [{ text: "changed the wheel " }, { text: "Punishments", bold: true }, { text: ': added "Speak only in rhymes"' }], {
        undoId: "u1",
        open: "wheel",
        target: "w1",
      }),
      line("b", [{ text: "turned shield mode on" }], { open: "shield-off" }, { icon: "shield" }),
      line("c", [{ text: "deleted a message from buy_f0llowers" }], {}, { icon: "trash" }),
      line("d", [{ text: "changed quote #213" }], { undone: true, undoId: "u2" }, { icon: "quote" }),
    ]);
    await parts("show", "modview");
    const first = page.locator('[data-id="a"]');
    await expect(first.innerText()).resolves.toMatch(/PixelWarden changed the wheel Punishments: added "Speak only in rhymes" · mod view/);
    await expect(page.locator('[data-id="b"]').getByRole("button").innerText()).resolves.toBe("Turn off");
    await expect(page.locator('[data-id="c"]').getByRole("button").count()).resolves.toBe(0);
    await expect(page.locator('[data-id="d"]').innerText()).resolves.toMatch(/changed quote #213 · undone$/);
    await expect(page.locator('[data-id="d"]').getByRole("button").count()).resolves.toBe(0);
    await parts(
      "answer",
      "modView.undo",
      answer({}, false, "Punishments has changed again since\nRookwood changed it at 20:55. Undo would lose that too, so open the wheel to change it by hand."),
    );
    await first.getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => calls("modView.undo")).toEqual([{ undoId: "u1" }]);
    await page.getByText("Punishments has changed again since", { exact: true }).waitFor();
    await page.getByText("Rookwood changed it at 20:55. Undo would lose that too, so open the wheel to change it by hand.", { exact: true }).waitFor();
    await page.getByRole("button", { name: "Open the wheel" }).waitFor();
    expect(broken).toEqual([]);
  });

  it("D-51: held changes gather in one line, each with its Undo, and Hide folds them", async () => {
    await parts("modLines", [
      line(
        "h",
        [{ text: "3 changes PixelWarden prepared", bold: true }, { text: " while ShowSteward was closed were made" }],
        {
          how: "",
          items: [
            { words: [{ text: "Punishments", bold: true }, { text: ': added "Speak only in rhymes"' }], heldAt: NOW - 3_600_000, undoId: "h1", undone: false },
            { words: [{ text: "mossy_owl: added 500 Coins" }], heldAt: NOW - 3_500_000, undoId: null, undone: false },
          ],
        },
        { icon: "clock" },
      ),
    ]);
    await parts("show", "modview");
    const held = page.locator('[data-id="h"]');
    await expect(held.innerText()).resolves.toMatch(/^\S+\s+3 changes PixelWarden prepared while ShowSteward was closed were made/);
    await expect(held.locator(".mvd-who").count()).resolves.toBe(0);
    const items = page.locator(".mvd-held-items li");
    await expect(items.count()).resolves.toBe(2);
    await expect(items.nth(0).innerText()).resolves.toMatch(/Punishments: added "Speak only in rhymes" · held \d\d:\d\d/);
    await expect(items.nth(1).getByRole("button").count()).resolves.toBe(0);
    await parts("answer", "modView.undo", answer());
    await items.nth(0).getByRole("button", { name: "Undo" }).click();
    await expect.poll(() => calls("modView.undo")).toEqual([{ undoId: "h1" }]);
    await page.getByText("Put back as it was", { exact: true }).waitFor();
    await held.getByRole("button", { name: "Hide" }).click();
    await expect(page.locator(".mvd-held-items").count()).resolves.toBe(0);
    await expect(held.getByRole("button", { name: "Show" }).getAttribute("aria-expanded")).resolves.toBe("false");
    expect(broken).toEqual([]);
  });

  it("D-51: asks about a clash once, with both sides, and sends the answer", async () => {
    await parts("show", "modview");
    const clash = {
      id: "00000000-0000-4000-8000-000000000001",
      mod: ROOK,
      what: "the wheel What to play next",
      yours: { at: NOW - 60_000, words: "Minecraft, Stardew, Tetris, Peak, Lethal Company" },
      theirs: { at: NOW - 26 * 3_600_000, words: "Minecraft, Stardew, Peak" },
      until: NOW + 7 * 24 * 3_600_000,
      asked: false,
    };
    await parts("topic", "modView.state", state({ clashes: [clash] }));
    const dialog = page.getByRole("dialog", { name: "Rookwood changed something you changed too" });
    await dialog.waitFor();
    await expect(dialog.innerText()).resolves.toContain("While ShowSteward was closed, Rookwood changed the wheel What to play next.");
    await expect(dialog.innerText()).resolves.toContain("Minecraft, Stardew, Tetris, Peak, Lethal Company");
    await expect(dialog.innerText()).resolves.toContain("Minecraft, Stardew, Peak");
    await expect(dialog.innerText()).resolves.toContain("Rookwood sees which you chose, on their page.");
    await parts("answer", "modView.answerClash", answer({ clashes: [{ ...clash, asked: true }] }));
    // A question takes no press for a moment after it opens (lesson 119).
    await page.waitForTimeout(600);
    await dialog.getByRole("button", { name: "Use Rookwood's" }).click();
    await expect.poll(() => calls("modView.answerClash")).toEqual([{ clashId: clash.id, answer: "theirs" }]);
    await dialog.waitFor({ state: "detached" });
    // One asked already, in another window: not asked again here. The chip shows that the page has drawn this state.
    const other = { ...clash, id: "00000000-0000-4000-8000-000000000002" };
    const here = [{ ...MOD, level: "trusted", device: "phone", since: NOW }];
    await parts("topic", "modView.state", state({ here, clashes: [{ ...other, asked: true }] }));
    await page.locator("#mods-here-button").waitFor();
    await expect(page.locator(".mvd-clash").count()).resolves.toBe(0);
    // The same one not asked yet is.
    await parts("topic", "modView.state", state({ here, clashes: [other] }));
    await dialog.waitFor();
    expect(broken).toEqual([]);
  });

  it("D-52: shows three raid suggestions, newest first; Raid opens the raid box and No thanks tells the mod", async () => {
    await parts("show", "modview");
    const suggestion = (id: string, login: string, ago: number): unknown => ({
      id,
      by: MOD,
      channel: { userId: id.slice(-2), login, name: login, game: "Minecraft", viewers: 212, raidedYou: null },
      at: NOW - ago,
    });
    const four = [
      suggestion("00000000-0000-4000-8000-000000000001", "oldest", 40_000),
      suggestion("00000000-0000-4000-8000-000000000002", "blockbyblockbea", 1_000),
      suggestion("00000000-0000-4000-8000-000000000003", "third", 30_000),
      suggestion("00000000-0000-4000-8000-000000000004", "second", 20_000),
    ];
    await parts("topic", "modView.state", state({ raidSuggestions: four }));
    const cards = page.locator(".mvd-sug");
    await expect(cards.count()).resolves.toBe(3);
    await expect(cards.nth(0).innerText()).resolves.toMatch(/PixelWarden suggests a raid\s+blockbyblockbea\s+Minecraft · 212 watching/);
    await expect(cards.nth(2).innerText()).resolves.toContain("third");
    await cards.nth(0).getByRole("button", { name: "Raid blockbyblockbea" }).click();
    await expect
      .poll(() => page.evaluate(() => (globalThis as unknown as { modviewOpened: unknown[] }).modviewOpened))
      .toEqual([{ kind: "raid", what: { login: "blockbyblockbea", name: "blockbyblockbea" } }]);
    await parts("answer", "modView.answerRaid", answer());
    await cards.nth(0).getByRole("button", { name: "No thanks to raiding blockbyblockbea" }).click();
    await expect.poll(() => calls("modView.answerRaid")).toEqual([{ suggestionId: "00000000-0000-4000-8000-000000000002", answer: "not-now" }]);
    await page.getByText("PixelWarden has been told: not this time", { exact: true }).waitFor();
    expect(broken).toEqual([]);
  });

  it("MV-20: a mod's question to unmute the microphone, answered with Unmute it or Not now", async () => {
    await parts("show", "modview");
    const ask = (id: string, by: typeof MOD, name: string, mic: boolean, ago: number): unknown => ({
      id,
      by,
      sound: { id: mic ? "mic" : "device-1", name, mic },
      at: NOW - ago,
    });
    const both = [
      ask("00000000-0000-4000-8000-000000000011", ROOK, "Guest microphone", false, 40_000),
      ask("00000000-0000-4000-8000-000000000012", MOD, "Microphone", true, 1_000),
    ];
    await parts("topic", "modView.state", state({ unmuteAsks: both }));
    const cards = page.locator(".mvd-unmute > .banner");
    await expect(cards.count()).resolves.toBe(2);
    await expect(cards.nth(0).innerText()).resolves.toMatch(
      /PixelWarden asks to unmute your microphone\s+Viewers will hear you as soon as you say yes\.\s+Unmute it\s+Not now/,
    );
    await expect(cards.nth(1).innerText()).resolves.toMatch(/Rookwood asks to unmute Guest microphone\s+Viewers will hear it as soon as you say yes\./);
    await parts("answer", "modView.answerUnmute", answer());
    await cards.nth(0).getByRole("button", { name: "Unmute it" }).click();
    await page.getByText("Microphone unmuted", { exact: true }).waitFor();
    await cards.nth(1).getByRole("button", { name: "Not now" }).click();
    await page.getByText("Rookwood has been told: not now", { exact: true }).waitFor();
    expect(await calls("modView.answerUnmute")).toEqual([
      { askId: "00000000-0000-4000-8000-000000000012", answer: "unmute" },
      { askId: "00000000-0000-4000-8000-000000000011", answer: "not-now" },
    ]);
    // It couldn't be: said, and the question stays.
    await parts("answer", "modView.answerUnmute", answer({}, false, "The mixer is off."));
    await cards.nth(0).getByRole("button", { name: "Unmute it" }).click();
    await page.getByText("Microphone wasn't unmuted", { exact: true }).waitFor();
    // Unmuted by hand meanwhile: the Core lets go of it, and so does the dashboard.
    await parts("topic", "modView.state", state({}));
    await cards.first().waitFor({ state: "detached" });
    expect(broken).toEqual([]);
  });

  it("D-53 and MV-18: the shield lists the channels you mod for, opens their windows, and says when one takes it away", async () => {
    await parts("show", "modview");
    await parts("topic", "modView.state", state({}));
    const shield = page.locator('#rail [aria-label="Channels you mod for"]');
    await expect(shield.count()).resolves.toBe(0);
    const channels = [
      { userId: "21", login: "comedymonkey", name: "comedymonkey", level: "trusted", live: true, appOn: true, held: 0 },
      { userId: "22", login: "pixel_patch", name: "pixel_patch", level: "helper", live: false, appOn: false, held: 0 },
    ];
    await parts("answer", "modView.channels", answer({ channels: { asked: false, channels, open: [] } }));
    await parts("topic", "modView.state", state({ channels: { asked: false, channels, open: [] } }));
    await expect(shield.locator(".pip").count()).resolves.toBe(1);
    await shield.click();
    const list = page.getByRole("dialog", { name: "Channels you mod for" });
    await expect(list.innerText()).resolves.toContain("See the channels you mod for?");
    await list.getByRole("button", { name: "Ask Twitch" }).waitFor();
    // The login beside the name: anybody can call themselves anything.
    await expect(list.innerText()).resolves.toMatch(/comedymonkey @comedymonkey\s+Live\s+Trusted\s+Open/);
    await expect(list.innerText()).resolves.toMatch(/pixel_patch @pixel_patch\s+Offline · their ShowSteward is closed\s+Helper\s+Prepare/);
    await expect(list.innerText()).resolves.toContain(
      "Only channels that have given you the mod view. Each opens in its own window, with what that channel lets you use.",
    );
    await expect.poll(() => calls("modView.channels")).toEqual([{}]);
    await list.getByRole("button", { name: "Open comedymonkey's mod view" }).click();
    await expect.poll(() => calls("modViewWindows.open")).toEqual(["comedymonkey"]);
    // The window is open: the top bar says so, and pressing it brings it forward.
    await parts("topic", "modView.state", state({ channels: { asked: true, channels, open: ["comedymonkey"] } }));
    const modding = page.locator("#modding-button");
    await expect(modding.getAttribute("aria-label")).resolves.toBe("Modding comedymonkey");
    await modding.click();
    await expect.poll(() => calls("modViewWindows.open")).toEqual(["comedymonkey", "comedymonkey"]);
    // comedymonkey takes it away.
    await parts("topic", "modView.state", state({ channels: { asked: true, channels: channels.slice(1), open: [] } }));
    await page.getByText("comedymonkey took your mod view away", { exact: true }).waitFor();
    await page.getByText("Their window has closed. Your own stream isn't affected.", { exact: true }).waitFor();
    expect(broken).toEqual([]);
  });
});
