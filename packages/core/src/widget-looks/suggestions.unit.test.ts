import {
  ASSISTANT_TOOL_INPUTS,
  LOOK_SUGGESTION_LIMITS,
  LOOK_TOOLS,
  LOOK_TYPES,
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
import { createLookSuggestions, createWidgetLooks, lookSuggestionsArea, widgetLooksArea, type AnsweredSuggestion, type SuggestedLook } from "./index.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";
import { ownTheme } from "./testing/own-theme.js";

const CLAUDE = { id: "claude000", name: "Claude Desktop" };
const CODEX = { id: "codex0000", name: "Codex" };
const html = "<p class='card'>{name} {amount}</p>";
/** The goal bars of the theme in use, which have HTML of their own; nothing else has. */
const GOALS: LookHome = { theme: "own-cosy", place: { kind: "type", type: "goal" } };
const ONE: LookPlace = { kind: "widget", type: "goal", widget: "goal" };
const COUNTERS: LookPlace = { kind: "type", type: "counter" };
const BAR: LookContent = { html: "<u>{name}</u>", css: "", files: [] };

async function pc() {
  let now = 1_000_000;
  const clock = { now: () => new Date(now) };
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [overlayLayoutArea, overlayThemeArea, ownThemesArea, widgetLooksArea, lookSuggestionsArea],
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

  it("is kept as a draft only in place of one the streamer agreed to lose, and turned down without a trace on the look", async () => {
    const p = await pc();
    const drafted = p.good(await p.looks.saveDraft(p.bar.id, p.bar.revision, { html: "<b>{name}</b>", css: "", files: [] }));
    await p.change();
    const { id, hash } = p.only();
    expect(await p.suggestions.keep(id, hash, drafted.revision, false)).toMatchObject({ ok: false, why: "draft" });
    expect(p.now()).toEqual(drafted);
    expect(await p.suggestions.keep(id, hash, drafted.revision, true)).toMatchObject({
      ok: true,
      look: { version: 2, hash: p.bar.hash, draft: { html, basedOn: 2, by: { who: "assistant", name: "Claude Desktop" } } },
    });
    const kept = p.now();
    await p.change({ css: "p { color: red }" });
    const other = p.only();
    expect(await p.suggestions.turnDown(other.id, hash)).toMatchObject({ ok: false, suggestion: { hash: other.hash } });
    expect(await p.suggestions.turnDown(other.id, other.hash)).toEqual({ ok: true, suggestion: null });
    expect(p.now()).toEqual(kept);
    expect(p.answered.map((a) => a.answer)).toEqual(["kept", "turned-down"]);
  });

  it("gives a place its first HTML in that theme only, and Undo takes it away again", async () => {
    const p = await pc();
    expect(await p.fresh(ONE, CLAUDE, "own-punk")).toMatchObject({ ok: true, name: "Goal: New microphone" });
    expect(p.only()).toMatchObject({ look: null, current: null, now: { html: expect.stringContaining("{name}") as string } });
    // The streamer started some of their own while it waited.
    const home = { theme: "own-punk", place: ONE };
    const started = await p.looks.startAt(home, BAR);
    const { id, hash } = p.only();
    expect(await p.suggestions.use(id, hash, null)).toMatchObject({ ok: false, why: "stale" });
    expect(await p.suggestions.keep(id, hash, 1, false)).toMatchObject({ ok: false, why: "draft" });
    await p.looks.dropDraft(started.ok ? started.look.id : "", 1);
    const before = p.drawn();
    expect(await p.suggestions.use(id, hash, null)).toMatchObject({ ok: true, look: { version: 2, named: true, held: false } });
    // That theme isn't on stream.
    expect(p.drawn()).toEqual(before);
    const { look, before: was } = p.answered[0]!;
    expect(was).toBeNull();
    expect(p.settings.get(ownThemesArea).themes.map((t) => t.ones)).toEqual([undefined, { widgets: { goal: look!.id }, alerts: {} }]);

    // Undo is only for what the streamer said yes to, while it is still what is used.
    expect(await p.looks.undoSuggested(look!.id, "0".repeat(64), was)).toMatchObject({ ok: false, why: "stale" });
    expect(await p.looks.undoSuggested(look!.id, look!.hash, was)).toEqual({ ok: true });
    expect([p.looks.at(home), p.settings.get(ownThemesArea).themes[1]!.ones]).toEqual([null, undefined]);
    // Where there was some, the version before it is the next one.
    await p.change();
    const change = p.only();
    const used = await p.suggestions.use(change.id, change.hash, p.now().revision);
    expect(await p.looks.undoSuggested(p.bar.id, used.ok ? used.look.hash : "", 2)).toEqual({ ok: true });
    expect(p.now()).toMatchObject({ version: 4, hash: p.bar.hash });
    expect(p.drawn()).toEqual([p.bar.hash]);
  });

  it("refuses one made from an older look, one on a look the streamer hasn't seen, and one that changes nothing", async () => {
    const p = await pc();
    p.good(await p.looks.saveDraft(p.bar.id, p.bar.revision, { ...BAR, html }));
    expect(await p.change({ revision: p.bar.revision })).toMatchObject({ ok: false, why: "stale", look: { revision: p.bar.revision + 1 } });
    // Read when there was none, or the other way about.
    expect(await p.change({ revision: null })).toMatchObject({ ok: false, why: "stale" });
    expect(await p.change({ home: { ...GOALS, place: ONE } })).toMatchObject({ ok: false, why: "stale", look: null });
    for (const home of [
      { ...GOALS, theme: "own-gone" },
      { ...GOALS, place: { ...ONE, widget: "gone" } as LookPlace },
    ])
      expect(await p.change({ home, revision: null })).toMatchObject({ ok: false, why: "gone", look: null });
    expect(await p.change({ html: p.bar.current.html, css: p.bar.current.css })).toMatchObject({ ok: false, why: "same" });
    const { looks } = p.settings.get(widgetLooksArea);
    await p.settings.set(widgetLooksArea, { looks: looks.map((l) => ({ ...l, held: true })) });
    expect(await p.change()).toMatchObject({ ok: false, why: "held" });
    expect(p.suggestions.state().waiting).toEqual([]);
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

  it("lets a whole theme wait at once, one for each place from each assistant, and as many again be sent in ten minutes", async () => {
    const p = await pc();
    const first = await p.change();
    // The same assistant again for the same place: in the earlier one's place, with another hash.
    expect(await p.change()).toMatchObject({ ok: false, why: "same" });
    const again = await p.change({ css: "p { color: red }" });
    expect(again).toMatchObject({ ok: true, replaced: true, id: first.ok && first.id });
    expect(p.suggestions.state().waiting).toHaveLength(1);
    // Another assistant's stands beside it.
    expect(await p.change({}, CODEX)).toMatchObject({ ok: true, replaced: false });
    // The same place in another theme is another place.
    expect(await p.fresh(GOALS.place, CLAUDE, "own-punk")).toMatchObject({ ok: true, themeName: "Photocopy Punk", replaced: false });
    // Every other kind of widget, and alerts: a whole theme waits, and no more.
    const others = LOOK_TYPES.filter((type) => type !== "goal").map((type): LookPlace => ({ kind: "type", type }));
    const plain = (place: LookPlace) => p.suggestions.suggest(CLAUDE, { home: { theme: "own-punk", place }, revision: null, html: "<p>Hello</p>", css: "" });
    const room = LOOK_SUGGESTION_LIMITS.waiting - 3;
    for (const place of others.slice(0, room)) expect(await plain(place), JSON.stringify(place)).toMatchObject({ ok: true });
    expect(p.suggestions.state().waiting).toHaveLength(LOOK_SUGGESTION_LIMITS.waiting);
    expect(await plain(others[room]!)).toMatchObject({ ok: false, why: "full" });
    const sent = 3 + room;
    for (let n = sent; n < LOOK_SUGGESTION_LIMITS.sent; n++) expect(await p.change({ css: `p { margin: ${n}px }` })).toMatchObject({ ok: true });
    expect(await p.change({ css: "p { opacity: 0 }" })).toMatchObject({ ok: false, why: "often" });
    expect(await p.change({ css: "p { opacity: 0 }" }, CODEX)).toMatchObject({ ok: true });
    p.later(LOOK_SUGGESTION_LIMITS.sentMs + 1);
    expect(await p.change({ css: "p { opacity: 0 }" })).toMatchObject({ ok: true });
    expect(p.suggestions.state().waiting).toHaveLength(LOOK_SUGGESTION_LIMITS.waiting);
  });

  it("goes with its assistant and is out of sight without its theme; what was used stays", async () => {
    const p = await pc();
    await p.change();
    await p.fresh(ONE, CODEX, "own-punk");
    await p.fresh(COUNTERS);
    const used = p.suggestions.state().waiting.find((s) => s.type === "counter")!;
    await p.suggestions.use(used.id, used.hash, null);
    await p.suggestions.forget(CLAUDE.id);
    expect(p.suggestions.state().waiting).toMatchObject([{ assistant: CODEX, themeName: "Photocopy Punk" }]);
    expect(p.looks.state().looks.map((l) => l.name)).toContain("Counter");
    const { id } = p.only();
    await p.settings.update(ownThemesArea, (saved) => ({ ...saved, themes: saved.themes.slice(0, 1) }));
    expect([p.suggestions.get(id), p.suggestions.state().waiting]).toEqual([null, []]);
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
