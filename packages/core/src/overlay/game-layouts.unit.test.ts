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
  return { ...h, group, talk, game, main, mainPage, talkPage, holding, asked };
}

describe("picking a game", () => {
  it("sends each page one message, with the layouts and the theme together, changes nothing in OBS, and going back leaves no trace", async () => {
    const h = await withMinecraft();
    expect(h.holding()).toEqual({ "Starting Soon": [], "Live Scene": [MAIN, GAMEPLAY].sort(), BRB: [MAIN, TALK].sort() });
    const before = structuredClone(h.overlay.saved());
    const asked = h.asked().length;
    h.sent.splice(0);

    const used = await h.call("gameLayouts.use", { id: h.game });
    expect(used.state).toMatchObject({ game: h.game, group: h.group, themeWithoutGame: "marquee" });
    const sorted = (sent: typeof h.sent) => [...sent].sort((a, b) => a.page.localeCompare(b.page));
    expect(sorted(h.sent)).toEqual(
      sorted([
        { page: "layout-1", layout: "none", theme: "neon" },
        { page: h.mainPage, layout: h.main, theme: "neon" },
        { page: h.talkPage, layout: h.talk, theme: "neon" },
        { page: "overlay", layout: h.main, theme: "neon" },
      ]),
    );

    h.sent.splice(0);
    await h.call("gameLayouts.use", { id: null });
    expect(sorted(h.sent)).toEqual(
      sorted([
        { page: "layout-1", layout: MAIN_LAYOUT, theme: "marquee" },
        { page: h.mainPage, layout: "none", theme: "marquee" },
        { page: h.talkPage, layout: "none", theme: "marquee" },
        { page: "overlay", layout: MAIN_LAYOUT, theme: "marquee" },
      ]),
    );
    expect(h.overlay.saved()).toEqual(before);
    expect(h.asked().slice(asked)).toEqual([]);
  });

  it("changes nothing when the theme can't be changed, and says why", async () => {
    const h = await withMinecraft();
    const before = structuredClone(h.overlay.saved());
    const pages = structuredClone([...h.pages]);
    const use = h.theme.use.bind(h.theme);
    h.theme.use = () => Promise.reject(new Error("The disk is full."));
    await expect(h.call("gameLayouts.use", { id: h.game })).rejects.toThrow("Nothing was changed on stream, because the theme could not be: The disk is full.");
    expect(h.overlay.saved()).toEqual(before);
    expect([...h.pages]).toEqual(pages);
    h.theme.use = use;
    expect((await h.call("gameLayouts.use", { id: h.game })).state.game).toBe(h.game);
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

  it("follows an overlay put back from an earlier backup by itself, with its theme, and its Undo", async () => {
    const h = await withMinecraft();
    const putBack = async (data: unknown) => {
      await h.settings.replaceAreas({ [overlayLayoutArea.name]: { schemaVersion: overlayLayoutArea.version, data } }, { reason: "pre-restore" });
      await h.settle();
    };
    await h.call("gameLayouts.use", { id: h.game });
    const earlier = structuredClone(h.overlay.saved());
    await h.call("gameLayouts.use", { id: null });
    await h.call("layoutGroups.remove", { group: h.group });
    const now = structuredClone(h.overlay.saved());

    await putBack(earlier);
    expect([h.games.state().game, h.games.state().group, h.theme.get().theme]).toEqual([h.game, h.group, "neon"]);
    expect(h.holding()["Live Scene"]).toEqual([MAIN, GAMEPLAY].sort());
    await putBack(now);
    expect([h.games.state().game, h.games.state().group, h.theme.get().theme]).toEqual([null, null, "marquee"]);
    expect(h.games.state().groups).toHaveLength(1);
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

  it("deletes the group on stream and brings it back whole; meanwhile its game has Default's layouts, and says what is wrong", async () => {
    const h = await withMinecraft();
    await h.call("gameLayouts.use", { id: h.game });
    const before = structuredClone(h.overlay.saved());
    const holding = h.holding();
    const { removed, state } = await h.call("layoutGroups.remove", { group: h.group });
    expect(state).toMatchObject({ group: null, game: h.game, games: [{ id: h.game, group: h.group, wrong: ["layouts-gone"] }] });
    expect(h.overlay.onAirLayout()).toBe(MAIN_LAYOUT);
    expect(h.holding()).toEqual({ "Starting Soon": [], "Live Scene": [MAIN], BRB: [MAIN] });

    expect((await h.call("layoutGroups.restore", { removed })).state).toMatchObject({ group: h.group, games: [{ wrong: [] }] });
    expect(h.overlay.saved()).toEqual(before);
    expect(h.holding()).toEqual(holding);
    // A theme that has gone: the one there is without a game is used in its place.
    await h.overlay.edit((saved) => ({ ...saved, games: saved.games!.map((g) => ({ ...g, theme: "own-gone" })) }));
    expect(h.games.state().games).toMatchObject([{ wrong: ["theme-gone"] }]);
    await h.call("gameLayouts.use", { id: h.game });
    expect(h.theme.get().theme).toBe("marquee");
  });

  it("takes the game on stream off it when that game is deleted, and Undo puts it back where it was", async () => {
    const h = await withMinecraft();
    await h.call("gameLayouts.add", { name: "Racing", group: null, theme: "cosy" });
    await expect(h.call("gameLayouts.add", { name: "minecraft", group: null, theme: "cosy" })).rejects.toThrow("Minecraft is in the list already.");
    await h.call("gameLayouts.use", { id: h.game });
    const before = structuredClone(h.overlay.saved());
    const { removed, state } = await h.call("gameLayouts.remove", { id: h.game });
    expect(state).toMatchObject({ game: null, group: null, games: [{ name: "Racing" }] });
    expect(h.theme.get().theme).toBe("marquee");
    await h.call("gameLayouts.restore", { removed });
    expect(h.overlay.saved()).toEqual(before);
    expect(h.theme.get().theme).toBe("neon");
  });
});
