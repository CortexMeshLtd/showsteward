import {
  ALERT_LOOK_KINDS,
  LOOK_MADE_UP,
  LOOK_STEPS,
  lookOverSchema,
  lookPlaceOf,
  type CardSample,
  type LookChatLine,
  type LookContent,
  type LookHome,
  type LookMadeUp,
  type LookOverReport,
  type LookPlace,
  type LookPreviewItem,
  type LookReport,
  type LookResult,
  type LookType,
  type PlayerState,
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
import { createLookPreview, createThemeHtml, createWidgetLooks, looksNotShownArea, widgetLooksArea } from "./index.js";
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
    areas: [overlayLayoutArea, overlayThemeArea, ownThemesArea, widgetLooksArea, looksNotShownArea],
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

  it("deletes a theme's HTML with it, and no other theme's", async () => {
    const p = await pc();
    const kept = await p.use(RED);
    const copy = await p.themes.create("Creeper Two", { kind: "own", id: p.cosy });
    await p.themes.remove(copy.id, p.cosy);
    expect(p.looks.state().looks.map((l) => l.id)).toEqual([kept.id]);
  });

  it("copies the HTML of one widget alone with the theme, not only what every one of a kind has", async () => {
    const p = await pc();
    await p.use(RED);
    await p.use(BLUE, NETHER);
    await p.wear((await p.themes.create("Creeper Two", { kind: "own", id: p.cosy })).id);
    expect([p.drawn()[0], p.drawn()[3]]).toEqual([RED.html, BLUE.html]);
  });

  it("never lets a window that is behind write over what another has typed since", async () => {
    const p = await pc();
    const first = await p.type(RED);
    const second = await p.type(BLUE);
    expect(await p.looks.saveDraft(first.id, first.revision, look("<p></p>"))).toMatchObject({
      ...{ ok: false, why: "stale" },
      look: { revision: second.revision, draft: BLUE },
    });
  });

  it("counts a picture as used while any version kept has it, so it can't be deleted unasked", async () => {
    const p = await pc();
    const { id } = await p.use(look(`<img src="lava.png">`, "", LAVA));
    await p.use(RED);
    expect(p.looks.assetUses()).toEqual([{ asset: "asset-1", where: "look", id, name: "Creeper Cosy: Goal bar" }]);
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

  it("drops the HTML of an alert's size that has gone with the theme's next Save, and not before", async () => {
    const p = await pc();
    const cheer = await p.use(look("<b>{title}</b>"), alert("cheer", 2));
    p.alerts.set("cheer", 1);
    expect(p.looks.get(cheer.id)).toMatchObject({ named: true });
    await p.save([]);
    expect([p.theme().ones, p.settings.get(widgetLooksArea).looks]).toEqual([undefined, []]);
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
  it("refuses a version with a file that has left the library", async () => {
    const p = await pc();
    const now = await p.use(look(`<img src="lava.png">`, "", LAVA));
    await p.use(RED);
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

  it("keeps the built-in card for what its HTML hides while it is tried again, and says what it still hides", async () => {
    const p = await pc();
    const { id, hash } = await p.use(look("<b>{title}</b>"), every("alert"));
    const frame = () => p.looks.alertFrame(id);
    /** What the page of the previews finds. */
    const looked = (hides: string[], whole = true) => {
      const { turn } = p.looks.toSee.next()!;
      p.looks.toSee.heard([{ hash, turn, done: true, whole, hides }]);
    };
    looked(["raid *"]);
    await until(() => expect(frame()).toMatchObject({ turn: 0, hides: ["raid *"] }));
    // The windows are told too, for the pictures of alerts.
    const told = () => p.looks.state().looks.find((l) => l.id === id)?.hides;
    expect(told()).toEqual(["raid *"]);
    // It plays on the overlay with a cheer nobody sees: that is kept beside it.
    const heard = (unseen: string[], turn = 0, obs = true) =>
      p.looks.heard([
        { obs, lastStatus: { alertLooks: { looks: [{ look: id, hash, turn, state: "ready", unseen }], cards: [] }, at: new Date(0).toISOString() } },
      ]);
    // A tab of a browser may have its own reasons.
    heard(["follow variation-1"], 0, false);
    heard(["cheer variation-2"]);
    await until(() => expect(frame()?.hides).toEqual(["raid *", "cheer variation-2"]));

    // As it was: nothing starts again.
    const same = p.looks.tryAgain(id);
    expect(frame()?.hides).toEqual(["raid *", "cheer variation-2"]);
    looked(["raid *", "cheer *"]);
    expect(await same).toMatchObject({ ok: true, hides: ["raid *", "cheer *"] });
    expect(frame()?.turn).toBe(0);
    // It can't be drawn at all, where a minute's wait is no help: said, and nothing is forgotten.
    const none = p.looks.tryAgain(id);
    looked([], false);
    expect(await none).toMatchObject({
      ok: false,
      why: "problems",
      reason: expect.stringMatching(/ couldn't be drawn\. Its Checks tab says why\.$/) as string,
    });
    expect(frame()?.hides).toEqual(["raid *", "cheer *"]);
    // The way back: it is seen now, and the page is told to forget what it had found.
    const again = p.looks.tryAgain(id);
    looked(["raid *"]);
    expect(await again).toMatchObject({ ok: true, hides: ["raid *"] });
    expect(frame()).toMatchObject({ turn: 1, hides: ["raid *"] });
    // What a page says of the time before that is no news.
    heard(["cheer variation-2"]);
    expect(frame()?.hides).toEqual(["raid *"]);
    // One nothing is known of has nothing to wait for.
    const other = await p.use(BLUE);
    expect(await p.looks.tryAgain(other.id)).toMatchObject({ ok: true });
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
  it("holds a set-up file's HTML whichever way in, until the streamer says yes to exactly what they looked at", async () => {
    const from = await pc();
    await from.use(RED);
    const own = await from.use(BLUE, NETHER);

    const to = await pc();
    await to.settings.importProfile(JSON.stringify(from.settings.exportProfile()));
    const arrived = to.looks.at({ theme: to.cosy, place: NETHER })!;
    expect(arrived).toMatchObject({ hash: own.hash, held: true });
    expect(await to.looks.saveDraft(arrived.id, 1, look("<p>a</p>"))).toMatchObject({ ok: false, why: "held" });
    expect(await to.looks.takeSuggested(arrived.home, 1, RED, CLAUDE, "version")).toMatchObject({ ok: false, why: "held" });
    await expect(to.save([change(arrived)])).rejects.toMatchObject({ why: "held", place: NETHER });
    // Nor does a copy of the theme get round that.
    const copy = await to.themes.create("Copied", { kind: "own", id: to.cosy });
    expect(to.looks.state().looks.filter((l) => l.home.theme === copy.id && l.held)).toHaveLength(2);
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
        return { play: { animation: "marquee-raid", text: {}, variables: {} } as CardSample["play"], alert: ask.kind, values: {}, variation: null };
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

  it("has saved HTML for alerts looked at out of sight with no preview open, in its own theme, and never on the overlay", async () => {
    const { looks, preview, sent, sends, use, wear, punk, settings, overlay } = await studio();
    await overlay.edit((s) => ({
      ...s,
      layouts: s.layouts.map((l, i) =>
        i === 0 ? { ...l, widgets: [...l.widgets, { ...place, id: "alerts", type: "animation-stage", props: { lane: "alerts" } }] } : l,
      ),
    }));
    await use(RED);
    preview.changed();
    await Promise.resolve();
    expect([sends(), preview.state()]).toEqual([0, { items: [] }]);

    const sound = await use(look("<b>{line}</b>"), every("sound-alert"));
    const own = await use({ ...look("<b>{title}</b>"), ownWay: { inMs: 300, outMs: 900 } }, every("alert"));
    // In use or not: it may be in a moment.
    await wear(punk);
    preview.changed();
    await Promise.resolve();
    const over = () => sent().layout.widgets.map((w) => [w.id, w.type, lookOverSchema.parse(w.live?.lookOver)] as const);
    const [[id, type, first]] = over() as [ReturnType<typeof over>[0]];
    expect([id, type, first.look, first.alerts.length > 23]).toEqual([
      ...["look-over", "animation-stage"],
      { look: own.id, hash: own.hash, at: 0, turn: 0, ownWay: { inMs: 300, outMs: 900 } },
      true,
    ]);
    expect(preview.state()).toEqual({ looking: true, items: [] });
    expect(JSON.stringify(looks.withLooks({ layout: overlay.saved().layouts[0]! as unknown as PlayerState["layout"] }))).not.toContain("lookOver");

    const heard = async (more: Partial<LookOverReport>) => {
      preview.heard([
        {
          obs: false,
          lastStatus: {
            alertLooks: { looks: [], cards: [], over: { hash: own.hash, turn: first.turn, done: true, whole: true, hides: [], ...more } },
            at: new Date(0).toISOString(),
          },
        },
      ]);
      // As the app tells it of what is to be looked at (app/parts/widget-looks.ts).
      preview.changed();
      await settings.flush();
    };
    await heard({ hides: ["raid *"] });
    await until(() => expect(over()[0]![2]).toMatchObject({ look: { look: sound.id }, alerts: [], sound: { text: expect.any(String) as string } }));
    await heard({ hash: sound.hash, turn: over()[0]![2].turn, hides: [""] });
    await until(() => expect(preview.state()).toEqual({ items: [] }));
    expect(sent().layout.widgets).toEqual([]);
    expect(settings.get(looksNotShownArea).looks.map((l) => [l.hash, l.hides])).toEqual([
      [own.hash, ["raid *"]],
      [sound.hash, [""]],
    ]);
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
});
