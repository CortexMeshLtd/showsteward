/** The panic button's own steps, and how it is now: panic's stories and the mixer's say it. */
import { ADD_STEP, addStep, newStepId, stepWords, type PanicChange } from "../../../../apps/desktop/src/renderer/panic/panic-format.js";
import { PANIC_LIMITS, type PanicAddedKind, type PanicSettings, type PanicState, type PanicStep } from "../../../../packages/protocol/src/index.js";
import { Given, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";

export const panicNow = async (world: World): Promise<PanicState> => {
  const client = await world.client();
  await world.time.settle();
  return client.request("panic.get", {});
};
export const settingsOf = async (client: Client): Promise<PanicSettings> => (await client.request("panic.get", {})).settings;
export const change = async (client: Client, how: PanicChange): Promise<unknown> =>
  client.request("panic.saveSettings", { settings: how(await settingsOf(client)) });

/** "Blur on Webcam". */
const filterOn = (what: string): { filter: string; source: string } => {
  const [, filter, source] = /^(.+) on (.+)$/.exec(what) ?? [];
  if (!filter || !source) throw new Error(`Which filter, on what? "${what}" doesn't say`);
  return { filter, source };
};
const mine = (kind: PanicAddedKind, id: string, what: string): PanicStep => {
  if (kind === "mute-source") return { id, kind, on: true, source: what };
  if (kind === "filter") return { id, kind, on: true, ...filterOn(what) };
  if (kind === "chat-message") return { id, kind, on: true, text: what };
  return { id, kind, on: true };
};
const has = async (world: World, all: readonly { step: string; what: string }[]): Promise<void> => {
  const client = await world.client();
  for (const { step, what } of all) {
    const [kind] = Object.entries(ADD_STEP).find(([, { label }]) => label === step) ?? [];
    if (!kind) throw new Error(`"Add a step" has no "${step}"`);
    await change(client, (now) => addStep(mine(kind as PanicAddedKind, newStepId(now.steps.map(({ id }) => id)), what))(now));
  }
  await world.time.settle();
};
Given("panic has these steps of my own:", (world: World, { rows }: Under) =>
  has(
    world,
    rows.map(({ step = "", for: what = "" }) => ({ step, what })),
  ),
);
/** As many as there can be: a message in chat can be there more than once. */
Given("panic has {int} steps of my own", (world: World, count: number) => {
  if (count > PANIC_LIMITS.added) throw new Error(`There can be ${PANIC_LIMITS.added} steps of my own`);
  return has(
    world,
    Array.from({ length: count }, (_, i) => ({ step: ADD_STEP["chat-message"].label, what: `Message ${i + 1}` })),
  );
});
/** From the first of them on. */
Given("{int} of panic's steps are switched on", async (world: World, count: number) => {
  await change(await world.client(), (now) => ({ ...now, steps: now.steps.map((step, i) => ({ ...step, on: i < count })) }));
  await world.time.settle();
});

/** What the Studio calls a step, or a step of my own by its name in "Add a step". */
export function idOf({ settings, steps }: PanicState, name: string): string {
  const step = settings.steps.find((one) => stepWords(one).title === name || ADD_STEP[one.kind as PanicAddedKind]?.label === name);
  if (!step || !steps.some(({ id }) => id === step.id)) throw new Error(`Panic did no step "${name}". It did: ${steps.map(({ title }) => title).join(" · ")}`);
  return step.id;
}
