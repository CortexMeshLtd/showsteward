/** Alerts and the scene on air: one that goes on in the next scene, and one that nobody saw. */
import { expect } from "vitest";
import { alsoHeard } from "../../run/hearing.js";
import { personCalled, type Person } from "../../run/people.js";
import { beforeWhen, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn, inWords, type Alert } from "../shared/alerts.js";
import { putsThere } from "../shared/on-stream.js";
import { linesNow } from "../shared/told.js";

/** Not from its beginning again: as far in as the time since it began. */
Then("{who}'s {alert} alert goes on from where it was", async (world: World, who: Person, alert: Alert) => {
  const all = world.overlay.plays.filter(({ lane, card }) => lane === "alerts" && card?.alert === alert && card.values.user === who.name);
  const [first] = all;
  if (!first) throw new Error(`${who.name}'s ${inWords(alert)} alert has never played`);
  await world.time.sees(
    () => {
      const now = world.overlay.shows().find(({ play }) => play?.lane === "alerts" && play.card?.alert === alert && play.card.values.user === who.name);
      expect(now, `${who.name}'s ${inWords(alert)} alert on stream`).toBeDefined();
      const [from, soFar] = [now!.play!.startAtMs ?? 0, world.time.now() - first.from];
      if (from <= 0 || from > soFar) throw new Error(`It went on from ${from} ms in, and ${soFar} ms have passed since it began`);
    },
    100,
    2_000,
  );
});
Then("Activity lists {who}'s {alert} alert as not shown", async (world: World, who: Person, alert: Alert) => {
  const all = (await linesNow(world)).filter(({ line }) => line.includes(who.name));
  if (!all.some(({ notes }) => notes.some((note) => note.startsWith("Not shown"))))
    throw new Error(
      `Activity has of ${who.name}'s ${inWords(alert)} alert:\n  ${all.map(({ line, notes }) => [line, ...notes].join(" | ")).join("\n  ") || "nothing"}`,
    );
  expect(alertsIn(world).filter(({ card }) => card?.values.user === who.name)).toEqual([]);
});

/** Both are there, over the same part of the picture, and this one is drawn after the other. */
Then("on stream, {string} covers {string}", (world: World, front: string, behind: string) =>
  world.time.sees(
    () => {
      const all = world.overlay.shows();
      const [a, b] = [front, behind].map((name) => all.findIndex(({ names, widget }) => widget !== null && names.includes(name)));
      if (a === undefined || b === undefined || a < 0 || b < 0) throw new Error(`They aren't both on stream. On stream now:\n  ${world.overlay.inWords()}`);
      const [one, other] = [all[a]!.widget!, all[b]!.widget!];
      const meet = one.x < other.x + other.width && other.x < one.x + one.width && one.y < other.y + other.height && other.y < one.y + one.height;
      expect(meet, `${front} and ${behind} are over the same part of the picture`).toBe(true);
      expect(one.layer ?? 0, `the layer of ${front}, over that of ${behind}`).toBeGreaterThan(other.layer ?? 0);
    },
    100,
    2_000,
  ),
);
/** Nothing of it comes in again: its page hasn't started afresh, and no line of it was told as a new one. */
const began = new WeakMap<World, number>();
beforeWhen(/^on stream, "(.+)" doesn't move$/, (world) => {
  began.set(world, world.time.now());
  return Promise.resolve();
});
Then("on stream, {string} doesn't move", async (world: World, name: string) => {
  await world.time.advance(1_000);
  const all = world.overlay.called(name);
  if (all.length === 0) throw new Error(`"${name}" isn't on stream. On stream now:\n  ${world.overlay.inWords()}`);
  const since = began.get(world)!;
  expect(
    all.filter(({ moved }) => moved && moved.at >= since).map(({ names }) => names[0]),
    "what has moved",
  ).toEqual([]);
  // A page that has loaded since has what was there, and nothing in it is new.
  if (world.overlay.loaded > 0)
    expect(all.flatMap(({ lines }) => lines.filter(({ it }) => it.classes.includes("new"))).length, "lines that came in as new").toBe(0);
});
putsThere("Chat highlight", async (world, words) => {
  await world.says(personCalled("Rookwood"), words);
  await world.time.settle();
  const client = await world.client();
  const { entries } = await client.request("chat.getLog", {});
  const line = entries.findLast((one) => JSON.stringify(one).includes(words));
  if (!line) throw new Error(`Nobody has said "${words}" in chat`);
  expect(await world.time.during(client.request("chatHighlight.show", { messageId: line.messageIds[0]! }))).toMatchObject({ ok: true });
});
/** "the follow alert", or an animation: what its page plays while that is on it, whatever the sound itself is called. */
alsoHeard((world, who) => {
  if (who === "I") return [];
  return world.overlay.shows().flatMap(({ play, names }) => {
    const alert = play?.lane === "alerts" ? play.card?.alert : undefined;
    const loud = Math.max(0, ...world.overlay.sounds().map((sound) => sound.loud));
    const [name] = alert ? [`the ${inWords(alert)} alert`] : play?.lane === "effects" ? names : [];
    return name === undefined ? [] : [{ name, loud: Math.round(loud * 100) }];
  });
});
