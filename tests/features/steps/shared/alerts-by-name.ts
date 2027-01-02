/**
 * The buttons of the dashboard's alert controls, the settings of the Taking turns page and how loud alerts are, by the words on
 * them (run/by-name.ts), and the same as steps of a rule.
 */
import {
  CLOSED_DONATION_LABELS,
  gapText,
  HELD_RELEASE_LABELS,
  MODE_OPTIONS,
  OFFLINE_CHOICES,
  QUEUE_SWITCHES,
  waitLabel,
  WAITED_TOO_LONG_LABELS,
} from "../../../../apps/desktop/src/renderer/studio/queues-format.js";
import type { QueueSettings, QueueSettingsPatch } from "../../../../packages/protocol/src/index.js";
import { aSwitch, button, setting } from "../../run/by-name.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import type { Client } from "../../run/world.js";
import { msOf } from "./words.js";

const lane = "alerts" as const;
const asked = (words: string, ask: (client: Client) => Promise<unknown>): void => button(words, async (world) => ask(await world.client()));
asked("Pause alerts", (client) => client.request("queues.pause", { lane }));
asked("Hold alerts", (client) => client.request("queues.hold", { lane }));
asked("Skip this alert", (client) => client.request("queues.skip", { lane }));
asked("Clear waiting alerts", (client) => client.request("queues.clear", { lane }));
// A note says why they play one by one all the same.
asked("Catch up in one", async (client) => ({ message: (await client.request("queues.release", { lane, mode: "summary" })).note }));
asked("Play them one by one", (client) => client.request("queues.release", { lane, mode: "play" }));

const settings = (client: Client): Promise<QueueSettings> => client.request("queues.getSettings", {});
const save = (client: Client, patch: QueueSettingsPatch): Promise<unknown> => client.request("queues.saveSettings", { settings: patch });
for (const [key, { title }] of Object.entries(QUEUE_SWITCHES) as [keyof typeof QUEUE_SWITCHES, { title: string }][])
  aSwitch(
    title,
    async (client) => (await settings(client))[key],
    (client, on) => save(client, { [key]: on }),
  );
const kept = (words: string, says: (now: QueueSettings) => string, patch: (to: string) => QueueSettingsPatch): void =>
  setting(words, {
    get: async (world) => says(await settings(await world.client())),
    set: async (world, to) => save(await world.client(), patch(to)),
  });
/** A choice, by the words it has on the page. */
function chosen<T extends string>(
  words: string,
  labels: readonly { is: T; label: string }[],
  get: (now: QueueSettings) => T,
  patch: (to: T) => QueueSettingsPatch,
): void {
  kept(
    words,
    (now) => labels.find(({ is }) => is === get(now))!.label,
    (to) => {
      const found = labels.find(({ label }) => label === to);
      if (!found) throw new Error(`"${words}" can't be "${to}". It can be: ${labels.map(({ label }) => label).join(" · ")}`);
      return patch(found.is);
    },
  );
}
const labelled = <T extends string>(labels: Readonly<Record<T, string>>): { is: T; label: string }[] =>
  Object.entries<string>(labels).map(([is, label]) => ({ is: is as T, label }));
kept(
  "Gap between alerts",
  (now) => gapText(now.alertGapMs),
  (to) => ({ alertGapMs: to === "No gap" ? 0 : Number(to.replace(/ s$/, "")) * 1_000 }),
);
kept(
  "Longest an alert may wait",
  (now) => waitLabel(now.alertMaxWaitMs),
  (to) => ({ alertMaxWaitMs: msOf(to) }),
);
kept(
  "Sounds playing together",
  (now) => String(now.soundsTogether),
  (to) => ({ soundsTogether: Number(to) }),
);
chosen(
  "If one waits too long",
  labelled(WAITED_TOO_LONG_LABELS),
  (now) => now.whenWaitedTooLong,
  (whenWaitedTooLong) => ({ whenWaitedTooLong }),
);
chosen(
  "When you go offline",
  OFFLINE_CHOICES.map(({ value, title }) => ({ is: value, label: title })),
  (now) => now.whenOffline,
  (whenOffline) => ({ whenOffline }),
);
chosen(
  "Letting held alerts play",
  labelled(HELD_RELEASE_LABELS),
  (now) => now.heldRelease,
  (heldRelease) => ({ heldRelease }),
);
chosen(
  "Donations that arrive while ShowSteward is closed",
  labelled(CLOSED_DONATION_LABELS),
  (now) => now.closedDonations,
  (closedDonations) => ({ closedDonations }),
);
for (const [name, key] of [
  ["How Alerts runs", "alerts"],
  ["How Full-screen effects runs", "effects"],
  ["How Sounds runs", "sounds"],
] as const)
  chosen(
    name,
    MODE_OPTIONS.map(({ mode, label }) => ({ is: mode, label })),
    (now) => now.modes[key],
    (mode) => ({ modes: { [key]: mode } }),
  );

aSwitch(
  "Mute alert sounds",
  async (client) => (await client.request("alertAudio.get", {})).muted,
  (client, muted) => client.request("alertAudio.set", { muted }),
);
for (const [name, key] of [
  ["Alert sounds", "alertVolume"],
  ["Effect sounds", "effectVolume"],
] as const)
  setting(name, {
    get: async (world) => String((await (await world.client()).request("alertAudio.get", {}))[key]),
    set: async (world, to) => (await world.client()).request("alertAudio.set", { [key]: Number(to) }),
  });

aStep(/^Mute alert sounds$/, () => actionStep("alerts.mute-sounds", { to: "mute" }));
aStep(/^Hold alerts$/, () => actionStep("alerts.hold", {}));
const HOW: Record<string, string> = { "Catch up in one": "catch-up", "Play them one by one": "one-by-one", "As set in Taking turns": "queues-setting" };
aStep(/^Let held alerts play: (.+)$/, (_world, words) => {
  const how = HOW[words];
  if (!how) throw new Error(`Held alerts play: ${Object.keys(HOW).join(" · ")}. There is no "${words}"`);
  return actionStep("alerts.release", { how });
});
