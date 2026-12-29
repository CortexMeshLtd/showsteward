import {
  ALERT_LOOK_KINDS,
  LOOK_CHAT_START,
  LOOK_LIMITS,
  LOOK_MADE_UP,
  LOOK_STEPS,
  lookPlaceOf,
  scratchThemeParts,
  type CardSample,
  type LookChatLine,
  type LookContent,
  type LookHome,
  type LookMadeUp,
  type LookPlace,
  type LookPreviewItem,
  type LookReport,
  type LookResult,
  type LookType,
  type PlayerState,
  NEW_LOOK_WIDGETS,
  type PlayerTheme,
  type PlayerWidget,
  type ThemeHtmlChange,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import type { AssetStore } from "../assets/index.js";
import {
  createOverlay,
  createOverlayTheme,
  createOwnThemes,
  overlayLayoutArea,
  overlayThemeArea,
  ownThemesArea,
  type ThemeLookFiles,
} from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import { until } from "../ports/testing.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { builtInLook } from "./built-in.js";
import { createLookPreview, createThemeHtml, createWidgetLooks, widgetLooksArea } from "./index.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";

const LAVA = [{ name: "lava.png", asset: "asset-1" }];
const look = (html: string, css = "", files: LookContent["files"] = []): LookContent => ({ html, css, files });
const place = { x: 0, y: 0, width: 500, height: 200, layer: 1, visible: true };
const WIDGETS: PlayerWidget[] = [
  { id: "goal", type: "goal", props: { label: "New microphone", target: 100 }, ...place },
  { id: "deaths", type: "counter", props: {}, ...place },
  { id: "chat", type: "chat", props: {}, ...place },
  { id: "nether", type: "goal", props: { label: "Nether fund", target: 50 }, ...place },
];
/** Every one of a kind. */
const every = (type: LookType): LookPlace => ({ kind: "type", type });
const NETHER: LookPlace = { kind: "widget", type: "goal", widget: "nether" };
const alert = (id: string, variation: number | null = null): LookPlace => ({ kind: "alert", alert: id, variation });
const CLAUDE = { who: "assistant", name: "Claude" } as const;

type Made = Extract<LookResult, { ok: true }>["look"];
const good = (result: LookResult): Made => {
  if (!result.ok) throw new Error(result.reason);
  return result.look;
};
/** What a Save is told of a place, from what its window last saw. */
const change = (now: Made): ThemeHtmlChange => ({ place: now.home.place, look: now.id, revision: now.revision, hash: now.check.hash });

/** One PC, with two themes of the streamer's own and the first of them in use. */
async function pc(library = new Map([["asset-1", { format: "png", width: 640, height: 360 }]]), fs: SettingsFileSystem = createMemoryFileSystem()) {
  let now = 1_000_000;
  const clock = { now: () => new Date(now) };
  const settings = createSettings({
    root: "/s",
    clock,
    logger: silentLogger,
    areas: [overlayLayoutArea, overlayThemeArea, ownThemesArea, widgetLooksArea],
    fs,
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
  await overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l, i) => (i === 0 ? { ...l, widgets: WIDGETS } : l)) }));
  let n = 0;
  const newId = () => `look-${++n}`;
  /** The alerts there are, with how many variations. */
  const alerts = new Map([["cheer", 2]]);
  const looks = createWidgetLooks({
    settings,
    overlay,
    library: (id) => library.get(id) ?? null,
    alerts: {
      usedBy: () => null,
      nameOf: (id, variation) => ((variation ?? 1) <= (alerts.get(id) ?? 0) ? `Cheer alert${variation === null ? "" : `, number ${variation}`}` : null),
    },
    clock,
    logger: silentLogger,
    newId,
  });
  looks.start();
  const dropped: string[] = [];
  const assets = { remove: (id: string) => Promise.resolve(void dropped.push(id)) } as unknown as AssetStore;
  const html = createThemeHtml({ settings, looks, assets, clock, logger: silentLogger, newId });
  let made = 0;
  const themes = createOwnThemes({
    settings,
    theme: createOverlayTheme({
      settings,
      logger: silentLogger,
      alertsIn: () => new Map(),
      ownThemes: () => settings.get(ownThemesArea).themes,
    }),
    assets,
    // Nothing here has a file.
    looks: { ...html, ...({} as ThemeLookFiles) },
    clock,
    logger: silentLogger,
    themePage: () => Promise.reject(new Error("not asked for")),
    smallerPicture: () => Promise.resolve(null),
    randomId: () => `t${++made}`,
  });
  const cosy = (await themes.create("Creeper Cosy", { kind: "scratch" })).id;
  const punk = (await themes.create("Photocopy Punk", { kind: "scratch" })).id;
  const wear = (theme: string) => settings.update(overlayThemeArea, (was) => ({ ...was, theme }));
  await wear(cosy);

  const theme = (id = cosy) => settings.get(ownThemesArea).themes.find((t) => t.id === id)!;
  const save = (changes: ThemeHtmlChange[], id = cosy) => themes.save({ ...theme(id), html: changes });
  /** Typed in the theme editor, and not saved. */
  const type = async (content: LookContent, at: LookPlace = every("goal"), id = cosy): Promise<Made> => {
    const home: LookHome = { theme: id, place: at };
    const there = looks.at(home);
    if (there) return good(await looks.saveDraft(there.id, there.revision, content));
    const started = await looks.startAt(home, content);
    if (!started.ok) throw new Error(started.reason);
    return started.look;
  };
  /** Typed, and the theme saved. */
  const use = async (content: LookContent, at?: LookPlace, id?: string): Promise<Made> => {
    const now = await type(content, at, id);
    await save([change(now)], id);
    return looks.get(now.id)!;
  };
  /** What the page is told of each widget's look. */
  const told = () =>
    looks.withLooks({ layout: { canvas: { width: 1920, height: 1080 }, widgets: overlay.saved().layouts[0]!.widgets } }).layout.widgets.map((w) => w.lookFrame);
  return {
    settings,
    overlay,
    looks,
    themes,
    library,
    alerts,
    dropped,
    layout: overlay.saved().layouts[0]!.id,
    later: (ms: number) => (now += ms),
    now: () => now,
    published: () => published,
    widgets: () => overlay.saved().layouts[0]!.widgets,
    cosy,
    punk,
    wear,
    theme,
    save,
    type,
    use,
    told,
    /** The HTML each of the four widgets is drawn with on stream; null for the built-in one. */
    drawn: () => told().map((frame) => (frame ? looks.document(frame.look, frame.hash)!.html : null)),
  };
}
const RED = look("<b>{name}</b>");
const BLUE = look("<i>{name}</i>");

describe("a theme's HTML (decision 76)", () => {
  it("sends a layout without any to the page exactly as before", async () => {
    const p = await pc();
    await p.type(RED);
    const state: PlayerState = { layout: { canvas: { width: 1920, height: 1080 }, widgets: p.widgets() } };
    const before = JSON.stringify(state);
    expect(p.looks.withLooks(state)).toBe(state);
    expect(JSON.stringify(state)).toBe(before);
    expect(before).not.toMatch(/look/i);
  });

  it("tells every Alerts widget of its HTML for a sound's small alert, which is no widget's own, and says when it fails", async () => {
    const p = await pc();
    const stage = (id: string, lane?: string): PlayerWidget => ({ ...place, id, type: "animation-stage", props: lane ? { lane } : {} });
    await p.overlay.edit((s) => ({
      ...s,
      layouts: s.layouts.map((l, i) => (i === 0 ? { ...l, widgets: [...l.widgets, stage("alerts"), stage("effects", "effects")] } : l)),
    }));
    const told = () =>
      Object.fromEntries(
        p.looks
          .withLooks({ layout: { canvas: { width: 1920, height: 1080 }, widgets: p.widgets() } })
          .layout.widgets.flatMap((w) => (w.live?.soundLook ? [[w.id, w.live.soundLook]] : [])),
      );
    expect(told()).toEqual({});
    const now = await p.use(look("<b>{line}</b>"), every("sound-alert"));
    const frame = { look: now.id, hash: now.hash, at: now.at, turn: 0 };
    expect(told()).toEqual({ alerts: frame });
    expect(now).toMatchObject({ name: "Sound alert", type: "sound-alert", usedBy: [{ widget: "alerts" }] });
    expect(p.looks.wouldHave(now.home).map((u) => u.widget)).toEqual(["alerts"]);
    // It is the kind's alone, never one widget's or one alert's.
    expect(lookPlaceOf("sound-alert/widget/alerts")).toBeNull();
    // Too slow in OBS, said as an alert's is: off, and so said, until it is tried again.
    const report = { look: now.id, hash: now.hash, turn: 0, state: "slow" as const, fps: 12, smooth: 60, counts: [12, 12, 12, 60] };
    p.looks.heard([{ obs: true, lastStatus: { alertLooks: { looks: [report], cards: [] }, at: new Date(0).toISOString() } }]);
    await until(() => expect(told()).toEqual({}));
    expect(p.looks.health()).toMatchObject({
      state: "degraded",
      reason: expect.stringContaining("The HTML for the sound alert in Creeper Cosy was slowing") as string,
    });
    await p.looks.tryAgain(now.id);
    expect(told()).toEqual({ alerts: { ...frame, turn: 1 } });
    // Another theme has none, and a copy of this one has its own.
    await p.wear(p.punk);
    expect(told()).toEqual({});
  });

  it("tells every effects stage of its HTML for the name tag and for a replay, which are no widget's own either", async () => {
    const p = await pc();
    const stage = (id: string, props: PlayerWidget["props"]): PlayerWidget => ({ ...place, id, type: "animation-stage", props });
    await p.overlay.edit((s) => ({
      ...s,
      layouts: s.layouts.map((l, i) =>
        i === 0 ? { ...l, widgets: [...l.widgets, stage("alerts", { lane: "alerts" }), stage("effects", { lane: "effects" })] } : l,
      ),
    }));
    const told = () =>
      p.looks
        .withLooks({ layout: { canvas: { width: 1920, height: 1080 }, widgets: p.widgets() } })
        .layout.widgets.flatMap((w) => (w.type === "animation-stage" ? [[w.id, w.live?.tagLook, w.live?.replayLook]] : []));
    expect(told().every(([, tag, replay]) => !tag && !replay)).toBe(true);
    const tag = await p.use(look("<b>{name}</b> {verb} {what}"), every("name-tag"));
    const replay = await p.use(look("<div>{video}</div>"), every("replay"));
    const frame = ({ id, hash, at }: typeof tag) => ({ look: id, hash, at, turn: 0 });
    expect(told().find(([id]) => id === "effects")).toEqual(["effects", frame(tag), frame(replay)]);
    expect([tag, replay]).toMatchObject([
      { name: "Name tag", type: "name-tag" },
      { name: "Instant replay", type: "replay" },
    ]);
    // They are the kind's alone, never one widget's.
    expect([lookPlaceOf("name-tag/widget/effects"), lookPlaceOf("replay/widget/effects")]).toEqual([null, null]);
    await p.wear(p.punk);
    expect(told().every(([, tag, replay]) => !tag && !replay)).toBe(true);
  });

  it("puts what is typed on stream with the theme's Save and not before, writes to no widget and sends the page no HTML", async () => {
    const p = await pc();
    const home = { theme: p.cosy, place: every("goal") };
    expect(p.looks.open(home)).toMatchObject({ look: null, builtInFrom: "built-in", check: { ok: true } });
    const before = p.published();
    const typed = await p.type(RED);
    expect(typed).toMatchObject({
      name: "Goal bar",
      themeName: "Creeper Cosy",
      named: false,
      version: 1,
      draft: { basedOn: 1 },
      versions: [{ from: "The built-in HTML" }],
    });
    // A second window that types first finds the one there is.
    expect(await p.looks.startAt(home, BLUE)).toMatchObject({ ok: true, made: false, look: { id: typed.id, draft: RED } });
    expect([p.published(), p.drawn()]).toEqual([before, [null, null, null, null]]);
    await p.save([change(typed)]);
    const now = p.looks.get(typed.id)!;
    expect(now).toMatchObject({ named: true, version: 2, hash: typed.check.hash, draft: null, usedBy: [{ widget: "goal" }, { widget: "nether" }] });
    expect(p.told()[0]).toEqual({ look: now.id, hash: now.hash, at: now.at, turn: 0 });
    expect(p.drawn()).toEqual([RED.html, null, null, RED.html]);
    expect(p.widgets()).toEqual(WIDGETS);
    expect(JSON.stringify(p.looks.withLooks({ layout: { canvas: { width: 1, height: 1 }, widgets: p.widgets() } }))).not.toMatch(/<b>|\.card/);
    expect(p.looks.health()).toEqual({ state: "ok", reason: "HTML of your own is in use in 1 place" });
    // Changed again under the same name, the page is told at once.
    const again = p.published();
    await p.use(BLUE);
    expect(p.published()).toBeGreaterThan(again);
  });

  it("never shares HTML between two themes, and changes with the theme in use", async () => {
    const p = await pc();
    const red = await p.use(RED);
    const blue = await p.use(BLUE, every("goal"), p.punk);
    expect(red.id).not.toBe(blue.id);
    const told: string[] = [];
    p.looks.subscribe((s) => told.push(s.theme.name));
    const through: (string | null)[] = [];
    for (const theme of [p.cosy, p.punk, "clean", p.cosy]) {
      await p.wear(theme);
      through.push(p.drawn()[0]!);
    }
    expect(through).toEqual([RED.html, BLUE.html, null, RED.html]);
    expect(told).toEqual(["Photocopy Punk", "Clean", "Creeper Cosy"]);
    expect(p.widgets()).toEqual(WIDGETS);
    // Started from the other theme's, it is a copy: neither changes with the other.
    expect(p.looks.source({ theme: p.cosy, place: every("goal") }, { kind: "theme", theme: p.punk })).toMatchObject({ ok: true, content: BLUE });
    await p.use(look("<u>{name}</u>"), every("goal"), p.punk);
    expect([p.drawn()[0], p.looks.get(red.id)!.hash]).toEqual([RED.html, red.hash]);
  });

  it("lets one widget have its own over its kind's, in that theme only, until it is put back", async () => {
    const p = await pc();
    await p.use(RED);
    await p.use(RED, every("goal"), p.punk);
    expect(p.looks.open({ theme: p.cosy, place: NETHER })).toMatchObject({ look: null, builtIn: RED, builtInFrom: "kind" });
    const own = await p.use(BLUE, NETHER);
    expect(own).toMatchObject({ name: "Goal: Nether fund", versions: [{ number: 2 }, { from: "The same as the others" }] });
    expect(p.drawn()).toEqual([RED.html, null, null, BLUE.html]);
    expect(p.theme().ones).toEqual({ widgets: { nether: own.id }, alerts: {} });
    await p.wear(p.punk);
    expect(p.drawn()).toEqual([RED.html, null, null, RED.html]);
    await p.wear(p.cosy);
    // "Same as the others".
    await p.save([{ place: NETHER, look: null, revision: own.revision }]);
    expect([p.drawn()[3], p.theme().ones, p.looks.get(own.id)]).toEqual([RED.html, undefined, null]);
  });

  it("gives an alert its variation's, its own, its theme's or the built-in card, the first there is", async () => {
    const p = await pc();
    const from = (id: string, variation: number | null) => p.looks.alertLook(id, variation).from;
    const all = () => [from("cheer", 1), from("cheer", null), from("raid", null)];
    expect(all()).toEqual(["built-in", "built-in", "built-in"]);
    const board = await p.use(look("<b>{title}</b>"), every("alert"));
    expect([all(), p.looks.everyAlert()]).toEqual([["theme", "theme", "theme"], board.id]);
    const cheer = await p.use(look("<i>{title}</i>"), alert("cheer"));
    expect(cheer.name).toBe("Cheer alert");
    expect(all()).toEqual(["alert", "alert", "theme"]);
    expect(p.looks.open({ theme: p.cosy, place: alert("cheer", 1) })).toMatchObject({ builtInFrom: "alert", builtIn: { html: "<i>{title}</i>" } });
    const big = await p.use(look("<u>{title}</u>"), alert("cheer", 1));
    expect([all(), p.looks.alertLook("cheer", 1).look]).toEqual([["variation", "alert", "theme"], big.id]);
    expect(p.looks.alertFrame(big.id)).toMatchObject({ look: big.id, hash: big.hash });
    await p.wear(p.punk);
    expect(all()).toEqual(["built-in", "built-in", "built-in"]);
    // An alert that isn't there can't be given any.
    expect(await p.looks.startAt({ theme: p.cosy, place: alert("raid") }, RED)).toMatchObject({ ok: false, why: "gone" });
  });

  it("keeps the last 20 versions, and one from the list is the next once it is saved", async () => {
    const p = await pc();
    let now = await p.use(look("<p>2</p>"));
    for (let i = 3; i <= 23; i++) now = await p.use(look(`<p>${i}</p>`));
    expect(now.versions.map((v) => v.number)).toEqual(Array.from({ length: LOOK_LIMITS.versions }, (_, i) => 23 - i));
    const five = p.looks.version(now.id, 5)!.version;
    const draft = good(await p.looks.saveDraft(now.id, now.revision, five, { kind: "version", number: 5 }));
    await p.save([change(draft)]);
    expect(p.looks.get(now.id)!.versions[0]).toMatchObject({ number: 24, by: { who: "you" }, from: "From version 5", hash: five.hash });
    // Typed back to what is saved, there is nothing to keep.
    expect((await p.type(five)).draft).toBeNull();
  });

  it("writes what is typed and not every look with it, has it after a restart, and in no file for somebody else (LOOK-DRAFT-SAVES)", async () => {
    const fs = createMemoryFileSystem();
    const p = await pc(undefined, fs);
    await p.use(RED);
    const chat = await p.use(look("<p>Chat</p>"), every("chat"));
    await p.type(BLUE);
    const whole = (): string => [...fs.files].find(([name]) => name.endsWith("widget-looks.json"))![1];
    const before = whole();
    const typed = await p.type(look("<i>once more</i>"));
    const gone = await p.type(look("<u>not this</u>"), every("chat"));
    good(await p.looks.dropDraft(gone.id, gone.revision));
    expect(whole()).toBe(before);

    const again = createSettings({ root: "/s", clock: { now: () => new Date(p.now()) }, logger: silentLogger, areas: [ownThemesArea, widgetLooksArea], fs });
    await again.open();
    expect(again.get(widgetLooksArea)).toEqual(p.settings.get(widgetLooksArea));
    const kept = (id: string) => again.get(widgetLooksArea).looks.find((l) => l.id === id)!;
    expect(kept(typed.id)).toMatchObject({ revision: typed.revision, draft: { html: "<i>once more</i>", basedOn: 2 } });
    expect(kept(chat.id)).toMatchObject({ revision: gone.revision + 1, draft: null });
    // A backup of this PC has it; a file for somebody else never did.
    expect(JSON.stringify(again.documents([widgetLooksArea.name]))).toContain("once more");
    expect(JSON.stringify(again.exportProfile([widgetLooksArea.name]))).not.toContain("once more");
    // And the theme's Save puts it to use, in the whole file.
    await p.save([change(typed)]);
    expect(p.drawn()[0]).toBe("<i>once more</i>");
    expect([...fs.files.keys()].filter((name) => name.includes("parts"))).toEqual([]);
  });

  it("refuses a change made from an older one, and shows the newer", async () => {
    const p = await pc();
    const first = await p.type(RED);
    const second = await p.type(BLUE);
    expect(await p.looks.saveDraft(first.id, first.revision, look("<p></p>"))).toMatchObject({ ok: false, why: "stale", look: { revision: second.revision } });
    expect(good(await p.looks.dropDraft(second.id, second.revision)).draft).toBeNull();
    // Never saved and with nothing typed: as if it had never been started.
    expect(p.looks.state().looks).toEqual([]);
    expect(p.looks.open({ theme: p.cosy, place: every("goal") })!.look).toBeNull();
  });
});

describe("a theme's Save", () => {
  it("saves the theme and all its HTML or nothing, and says which widget it is about", async () => {
    const p = await pc();
    const goal = await p.use(RED);
    const typed = await p.type(BLUE);
    const chat = await p.type(look("<p>{nam}</p>"), every("chat"));
    const parts = { ...p.theme().parts, alerts: { ...p.theme().parts.alerts, corners: 3 } };
    const all = (html: ThemeHtmlChange[], name = "Creeper Red") => p.themes.save({ ...p.theme(), name, parts, html });
    const before = JSON.stringify([p.settings.get(ownThemesArea), p.settings.get(widgetLooksArea)]);
    await expect(all([change(typed), change(chat)])).rejects.toMatchObject({
      why: "problems",
      place: every("chat"),
      message: expect.stringMatching(/^There is something to put right in the HTML for Chat.*, line 1 of its HTML: .* Nothing was saved\.$/) as string,
    });
    // Not what was seen: typed since in another window, or put back.
    await expect(all([{ ...change(typed), hash: goal.hash } as ThemeHtmlChange])).rejects.toMatchObject({ why: "stale", place: every("goal") });
    await expect(all([{ place: every("goal"), look: null, revision: goal.revision }])).rejects.toMatchObject({ why: "stale" });
    await expect(all([{ ...change(typed), look: chat.id } as ThemeHtmlChange])).rejects.toMatchObject({ why: "gone" });
    // One of another theme can't be named here.
    const other = await p.type(BLUE, every("counter"), p.punk);
    await expect(all([change(other)])).rejects.toMatchObject({ why: "gone", place: every("counter") });
    // Nor does the theme's own trouble let any HTML through.
    await expect(all([change(typed)], "photocopy PUNK")).rejects.toMatchObject({ why: "name", place: null });
    good(await p.looks.dropDraft(other.id, other.revision));
    expect(JSON.stringify(p.settings.get(ownThemesArea))).toBe(JSON.stringify((JSON.parse(before) as unknown[])[0]));
    expect(p.drawn()[0]).toBe(RED.html);

    await all([change(typed)]);
    expect([p.theme().name, p.theme().parts.alerts.corners, p.drawn()[0]]).toEqual(["Creeper Red", 3, BLUE.html]);
    // What this Save didn't name stays as it was: a draft.
    expect(p.looks.get(chat.id)).toMatchObject({ named: false, draft: { html: "<p>{nam}</p>" } });
  });

  it("changes neither when one of the two can't be written", async () => {
    for (const area of ["overlay-own-themes", "widget-looks"]) {
      const inner = createMemoryFileSystem();
      let full: string | null = null;
      const p = await pc(undefined, {
        ...inner,
        writeAtomic: (path, text) => (full !== null && path.includes(full) ? Promise.reject(new Error("the disk is full")) : inner.writeAtomic(path, text)),
      });
      await p.use(RED);
      const typed = await p.type(BLUE);
      const before = JSON.stringify([p.theme(), p.looks.get(typed.id)]);
      full = area;
      await expect(p.save([change(typed)]), area).rejects.toThrow();
      full = null;
      expect(JSON.stringify([p.theme(), p.looks.get(typed.id)]), area).toBe(before);
      expect(p.drawn()[0], area).toBe(RED.html);
    }
  });

  it("refuses everything hostile, and never serves it", async () => {
    const p = await pc();
    await p.use(RED);
    for (const { name, html = "<p>{name}</p>", css = "" } of HOSTILE_LOOKS) {
      const typed = await p.type(look(html, css));
      await expect(p.save([change(typed)]), name).rejects.toMatchObject({ why: "problems" });
      expect(p.looks.document(typed.id, typed.check.hash), name).toBeNull();
    }
    expect(p.drawn()[0]).toBe(RED.html);
  });

  it("drops the HTML of a widget and an alert that have gone, and not before", async () => {
    const p = await pc();
    const [nether, cheer] = [await p.use(BLUE, NETHER), await p.use(look("<b>{title}</b>"), alert("cheer", 2))];
    p.alerts.set("cheer", 1);
    await p.overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l) => ({ ...l, widgets: l.widgets.filter((w) => w.id !== "nether") })) }));
    expect([p.looks.get(nether.id), p.looks.get(cheer.id)]).toMatchObject([{ named: true }, { named: true }]);
    await p.save([]);
    expect([p.theme().ones, p.settings.get(widgetLooksArea).looks]).toEqual([undefined, []]);
  });

  it("drops what was typed and not saved, and only in that theme", async () => {
    const p = await pc();
    const saved = await p.use(RED);
    await p.type(BLUE);
    const started = await p.type(look(`<img src="lava.png">`, "", LAVA), every("counter"));
    const other = await p.type(BLUE, every("goal"), p.punk);
    await p.themes.discard(p.cosy);
    expect(p.looks.get(saved.id)).toMatchObject({ draft: null, version: saved.version });
    expect([p.looks.get(started.id), p.looks.get(other.id)!.draft?.html, p.dropped]).toEqual([null, BLUE.html, ["asset-1"]]);
    expect(p.drawn()[0]).toBe(RED.html);
  });

  it("copies a theme with its saved HTML, one-offs too, and deletes a theme with all of its own", async () => {
    const p = await pc();
    const [kind, own] = [await p.use(RED), await p.use(BLUE, NETHER)];
    await p.type(look("<p>a draft</p>"));
    const copy = await p.themes.create("Creeper Two", { kind: "own", id: p.cosy });
    const has = p.looks.state().looks.filter((l) => l.home.theme === copy.id);
    expect(has.map((l) => [l.home.place, l.hash, l.version, l.draftAt])).toEqual(
      expect.arrayContaining([
        [every("goal"), kind.hash, 1, null],
        [NETHER, own.hash, 1, null],
      ]),
    );
    expect(new Set([...has.map((l) => l.id), kind.id, own.id]).size).toBe(4);
    await p.wear(copy.id);
    expect(p.drawn()).toEqual([RED.html, null, null, BLUE.html]);
    await p.use(look("<p>only here</p>"), every("goal"), copy.id);

    await p.themes.remove(copy.id, p.cosy);
    expect(
      p.looks
        .state()
        .looks.map((l) => l.id)
        .sort(),
    ).toEqual([kind.id, own.id].sort());
    expect(p.drawn()).toEqual([RED.html, null, null, BLUE.html]);
  });

  it("puts a copy of the built-in theme in use on the overlay with its first Save, unless another is on by then (S-O76)", async () => {
    const p = await pc();
    await p.wear("neon");
    const make = (name: string) => p.themes.create(name, { kind: "built-in", id: "neon" }, { useOnSave: true });
    const [first, late] = [await make("My neon"), await make("Too late")];
    expect(p.looks.theme().id).toBe("neon");
    expect(await p.themes.save({ ...first, html: [change(await p.type(RED, every("goal"), first.id))] })).toMatchObject({ used: true });
    expect([p.looks.theme().id, p.drawn()[0], p.theme(first.id).useOnSave]).toEqual([first.id, RED.html, undefined]);
    expect(await p.themes.save(late)).toMatchObject({ used: false });
    expect([p.looks.theme().id, p.theme(late.id).useOnSave]).toEqual([first.id, undefined]);
  });
});

describe("HTML on stream, and what goes wrong with it", () => {
  it("says which files it uses, also in versions kept, and refuses one that has left the library", async () => {
    const p = await pc();
    const now = await p.use(look(`<img src="lava.png">`, "", LAVA));
    await p.use(RED);
    expect(p.looks.assetUses()).toEqual([{ asset: "asset-1", where: "look", id: now.id, name: "Creeper Cosy: Goal bar" }]);
    expect(p.looks.document(now.id, now.hash)).toEqual({ type: "goal", html: `<img src="lava.png">`, css: "", files: ["lava.png"] });
    expect([p.looks.asset(now.id, now.hash, "lava.png"), p.looks.asset(now.id, now.hash, "other.png")]).toEqual(["asset-1", null]);
    p.library.clear();
    expect(p.looks.version(now.id, 2)!.check).toMatchObject({ ok: false, problems: [{ short: "File missing" }] });
  });

  it("stops one that OBS found slow, through a restart, until it is changed or tried again, and says so", async () => {
    const p = await pc();
    const { id, hash } = await p.use(RED);
    const report = (more: Partial<LookReport> = {}): LookReport => ({
      widget: "goal",
      look: id,
      hash,
      turn: 0,
      state: "slow",
      fps: 14,
      smooth: 59.5,
      counts: [60, 14, 14],
      ...more,
    });
    const heard = (looks: LookReport[], obs = true) => p.looks.heard([{ obs, lastStatus: { looks, at: new Date(p.now()).toISOString() } }]);
    heard([report()], false);
    heard([report({ hash: "f".repeat(64) })]);
    heard([report({ turn: 7 })]);
    await new Promise((r) => setImmediate(r));
    expect(p.told()[0]).toBeDefined();
    const told: unknown[] = [];
    p.looks.subscribe((s) => told.push(s.looks[0]!.fault?.kind));
    heard([report()]);
    await until(() => expect(p.told()[0]).toBeUndefined());
    expect(told).toContain("slow");
    expect(p.looks.state().looks[0]!.fault).toMatchObject({ kind: "slow", fps: 14, smooth: 59.5 });
    expect(p.looks.health()).toEqual({
      state: "degraded",
      reason: "The HTML for the goal bar in Creeper Cosy was slowing your stream, so the built-in one is showing.",
    });
    expect(p.settings.get(widgetLooksArea).looks[0]!.stopped).toMatchObject({ hash });
    await p.looks.tryAgain(id);
    expect(p.told()[0]).toMatchObject({ hash, turn: 1 });
    expect(p.looks.health().state).toBe("ok");
    // One that can't be drawn is the page's to try again: it stays with the page.
    heard([report({ state: "undrawn", why: "file", file: "lava.png", tries: 2, next: 60_000, turn: 1 })]);
    expect(p.looks.state().looks[0]!.fault).toMatchObject({
      kind: "undrawn",
      tries: 2,
      nextAt: p.now() + 60_000,
      text: expect.stringContaining("lava.png") as string,
    });
    expect(p.told()[0]).toBeDefined();
    heard([]);
    expect(p.looks.state().looks[0]!.fault).toBeNull();
  });

  it.each([
    ["stuck", false, "stopped answering while it was being drawn"],
    ["froze", true, "made the whole overlay stand still"],
  ] as const)("keeps one that never finished drawing off until it is changed or tried again, and says so: %s", async (why, page, words) => {
    const p = await pc();
    const { id, hash } = await p.use(RED);
    const report: LookReport = { widget: "goal", look: id, hash, turn: 0, state: "stuck" };
    const heard = (obs: boolean) => p.looks.heard([{ obs, lastStatus: { looks: [report], at: new Date(p.now()).toISOString() } }]);
    // A browser tab of the streamer's own may have its own reasons.
    heard(false);
    p.looks.froze([{ look: id, hash: "f".repeat(64) }]);
    await new Promise((r) => setImmediate(r));
    expect(p.told()[0]).toBeDefined();
    if (why === "stuck") heard(true);
    else p.looks.froze([report]);
    await until(() => expect(p.told()[0]).toBeUndefined());
    expect(p.settings.get(widgetLooksArea).looks[0]!.stopped).toMatchObject({ hash, why });
    expect(p.looks.state().looks[0]!.fault).toMatchObject({ kind: "stuck", page, text: expect.stringContaining(words) as string });
    expect(p.looks.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining(words) as string });
    await p.looks.tryAgain(id);
    expect([p.told()[0]?.turn, p.looks.health().state]).toEqual([1, "ok"]);
    p.looks.froze([report]);
    await until(() => expect(p.told()[0]).toBeUndefined());
    const changed = await p.use(BLUE);
    expect(p.told()[0]?.hash).toBe(changed.hash);
  });

  it("refuses a version the preview never finished drawing, by every way in, and says as which alert", async () => {
    const p = await pc();
    const own = await p.use(look("<i>{title}</i>"), every("alert"));
    const typed = await p.type(look("<b>{title}</b>"), every("alert"));
    p.looks.neverDrawn(typed.check.hash, "donation");
    // Said again without knowing which, it is still that one.
    p.looks.neverDrawn(typed.check.hash, null);
    const reason = expect.stringContaining("It never finishes drawing a donation") as string;
    await expect(p.save([change(typed)])).rejects.toMatchObject({ why: "problems", place: every("alert"), message: reason });
    expect(await p.looks.takeSuggested(typed.home, typed.revision, look("<b>{title}</b>"), CLAUDE, "version")).toMatchObject({
      ok: false,
      why: "problems",
      reason,
    });
    expect([p.looks.get(own.id)!.version, p.looks.undrawable(own.hash)]).toEqual([2, null]);
  });

  it("uses a version that draws slowly all the same, and remembers how slowly", async () => {
    const p = await pc();
    const typed = await p.type(RED);
    p.looks.measured(typed.check.hash, LOOK_LIMITS.draw.mostMs * 3);
    await p.save([change(typed)]);
    expect([p.drawn()[0], p.looks.drawMs(typed.check.hash), p.looks.undrawable(typed.check.hash)]).toEqual([RED.html, LOOK_LIMITS.draw.mostMs * 3, null]);
  });

  it("refuses new pictures that take too much memory together, and plays on with a version from before there was a limit", async () => {
    const big = { format: "png", width: 8_000, height: 4_000 };
    const library = new Map([["asset-1", big]]);
    const p = await pc(library);
    // As large as may be: 32 million.
    const used = await p.use(look('<img src="lava.png">', "", LAVA));
    library.set("asset-1", { ...big, height: 4_001 });
    expect(p.looks.document(used.id, used.hash)).not.toBeNull();
    expect(p.looks.get(used.id)!.check).toMatchObject({ ok: true, problems: [{ severity: "warning", short: "Pictures too large" }] });
    expect(p.told()[0]).toMatchObject({ hash: used.hash });
    const two = await p.type(look('<p>{name}</p>\n<img src="lava.png">', "", LAVA));
    expect(two.check).toMatchObject({ ok: false, problems: [{ severity: "error", line: 2, text: expect.stringContaining("32.1 million pixels") as string }] });
    await expect(p.save([change(two)])).rejects.toMatchObject({ why: "problems" });
    // A drawing takes what it is drawn at.
    library.set("asset-1", { format: "svg", width: 90_000, height: 90_000 });
    expect(p.looks.get(used.id)!.check.ok).toBe(true);
  });

  it("goes back to the built-in one for a theme that names what isn't here, or is another place's", async () => {
    const p = await pc();
    const { id } = await p.use(RED);
    const names = (looks: ReturnType<typeof p.theme>["looks"]) =>
      p.settings.update(ownThemesArea, (saved) => ({ ...saved, themes: saved.themes.map((t) => (t.id === p.cosy ? { ...t, looks } : t)) }));
    await names({ goal: "look-never" });
    expect([p.drawn()[0], p.looks.health().state]).toEqual([null, "ok"]);
    await names({ counter: id });
    expect(p.drawn()).toEqual([null, null, null, null]);
  });
});

describe("HTML that comes from somewhere else", () => {
  it("brings a set-up file's themes with their HTML, held until looked at, with the built-in one meanwhile", async () => {
    const from = await pc();
    await from.use(RED);
    const own = await from.use(BLUE, NETHER);
    await from.type(look("<p>a secret</p>"));
    const file = JSON.stringify(from.settings.exportProfile());
    expect(file).not.toContain("a secret");

    const to = await pc();
    await to.use(look("<p>mine</p>"));
    await to.settings.importProfile(file);
    expect(to.looks.state().looks.map((l) => [l.name, l.named, l.held, l.version])).toEqual(
      expect.arrayContaining([
        ["Goal bar", true, true, 1],
        ["Goal: Nether fund", true, true, 1],
      ]),
    );
    expect(to.drawn()).toEqual([null, null, null, null]);
    expect(to.looks.health()).toMatchObject({ state: "degraded", reason: expect.stringContaining("waits for you to look at it") as string });
    const arrived = to.looks.at({ theme: to.cosy, place: NETHER })!;
    expect(arrived.hash).toBe(own.hash);
    expect(await to.looks.saveDraft(arrived.id, 1, look("<p>a</p>"))).toMatchObject({ ok: false, why: "held" });
    expect(await to.looks.takeSuggested(arrived.home, 1, RED, CLAUDE, "version")).toMatchObject({ ok: false, why: "held" });
    await expect(to.save([change(arrived)])).rejects.toMatchObject({ why: "held", place: NETHER });
    // Nor does a copy of the theme get round that.
    const copy = await to.themes.create("Copied", { kind: "own", id: to.cosy });
    expect(to.looks.state().looks.filter((l) => l.home.theme === copy.id && l.held)).toHaveLength(2);
    // A yes is to exactly what was looked at.
    expect(await to.looks.accept(arrived.id, arrived.revision, "f".repeat(64))).toMatchObject({ ok: false, why: "stale" });
    good(await to.looks.accept(arrived.id, arrived.revision, arrived.hash));
    expect(to.drawn()).toEqual([null, null, null, BLUE.html]);
  });

  it("works out a version's hash itself, and never draws one from a file that doesn't pass", async () => {
    const from = await pc();
    const own = await from.use(RED);
    const file = JSON.parse(JSON.stringify(from.settings.exportProfile())) as { areas: Record<string, { data: { looks: Record<string, unknown>[] } }> };
    const [bad] = file.areas["widget-looks"]!.data.looks as { held: boolean; versions: { html: string; hash: string }[] }[];
    bad!.versions[0]!.html = "<script>1</script>";
    bad!.held = false;
    const to = await pc();
    await to.settings.importProfile(JSON.stringify(file));
    const [arrived] = to.looks.state().looks;
    expect(arrived).toMatchObject({ held: true, passes: false });
    expect(arrived!.hash).not.toBe(own.hash);
    expect(await to.looks.accept(arrived!.id, arrived!.revision, arrived!.hash)).toMatchObject({ ok: false, why: "problems" });
    expect([to.told()[0], to.looks.document(arrived!.id, arrived!.hash)]).toEqual([undefined, null]);
  });

  it("holds a backup's HTML but what this PC has and trusts already, and reads past a setting it doesn't know", () => {
    const { html, css, files } = builtInLook("goal");
    const version = { html, css, files, number: 3, by: { who: "you", name: null }, from: null, at: 5, hash: "0".repeat(64) };
    const saved = (id: string, held: boolean) => ({
      id,
      home: { theme: `own-${id}`, place: every("goal") },
      type: "goal",
      revision: 1,
      versions: [version],
      draft: null,
      held,
      stopped: null,
      created: 1,
      name: "from before",
    });
    const parse = (...looks: unknown[]) => widgetLooksArea.parse({ looks, alerts: { look: "theme" } });
    const restored = widgetLooksArea.fromBackup!(
      parse(saved("here", false), saved("unknown", false), saved("waiting", false)),
      parse(saved("here", false), saved("waiting", true)),
    );
    expect(restored.looks.map((l) => [l.id, l.held, l.versions[0]!.number])).toEqual([
      ["here", false, 3],
      ["unknown", true, 3],
      ["waiting", true, 3],
    ]);
    expect(JSON.stringify(restored)).not.toContain("from before");
  });
});

describe("the Studio's preview of HTML", () => {
  /** The made-up alerts asked for, with the layout's length. */
  let asked: unknown[] = [];
  async function studio(stream: { live: (type: string) => Record<string, unknown> } = { live: () => ({ current: 35 }) }) {
    const at = await pc();
    let sent: PlayerState | null = null;
    let said: { readonly lines: readonly LookChatLine[]; readonly again: boolean } | null = null;
    let sends = 0;
    asked = [];
    const time = { now: 1_000_000 };
    const preview = createLookPreview({
      looks: at.looks,
      sampleCard(ask, length) {
        asked.push([ask, length]);
        if (ask.id === "gone") throw new Error("It isn't there any more.");
        return { play: {} as CardSample["play"], alert: ask.kind, values: {}, variation: null };
      },
      saved: () => at.overlay.saved(),
      card: () => ({ artwork: true, artist: true, requestText: "Requested by {name}" }),
      sound: () => ({ text: "{user} hit {sound}", place: "bottom-right" }),
      now: () => time.now,
      live: (state) => ({
        ...state,
        hidden: true,
        layout: { ...state.layout, widgets: state.layout.widgets.map((w) => ({ ...w, live: stream.live(w.type) })) },
      }),
      publish: (state, chat) => ((sent = state), (said = chat), sends++),
      schedule: () => () => undefined,
    });
    const item = (key: string, more: Partial<LookPreviewItem> = {}): LookPreviewItem => ({
      ...{ key, layout: at.layout, widget: "goal", x: 0, y: 0, look: "built-in" },
      ...more,
    });
    return {
      ...at,
      preview,
      item,
      time,
      sends: () => sends,
      sent: () => sent!,
      said: () => said!,
      show: (...items: LookPreviewItem[]) => preview.show({ canvas: { width: 500, height: 200 }, items }),
    };
  }

  it("draws each widget in its own theme once one of them has a theme asked for, and the page in none (S-O52, S-O59)", async () => {
    const { item, show, sent } = await studio();
    const own = { look: "cosy" as const, accent: null, font: "theme" as const, own: { parts: scratchThemeParts(), picture: null, font: null } };
    show(item("plain"));
    expect(sent().layout.widgets[0]).not.toHaveProperty("theme");
    show(item("themed", { theme: own }), item("plain"));
    expect(sent().theme).toBeUndefined();
    expect(sent().layout.widgets.map((w) => [w.id, w.theme?.look])).toEqual([
      ["themed", "cosy"],
      ["plain", undefined],
    ]);
  });

  it("draws a draft from its hash with nothing changed on stream, and only while it passes the checks", async () => {
    const { looks, preview, item, show, sent, told, use, type } = await studio();
    const own = await use(RED);
    const before = JSON.stringify(told());
    const draft = await type(BLUE);
    show(item("now", { look: { id: own.id, hash: draft.check.hash }, measure: true, test: { current: 45 } }), item("plain"));
    expect(sent().layout.widgets.map((w) => [w.id, w.lookFrame?.hash, w.live])).toEqual([
      ["now", draft.check.hash, { current: 45 }],
      ["plain", undefined, { current: 35 }],
    ]);
    // The panic button hides the overlay, not this.
    expect([sent().hidden, JSON.stringify(told())]).toEqual([undefined, before]);

    // The next draft has an error in it. The one before it is still served, to a page that is still loading it.
    const bad = await type(look("<script>1</script>"));
    expect(looks.document(own.id, draft.check.hash)).toBeNull();
    expect(preview.document(own.id, draft.check.hash)?.html).toBe(BLUE.html);
    show(item("now", { look: { id: own.id, hash: bad.check.hash } }));
    expect(sent().layout.widgets[0]!.lookFrame).toBeUndefined();
    expect(preview.state().items[0]!.drawn).toMatchObject({ state: "undrawn", why: "gone" });
    expect(preview.document(own.id, bad.check.hash)).toBeNull();
  });

  it("passes on what its page says, which is never a fault on stream", async () => {
    const { looks, preview, item, show, use } = await studio();
    const own = await use(RED);
    show(item("now", { look: { id: own.id, hash: own.hash }, measure: true }));
    const heard: unknown[] = [];
    preview.subscribe((s) => heard.push(s.items[0]!.drawn));
    const report: LookReport = { widget: "now", look: own.id, hash: own.hash, turn: 0, state: "shown", ms: 15, cut: 3 };
    preview.heard([{ obs: false, lastStatus: { looks: [report], at: new Date(0).toISOString() } }]);
    expect(heard).toEqual([{ hash: own.hash, state: "shown", ms: 15, cut: 3 }]);
    expect(looks.get(own.id)!.fault).toBeNull();
    // Known by what is in it, wherever that is drawn next.
    expect(looks.drawMs(own.hash)).toBe(15);
  });

  it("draws an alert's look on a made-up alert, at the moment it is asked, and never one that happened", async () => {
    const { overlay, preview, show, sent, type, save } = await studio();
    const stage: PlayerWidget = { ...place, id: "alerts", type: "animation-stage", props: { lane: "alerts", durationMs: 7_000 } };
    await overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l, i) => (i === 0 ? { ...l, widgets: [...l.widgets, stage] } : l)) }));
    const draft = await type({ ...look("<b>{title}</b>"), ownWay: { inMs: 300, outMs: 900 } }, every("alert"));
    const alert = { kind: "cheer", big: true, at: 1_500, playing: true, turn: 4 } as const;
    const at = { x: 0, y: 0, type: "alert" as const, look: { id: draft.id, hash: draft.check.hash }, measure: true, alert };
    show({ key: "a", ...at }, { key: "b", ...at, look: "built-in" }, { key: "gone", ...at, alert: { ...alert, id: "gone" } });
    // The one that is measured is tried as every kind of alert there is too, donations first, plain and with all there can be.
    const kinds = Object.keys(ALERT_LOOK_KINDS);
    const [first, ...rest] = asked;
    const tries = rest.slice(0, 2 * kinds.length);
    expect([first, ...rest.slice(tries.length)]).toEqual([
      [{ kind: "cheer", big: true }, 7_000],
      [{ kind: "cheer", big: true }, 7_000],
      [{ kind: "cheer", big: true, id: "gone" }, 7_000],
    ]);
    expect(tries.slice(0, 2)).toEqual([
      [{ kind: "donation" }, 7_000],
      [{ kind: "donation", big: true, longName: true, longMessage: true }, 7_000],
    ]);
    expect(new Set((tries as [{ kind: string }][]).map(([ask]) => ask.kind))).toEqual(new Set(kinds));
    const [a, b, none] = sent().layout.widgets;
    expect([a!.type, a!.width, a!.height, a!.lookFrame, none]).toEqual(["animation-stage", 1920, 1080, undefined, undefined]);
    expect(a!.live).toMatchObject({
      cardLooks: [],
      cardSample: {
        ...{ alert: "cheer", at: 1_500, playing: true, turn: 4 },
        look: { look: draft.id, hash: draft.check.hash, measure: true, ownWay: { inMs: 300, outMs: 900 } },
      },
    });
    const cards = [a, b].map((w) => (w!.live as { cardSample: CardSample }).cardSample);
    expect(cards.map((c) => c.tries?.length)).toEqual([2 * kinds.length, undefined]);
    expect(cards[0]!.tries![0]).toMatchObject({ alert: "donation", lengthMs: 6_000 });
    expect(b!.live).toMatchObject({ cardSample: { look: null } });
    // The alerts' looks speak for themselves, by version.
    preview.heard([
      {
        obs: false,
        lastStatus: {
          at: new Date(0).toISOString(),
          alertLooks: {
            cards: [],
            looks: [{ look: draft.id, hash: draft.check.hash, turn: 0, state: "ready", ms: 80, measured: { ms: 0.4, cut: 12, blank: false } }],
          },
        },
      },
    ]);
    expect(preview.state().items.map((i) => i.drawn)).toEqual([{ hash: draft.check.hash, state: "shown", ms: 0.4, cut: 12, blank: false, readyMs: 80 }, null]);
    // What came of trying it goes to the Studio, and one it never finishes can't be used.
    const alerts = { done: true, stuck: "raid", blank: ["donation"] } as const;
    preview.heard([
      {
        obs: false,
        lastStatus: {
          at: new Date(1).toISOString(),
          alertLooks: {
            cards: [],
            looks: [{ look: draft.id, hash: draft.check.hash, turn: 0, state: "ready", measured: { alerts: { ...alerts, blank: [...alerts.blank] } } }],
          },
        },
      },
    ]);
    expect(preview.state().items[0]!.drawn).toMatchObject({ alerts });
    await expect(save([change(draft)])).rejects.toMatchObject({ why: "problems", message: expect.stringContaining("a raid") as string });
  });

  it("draws an alert's look in a file as a small picture, in the theme it came with", async () => {
    const { show, sent, use } = await studio();
    const own = await use(look("<i>{title}</i>"), every("alert"));
    const theme = { look: "neon" } as PlayerTheme;
    show({ key: "a", x: 0, y: 0, type: "alert", look: { id: own.id, hash: own.hash }, theme });
    const [a] = sent().layout.widgets;
    expect([a!.width, a!.height, a!.theme]).toEqual([NEW_LOOK_WIDGETS.alert.width, NEW_LOOK_WIDGETS.alert.height, theme]);
    expect(a!.live).toMatchObject({ cardSample: { alert: "donation", at: 3_000, playing: false, look: { hash: own.hash } } });
  });

  it("shows a chat box with made-up lines that stay, and all of them again when its settings change", async () => {
    const { overlay, preview, item, show, sent, said, sends } = await studio();
    show(item("goal"));
    expect(said().lines).toEqual([]);
    show(item("a", { widget: "chat", look: "empty" }), item("b", { type: "chat", widget: "none" }));
    expect(said()).toEqual({ lines: LOOK_CHAT_START, again: false });
    expect(sent().layout.widgets.map((w) => [w.width, w.live])).toMatchObject([
      [500, { fadeAfterSeconds: 0, hiddenNames: [] }],
      [600, { fadeAfterSeconds: 0, hiddenNames: [] }],
    ]);
    const lines: LookChatLine[] = [...LOOK_CHAT_START, { n: 4, line: "long" }];
    show(item("a", { widget: "chat", look: "empty", test: { lines } }), item("b", { type: "chat", widget: "none" }));
    expect(said()).toEqual({ lines, again: false });
    // The Studio is told which, and the page only by the lines themselves.
    expect(preview.state().items.map((i) => i.props.lines)).toEqual([lines, lines]);
    expect(JSON.stringify(sent())).not.toContain('"lines"');
    // Badges off, or the newest at the top: on stream only new messages would show it.
    const before = sends();
    await overlay.edit((s) => ({
      ...s,
      layouts: s.layouts.map((l) => ({ ...l, widgets: l.widgets.map((w) => (w.id === "chat" ? { ...w, props: { showBadges: false } } : w)) })),
    }));
    preview.changed();
    await Promise.resolve();
    expect([sends() - before, said()]).toEqual([1, { lines, again: true }]);
  });

  it("never shows or tells what a viewer did or is called, in any kind whose preview is made of steps", async () => {
    const REAL = "a_real_viewer";
    const entry = { name: REAL, detail: "" };
    /** What the stream shows, for each kind it holds viewers' words in. */
    const live: Record<string, Record<string, unknown>> = {
      poll: { poll: { question: REAL } },
      prediction: { prediction: { question: REAL } },
      "hype-train": { train: { topBits: REAL } },
      "chat-highlight": { message: { name: REAL, fragments: [{ text: REAL }] } },
      "giveaway-card": { giveaway: { phase: "drawing", winner: REAL } },
      "heist-card": { heist: { phase: "result", gotAway: [REAL] } },
      "event-list": { events: [{ id: "1", kind: "follow", name: REAL, amount: "followed" }] },
      leaderboard: { board: { currency: "Shells", rows: [{ place: 1, user: { id: "1", login: REAL, displayName: REAL }, balance: 5 }], movedUp: null } },
      "stream-tops": { leaders: { "top-cheerer": { name: REAL, amount: "100 bits" } } },
      "now-playing": { playing: { id: "1", title: "A song", artist: "", art: true, artwork: null, requested: `Requested by ${REAL}`, until: null } },
      "end-credits": { credits: { followers: [entry], subscribers: [], gifted: [], supporters: [], raids: [], mods: [], music: [], chatters: [entry] } },
      wheel: { spin: { wheel: "Forfeits", by: REAL, choices: [{ label: REAL, shares: 1 }] } },
      "emote-wall": { hiddenNames: [REAL] },
      sounds: { sample: { name: "#baa", by: REAL } },
      // Drawn on an Alerts widget, which has the small alert, the name tag and the replay.
      "sound-alert": { soundSample: { id: "1", user: REAL, text: `${REAL} played #baa`, name: "#baa", place: "top" } },
      "name-tag": {},
      replay: {},
    };
    const { preview, item, show, sent } = await studio({ live: (type) => live[type === "animation-stage" ? "sound-alert" : type]! });
    const kinds = Object.entries(LOOK_MADE_UP) as [LookType, LookMadeUp][];
    const viewers = kinds.filter(([, made]) => made.viewers).map(([type]) => type);
    expect(viewers).toEqual(Object.keys(live));
    for (const steps of [undefined, ...LOOK_STEPS.map((id, i) => [{ n: i + 1, id }])]) {
      show(...viewers.map((type) => item(type, { layout: undefined, widget: undefined, type, look: "empty", ...(steps ? { test: { steps } } : {}) })));
      expect(sent().layout.widgets).toHaveLength(viewers.length);
      expect(JSON.stringify([sent(), preview.state()]), steps?.[0]!.id).not.toContain(REAL);
    }
    expect(preview.state().items.every((i) => i.sample)).toBe(true);
    // The streamer's own name for the points is kept.
    expect(preview.state().items.find((i) => i.key === "leaderboard")!.props.board).toMatchObject({ currency: "Shells" });
  });

  it("draws a sound's small alert in a box of its own, in the streamer's words and corner, and says how its HTML is", async () => {
    const { preview, item, show, sent, type } = await studio({ live: () => ({ look: "marquee" }) });
    const draft = await type(look("<b>{line}</b>"), every("sound-alert"));
    const at = { layout: undefined, widget: undefined, type: "sound-alert" as const, look: { id: draft.id, hash: draft.check.hash }, measure: true };
    // The widget that uses it is the Alerts widget: never drawn in its place.
    show(item("a", { ...at, widget: "goal" }), item("b", { ...at, look: "built-in", test: { sound: { name: "#baa", text: "{sound}! Thanks {user}" } } }));
    const [a, b] = sent().layout.widgets;
    expect([a!.type, a!.width, a!.height, a!.lookFrame]).toEqual(["animation-stage", 975, 300, undefined]);
    expect(a!.live).toMatchObject({
      look: "marquee",
      soundAlone: true,
      soundLook: { look: draft.id, hash: draft.check.hash, measure: true },
      soundSample: { user: "tin_can_tom", name: "#airhorn", text: "tin_can_tom hit #airhorn", place: "bottom-right" },
    });
    expect(b!.live).toMatchObject({ soundSample: { user: "tin_can_tom", name: "#baa", text: "#baa! Thanks tin_can_tom" } });
    expect(b!.live).not.toHaveProperty("soundLook");
    // Its page says how it is as it does of an alert's.
    const report = { look: draft.id, hash: draft.check.hash, turn: 0, state: "ready" as const, ms: 40, measured: { ms: 1.5, cut: 0 } };
    preview.heard([{ obs: false, lastStatus: { alertLooks: { looks: [report], cards: [] }, at: new Date(0).toISOString() } }]);
    expect(preview.state().items[0]).toMatchObject({ sample: true, drawn: { state: "shown", ms: 1.5, cut: 0 } });
    // Pressed again it is another play, and it goes and comes back.
    const id = () => (sent().layout.widgets[0]!.live!.soundSample as { id: string } | null)?.id;
    const first = id();
    show(item("a", { ...at, test: { steps: [{ n: 1, id: "more" }] } }));
    expect(id()).not.toBe(first);
    expect(preview.state().items[0]!.props.soundSample).toMatchObject({ user: "mossy_owl", text: "mossy_owl hit #bonk" });
  });

  it("draws a name tag and a replay on a stage of their own, and a picture of the streamer's own only where there is one", async () => {
    const { preview, item, show, sent, type } = await studio();
    const draft = await type(look("<b>{name}</b> {verb} {what}"), every("name-tag"));
    const at = { layout: undefined, widget: undefined };
    show(
      item("tag", { ...at, type: "name-tag", look: { id: draft.id, hash: draft.check.hash } }),
      item("replay", { ...at, type: "replay", look: "built-in" }),
      item("image", { ...at, type: "image", look: "built-in" }),
      item("wheel", { ...at, type: "wheel", look: "built-in" }),
    );
    const [tag, replay, image, wheel] = sent().layout.widgets;
    expect([tag!.type, tag!.width, tag!.height, tag!.lookFrame]).toEqual([
      "animation-stage",
      NEW_LOOK_WIDGETS["name-tag"].width,
      NEW_LOOK_WIDGETS["name-tag"].height,
      undefined,
    ]);
    expect(tag!.live).toMatchObject({ tagAlone: true, tagLook: { look: draft.id }, tagSample: { kind: "command", name: "tin_can_tom", what: "!hype" } });
    expect([replay!.type, replay!.live]).toMatchObject(["animation-stage", { replaySample: { at: 12, length: 20 } }]);
    expect([image!.type, image!.live]).toMatchObject(["image", { sample: true }]);
    expect(wheel!.live).toMatchObject({ stopped: true, spin: { wheel: "What next" } });
    expect(preview.state().items.every((i) => i.sample)).toBe(true);
  });

  it("shows the streamer's own words and times until a button is pressed, and times each press from when it came", async () => {
    const { item, show, sent, time } = await studio({ live: () => ({ text: "My words", endsAt: 5_000_000, startedAt: 1 }) });
    const at = (key: string) => sent().layout.widgets.find((w) => w.id === key)!.live!;
    const both = (test?: LookPreviewItem["test"]) =>
      show(...(["text-label", "countdown"] as const).map((type) => item(type, { layout: undefined, widget: undefined, type, ...(test ? { test } : {}) })));
    both();
    expect([at("text-label").text, at("countdown").endsAt]).toEqual(["My words", 5_000_000]);
    both({ steps: [{ n: 1, id: "soon" }] });
    expect([at("text-label").text === "My words", at("countdown").endsAt]).toEqual([false, time.now + 10_000]);
    // Drawn again for something else: it doesn't start over. Pressed again: it does.
    time.now += 4_000;
    both({ steps: [{ n: 1, id: "soon" }] });
    expect(at("countdown").endsAt).toBe(1_010_000);
    both({
      steps: [
        { n: 1, id: "soon" },
        { n: 2, id: "soon" },
      ],
    });
    expect(at("countdown").endsAt).toBe(1_014_000);
  });

  it("shows a made-up name until there is one, follows what changes on stream, and says nothing twice", async () => {
    const { overlay, preview, item, show, sent, sends } = await studio();
    await overlay.edit((s) => ({
      ...s,
      layouts: s.layouts.map((l) => ({ ...l, widgets: [...l.widgets, { ...WIDGETS[0]!, id: "last", type: "latest-follower", props: {} }] })),
    }));
    show(item("a", { widget: "last" }), item("b", { widget: "last", test: { name: null } }), item("c", { widget: "never" }), item("d", { look: "empty" }));
    expect(preview.state().items.map((i) => [i.key, i.props.name, i.sample])).toEqual([
      ["a", "mossy_owl", true],
      ["b", null, false],
      ["d", undefined, false],
    ]);
    const { look: id, hash } = sent().layout.widgets[2]!.lookFrame!;
    expect(preview.document(id, hash)?.html).toContain("{amount}");
    // A look no widget has, on one made up. Where the streamer has one, it is that.
    show(
      item("a", { layout: undefined, widget: undefined, type: "goal", look: "empty" }),
      item("b", { type: "goal" }),
      item("c", { widget: "gone", type: "counter" }),
    );
    expect(sent().layout.widgets.map((w) => [w.id, w.type, w.width, w.props.label, w.lookFrame !== undefined])).toEqual([
      ["a", "goal", 440, "Goal", true],
      ["b", "goal", 500, "New microphone", false],
      ["c", "counter", 300, undefined, false],
    ]);
    expect(preview.state().items.at(-1)).toMatchObject({ props: { label: "Deaths", value: 12 }, sample: true });

    show(item("d", { look: "empty" }));
    const before = sends();
    preview.changed();
    await Promise.resolve();
    expect(sends()).toBe(before);
    await overlay.edit((s) => ({ ...s, layouts: s.layouts.map((l) => ({ ...l, widgets: l.widgets.filter((w) => w.id !== "last") })) }));
    preview.changed();
    await Promise.resolve();
    expect(sent().layout.widgets.map((w) => w.id)).toEqual(["d"]);
  });
});
