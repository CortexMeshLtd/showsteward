/** What each alert plays in a theme, and how that came out of an older ShowSteward, whose alerts had it themselves (decision 92). */
import { readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { builtInAnimation, OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn, inWords, said, type Alert } from "../shared/alerts.js";
import { alertPart, lookedAt } from "../shared/my-themes.js";
import { animationCalled } from "../shared/rewards.js";
import { themeCalled } from "../shared/themes.js";

// ------------------------------------------------------------ picking one

Given("I picked the animation {string} for the {alert} alert in {string}", async (world: World, name: string, alert: Alert, on: string) => {
  const it = { theme: await themeCalled(world, on), key: STARTER_ALERT_IDS[alert] };
  const animation = await animationCalled(world, name);
  await world.puts((client) => client.request("themeAlerts.pick", { ...it, animation }));
  lookedAt.set(world, it);
});

/** Its own card, as that theme draws it: no picture of mine, and not another theme's. */
Then("the {alert} alert looks as in {string}", async (world: World, alert: Alert, on: string) => {
  const theme = await themeCalled(world, on);
  await world.time.sees(
    () => {
      const play = alertsIn(world).find(({ card }) => card?.alert === alert);
      if (!play) throw new Error(`The ${inWords(alert)} alert hasn't played. What has: ${said(alertsIn(world))}`);
      const from = play.document ? null : builtInAnimation(play.animation)?.set;
      const name = OVERLAY_THEMES.find(({ id }) => id === from)?.name ?? `an animation of mine, "${play.document?.name ?? play.animation}"`;
      expect(name, `the ${inWords(alert)} alert looks as in`).toBe(OVERLAY_THEMES.find(({ id }) => id === theme)?.name);
    },
    100,
    5_000,
  );
});

// ------------------------------------------------------------ an older ShowSteward, and the update

interface Step {
  animation?: unknown;
  variation?: number;
}
/** Every step of a rule that plays an alert's animation, wherever in the rule it is. */
function* stepsOf(node: unknown): Generator<Step> {
  if (typeof node !== "object" || node === null) return;
  if (typeof (node as Step).animation === "string") yield node;
  for (const inside of Object.values(node)) yield* stepsOf(inside);
}
const FROM_A_SET = "it is in an alert set of mine";
Given("an older ShowSteward has the theme {string} on stream, and these alerts:", async (world: World, on: string, { rows }: Under) => {
  const theme = await themeCalled(world, on);
  await world.puts((client) => client.request("overlayTheme.use", { theme }));
  const wanted = [];
  for (const { alert: called = "", plays = "", because = "" } of rows) {
    const { alert, size } = alertPart(called);
    const id = STARTER_ALERT_IDS[alert];
    if (size) await world.puts((client) => client.request("alerts.save", { alert: { id, variations: [size] } }));
    wanted.push({ alert, id, size: size !== null, animation: await animationCalled(world, plays), because });
  }
  await world.overlay.ready();
  await world.closeShowSteward();
  // Every alert's rule named what it plays, and an alert set was in a file of its own. Nothing was the theme's.
  const data = path.join(await world.dir(), "data");
  const file = path.join(data, "settings", "rules.json");
  const kept = JSON.parse(await readFile(file, "utf8")) as { data: { rules: { id: string }[] } };
  for (const rule of kept.data.rules)
    for (const step of stepsOf(rule)) {
      const [, slot] = /^theme:(.*)$/.exec(String(step.animation)) ?? [];
      if (!slot) continue;
      const mine = wanted.find(({ id, size }) => id === rule.id && size === (step.variation !== undefined));
      step.animation = mine?.animation ?? `${theme}-${slot === "subscription" ? "subscriber" : slot}`;
    }
  await writeFile(file, JSON.stringify(kept));
  await writeFile(path.join(data, "settings", "overlay-theme.json"), JSON.stringify({ schemaVersion: 1, data: { theme, tweaks: {} } }));
  const members = wanted.filter(({ because }) => because === FROM_A_SET).map(({ alert, animation }) => [alert, animation]);
  const sets = [{ id: "mine", name: "Mine", members: Object.fromEntries(members) as Record<string, string> }];
  await writeFile(path.join(data, "animation-sets.json"), JSON.stringify({ format: "showsteward-animation-sets", version: 1, sets }));
});
/** The new one starts for the first time. If the PC is about to go off in the middle, it does so between two of the files it writes. */
When("I update ShowSteward", async (world: World) => {
  const { under } = await world.disk();
  if (world.next.endsWith("my PC goes off in the middle of it")) {
    under.offAt = /[\\/]rules\.json/;
    world.after(() => (under.offAt = null));
    await world.startShowSteward();
    return world.time.sees(() => expect(under.isOff).toBe(true));
  }
  await world.startShowSteward();
  // What it has to do once is done in the background, and it won't move an animation until that is over: not even one that isn't there.
  const client = await world.client();
  await world.time.sees(async () => {
    const said = await client.request("animations.move", { id: "nobody-has-this", folder: "base" }).then(String, (err: Error) => err.message);
    expect(said).not.toContain("still moving");
  });
});
When("my PC goes off in the middle of it", async (world: World) => {
  const { under } = await world.disk();
  if (!under.isOff) throw new Error("It had all been written before the PC went off");
  await world.closeShowSteward();
  under.offAt = null;
  under.isOff = false;
});
/** The whole ones it makes by itself, in its own folder, by the words before the date. */
const backups = async (world: World): Promise<{ folder: string; files: string[] }> => {
  const folder = path.join(await world.dir(), "data", "backups", "whole");
  return { folder, files: await readdir(folder).catch(() => []) };
};
Then("there is the backup {string}", async (world: World, name: string) => {
  let folder = "";
  let found: string[] = [];
  // It isn't one until it has all been written and read back.
  await world.time.sees(async () => {
    const now = await backups(world);
    folder = now.folder;
    found = now.files.filter((file) => file.startsWith(`${name}, `) && !file.endsWith(".partial"));
    if (found.length !== 1) throw new Error(`The backups are: ${now.files.join(" · ") || "none"}`);
  });
  // And it is one that can be put back.
  const it = await world.puts((client) => client.request("backups.inspectPath", { path: path.join(folder, found[0]!) }));
  expect(it).toMatchObject({ problem: null });
});
Then("there is no backup {string}", async (world: World, name: string) => {
  const { files } = await backups(world);
  expect(files.filter((file) => file.startsWith(name))).toEqual([]);
});
