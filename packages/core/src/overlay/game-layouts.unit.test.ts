/**
 * Layout groups and game layouts (decision 77) with the real overlay, scenes, sources and theme, talking to the fake OBS:
 * what a switch sends and doesn't ask, and that nothing done to one group touches another's. The pure parts are in
 * groups.unit.test.ts.
 */
import { ANIMATION_FEED_EVENTS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { MAIN_LAYOUT, overlayLayoutArea } from "./area.js";
import { setup } from "./testing/scene-layouts.js";

const MAIN = "ShowSteward Overlay: Main";
const GAMEPLAY = "ShowSteward Overlay: Minecraft: Main";
const TALK = "ShowSteward Overlay: Minecraft: Talk";

/**
 * Default's Main is on Live Scene and BRB. Minecraft, a copy of Default, has its Main on Live Scene and Talk on BRB, so
 * each of its layouts has a source of its own. A game uses it, with the theme Neon. Default is in use.
 */
async function withMinecraft() {
  const h = await setup();
  await h.call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [h.ref("Live Scene"), h.ref("BRB")] });
  const { id: group } = await h.call("layoutGroups.create", { name: "Minecraft", copyOf: null });
  const { id: talk } = await h.call("overlayLayouts.create", {
    group,
    name: "Talk",
    start: { kind: "empty" },
    scenes: [{ sceneUuid: h.ref("BRB").uuid }],
  });
  const { id: game, state } = await h.call("gameLayouts.add", { name: "Minecraft", group, theme: "neon" });
  const main = state.groups.find((g) => g.id === group)!.layouts.find((l) => l.name === "Main")!.id;
  /** The pages of Minecraft's Main and Talk. */
  const pageOf = (name: string) => `layout-${h.layouts.state(group).layouts.find((l) => l.name === name)!.number}`;
  const [mainPage, talkPage] = [pageOf("Main"), pageOf("Talk")];
  const holding = () => Object.fromEntries(["Starting Soon", "Live Scene", "BRB"].map((s) => [s, h.holding(s).sort()]));
  /** What OBS was told to change. */
  const asked = () => h.fake.requests.filter((r) => !r.startsWith("Get"));
  /** The overlay sources OBS draws, scene by scene: those with their eye on. */
  const drawn = () =>
    Object.fromEntries(
      ["Live Scene", "BRB"].map((s) => [
        s,
        h
          .scene(s)
          .items.flatMap((i) => (h.holding(s).includes(i.sourceName) && i.enabled ? [i.sourceName] : []))
          .sort(),
      ]),
    );
  /** The streamer presses a source's eye in OBS. */
  const eye = async (scene: string, source: string, on: boolean) => {
    const { sceneItemId } = h.scene(scene).items.find((i) => i.sourceName === source)!;
    await h.obs.call("SetSceneItemEnabled", { sceneUuid: h.scene(scene).uuid, sceneItemId, sceneItemEnabled: on });
    await h.settle();
  };
  return { ...h, group, talk, game, main, mainPage, talkPage, holding, asked, drawn, eye };
}

describe("picking a game", () => {
  it("has OBS draw the sources of the game on stream only: those that come are shown before the pages change, and those that go hidden after", async () => {
    const h = await withMinecraft();
    const defaults = { "Live Scene": [MAIN], BRB: [MAIN] };
    const theirs = { "Live Scene": [GAMEPLAY], BRB: [TALK] };
    expect(h.drawn()).toEqual(defaults);

    /** What OBS draws at each message a page is sent. */
    const at: ReturnType<typeof h.drawn>[] = [];
    const push = h.sent.push.bind(h.sent);
    h.sent.push = (...messages) => {
      at.push(h.drawn());
      return push(...messages);
    };
    await h.call("gameLayouts.use", { id: h.game });
    expect(at.length).toBeGreaterThan(0);
    for (const drawn of at) expect(drawn).toEqual({ "Live Scene": [MAIN, GAMEPLAY].sort(), BRB: [MAIN, TALK].sort() });
    expect(h.drawn()).toEqual(theirs);
    // Hidden by ShowSteward and not by the streamer, so nothing says "Hidden in Live Scene".
    expect(h.layouts.state(null).layouts[0]!.obs!.scenes.map((s) => s.hidden)).toEqual([false, false]);
    expect(h.holding()).toEqual({ "Starting Soon": [], "Live Scene": [MAIN, GAMEPLAY].sort(), BRB: [MAIN, TALK].sort() });

    await h.call("gameLayouts.use", { id: null });
    expect(h.drawn()).toEqual(defaults);
    // One after the other, before the last one's have been hidden.
    for (const id of [h.game, null, h.game]) void h.games.handlers["gameLayouts.use"]({ id });
    await h.settle();
    expect(h.drawn()).toEqual(theirs);
  });

  it("picks the game when OBS won't show its source, and tries again", async () => {
    const h = await withMinecraft();
    const { sceneItemId } = h.scene("Live Scene").items.find((i) => i.sourceName === GAMEPLAY)!;
    const call = h.obs.call.bind(h.obs);
    h.obs.call = (type: string, data?: { sceneUuid?: string; sceneItemId?: number }) =>
      type === "SetSceneItemEnabled" && data?.sceneUuid === h.scene("Live Scene").uuid && data.sceneItemId === sceneItemId
        ? Promise.reject(new Error("OBS says no"))
        : call(type, data);
    await h.call("gameLayouts.use", { id: h.game });
    expect(h.games.state().game).toBe(h.game);
    expect(h.drawn()["Live Scene"]).toEqual([]);
    h.obs.call = call;
    await h.time.advance(40_000);
    expect(h.drawn()).toEqual({ "Live Scene": [GAMEPLAY], BRB: [TALK] });
  });

  it("leaves what the streamer hid in OBS hidden, and what they show there shown until the next game", async () => {
    const h = await withMinecraft();
    await h.eye("BRB", MAIN, false);
    await h.call("gameLayouts.use", { id: h.game });
    await h.eye("Live Scene", MAIN, true);
    // ShowSteward looks at OBS again, and has something to put there.
    await h.call("overlayLayouts.setScenes", { layout: h.talk, scenes: [h.ref("BRB"), h.ref("Starting Soon")] });
    expect(h.drawn()).toEqual({ "Live Scene": [MAIN, GAMEPLAY].sort(), BRB: [TALK] });
    await h.call("gameLayouts.use", { id: null });
    expect(h.drawn()).toEqual({ "Live Scene": [MAIN], BRB: [] });
  });

  it("is on stream again with its theme when it is brought back, by Undo or with an overlay from a backup", async () => {
    const h = await withMinecraft();
    const now = () => [h.games.state().game, h.theme.get().theme];
    await h.call("gameLayouts.use", { id: h.game });
    const data = structuredClone(h.overlay.saved());
    const { removed } = await h.call("gameLayouts.remove", { id: h.game });
    expect(now()).toEqual([null, "marquee"]);
    await h.call("gameLayouts.restore", { removed });
    expect(now()).toEqual([h.game, "neon"]);
    await h.call("gameLayouts.use", { id: null });
    await h.settings.replaceAreas({ [overlayLayoutArea.name]: { schemaVersion: overlayLayoutArea.version, data } }, { reason: "pre-restore" });
    await h.settle();
    expect(now()).toEqual([h.game, "neon"]);
    // A theme that has gone: the usual one.
    await h.call("gameLayouts.use", { id: null });
    await h.overlay.edit((saved) => ({ ...saved, games: saved.games!.map((g) => ({ ...g, theme: "own-gone" })) }));
    await h.call("gameLayouts.use", { id: h.game });
    expect(now()).toEqual([h.game, "marquee"]);
  });

  it("lets an alert that is playing finish where both have the same Alerts, and sends one to one source only", async () => {
    const h = await withMinecraft();
    // A copy as it was made: its layout is on the same scenes as Default's, so it has the same source.
    const { id: group } = await h.call("layoutGroups.duplicate", { group: null });
    const { id: same } = await h.call("gameLayouts.add", { name: "The same", group, theme: "marquee" });
    const alert = {
      id: "a",
      type: ANIMATION_FEED_EVENTS.play,
      timestamp: 0,
      source: "overlay",
      payload: { id: "p1", lane: "alerts", durationMs: 60_000 },
    } as const;
    const stops = () => h.events.filter((e) => e.event.type === ANIMATION_FEED_EVENTS.stop).map((e) => e.page);
    expect(h.overlay.routeOf(alert)).toEqual(["layout-1"]);
    await h.call("gameLayouts.use", { id: same });
    expect(stops()).toEqual([]);
    // Live Scene holds two sources: the alert carries on in the other one, and new ones play there alone.
    await h.call("gameLayouts.use", { id: h.game });
    expect(stops()).toEqual(["layout-1"]);
    expect(h.events.filter((e) => e.event.type === ANIMATION_FEED_EVENTS.play).map((e) => e.page)).toEqual([h.mainPage]);
    expect(h.overlay.routeOf({ ...alert, id: "b" })).toEqual([h.mainPage]);
  });
});

describe("arranging layout groups", () => {
  it("changes nothing on stream while the group isn't in use, and never takes another group's source out of a scene", async () => {
    const h = await withMinecraft();
    const onStream = () => structuredClone([h.pages.get("layout-1"), h.pages.get("overlay"), h.overlay.onAirLayout()]);
    const before = onStream();
    await h.call("overlayLayouts.setScenes", { layout: h.talk, scenes: [h.ref("BRB"), h.ref("Starting Soon")] });
    await h.call("overlayLayouts.rename", { layout: h.talk, name: "Chatting" });
    const CHATTING = "ShowSteward Overlay: Minecraft: Chatting";
    expect(h.holding()).toEqual({ "Starting Soon": [CHATTING], "Live Scene": [MAIN, GAMEPLAY].sort(), BRB: [MAIN, CHATTING].sort() });
    expect(onStream()).toEqual(before);
    for (const page of [h.mainPage, h.talkPage]) expect(h.pages.get(page), page).toMatchObject({ layout: { id: "none", widgets: [] } });
    // What Overlay layouts says of the group in use knows nothing of the other's sources: no "two layouts in one scene".
    expect(h.layouts.state().scenes.map((s) => s.holds)).toEqual([[], [MAIN_LAYOUT], [MAIN_LAYOUT]]);

    // Default's Main comes off BRB, so it is on just what Minecraft's Main is on: they share its source, and Chatting stays.
    await h.call("overlayLayouts.setScenes", { layout: MAIN_LAYOUT, scenes: [h.ref("Live Scene")] });
    expect(h.holding()).toEqual({ "Starting Soon": [CHATTING], "Live Scene": [MAIN], BRB: [CHATTING] });
    expect(h.browsers().sort()).toEqual([MAIN, CHATTING].sort());
  });

  it("puts games deleted one after the other back in their places, whichever Undo is pressed first", async () => {
    const h = await setup({ connect: false });
    const ids: string[] = [];
    for (const name of ["Minecraft", "Racing", "Chess"]) ids.push((await h.call("gameLayouts.add", { name, group: null, theme: "cosy" })).id);
    const names = () => h.games.state().games.map((g) => g.name);
    for (const back of [
      [0, 1],
      [1, 0],
    ]) {
      const gone = [];
      for (const i of [0, 1]) gone.push((await h.call("gameLayouts.remove", { id: ids[i]! })).removed);
      expect(names()).toEqual(["Chess"]);
      for (const i of back) await h.call("gameLayouts.restore", { removed: gone[i]! });
      expect(names()).toEqual(["Minecraft", "Racing", "Chess"]);
    }
  });
});
