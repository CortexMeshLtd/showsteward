import {
  ASSISTANT_TOOL_INPUTS,
  LOOK_SUGGESTION_LIMITS,
  LOOK_TOOLS,
  lookSuggestionsStateSchema,
  type LookContent,
  type LookDetail,
  type LookHome,
  type LookPlace,
  type LookResult,
  type PlayerWidget,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createOverlay, overlayLayoutArea, overlayThemeArea, ownThemesArea } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import {
  createLookSuggestions,
  createWidgetLooks,
  lookSuggestionsArea,
  looksNotShownArea,
  widgetLooksArea,
  type AnsweredSuggestion,
  type SuggestedLook,
} from "./index.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";
import { ownTheme } from "./testing/own-theme.js";

const CLAUDE = { id: "claude000", name: "Claude Desktop" };
const CODEX = { id: "codex0000", name: "Codex" };
const html = "<p class='card'>{name} {amount}</p>";
/** The goal bars of the theme in use, which have HTML of their own; nothing else has. */
const GOALS: LookHome = { theme: "own-cosy", place: { kind: "type", type: "goal" } };
const BAR: LookContent = { html: "<u>{name}</u>", css: "", files: [] };

async function pc() {
  let now = 1_000_000;
  const clock = { now: () => new Date(now) };
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [overlayLayoutArea, overlayThemeArea, ownThemesArea, widgetLooksArea, looksNotShownArea, lookSuggestionsArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  let published = 0;
  const overlay = createOverlay({
    settings,
    bus: { subscribe: () => () => undefined },
    publishState: () => void published++,
    publishEvent: () => undefined,
    clock,
    logger: silentLogger,
  });
  overlay.start();
  const goal: PlayerWidget = {
    id: "goal",
    type: "goal",
    props: { label: "New microphone", target: 100 },
    x: 0,
    y: 0,
    width: 500,
    height: 200,
    layer: 1,
    visible: true,
  };
  await overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l, i) => (i === 0 ? { ...l, widgets: [goal] } : l)) }));
  const looks = createWidgetLooks({
    settings,
    overlay,
    library: (id) => (id === "asset-1" ? { format: "png", width: 64, height: 64 } : null),
    clock,
    logger: silentLogger,
  });
  looks.start();
  const answered: AnsweredSuggestion[] = [];
  const suggestions = createLookSuggestions({ settings, looks, answered: (done) => void answered.push(done), clock, logger: silentLogger });
  suggestions.start();
  const good = (result: LookResult): LookDetail => {
    if (!result.ok) throw new Error(result.reason);
    return result.look;
  };
  await settings.set(ownThemesArea, { themes: [ownTheme("own-cosy", "Creeper Cosy"), ownTheme("own-punk", "Photocopy Punk")] });
  await settings.update(overlayThemeArea, (was) => ({ ...was, theme: "own-cosy" }));
  const bar = good(await looks.takeSuggested(GOALS, null, BAR, { who: "you", name: null }, "version"));
  return {
    settings,
    looks,
    suggestions,
    answered,
    good,
    bar,
    published: () => published,
    later: (ms: number) => (now += ms),
    now: () => looks.get(bar.id)!,
    change: (extra: Partial<SuggestedLook> = {}, by = CLAUDE) =>
      suggestions.suggest(by, { home: GOALS, revision: looks.get(bar.id)!.revision, html, css: "", ...extra }),
    /** For a place that has none. */
    fresh: (place: LookPlace, by = CLAUDE, theme = "own-cosy") => suggestions.suggest(by, { home: { theme, place }, revision: null, html, css: "" }),
    drawn: () =>
      looks
        .withLooks({ layout: { canvas: { width: 1, height: 1 }, widgets: overlay.saved().layouts[0]!.widgets } })
        .layout.widgets.map((w) => w.lookFrame?.hash),
    only: () => suggestions.get(suggestions.state().waiting[0]!.id)!,
  };
}

describe("HTML an assistant suggests", () => {
  it("changes nothing until the streamer says yes to exactly what was drawn, and leaves their own draft alone", async () => {
    const p = await pc();
    const mine: LookContent = { html: "<b>{name}</b>", css: "", files: [] };
    const drafted = p.good(await p.looks.saveDraft(p.bar.id, p.bar.revision, mine));
    const before = p.published();
    expect(await p.change({ note: "Bigger letters" })).toMatchObject({ ok: true, name: "Goal bar", themeName: "Creeper Cosy", replaced: false });
    expect([p.published(), p.now()]).toEqual([before, drafted]);
    const seen = p.only();
    expect(seen).toMatchObject({ note: "Bigger letters", assistant: CLAUDE, changedSince: false, usedBy: [{ widget: "goal" }], content: { html } });
    expect(() => lookSuggestionsStateSchema.parse(p.suggestions.state())).not.toThrow();
    // Drawn in the closed frame from its own address, and no other.
    expect(p.suggestions.document(seen.id, seen.hash)).toMatchObject({ type: "goal", html });
    expect(p.suggestions.document(seen.id, p.bar.hash)).toBeNull();

    // Another hash than the one waiting, or the look as it was before a change.
    expect(await p.suggestions.use(seen.id, "0".repeat(64), drafted.revision)).toMatchObject({ ok: false, why: "newer", suggestion: { hash: seen.hash } });
    expect(await p.suggestions.use(seen.id, seen.hash, p.bar.revision)).toMatchObject({ ok: false, why: "stale" });
    expect(await p.suggestions.use(seen.id, seen.hash, null)).toMatchObject({ ok: false, why: "stale" });
    expect(p.answered).toEqual([]);

    // Two presses are one answer.
    const [first, second] = await Promise.all([
      p.suggestions.use(seen.id, seen.hash, drafted.revision),
      p.suggestions.use(seen.id, seen.hash, drafted.revision),
    ]);
    expect(first).toMatchObject({ ok: true, look: { version: 3, hash: seen.hash, by: { who: "assistant", name: "Claude Desktop" }, draft: mine } });
    expect(second).toMatchObject({ ok: false, why: "gone" });
    expect(p.answered).toMatchObject([{ answer: "used", before: 2 }]);
    expect(p.suggestions.state().waiting).toEqual([]);
    expect(p.suggestions.document(seen.id, seen.hash)).toBeNull();
    expect(p.suggestions.from(CLAUDE.id).answered).toMatchObject([{ answer: "used", name: "Goal bar" }]);
    expect(p.suggestions.from(CODEX.id)).toEqual({ waiting: [], answered: [] });
  });

  it("is used in its own theme only, and Undo never throws away what came after it", async () => {
    const p = await pc();
    await p.fresh({ kind: "type", type: "counter" }, CLAUDE, "own-punk");
    const { id, hash } = p.only();
    const used = await p.suggestions.use(id, hash, null);
    if (!used.ok) throw new Error(used.reason);
    expect(p.settings.get(ownThemesArea).themes.map((t) => t.looks?.counter)).toEqual([undefined, used.look.id]);
    expect(await p.looks.undoSuggested(used.look.id, "0".repeat(64), null)).toMatchObject({ ok: false, why: "stale" });
    expect(await p.looks.undoSuggested(used.look.id, hash, null)).toEqual({ ok: true });
  });

  it("is kept as my draft in place of one of mine only when I agreed to lose it", async () => {
    const p = await pc();
    const mine = p.good(await p.looks.saveDraft(p.bar.id, p.bar.revision, { html: "<b>{name}</b>", css: "", files: [] }));
    await p.change();
    const { id, hash } = p.only();
    expect(await p.suggestions.keep(id, hash, mine.revision, false)).toMatchObject({ ok: false, why: "draft" });
    expect(p.now()).toEqual(mine);
    expect(await p.suggestions.keep(id, hash, mine.revision, true)).toMatchObject({ ok: true, look: { draft: { html } } });
  });

  it("never keeps one that fails a check, and says which line", async () => {
    const p = await pc();
    for (const look of HOSTILE_LOOKS) {
      const result = await p.change({ html: look.html ?? html, css: look.css ?? "" });
      expect(result, look.name).toMatchObject({ ok: false, why: "problems" });
      expect(!result.ok && result.problems[0]?.line, look.name).toBeGreaterThan(0);
    }
    expect(await p.change({ html: '<img src="a.png">', files: [{ name: "a.png", asset: "asset-gone" }] })).toMatchObject({ ok: false, why: "problems" });
    expect(p.settings.get(lookSuggestionsArea)).toEqual({ waiting: [], answered: [] });
  });

  it("takes so many from one assistant in ten minutes, and no more until they are over", async () => {
    const p = await pc();
    for (let n = 0; n < LOOK_SUGGESTION_LIMITS.sent; n++) expect(await p.change({ css: `p { margin: ${n}px }` })).toMatchObject({ ok: true });
    expect(await p.change({ css: "p { opacity: 0 }" })).toMatchObject({ ok: false, why: "often" });
    expect(await p.change({ css: "p { opacity: 0 }" }, CODEX)).toMatchObject({ ok: true });
    p.later(LOOK_SUGGESTION_LIMITS.sentMs + 1);
    expect(await p.change({ css: "p { opacity: 0 }" })).toMatchObject({ ok: true });
  });

  it("takes a note as plain words, and only the places there can be", () => {
    const suggest = ASSISTANT_TOOL_INPUTS.suggest_widget_look;
    const base = { place: "goal", revision: 1, html, css: "" };
    expect(suggest.parse({ ...base, note: " Two lines\r\nof words " }).note).toBe("Two lines\r\nof words");
    for (const note of ["\u202Egnp.exe", "a\u0000b", "a\u200Bb", "a\u2028b", "a".repeat(LOOK_SUGGESTION_LIMITS.note + 1)])
      expect(suggest.safeParse({ ...base, note }).success, JSON.stringify(note)).toBe(false);
    for (const place of ["goal/widget/w1", "alert", "alert/cheer", "alert/cheer/2"]) expect(suggest.safeParse({ ...base, place }).success, place).toBe(true);
    for (const place of ["", "goal/w1", "goal/widget/", "goal/widget/../x", "alert/cheer/0", "alert/cheer/2/3", "alert/widget/a/b", "script", "constructor"])
      expect(suggest.safeParse({ ...base, place }).success, place).toBe(false);
    for (const theme of ["cosy", "own-", "../own-a"]) expect(suggest.safeParse({ ...base, theme }).success, theme).toBe(false);
  });

  it("offers no tool, and no argument, for anything but reading, checking and suggesting", () => {
    expect(LOOK_TOOLS.map((t) => [t.name, t.readOnly])).toEqual([
      ["list_widget_looks", true],
      ["get_widget_look", true],
      ["get_widget_look_format", true],
      ["check_widget_look", true],
      ["suggest_widget_look", false],
    ]);
    const words = LOOK_TOOLS.flatMap((t) => Object.keys(ASSISTANT_TOOL_INPUTS[t.name].shape));
    expect([...new Set(words)].sort()).toEqual(["css", "files", "html", "note", "ownWay", "place", "revision", "theme", "type", "version"]);
  });
});
