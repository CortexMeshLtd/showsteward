/**
 * S-O36 used as a person would, in a real page (renderer/testing/parts-page.tsx): an answer is about exactly what is on
 * show, Esc and Decide later answer nothing, and what an assistant wrote is only ever words.
 */
import type { Locator } from "@playwright/test";
import type { LookSuggestionDetail } from "@showsteward/protocol";
import { beforeEach, expect, it } from "vitest";
import { broken, focusedOn, page, parts, usePartsPage } from "./window-parts-page.test.js";

usePartsPage();

const HTML = `<img src=x onerror="window.__ran=1"><script>window.__ran=1</script>`;
const hash = (n: number): string => String(n).repeat(64);
const id = "sug-000000000001";
const by = { who: "you" as const, name: null };
const version = (number: number, html: string) => ({ html, css: ".card { color: white }", files: [], number, hash: hash(number), by, from: null, at: 1 });
const home = { theme: "own-mine", place: { kind: "type" as const, type: "goal" as const } };
const detail = (n: number, change: Partial<LookSuggestionDetail> = {}): LookSuggestionDetail => {
  const usedBy = [{ layout: "main", layoutName: "Gameplay", widget: "goal" }];
  const base = {
    id: "look-1",
    home,
    name: "Goal bar",
    themeName: "My Marquee",
    named: true,
    type: "goal" as const,
    revision: 3,
    version: 2,
    hash: hash(2),
    at: 1,
    by,
    draftAt: null,
    held: false,
    passes: true,
    usedBy,
  };
  const check = { hash: hash(n), ok: true, problems: [], bytes: 10, parts: 1 };
  const now = version(2, "<p>{name}</p>");
  return {
    id,
    assistant: { id: "claude000", name: `Claude ${HTML}` },
    home,
    look: "look-1",
    type: "goal",
    hash: hash(n),
    at: Date.now(),
    name: "Goal bar",
    themeName: "My Marquee",
    usedBy,
    content: { html: `<p>{name} ${n}</p>\n${HTML}`, css: ".card { color: red }", files: [] },
    note: `First line\n${HTML}`,
    check,
    current: { ...base, fault: null, current: now, draft: null, check: { ...check, hash: hash(2) }, versions: [] },
    now: { html: now.html, css: now.css, files: [] },
    changedSince: false,
    ...change,
  };
};
/** What the Core says waits now. */
const waits = (n: number | null) => {
  const { content: _c, note: _n, check: _k, current: _u, now: _w, changedSince: _s, ...summary } = detail(n ?? 0);
  return parts("topic", "lookSuggestions.state", { waiting: n === null ? [] : [summary] });
};
const button = (name: string): Locator => page.getByRole("dialog").last().getByRole("button", { name, exact: true });
const asked = (method: string) => parts<unknown[]>("calls", method);

beforeEach(async () => {
  await waits(4);
  await parts("topic", "widgetLooks.state", { looks: [], theme: { id: "own-mine", name: "My Marquee", own: true } });
  await parts("answer", "overlayThemes.list", { themes: [] });
  await parts("answer", "lookSuggestions.get", { suggestion: detail(4) });
});

it("shows both, the note and the code as plain words, and starts on Decide later", async () => {
  await parts("show", "suggestion");
  await expect.poll(() => focusedOn(button("Decide later"))).toBe(true);
  const dialog = page.getByRole("dialog");
  expect(await dialog.getByRole("img").allInnerTexts()).toEqual(["look-1 2222 usual 0", `${id} 4444 usual 0`]);
  await button("A very long name").click();
  await button("A very long name").click();
  expect(await dialog.getByRole("img").allInnerTexts()).toEqual(["look-1 2222 long 2", `${id} 4444 long 2`]);
  // Its name, its note and its code: letters, and no element made of them.
  expect(await dialog.innerText()).toContain(HTML);
  expect(await dialog.locator("img, script").count()).toBe(0);
  expect(await page.evaluate(() => (globalThis as { __ran?: number }).__ran)).toBeUndefined();
  const lines = page.getByRole("region", { name: "Lines that change" }).locator(".d");
  expect(await lines.allTextContents()).toEqual(["Taken out: <p>{name}</p>", "Added: <p>{name} 4</p>", `Added: ${HTML}`]);
  await page.keyboard.press("Escape");
  await expect.poll(() => asked("suggestion.close")).toHaveLength(1);
  for (const method of ["use", "keep", "turnDown"]) expect(await asked(`lookSuggestions.${method}`)).toEqual([]);
  expect(broken).toEqual([]);
});

it("holds every answer back when a newer one comes, and then answers about the newer one", async () => {
  await parts("show", "suggestion");
  await button("Use on stream").waitFor();
  await parts("answer", "lookSuggestions.get", { suggestion: detail(5) });
  await waits(5);
  await page.getByText("has just sent a newer version of this").waitFor();
  // Still the one that was on show.
  expect(await page.getByRole("img").last().innerText()).toContain("4444");
  for (const name of ["Use on stream", "Don't use it", "Open in the editor"]) expect(await button(name).isDisabled(), name).toBe(true);
  await button("Show the newer one").click();
  await expect.poll(() => page.getByRole("img").last().innerText()).toContain("5555");
  await parts("answer", "lookSuggestions.use", {
    ok: false,
    why: "stale",
    reason: "This HTML has changed since you opened this.",
    suggestion: detail(5, { changedSince: true }),
  });
  await button("Use on stream").click();
  await page.getByText("This HTML has changed since you opened this.").waitFor();
  expect(await asked("lookSuggestions.use")).toEqual([{ id, hash: hash(5), revision: 3 }]);
  await waits(null);
  await page.getByText("This isn't waiting any more").waitFor();
  expect(await button("Use on stream").isDisabled()).toBe(true);
});

it("says which theme it is for, and stands beside what is there where the place has no HTML of its own", async () => {
  const none = detail(4, { look: null, current: null, usedBy: [], home: { ...home, theme: "own-other" }, themeName: "Creeper Cosy" });
  await parts("answer", "lookSuggestions.get", { suggestion: none });
  await parts("show", "suggestion");
  const dialog = page.getByRole("dialog");
  await dialog.getByText("in Creeper Cosy, which isn't on your overlay now").waitFor();
  await dialog.getByRole("heading", { name: "As it is now" }).waitFor();
  expect(await dialog.getByRole("img").allInnerTexts()).toEqual(["built-in usual 0", `${id} 4444 usual 0`]);
  await parts("answer", "lookSuggestions.use", { ok: false, why: "gone", reason: "It isn't there.", suggestion: null });
  await button("Use it in Creeper Cosy").click();
  await expect.poll(() => asked("lookSuggestions.use")).toEqual([{ id, hash: hash(4), revision: null }]);
});

it("asks before it takes the place of the streamer's own changes", async () => {
  const { current } = detail(4);
  const draft = { html: "<b>mine</b>", css: "", files: [], by, at: 1, basedOn: 2, from: null };
  await parts("answer", "lookSuggestions.get", { suggestion: detail(4, { current: { ...current!, draft } }) });
  await parts("show", "suggestion");
  await button("Open in the editor").click();
  await page.getByRole("heading", { name: "Replace your changes to Goal bar?" }).waitFor();
  // A question takes no press for half a second.
  await page.waitForTimeout(600);
  await button("Keep my changes").click();
  expect(await asked("lookSuggestions.keep")).toEqual([]);
  await button("Open in the editor").click();
  await page.getByRole("heading", { name: "Replace your changes to Goal bar?" }).waitFor();
  await page.waitForTimeout(600);
  await button("Replace my changes").click();
  await expect.poll(() => asked("lookSuggestions.keep")).toEqual([{ id, hash: hash(4), revision: 3, replaceDraft: true }]);
});
