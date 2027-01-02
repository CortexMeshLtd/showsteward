/** Time, my stream, what people do on Twitch and in chat, OBS, and ShowSteward itself starting and closing. */
import { expect } from "vitest";
import { TWITCH_BUILTIN_REWARD_WORDS, TWITCH_BUILTIN_REWARDS, type TwitchBuiltinReward } from "../../../../packages/protocol/src/index.js";
import type { Person } from "../../run/people.js";
import { Given, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const MINUTE = 60_000;
const AN_HOUR = 60 * MINUTE;
/** Gone through second by second, two hours take half a minute. What comes every few minutes is due once only in a leap: no shorter one. */
When("{time} pass/passes", (world: World, ms: number) => {
  // Nothing runs meanwhile.
  if (world.asleep) return void (world.asleep.ms += ms);
  return ms >= 2 * AN_HOUR ? world.rules.whileTimePasses(ms) : world.time.advance(ms);
});

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
/** How long until "Thursday 20:10", or "20:10" alone, in the streamer's own time: the next one there is. Or a date, "Monday 28 December 2026", at this time of day or its own. */
export function until(world: World, when: string): number {
  const now = world.time.now();
  const wanted = new Date(now);
  const [, weekday, date, year, at] = /^(?:(\w+) )?(\d+ [A-Z]\w+( \d{4})?)(?: (\d\d:\d\d))?$/.exec(when) ?? [];
  const [clock, day] = date ? [at, weekday] : when.split(" ").reverse();
  if (day !== undefined && !DAYS.includes(day)) throw new Error(`"${when}" is no day and time a scenario can say`);
  if (clock !== undefined) {
    const [hours = 0, minutes = 0] = clock.split(":").map(Number);
    wanted.setHours(hours, minutes, 0, 0);
  }
  if (date) {
    const its = new Date(year ? date : `${date} ${wanted.getFullYear()}`);
    if (!year && its.getTime() + 24 * AN_HOUR <= now) its.setFullYear(its.getFullYear() + 1);
    wanted.setFullYear(its.getFullYear(), its.getMonth(), its.getDate());
    if (day !== undefined && DAYS[wanted.getDay()] !== day) throw new Error(`${date} is a ${DAYS[wanted.getDay()]}`);
    if (wanted.getTime() < now) throw new Error(`${when} has been: it is ${new Date(now).toLocaleString("en-GB")}`);
  }
  while ((day !== undefined && DAYS[wanted.getDay()] !== day) || wanted.getTime() < now) wanted.setDate(wanted.getDate() + 1);
  return wanted.getTime() - now;
}
export async function becomes(world: World, when: string): Promise<void> {
  const ms = until(world, when);
  await (ms >= AN_HOUR ? world.rules.whileTimePasses(ms) : world.time.advance(ms));
}
for (const Is of [Given, When]) Is("it is {string}", becomes);

// ------------------------------------------------------------ ShowSteward

When("I close/closed ShowSteward", (world: World) => world.closeShowSteward());
When("I start/started ShowSteward", (world: World) => (world.openedTwice.isSpokenOf ? world.openedTwice.starts() : world.beginsRunning()));
When("ShowSteward crashes/crashed", (world: World) => world.crash());
/** Before what the story is about. */
for (const words of ["ShowSteward restarts", "ShowSteward restarted"])
  When(words, async (world: World) => {
    await world.closeShowSteward();
    await world.startShowSteward();
  });

// ------------------------------------------------------------ closing with Windows

/** When Windows asked, and when it was let go on, by the scenario's clock. */
const ending = new WeakMap<World, { asked: number; free: number | null }>();
When("Windows shuts down", async (world: World) => {
  const it: { asked: number; free: number | null } = { asked: world.time.now(), free: null };
  ending.set(world, it);
  const hears = (line: string): void => {
    if (line === "saved") it.free ??= world.time.now();
  };
  world.tray.heard.push(hears);
  await world.tray.say("ending");
  // It goes on as soon as it may: what ShowSteward would have saved later it can't any more.
  for (let waited = 0; it.free === null && waited < MOST_MS; waited += 100) await world.time.advance(100);
  world.tray.heard.splice(world.tray.heard.indexOf(hears), 1);
  // Whatever it was doing, and the mixer's own program with it.
  await world.crash();
  world.mixer.endsWithWindows();
});
/** Windows itself waits about five seconds for a program before it says that it is held up. */
const MOST_MS = 4_000;
Then("Windows isn't held up", (world: World) => {
  const { asked, free } = ending.get(world)!;
  if (free === null) throw new Error("ShowSteward never told Windows to go on");
  expect(free - asked).toBeLessThan(MOST_MS);
});

// ------------------------------------------------------------ my stream

Given("I am live", (world: World) => world.goLive());
Given("I am live from another PC", (world: World) => world.goLive(0, "from another PC"));
Then("I am live", async (world: World) => expect(await world.isLive()).toBe(true));
Given("I am not live", async (world: World) => {
  if (await world.isLive()) await world.goOffline();
});
Then("I am not live", async (world: World) => expect(await world.isLive()).toBe(false));
Given("I have been live for {duration}", (world: World, ms: number) => world.goLive(ms));
Then("I have been live for {duration}", async (world: World, ms: number) => {
  // As ShowSteward counts it, to the second.
  const { startedAt } = await (await world.client()).request("stream.getLive", {});
  expect(startedAt).not.toBeNull();
  expect(Math.floor((world.time.now() - startedAt!) / 1_000)).toBe(ms / 1_000);
});
/** "1:00:05", as a window counts it. */
export async function liveFor(world: World): Promise<string> {
  const { startedAt } = await (await world.client()).request("stream.getLive", {});
  if (startedAt === null) throw new Error("I am not live");
  const seconds = Math.floor((world.time.now() - startedAt) / 1_000);
  const two = (of: number): string => String(of % 60).padStart(2, "0");
  return `${Math.floor(seconds / 3_600)}:${two(Math.floor(seconds / 60))}:${two(seconds)}`;
}
When("my stream starts/started", (world: World) => world.goLive());
When("my stream ends/ended", (world: World) => world.goOffline());
Given("my stream has ended", (world: World) => world.goOffline());
When("Twitch says I am live", (world: World) => world.goLive());
Given("Twitch hasn't said I am live", async (world: World) => expect(await world.isLive()).toBe(false));
/** Nobody pressed anything: OBS goes on trying. */
When("my stream drops", (world: World) => world.dropsOut());
When("my stream comes back", (world: World) => world.goLive());
When("my stream comes back within {int} minutes", async (world: World, minutes: number) => {
  // In the last minute that counts. Nothing is due before that.
  await world.time.leap(world.offlineSince + (minutes - 1) * MINUTE - world.time.now());
  await world.goLive();
});
When("my stream drops for {time}", async (world: World, ms: number) => {
  await world.dropsOut();
  await world.time.advance(ms);
  await world.goLive();
});

// ------------------------------------------------------------ what Twitch has of my channel

Given("my title is {string}", (world: World, title: string) => world.changeChannel({ title }));
When("I change my title to {string}", (world: World, title: string) => world.changeChannel({ title }));
Given("my category is {string}", (world: World, category: string) => world.changeChannel({ category }));
When("I change my category to {string}", (world: World, category: string) => world.changeChannel({ category }));
Given("the next ad is due in {duration}", (world: World, ms: number) => {
  world.stats.state.ads.nextAdAt = Math.round((world.time.now() + ms) / 1_000);
});
/** As Twitch has it: what my viewers see. */
Then("my title is {string}", async (world: World, title: string) => {
  await world.time.settle();
  expect(world.stats.state.title).toBe(title);
});
Then("my category is {string}", async (world: World, category: string) => {
  await world.time.settle();
  expect(world.stats.state.category).toBe(category);
});
When("{int} people are watching", async (world: World, viewers: number) => {
  world.watching = viewers;
  if (!world.stats.state.stream) return;
  world.stats.state.stream.viewers = viewers;
  // Twitch tells nobody: ShowSteward asks once a minute.
  await world.time.advance(MINUTE);
});

// ------------------------------------------------------------ what people do

export const follows = async (world: World, who: Person): Promise<void> => {
  // ShowSteward has asked how many there are before this one comes: one that opens later finds it counted.
  if (!world.wasClosed) await world.client();
  // Twitch says so too when it is asked: who may use a command, say.
  Object.assign(world.onTwitch.of(who), { follows: true, followedAt: world.time.now() });
  world.stats.state.followers++;
  await world.happens("channel.follow", {
    user_id: who.id,
    user_login: who.login,
    user_name: who.name,
    followed_at: new Date(world.time.now()).toISOString(),
  });
};
When("{who} follows/followed me", follows);
/** Twitch tells nobody of that. */
When("{who} stops following me", (world: World, who: Person) => void (world.onTwitch.of(who).follows = false));
When("{who} subscribes/subscribed at tier {int}", async (world: World, who: Person, tier: number) => {
  if (!world.wasClosed) await world.client();
  const { subs } = world.stats.state;
  subs.total++;
  subs.points += { 1: 1, 2: 2, 3: 6 }[tier] ?? 0;
  await world.happens("channel.subscribe", {
    user_id: who.id,
    user_login: who.login,
    user_name: who.name,
    tier: String(tier * 1_000),
    is_gift: false,
    is_free_trial: false,
  });
});
/** A reward every channel has from Twitch itself: it comes under a name of its own, and has no status. */
const usesTwitchsOwn = (world: World, who: Person, type: TwitchBuiltinReward, text: string): Promise<void> =>
  world.happens("channel.channel_points_automatic_reward_redemption.add", {
    id: `own-${type}-${who.id}-${world.time.now()}`,
    user_id: who.id,
    user_login: who.login,
    user_name: who.name,
    reward: { type, channel_points: 100, emote: null },
    message: text === "" ? null : { text, fragments: [{ type: "text", text, emote: null }] },
    redeemed_at: new Date(world.time.now()).toISOString(),
  });
export const redeems = async (world: World, who: Person, title: string, words = ""): Promise<void> => {
  const own = TWITCH_BUILTIN_REWARDS.find((one) => TWITCH_BUILTIN_REWARD_WORDS[one] === title);
  if (own) return usesTwitchsOwn(world, who, own, words);
  // It is my channel's page, there whether ShowSteward runs or not.
  if (!world.wasClosed) await world.core();
  const { rewards } = world.rewards;
  const reward = [...rewards.values()].find((one) => one.title === title) ?? world.rewards.addOther({ title, cost: 100 });
  // It is done on my channel's page, with its chat beside it.
  world.onTwitch.of(who).here = true;
  const { id, status, redeemedAt } = world.rewards.redeem(reward.id, { id: who.id, login: who.login, displayName: who.name }, words);
  if (world.wasClosed) return;
  await world.happens("channel.channel_points_custom_reward_redemption.add", {
    id,
    user_id: who.id,
    user_login: who.login,
    user_name: who.name,
    user_input: words,
    status: status.toLowerCase(),
    reward: { id: reward.id, title: reward.title, cost: reward.cost, prompt: reward.prompt },
    redeemed_at: redeemedAt,
  });
};
When("{who} redeems/redeemed {string}", (world: World, who: Person, title: string) => redeems(world, who, title));
When("{who} redeems {string} with {string}", (world: World, who: Person, title: string, words: string) => redeems(world, who, title, words));

When("{who} says/said {string} in chat", (world: World, who: Person, text: string) => world.says(who, text));
/** The scenario has these words somewhere, as they are or with "{user}" and the like in them. */
function isInStory({ story }: World, line: string): boolean {
  if (story.some((text) => text.includes(line))) return true;
  const quoted = story.flatMap((text) => [text, ...[...text.matchAll(/"([^"]+)"|'([^']+)'/g)].map((found) => found[1] ?? found[2] ?? "")]);
  return quoted.some((text) => {
    // What stays the same of it, in that order.
    const [begins = "", ...rest] = text.split(/\{[^}]+\}/);
    if (rest.length === 0 || !line.startsWith(begins)) return false;
    let at = begins.length;
    for (const part of rest.slice(0, -1)) {
      const found = line.indexOf(part, at);
      if (found < 0) return false;
      at = found + part.length;
    }
    return line.slice(at).endsWith(rest.at(-1) ?? "");
  });
}
Then("ShowSteward says {string} in chat", async (world: World, text: string) => {
  // The least there is: what is said without a delay is out, and what anybody does next comes after it.
  await world.time.advance(1);
  // Twitch is asked a second time, a second later, when it has no answer to what has to be known first.
  if (world.saidInChat().length === 0) await world.time.advance(1_000);
  // Once: a line said twice is a fault, and so is one the story knows nothing of.
  const said = world.saidInChat();
  // Of what came of the last thing done: what came before it may be only the usual answer to that.
  const strange = world.saidLately().filter((one) => !isInStory(world, one));
  if (said.filter((one) => one === text).length === 1 && strange.length === 0) return;
  throw new Error(
    `ShowSteward says:${said.map((one) => `\n  ${one}${strange.includes(one) ? "   (nothing in the scenario says this)" : ""}`).join("") || " nothing"}`,
  );
});
/** Whom ShowSteward has answered since I last did something. */
const answered = async (world: World): Promise<{ text: string; to: string[] }[]> => {
  await world.time.settle();
  return world.answersInChat();
};
Then("ShowSteward answers {int} time(s)", async (world: World, times: number) => {
  const answers = await answered(world);
  if (answers.length !== times) throw new Error(`It answers ${answers.length} times: ${answers.map(({ text }) => text).join(" · ") || "nothing"}`);
});
Then("ShowSteward answers {who}", async (world: World, { name }: Person) => {
  const answers = await answered(world);
  if (!answers.some(({ to }) => to.includes(name))) throw new Error(`It answers: ${JSON.stringify(answers)}`);
});
Then("ShowSteward answers only {who}", async (world: World, { name }: Person) => {
  const answers = await answered(world);
  if (answers.length === 0 || answers.some(({ to }) => to.join() !== name)) throw new Error(`It answers: ${JSON.stringify(answers)}`);
});
Then("nothing is said in chat", async (world: World) => {
  // Longer than an answer takes.
  await world.time.advance(1_000);
  expect(world.saidInChat()).toEqual([]);
});

// ------------------------------------------------------------ OBS

/** ShowSteward has looked for it again, and knows that it is closed. */
export async function obsCloses(world: World): Promise<void> {
  await world.obs.closes();
  if (!world.isRunning) return;
  const client = await world.client();
  await world.time.sees(async () => expect((await client.request("obs.getState", {})).status).not.toMatch(/^connect/), 50);
}
Given("OBS is closed", async (world: World) => {
  if (world.obs.it.running) await obsCloses(world);
  world.obs.spokenOf = true;
});
Given("OBS is connected", (world: World) => world.obs.opens());
When("OBS opens", (world: World) => world.obs.opens());
When("OBS closes", obsCloses);
When("OBS starts streaming", async (world: World) => {
  if (!world.obs.it.running) await world.obs.opens();
  await world.obs.does((obs) => obs.setStreaming(true));
});
/** Sixty frames a second, of which OBS draws one in ten too late, for as long as the story says. */
const drawing = new WeakMap<World, { late: number }>();
const draws = async (world: World, late: number): Promise<void> => {
  const { it } = world.obs;
  if (!it.running) await world.obs.opens();
  const going = drawing.get(world);
  if (going) going.late = late;
  else {
    const now = { late };
    drawing.set(world, now);
    const second = (): void => {
      it.stats.renderTotalFrames += 60;
      it.stats.renderSkippedFrames += now.late;
      world.time.schedule(second, 1_000);
    };
    second();
  }
  // OBS is asked every few seconds, and what it says is counted over the last minute.
  await world.time.sees(async () => {
    const { warnings } = await (await world.client()).request("obs.getState", {});
    expect(warnings.some(({ code }) => code === "render-lag")).toBe(late > 0);
  }, 1_000);
};
When("OBS starts dropping frames", (world: World) => draws(world, 6));
When("OBS stops dropping frames", (world: World) => draws(world, 0));
When("ShowSteward loses touch with OBS", (world: World) => world.obs.losesTouch());
When("ShowSteward finds OBS again, still streaming", async (world: World) => {
  expect(world.obs.it.stream.outputActive).toBe(true);
  await world.obs.isBack();
});
const onAir = async (world: World, name: string): Promise<void> => {
  await world.obs.hasScene(name);
  await world.obs.does((obs) => obs.switchScene(name));
};
Given("the scene on air is {string}", async (world: World, name: string) => {
  // A scene is on air in an OBS that is open, unless I have said it is closed.
  if (!world.obs.it.running && !world.obs.spokenOf) await world.obs.opens();
  await onAir(world, name);
});
// Soon: a change that comes much later is late.
Then("the scene on air is {string}", (world: World, name: string) =>
  world.time.sees(
    () => {
      const { scenes, programSceneUuid } = world.obs.it;
      expect(scenes.find(({ uuid }) => uuid === programSceneUuid)?.name).toBe(name);
    },
    250,
    10_000,
  ),
);
When("I switch to the scene {string}", onAir);
When("the scene on air is {string}", onAir);

// ------------------------------------------------------------ the background service

Given("saving is slow", (world: World) => void (world.service.savesIn = 400));
Given("another program is using the file {string}", (world: World, name: string) => world.finds(name, "in use"));
Given("the file {string} was saved by a newer ShowSteward", (world: World, name: string) => world.finds(name, "from a newer one"));
When("ShowSteward can't write its settings", (world: World) => world.cannotKeep());
When("ShowSteward can write its settings again", (world: World) => world.canKeepAgain());
/** On my phone, for as long as its page waits: it gives up by itself. */
When("ShowSteward doesn't answer the page", (world: World) => (world.deckPage.isShown ? world.deckPage.getsNoAnswer() : world.service.goes()));
When("ShowSteward answers the page again", (world: World) => world.service.isBack());

// ------------------------------------------------------------ how many follow me, and are subbed

/** ShowSteward asks for these every five minutes while I am live. */
const counted = async (world: World, change: () => void): Promise<void> => {
  change();
  if (world.isRunning) await world.time.advance(5 * MINUTE);
};
Given("I have {int} follower(s)", (world: World, count: number) => counted(world, () => (world.stats.state.followers = count)));
Given("I have {int} sub(s)", (world: World, count: number) => counted(world, () => (world.stats.state.subs.total = count)));
Given("I have {int} sub point(s)", (world: World, count: number) => counted(world, () => (world.stats.state.subs.points = count)));
