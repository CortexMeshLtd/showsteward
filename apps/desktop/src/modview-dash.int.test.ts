/**
 * The mod view on the dashboard (decision record 64: D-49 to D-53 and MV-20), used as a person would in
 * a real page: the parts page (renderer/testing/parts-page.tsx, its "modview" part) opened unseen in a browser, with
 * `window.parts` answering for the background service. The page has no network.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { broken, NOON as NOW, page, parts, takesPresses, usePartsPage } from "./window-parts-page.test.js";

usePartsPage({ sheets: ["app.css", "raids.css", "modview-dashboard.css"], viewport: { width: 1100, height: 760 } });
/** The page's day stands still, so "48 min" stays that however long a test takes. Its timers go on. */
beforeEach(() => page.clock.setFixedTime(NOW));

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
const calls = (method: string): Promise<unknown[]> => parts<unknown[]>("calls", method);
const id = (n: number): string => `00000000-0000-4000-8000-00000000000${n}`;

describe("the mod view on the dashboard", () => {
  it("D-49 to D-53 and MV-20: each button answers for the one it is beside, and says what came of it", async () => {
    await parts("show", "modview");
    const press = (name: string): Promise<void> => page.getByRole("button", { name, exact: true }).click();

    // The mod beside the button loses their access, never the first in the list.
    const here = [MOD, ROOK].map((mod, i) => ({ ...mod, level: "trusted", device: "phone", since: NOW - i * 60_000 }));
    await parts("topic", "modView.state", state({ here }));
    await page.locator("#mods-here-button").click();
    await parts("answer", "modView.takeAway", answer());
    await press("Take away Rookwood's access");
    await expect.poll(() => calls("modView.takeAway")).toEqual([{ userId: "12" }]);

    // Using the mod's change isn't the same as not now.
    const clash = { id: id(1), mod: ROOK, what: "the wheel Forfeits", yours: { at: NOW, words: "A" }, theirs: { at: NOW, words: "B" }, until: NOW + 60_000 };
    await parts("answer", "modView.answerClash", answer());
    await parts("topic", "modView.state", state({ clashes: [{ ...clash, asked: false }] }));
    await takesPresses(page.getByRole("dialog"));
    await press("Use Rookwood's");
    await expect.poll(() => calls("modView.answerClash")).toEqual([{ clashId: id(1), answer: "theirs" }]);

    const raid = (n: number, login: string): unknown => ({
      id: id(n),
      by: MOD,
      channel: { userId: String(n), login, name: login, game: "Minecraft", viewers: 212, raidedYou: null },
      at: NOW - n,
    });
    await parts("answer", "modView.answerRaid", answer());
    await parts("topic", "modView.state", state({ raidSuggestions: [raid(2, "first"), raid(3, "second")] }));
    await press("Raid second");
    const opened = (): Promise<unknown> => page.evaluate(() => (globalThis as unknown as { modviewOpened: unknown[] }).modviewOpened);
    await expect.poll(opened).toEqual([{ kind: "raid", what: { login: "second", name: "second" } }]);
    await press("No thanks to raiding second");
    await expect.poll(() => calls("modView.answerRaid")).toEqual([{ suggestionId: id(3), answer: "not-now" }]);

    const ask = (n: number, by: typeof MOD, name: string): unknown => ({ id: id(n), by, sound: { id: name, name, mic: false }, at: NOW - n });
    await parts("answer", "modView.answerUnmute", answer());
    await parts("topic", "modView.state", state({ unmuteAsks: [ask(4, MOD, "Guest")] }));
    await press("Unmute it");
    await page.getByText("Guest unmuted", { exact: true }).waitFor();
    await parts("topic", "modView.state", state({ unmuteAsks: [ask(5, ROOK, "Capture card")] }));
    await press("Not now");
    await page.getByText("Rookwood has been told: not now", { exact: true }).waitFor();

    await parts("topic", "modView.state", state({ channels: { asked: true, channels: [], open: ["comedymonkey"] } }));
    await page.locator("#modding-button").click();
    await expect.poll(() => calls("modViewWindows.open")).toEqual(["comedymonkey"]);
    expect(broken).toEqual([]);
  });

  it("D-51: a held change has an Undo of its own, and says why it can't be put back", async () => {
    const item = (undoId: string, text: string): unknown => ({ words: [{ text }], heldAt: NOW, undoId, undone: false });
    const mod = { by: MOD, how: "", undoId: null, undone: false, open: null, target: null, items: [item("h1", "Punishments"), item("h2", "Forfeits")] };
    const words = [{ text: "2 changes PixelWarden prepared" }];
    await parts("modLines", [{ id: "h", at: NOW, group: "mod", icon: "clock", words, tone: null, offer: null, eventId: null, detail: null, mod }]);
    await parts("show", "modview");
    await parts("answer", "modView.undo", answer({}, false, "Forfeits has changed again since\nRookwood changed it at 20:55."));
    await page.locator(".mvd-held-items li").nth(1).getByRole("button").click();
    await expect.poll(() => calls("modView.undo")).toEqual([{ undoId: "h2" }]);
    await page.getByText("Rookwood changed it at 20:55.", { exact: true }).waitFor();
    expect(broken).toEqual([]);
  });

  it("MV-20: a microphone that couldn't be unmuted for a mod is said, and the question stays", async () => {
    await parts("show", "modview");
    const ask = { id: "00000000-0000-4000-8000-000000000012", by: MOD, sound: { id: "mic", name: "Microphone", mic: true }, at: NOW - 1_000 };
    await parts("topic", "modView.state", state({ unmuteAsks: [ask] }));
    const cards = page.locator(".mvd-unmute > .banner");
    await parts("answer", "modView.answerUnmute", answer({}, false, "The mixer is off."));
    await cards.nth(0).getByRole("button", { name: "Unmute it" }).click();
    await page.getByText("Microphone wasn't unmuted", { exact: true }).waitFor();
    expect(await cards.count()).toBe(1);
    expect(broken).toEqual([]);
  });
});
