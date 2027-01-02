/** The Panic button page's settings and the panic bar's buttons, by the words on them, for the stories with no page. */
import { setStep, stepWords, type PanicChange } from "../../../../apps/desktop/src/renderer/panic/panic-format.js";
import { PANIC_FOLLOW_AGES, type PanicFixedKind, type PanicSettings, type PanicState, type PanicStep } from "../../../../packages/protocol/src/index.js";
import { aSwitch, buttonWhile, setting } from "../../run/by-name.js";
import { change, panicNow, settingsOf } from "../shared/panic.js";

/** One of the six, which are always there. */
const stepOf = <K extends PanicFixedKind>(settings: PanicSettings, kind: K): Extract<PanicStep, { kind: K }> =>
  settings.steps.find((step): step is Extract<PanicStep, { kind: K }> => step.kind === kind)!;

aSwitch(
  "Show the panic button",
  async (client) => (await settingsOf(client)).shown,
  (client, shown) => change(client, (now) => ({ ...now, shown })),
);
for (const kind of ["stop-alerts", "hide-overlay", "shield-mode"] as const)
  aSwitch(
    stepWords({ id: kind, kind, on: true }).title,
    async (client) => stepOf(await settingsOf(client), kind).on,
    (client, on) => change(client, (now) => setStep({ ...stepOf(now, kind), on })(now)),
  );
/** One of a few, each by its own words. */
const choice = (words: string, all: Record<string, PanicChange>, chosen: (now: PanicSettings) => (name: string) => boolean): void =>
  setting(words, {
    get: async (world) => Object.keys(all).find(chosen(await settingsOf(await world.client()))) ?? "something else",
    set: async (world, to) => {
      if (!all[to]) throw new Error(`"${words}" can't be "${to}". It can be: ${Object.keys(all).join(" · ")}`);
      return change(await world.client(), all[to]);
    },
  });
const MUSIC = { "Mute it": "mute", "Pause it": "pause" } as const;
const musicTo =
  (how: "mute" | "pause"): PanicChange =>
  (now) =>
    setStep({ ...stepOf(now, "music"), on: true, how })(now);
choice(
  "The music",
  Object.fromEntries(Object.entries(MUSIC).map(([name, how]) => [name, musicTo(how)])),
  (now) => (name) => MUSIC[name as keyof typeof MUSIC] === stepOf(now, "music").how,
);
choice(
  "Followers-only chat",
  Object.fromEntries(PANIC_FOLLOW_AGES.map(({ label, minutes }) => [label, (now) => setStep({ ...stepOf(now, "followers-only"), on: true, minutes })(now)])),
  (now) => (name) => PANIC_FOLLOW_AGES.find(({ label }) => label === name)!.minutes === stepOf(now, "followers-only").minutes,
);
const PRESSED = { "Twice within 2 seconds": "twice", Once: "once" } as const;
const SET_OFF = { "Hold it for 1 second": "hold", "Click once": "click" } as const;
choice(
  "To set it off",
  Object.fromEntries(Object.entries(SET_OFF).map(([name, press]) => [name, (now) => ({ ...now, press })])),
  (now) => (name) => SET_OFF[name as keyof typeof SET_OFF] === now.press,
);
choice(
  "Pressing the hotkey",
  Object.fromEntries(Object.entries(PRESSED).map(([name, hotkey]) => [name, (now) => ({ ...now, hotkey })])),
  (now) => (name) => PRESSED[name as keyof typeof PRESSED] === now.hotkey,
);
/** Which scene, whether OBS has it or not. */
setting("Switch scene", {
  get: async (world) => stepOf(await settingsOf(await world.client()), "scene").scene ?? "",
  set: async (world, scene) => change(await world.client(), (now) => setStep({ ...stepOf(now, "scene"), on: true, scene })(now)),
});
aSwitch(
  "Drop everything held",
  async (client) => (await client.request("panic.get", {})).dropHeld,
  (client, on) => client.request("panic.setDropHeld", { on }),
);

const failed = ({ steps }: PanicState): string[] => steps.filter(({ status, undo }) => status === "failed" || undo === "failed").map(({ id }) => id);
/** Beside each step that wasn't done, or put back: here, on all of them. Until each has had its go. */
buttonWhile(
  "Try again",
  async (world) => failed(await panicNow(world)).length > 0,
  async (world) => {
    const client = await world.client();
    for (const id of failed(await panicNow(world))) await client.request("panic.retry", { id });
    await world.time.sees(async () => {
      const { steps } = await panicNow(world);
      if (steps.some(({ status, undo }) => status === "running" || undo === "running")) throw new Error("Panic's steps are still being tried again");
    });
  },
);
