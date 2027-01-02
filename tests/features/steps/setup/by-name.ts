/** Settings and buttons of setup, backups and moving, by the words on them, where there is no page (run/by-name.ts). */
import { DAY_WORDS, WHEN_CHOICES } from "../../../../apps/desktop/src/renderer/app-pages/scheduled-backups-format.js";
import { backupsOf } from "../../run/backups-world.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import type { World } from "../../run/world.js";

const schedule = async (world: World) => (await backupsOf(world).state()).schedule;
const oneOf = <T extends string>(all: readonly { key: T; label: string }[], label: string): T => {
  const found = all.find((one) => one.label === label);
  if (!found) throw new Error(`There is no "${label}" to choose. There are: ${all.map((one) => one.label).join(" · ")}`);
  return found.key;
};
const DAYS = Object.entries(DAY_WORDS).map(([key, label]) => ({ key: key as keyof typeof DAY_WORDS, label }));

aSwitch(
  "A whole copy to a folder",
  async (client) => (await client.request("backups.get", {})).schedule.on,
  (client, on) => client.request("backups.setSchedule", { on }),
);
aSwitch(
  "Lock with a password",
  async (client) => (await client.request("backups.get", {})).schedule.locked,
  (client, on) => {
    if (on) throw new Error('Say the password: I lock my backups with "…"');
    return client.request("backups.clearPassword", {});
  },
);
aSwitch(
  "AI assistants",
  async (client) => (await client.request("assistants.get", {})).enabled,
  (client, enabled) => client.request("assistants.setEnabled", { enabled }),
);
setting("Folder", {
  get: async (world) => (await world.disk()).said((await schedule(world)).folder ?? "none"),
  set: (world, to) => backupsOf(world).goTo(to),
});
setting("When", {
  get: async (world) => labelOf(WHEN_CHOICES, (await schedule(world)).when),
  set: async (world, to) => (await world.client()).request("backups.setSchedule", { when: oneOf(WHEN_CHOICES, to) }),
});
setting("Day", {
  get: async (world) => labelOf(DAYS, (await schedule(world)).day),
  set: async (world, to) => (await world.client()).request("backups.setSchedule", { day: oneOf(DAYS, to) }),
});
setting("Time", {
  get: async (world) => (await schedule(world)).time,
  set: async (world, to) => (await world.client()).request("backups.setSchedule", { time: to }),
});
setting("How many to keep", {
  get: async (world) => String((await schedule(world)).keep),
  set: async (world, to) => (await world.client()).request("backups.setSchedule", { keep: Number(to) }),
});
function labelOf<T extends string>(all: readonly { key: T; label: string }[], key: T): string {
  return all.find((one) => one.key === key)!.label;
}

/** It says at once whether it has begun: whoever pressed it sees it made on the page. */
button("Back up now", async (world) => {
  const backups = backupsOf(world);
  await backups.haveAFolder();
  const answer = await (await world.client()).request("backups.runNow", {});
  if (answer.started) await backups.hasBegun();
  return answer;
});
button("Stop", async (world) => {
  const stopped = (await world.client()).request("backups.stop", {});
  await world.time.settle();
  await backupsOf(world).goesOn();
  return stopped;
});
