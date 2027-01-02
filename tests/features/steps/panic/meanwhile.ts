/** What goes on while panic is on: on Twitch, in OBS, in my music, in my rules, and what viewers see of what was held. */
import { expect } from "vitest";
import type { EngineActivity } from "../../../../packages/core/src/engine/index.js";
import { heardNow } from "../../run/hearing.js";
import type { Person } from "../../run/people.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { beforeWhen, Given, justBefore, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn } from "../shared/alerts.js";
import { A_SONG } from "../shared/music.js";

// ------------------------------------------------------------ OBS

When("OBS doesn't answer", (world: World) => void (world.obs.answersNothing = true));
justBefore(/^OBS answers again$/, (world) => void (world.obs.answersNothing = false));
const SCENE_FROM: Record<string, (world: World, scene: string) => Promise<unknown>> = {
  OBS: (world, scene) => world.obs.does((obs) => obs.switchScene(scene)),
  "the dashboard": (world, scene) => world.does((client) => client.request("obs.switchScene", { sceneUuid: world.obs.scene(scene).uuid })),
  "my deck": (world, scene) => world.decks.phone.press(`Switch scene: ${scene}`),
  "a hotkey": (world, scene) => world.decks.keyboard.press(`Switch scene: ${scene}`),
};
When("I switch to the scene {string} from {string}", async (world: World, scene: string, where: string) => {
  const does = SCENE_FROM[where];
  if (!does) throw new Error(`I can switch scenes from: ${Object.keys(SCENE_FROM).join(" · ")}, and not from "${where}"`);
  await does(world, scene);
  await world.time.settle();
});

// ------------------------------------------------------------ Twitch

When("{who} turns off {string} in my chat", (world: World, by: Person, mode: string) => world.onTwitch.setMode(mode, "off", by));
Given("Twitch doesn't say whether {string} is on", async (world: World, mode: string) => {
  if (mode !== "Shield mode") throw new Error(`Say how Twitch is asked about "${mode}"`);
  world.onTwitch.refusesAll.add("GET /helix/moderation/shield_mode");
  // It is asked as ShowSteward starts.
  if (world.isRunning) await world.closeShowSteward();
  await world.startShowSteward();
  await world.time.settle();
});
const DAY = 1_440;
const MINUTES: Record<string, number> = { "0 minutes": 0, "10 minutes": 10, "30 minutes": 30, "1 day": DAY, "7 days": 7 * DAY, "30 days": 30 * DAY };
Then("only people who have followed me for {string} can chat", (world: World, long: string) => followedFor(world, long));
for (const long of Object.keys(MINUTES)) Then(`only people who have followed me for ${long} can chat`, (world: World) => followedFor(world, long));
async function followedFor(world: World, long: string): Promise<void> {
  await world.time.settle();
  expect({ followedFor: world.onTwitch.room.followers }).toEqual({ followedFor: MINUTES[long] });
}

// ------------------------------------------------------------ my music

When("I turn the music up to {int}", (world: World, loud: number) =>
  world.does((client) => client.request("music.setVolume", { output: "stream", fraction: loud / 100 })),
);
const positionOf = async (world: World, song: string): Promise<number> => {
  const it = (await heardNow(world, "viewers")).find(({ name }) => name === song);
  if (it?.position === undefined) throw new Error(`Viewers don't hear "${song}"`);
  return it.position;
};
const wasAt = new WeakMap<World, number>();
beforeWhen(/^"(.+)" has played on for \d+ minutes?$/, async (world) => {
  if (wasAt.has(world)) return;
  const [it] = await heardNow(world, "viewers");
  wasAt.set(world, it?.position ?? 0);
});
Then("{string} has played on for {int} minute(s)", async (world: World, song: string, minutes: number) => {
  const seconds = (await positionOf(world, song)) - wasAt.get(world)!;
  // Setting it off and undoing it take a moment of their own.
  expect(Math.abs(seconds - minutes * 60), `it played on for ${seconds} seconds`).toBeLessThan(5);
});

// ------------------------------------------------------------ my rules and commands

aStep(/^Switch the scene$/, () => actionStep("obs.switch-scene", { scene: "Just chatting" }));
aStep(/^(Show|Hide) a source in OBS$/, (_world, does) =>
  actionStep("obs.set-source-visible", { scene: "Be right back", source: "Webcam", visible: does === "Show" }),
);
aStep(/^Change a filter$/, () => actionStep("obs.set-filter", { source: "Webcam", filter: "Blur", to: "off" }));
aStep(/^Unmute my microphone$/, () => actionStep("obs.set-muted", { input: "Mic/Aux", muted: false }));
aStep(/^Start the music$/, async (world) => {
  await world.music.add(A_SONG);
  return actionStep("music.play", { track: await world.music.key(A_SONG), when: "now" });
});
aStep(/^Turn the music up$/, () => actionStep("music.control", { do: "raise" }));
aStep(/^Turn shield mode off$/, () => actionStep("twitch.shield-mode", { to: "off" }));
/** What panic itself changed in OBS is over. */
justBefore(/^OtherStreamer raids me /, (world) => world.obs.marks());
Then("the rule {string} leaves out {string}", async (world: World, name: string, step: string) => {
  expect(await world.rules.saidBy(name), step).toEqual(["The panic button is on, so this was left as it is."]);
  // Nor does it do it later.
  await world.time.advance(2_000);
  expect(world.obs.changes, "what changed in OBS").toEqual([]);
  expect(await heardNow(world, "viewers")).toEqual([]);
  expect(world.onTwitch.mode("Shield mode")).toBe("on");
});

/** What panic changes, at this very moment. */
const asItIs = (world: World) => ({
  scene: world.obs.it.programSceneUuid,
  followersOnly: world.onTwitch.mode("Followers-only"),
  shield: world.onTwitch.mode("Shield mode"),
});
const wasSo = new WeakMap<World, { before: ReturnType<typeof asItIs>; asItRan: ReturnType<typeof asItIs>[] }>();
beforeWhen(/^everything panic changed is back before ".+" runs$/, async (world) => {
  await world.time.settle();
  if (wasSo.has(world)) return;
  const seen = { before: asItIs(world), asItRan: [] as ReturnType<typeof asItIs>[] };
  wasSo.set(world, seen);
  const { rules } = world;
  const hears = rules.hears.bind(rules);
  rules.hears = (activity: EngineActivity) => {
    if (activity.type === "fired" && world.commands.isMine(activity.rule.id)) seen.asItRan.push(asItIs(world));
    hears(activity);
  };
});
Then("everything panic changed is back before {string} runs", async (world: World, _command: string) => {
  await world.time.settle();
  const { before, asItRan } = wasSo.get(world)!;
  expect(asItRan.length).toBeGreaterThan(0);
  expect(asItRan).toEqual(asItRan.map(() => before));
});
Then("the command {string} runs {int} time(s)", async (world: World, name: string, times: number) => {
  const id = (await world.commands.named(name))!.id;
  await world.time.sees(() => expect(world.rules.timesRun(id).now).toBe(times), 100, 5_000);
  await world.time.advance(2_000);
  expect(world.rules.timesRun(id).now).toBe(times);
});
Then("only the first {int} to say {string} are answered, in the order they came", async (world: World, count: number, _command: string) => {
  const wanted = Array.from({ length: count }, (_, i) => `viewer_${i + 1}`);
  const answered = (): string[] => world.saidInChat().flatMap((line) => /viewer_\d+/.exec(line)?.[0] ?? []);
  // Twitch lets ShowSteward say only so much at a time.
  await world.time.sees(() => expect(answered().length).toBeGreaterThanOrEqual(count), 1_000, 10 * 60_000);
  await world.time.advance(10_000);
  expect(answered()).toEqual(wanted);
});

// ------------------------------------------------------------ the alerts that were held

const PLAYED = 60_000;
Then("1 alert plays for {who} and {who}", async (world: World, one: Person, other: Person) => {
  await world.time.sees(
    () => {
      const words = world.overlay
        .shows()
        .map((shown) => shown.words)
        .join(" / ");
      for (const { name } of [one, other]) if (!words.includes(name)) throw new Error(`Viewers see: ${words}`);
    },
    100,
    10_000,
  );
  await world.time.advance(PLAYED);
  expect(alertsIn(world)).toHaveLength(1);
});
Then("2 alerts play in turn for {who} and {who}", async (world: World, one: Person, other: Person) => {
  await world.time.advance(PLAYED);
  expect(alertsIn(world).map(({ card, variables }) => card?.values.user ?? variables.user)).toEqual([one.name, other.name]);
});
