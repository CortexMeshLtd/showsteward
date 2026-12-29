/**
 * HTML for alerts through the real Core (decisions 72 and 76), as the Studio's screens ask for it and an overlay page sees it:
 * which each alert has in the theme in use, the one told with the play itself, and what is said when it couldn't show an
 * alert (S-O71).
 */
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  appContract,
  layoutOverlayName,
  PROTOCOL_VERSION,
  type AlertCardReport,
  type AlertLookState,
  type AnimationPlayPayload,
  type LookContent,
  type LookPlace,
  type PlayerState,
} from "@showsteward/protocol";
import { afterEach, beforeEach, expect, it } from "vitest";
import { WebSocket } from "ws";
import { createIpcClient } from "../ipc/index.js";
import { patient, pretendTime, type PretendTime } from "../ports/testing.js";
import { createMemorySecretStore } from "../secrets/index.js";
import { STARTER_ALERT_IDS } from "../starter-rules/index.js";
import { every, saveHtml, wearOwnTheme } from "./testing/save-html.js";
import { createCore } from "./core.js";

const { cheer, raid, follow } = STARTER_ALERT_IDS;
let dir: string;
const cleanup: (() => unknown)[] = [];
/** The whole Core goes by this, and the stand-ins too: the system's own clock and timers are pretend ones here. */
let time: PretendTime;
beforeEach(async () => {
  time = pretendTime();
  dir = await mkdtemp(join(tmpdir(), "showsteward-alert-looks-"));
});
afterEach(async () => {
  time.restore();
  for (const undo of cleanup.splice(0).reverse()) await undo();
  await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function begin() {
  const core = createCore({ dataRoot: dir, app: { version: "1.5.0-test" }, secrets: createMemorySecretStore(), twitchClientId: null, overlayPort: 0 });
  expect(await time.during(core.start())).toBe("started");
  const client = createIpcClient({ contract: appContract, endpoint: core.endpoint, keyFile: core.keyFile, ...patient });
  cleanup.push(
    () => core.stop(),
    () => client.close(),
  );
  const { port } = core.overlayAddress()!;
  const page = new WebSocket(`ws://127.0.0.1:${port}/feed`, {
    headers: { origin: `http://127.0.0.1:${port}`, "user-agent": "Mozilla/5.0 Chrome/127.0.0.0 OBS/32.0.1 Safari/537.36" },
  });
  cleanup.push(() => page.terminate());
  let state: PlayerState | null = null;
  const plays: AnimationPlayPayload[] = [];
  page.on("message", (data: Buffer) => {
    const message = JSON.parse(data.toString()) as { kind: string; state?: PlayerState; event?: { type: string; payload: AnimationPlayPayload } };
    if (message.kind === "state" && message.state) state = message.state;
    if (message.kind === "event" && message.event?.type === "overlay.animation.play") plays.push(message.event.payload);
  });
  await new Promise((resolve) => page.once("open", resolve));
  page.send(JSON.stringify({ kind: "ready", protocolVersion: PROTOCOL_VERSION, overlay: layoutOverlayName(1) }));
  const ready = () =>
    (state?.layout.widgets.find((w) => w.type === "animation-stage")?.live?.cardLooks as { look: string }[] | undefined)?.map((l) => l.look) ?? [];
  await time.sees(() => expect(state).not.toBeNull());
  let looks: AlertLookState | null = null;
  client.subscribe("alertLooks.state", (next) => (looks = next));
  const theme = await wearOwnTheme(client);
  return {
    client,
    theme,
    /** Typed in the theme in use, and saved. */
    give: (place: LookPlace, css = "") => saveHtml(client, theme.id, place, board(css)),
    ready,
    page: () => JSON.stringify(state),
    looks: () => client.request("alertLooks.list", {}),
    told: () => looks,
    /** Which HTML one alert or variation has now, and from which step. */
    async has(alert: string, variation?: number) {
      const found = (await client.request("alertLooks.list", {})).alerts.find((a) => a.id === alert)!;
      const { now } = variation === undefined ? found : found.variations.find((v) => v.number === variation)!;
      return [now.look, now.from];
    },
    async test(id: string, sample = {}) {
      const before = plays.length;
      await client.request("alerts.test", { id, sample });
      // Once those before it are over.
      await time.sees(() => expect(plays.length).toBeGreaterThan(before));
      return plays.at(-1)!;
    },
    report: (play: AnimationPlayPayload, more: Partial<AlertCardReport> & Pick<AlertCardReport, "how">, off = false) => {
      const { look, hash, turn } = play.card!.look!;
      const card = { play: play.id, look, hash, turn, until: 2100, length: 6000, ...more };
      page.send(
        JSON.stringify({
          kind: "status",
          fps: 0,
          visible: true,
          errors: [],
          alertLooks: {
            looks: [{ look, hash, turn, ...(off ? { state: "slow", fps: 14, smooth: 60, counts: [14] } : { state: "ready", ms: 40 }) }],
            cards: [card],
          },
        }),
      );
    },
  };
}
const board = (css: string): LookContent => ({ html: "<b>{title}</b><p>{main}</p><i>{second}</i>", css, files: [] });
const one = (alert: string, variation: number | null = null): LookPlace => ({ kind: "alert", alert, variation });
const line = (min: number, max: number | null, number?: number) => ({ min, max, ...(number === undefined ? {} : { number }) });

it("gives all alerts, one alert or one variation HTML of its own in the theme in use, each following the one above", async () => {
  const c = await begin();
  const { client } = c;
  // Nothing of it reaches a page until an alert has some.
  expect(c.page()).not.toContain("cardLooks");
  // The theme's card is told of the alert all the same.
  const plain = (await c.test(follow)).card;
  expect([plain?.alert, Object.keys(plain?.values ?? {}), plain?.look]).toEqual(["follow", ["user"], undefined]);
  await client.request("alerts.saveVariations", { id: cheer, variations: [line(1000, null), line(1, 99)] });

  const all = await c.give(every("alert"));
  await time.sees(() => expect(c.ready()).toEqual([all.id]));
  expect([await c.has(raid), await c.has(cheer, 1)]).toEqual([
    [all.id, "theme"],
    [all.id, "theme"],
  ]);
  const big = await c.give(one(cheer, 1), "b { font-size: 90px }");
  expect([await c.has(cheer), await c.has(cheer, 1), await c.has(cheer, 2)]).toEqual([
    [all.id, "theme"],
    [big.id, "variation"],
    [all.id, "theme"],
  ]);
  const cheers = await c.give(one(cheer), "b { color: red }");
  expect([await c.has(cheer), await c.has(cheer, 1), await c.has(cheer, 2)]).toEqual([
    [cheers.id, "alert"],
    [big.id, "variation"],
    [cheers.id, "alert"],
  ]);
  const used = async () => Object.fromEntries((await client.request("widgetLooks.list", {})).looks.map((l) => [l.id, l.alerts]));
  expect(await used()).toEqual({ [all.id]: "every alert but Cheer", [big.id]: "Cheer for 1,000 or more", [cheers.id]: "Cheer and 1 of its 2 sizes" });
  expect((await client.request("alertLooks.list", {})).theme).toMatchObject({ name: "Creeper Cosy", look: all.id });
  await time.sees(() => expect([...c.ready()].sort()).toEqual([all.id, big.id, cheers.id].sort()));
  // Neither an alert nor a variation that isn't there can be given any.
  for (const place of [one("rule-never"), one(cheer, 9)])
    expect(await client.request("widgetLooks.start", { theme: c.theme.id, place, content: board("") })).toMatchObject({ ok: false, why: "gone" });

  // The play itself says which, what the alert has, and which variation it is.
  const { hash, at } = big;
  expect((await c.test(cheer, { user: "Wren", amount: 5000, message: "gg" })).card).toEqual({
    look: { look: big.id, hash, at, turn: 0 },
    alert: "cheer",
    variation: 1,
    values: { user: "Wren", amount: "5000", bits: "5000", message: "gg" },
  });
  // Another line above it: its HTML stays with its own number.
  await client.request("alerts.saveVariations", { id: cheer, variations: [line(9000, null), line(1000, 8999, 1), line(1, 99, 2)] });
  expect([await c.has(cheer, 3), await c.has(cheer, 1)]).toEqual([
    [cheers.id, "alert"],
    [big.id, "variation"],
  ]);
  // The pages are told of the other half by address only.
  expect(c.page()).not.toMatch(/<b>|font-size: 90px/);

  // A theme without any: every alert has the built-in card, and this theme's own when it is back.
  await client.request("overlayTheme.use", { theme: "marquee" });
  await time.sees(() => expect(c.ready()).toEqual([]));
  expect(await c.has(cheer, 1)).toEqual([null, "built-in"]);
  await client.request("overlayTheme.use", { theme: c.theme.id });
  // The variation is deleted, and its HTML goes with the theme's next Save: here "Back to the built-in one" for every alert.
  await client.request("alerts.saveVariations", { id: cheer, variations: [line(1, 99, 2)] });
  await saveHtml(client, c.theme.id, every("alert"), null);
  expect([await c.has(raid), await c.has(cheer, 2), await used()]).toEqual([[null, "built-in"], [cheers.id, "alert"], { [cheers.id]: "Cheer" }]);
});

it("says once that an alert was seen all the same, what its HTML did, and that it stays off when it is to blame", async () => {
  const c = await begin();
  const storm = await c.give(one(raid));
  const play = await c.test(raid, { user: "BlockByBlockBea", amount: 34 });
  c.report(play, { how: "broke", why: "gone" });
  await time.sees(() =>
    expect(c.told()?.faults.map((f) => [f.title, f.how, f.untilMs, f.lookIs.state, f.test])).toEqual([
      ["BlockByBlockBea's raid was shown in full. Its HTML stopped working, so the built-in card finished it", "broke", 2100, "ready", true],
    ]),
  );
  expect(c.told()!.faults[0]).toMatchObject({ alert: raid, look: storm.id, home: { theme: c.theme.id, place: one(raid) } });
  await c.client.request("alertLooks.seen", { id: play.id });
  await time.sees(() => expect(c.told()?.faults).toEqual([]));
  // The page goes on saying it until it is reloaded.
  c.report(play, { how: "broke", why: "gone" });

  const hidden = await c.test(raid, { user: "Wren", amount: 9 });
  const last = () => c.told()?.faults.find((f) => f.id === hidden.id);
  c.report(hidden, { how: "unseen" });
  await time.sees(() =>
    expect(last()?.title).toBe("Wren's raid was shown in full, with the built-in card. Its HTML doesn't show the words of this kind of alert"),
  );
  expect(last()!.text).toBe("Its next one has the built-in card too, until you change the HTML or try it again. The other alerts still use theirs.");
  await c.client.request("alertLooks.seen", { id: hidden.id });

  const next = await c.test(raid, { user: "Wren", amount: 9 });
  c.report(next, { how: "slow", fps: 14, smooth: 60, counts: [14, 15, 14] }, true);
  await time.sees(() => expect(c.told()?.faults.map((f) => [f.id, f.how, f.fps, f.smooth, f.lookIs.state])).toEqual([[next.id, "slow", 14, 60, "off"]]));
  expect(c.told()!.faults[0]!.text).toBe("The HTML stays off until you change it or try it again. Your alerts use the built-in card until then.");
  // It is still the raid's, and the alert has the built-in card without asking for it.
  expect(await c.has(raid)).toEqual([storm.id, "alert"]);
  await time.sees(() => expect(c.ready()).toEqual([]));
  expect((await c.test(raid, { user: "Pip", viewers: 2 })).card).toEqual({ alert: "raid", variation: null, values: { user: "Pip", viewers: "2" } });
  expect(JSON.stringify(await c.client.request("diagnostics.getHealth", {}))).toContain("in Creeper Cosy was slowing your stream");
  await c.client.request("widgetLooks.tryAgain", { id: storm.id });
  await time.sees(() => expect(c.ready()).toEqual([storm.id]));
});
