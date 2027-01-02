/** A rule's steps for my lights, for a web request and for a program: what each is set to, testing one by itself, and what it says. */
import { expect } from "vitest";
import { problemWords } from "../../../../apps/desktop/src/renderer/commands/commands-format.js";
import { NO_LABELS, stepDetail, stepTitle, topSteps } from "../../../../apps/desktop/src/renderer/rules/rule-words.js";
import {
  HA_ACTION,
  haStepSchema,
  HUE_ACTION,
  hueStepSchema,
  lookedAt,
  LIGHT_SWATCHES,
  needsLook,
  RUN_PROGRAM_ACTION,
  WEB_REQUEST_ACTION,
  defaultProgramStep,
  defaultWebRequestStep,
  programStepSchema,
  webRequestStepSchema,
  type ActionNode,
  type HaStep,
  type HueStep,
  type ProgramStep,
  type Rule,
  type RuleSample,
  type StepTestResult,
  type WebRequestStep,
} from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { actionStep, aStep, inARule } from "../../run/rules-world.js";
import { at, Given, justBefore, Then, When, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { Client, World } from "../../run/world.js";
import { inAFile } from "../shared/a-file.js";
import type { Alert } from "../shared/alerts.js";

const Core = at("core");
type Step = Extract<ActionNode, { type: "action" }>;
type Dead = (words: string) => never;
const dead =
  (what: string): Dead =>
  (words) => {
    throw new Error(`Say what ${what} does with "${words}", in steps/lights/rule-steps.ts`);
  };

// ------------------------------------------------------------ the lights

/** The service whose step the story spoke of last: "the lights in …" are looked at there. */
const spokenOf = new WeakMap<World, "Philips Hue" | "Home Assistant">();
export const lastSpokenOf = (world: World): "Philips Hue" | "Home Assistant" => spokenOf.get(world) ?? "Philips Hue";

const swatch = (name: string): string | undefined => LIGHT_SWATCHES.find((one) => one.name.toLowerCase() === name.toLowerCase())?.colour;
/** What both have the same words for. False for words neither knows. */
function setsLights(step: HueStep | HaStep, words: string): boolean {
  const [, colour = "", percent] = /^(.+?)(?: at (\d+)%)?$/.exec(words) ?? [];
  const [, dimmed] = /^brightness (\d+)%$/.exec(words) ?? [];
  const [, after, unit] = /^put back after (\d+) (second|minute)s?$/.exec(words) ?? [];
  const [, fade] = /^(?:over|with a fade of) (\d+) seconds?$/.exec(words) ?? [];
  if (after) step.putBack = { on: true, after: Number(after), unit: unit === "minute" ? "minutes" : "seconds" };
  else if (fade) step.fadeSeconds = Number(fade);
  else if (words === "on" || words === "off" || words === "flash") step.do = words;
  else if (dimmed) Object.assign(step, { do: "colour", brightness: Number(dimmed) });
  else if (swatch(colour)) Object.assign(step, { do: "colour", colour: swatch(colour), ...(percent ? { brightness: Number(percent) } : {}) });
  else return false;
  return true;
}
/** `Office, pink at 80%, put back after 3 seconds`: a room, and what its lights do. They stay so, but where the words say otherwise. */
aStep(/^Philips Hue lights: (.+)$/, async (world, said) => {
  spokenOf.set(world, "Philips Hue");
  const [room = "", ...does] = said.split(", ");
  const { lists } = await world.lights.hue();
  // Said as a person does: "Hall" is the Hallway. One the bridge has no more keeps the name it had.
  const name = lists?.rooms.find((one) => one.name.startsWith(room))?.name ?? room;
  const step = hueStepSchema.parse({ target: await world.lights.room(name), putBack: { on: false, after: 30, unit: "seconds" } });
  for (const words of does) {
    const [, scene] = /^scene (.+)$/.exec(words) ?? [];
    const [, colour, seconds] = /^blink in (\w+)(?: for (\d+) seconds)?$/.exec(words) ?? [];
    if (scene) {
      const called = async () => (await world.lights.hue()).lists?.scenes.find((one) => one.name === scene && one.group === step.target!.id);
      if (!(await called())) {
        // I made it in the Hue app.
        world.lights.bridge!.addScene(scene, name);
        await world.puts((client) => client.request("hue.refresh", {}));
      }
      const found = (await called())!;
      Object.assign(step, { do: "scene", scene: { id: found.id, name: scene } });
    } else if (colour) {
      step.do = "flash";
      step.flash = { how: "blink-colour", colours: [swatch(colour) ?? dead("a flash")(colour)], seconds: Number(seconds ?? 10) };
    } else if (words === "which has a white-only light") {
      const { lights } = lists!.rooms.find((one) => one.name === name)!;
      expect(lists!.lights.some(({ id, colour: can }) => lights.includes(id) && !can)).toBe(true);
    } else if (!setsLights(step, words)) dead("a Philips Hue step")(words);
  }
  return actionStep(HUE_ACTION, step);
});

const ACTIONS: Record<string, { id: string; name: string }> = { "Fan: Turn on": { id: "fan.turn_on", name: "Fan: Turn on" } };
aStep(/^Home Assistant: ([^]+)$/, async (world, said) => {
  spokenOf.set(world, "Home Assistant");
  const { lists } = await (await world.client()).request("homeAssistant.get", {});
  const called = <T extends { name: string }>(all: readonly T[] | null | undefined, name: string): T =>
    all?.find((one) => one.name.startsWith(name)) ?? dead("a Home Assistant step")(name);
  const step = haStepSchema.parse({});
  const [, action, target, asJson, rest = ""] = /^Action "(.+?)" for ([\w ]+?)(?:, as JSON: (\{.*\}))?(?:, (.+))?$/.exec(said) ?? [];
  const [first = "", ...does] = action ? rest.split(", ").filter(Boolean) : said.split(", ");
  const [, kind, name = ""] = /^(Scene|Script|Lights in) (.+)$/.exec(first) ?? [];
  if (action) {
    step.what = "action";
    step.action = ACTIONS[action] ?? dead("a Home Assistant step")(action);
    if (target !== "Desk fan") dead("a Home Assistant step")(target!);
    step.targets = [{ id: "fan.desk_fan", name: "Desk fan" }];
    if (asJson) step.data = JSON.parse(asJson) as Record<string, unknown>;
    does.unshift(...(first ? [first] : []));
  } else if (kind === "Scene") Object.assign(step, { what: "scene", scene: called(lists?.scenes, name) });
  else if (kind === "Script") Object.assign(step, { what: "script", script: called(lists?.scripts, name) });
  else {
    const { id, name: area } = called(lists?.areas, kind ? name : first);
    step.target = { kind: "area", id, name: area };
  }
  for (const words of does) {
    const [, percentage] = /^percentage (\d+)$/.exec(words) ?? [];
    // Home Assistant doesn't answer script.turn_on any later for it: what it is sent shows that nobody waits.
    if (kind === "Script" && /^which takes /.test(words)) continue;
    if (percentage) step.data = { percentage: Number(percentage) };
    else if (!setsLights(step, words)) dead("a Home Assistant step")(words);
  }
  return actionStep(HA_ACTION, step);
});

// ------------------------------------------------------------ a web request, and a program

const keepsSecret = async (world: World, value: string, url: string): Promise<{ value: string; secretRef: string; hint: string }> => ({
  value: "",
  ...(await world.puts((client) => client.request("webRequests.keepSecret", { value, url }))),
});
aStep(/^Web request: ([^]+)$/, async (world, said) => {
  const [, method, url = "", rest = ""] =
    /^(?:(POST|GET|PUT|DELETE|)(?: ?to)? ?(https?:\/\/[^\s,]+)|No address)(?:, ([^]+))?$/i.exec(said) ?? dead("a web request")(said);
  // It is there, for whoever asks it something.
  if (url) await world.lights.around.site(new URL(url).origin);
  const step: WebRequestStep = { ...defaultWebRequestStep(), url, ...(method ? { method: method.toUpperCase() as WebRequestStep["method"] } : {}) };
  const [, body] = /^with the JSON (\{[^]*\})$/.exec(rest) ?? [];
  const [, waits] = /^waiting (\d+) seconds$/.exec(rest) ?? [];
  const [, plain, name, value] = /^with (?:(?:the )?(header |secret )?)([\w-]+): (\S+)$/.exec(rest) ?? [];
  const [, unnamed] = /^with a secret header "(.+)"$/.exec(rest) ?? [];
  if (body) step.body = body;
  else if (waits) step.timeoutSeconds = Number(waits);
  else if (unnamed) step.headers.push({ name: "X-Board", ...(await keepsSecret(world, unnamed, url)) });
  else if (name) {
    const header = { name, value: value!, secretRef: null, hint: null };
    step.headers.push(plain === "secret " ? { name, ...(await keepsSecret(world, value!, url)) } : header);
  } else if (rest) dead("a web request")(rest);
  return actionStep(WEB_REQUEST_ACTION, step);
});
/** A file of that name there is, for one a story has not put anywhere: with the rest of my tools. */
async function programCalled(world: World, name: string): Promise<string> {
  const disk = await world.disk();
  if (/^[A-Z]:\\/.test(name)) return disk.write(name, "a program");
  const [has] = await disk.every(name);
  return has ?? disk.write(`C:\\Tools\\${name}`, "a program");
}
const allows = async (client: Client, { program, args, startIn }: ProgramStep): Promise<string> =>
  (await client.request("programs.allow", { path: program!, args, startIn })).path;
aStep(/^Run a program: (.+)$/, async (world, said) => {
  const step = defaultProgramStep();
  if (said === "No program chosen") return actionStep(RUN_PROGRAM_ACTION, step);
  const [name = "", ...rest] = said.split(", ");
  const [, file = "", typed = ""] = /^(.+?\.exe)(?: (--.+))?$/.exec(name) ?? dead("a program")(name);
  step.args = typed;
  for (const words of rest) {
    const [, args] = /^with (--.+)$/.exec(words) ?? [];
    const [, seconds] = /^waiting up to (\d+) seconds$/.exec(words) ?? [];
    const [, folder] = /^starting in (.+)$/.exec(words) ?? [];
    if (args) step.args = args;
    else if (seconds) step.waitSeconds = Number(seconds);
    else if (folder) step.startIn = await (await world.disk()).folder(folder);
    else if (words === "carrying on at once") step.wait = false;
    else dead("a program")(words);
  }
  step.program = await programCalled(world, file);
  // I chose it in the dialog of the step, with these.
  step.program = await world.puts((client) => allows(client, step));
  return actionStep(RUN_PROGRAM_ACTION, step);
});

// ------------------------------------------------------------ changing one, as its page does

/** The rule with a step like this one: a story has one of them. */
async function ruleWith(
  world: World,
  is: (step: Step) => boolean,
  what: string,
): Promise<{ rule: Rule; steps: readonly ActionNode[]; at: number; step: Step }> {
  for (const rule of await world.rules.all()) {
    const steps = topSteps(rule.actions);
    const at = steps.findIndex((one) => one.type === "action" && is(one));
    if (at >= 0) return { rule, steps, at, step: steps[at] as Step };
  }
  throw new Error(`No rule of mine has ${what}`);
}
const withProgram = (world: World) => ruleWith(world, ({ action }) => action === RUN_PROGRAM_ACTION, "a step that runs a program");
const withRequest = (world: World) => ruleWith(world, ({ action }) => action === WEB_REQUEST_ACTION, "a web request");
async function saves(world: World, { rule, steps, at }: Awaited<ReturnType<typeof ruleWith>>, params: Record<string, unknown>): Promise<void> {
  const client = await world.client();
  const step = { ...steps[at], params } as ActionNode;
  await client.request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: steps.with(at, step) } } });
}
const programOf = ({ step }: { step: Step }): ProgramStep => programStepSchema.parse(step.params);
export const argumentsAre = async (world: World): Promise<string> => programOf(await withProgram(world)).args;
/** They are allowed with the program before they are saved, which is what refuses them. */
export async function setsArguments(world: World, args: string): Promise<void> {
  const it = await withProgram(world);
  const step = { ...programOf(it), args };
  if (step.program !== null) await allows(await world.client(), step);
  await saves(world, it, step);
}
export async function usesStep(world: World): Promise<void> {
  const it = await ruleWith(world, ({ params }) => needsLook(params), "a step that waits for me to look at it");
  await saves(world, it, lookedAt(it.step.params));
}
/** "Open in the rule editor", on its page: these come after what it does already. */
Given("the {alert} alert also does:", async (world: World, alert: Alert, { rows }: Under) => {
  const { steps = [] } = await world.rules.read(rows);
  const client = await world.client();
  const { rule } = await client.request("rules.get", { id: STARTER_ALERT_IDS[alert] });
  await client.request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: [...topSteps(rule.actions), ...steps] } } });
  // What it does is told of from now on, as a rule of mine is.
  await world.rules.takesIn(rule.name);
});
inARule("Address", async (world, url) => {
  const { step } = await withRequest(world);
  return { steps: [actionStep(WEB_REQUEST_ACTION, { ...webRequestStepSchema.parse(step.params), url })] };
});
Core.When("I make the header {string} secret", async (world: World, name: string) => {
  await world.does(async (client) => {
    const it = await withRequest(world);
    const step = webRequestStepSchema.parse(it.step.params);
    const header = step.headers.find((one) => one.name === name);
    if (!header) throw new Error(`The web request has no header "${name}"`);
    const kept = await client.request("webRequests.keepSecret", { value: header.value, url: step.url });
    const headers = step.headers.map((one) => (one === header ? { ...one, ...kept, value: "" } : one));
    await saves(world, it, { ...step, headers });
  });
});

// ------------------------------------------------------------ choosing a file: a program for the step, or a rule file

const FRIENDS = "Friend's rule";
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  // Made by another ShowSteward: the steps as that one has them, with nothing left out as this one does when it writes a file.
  const { steps = [] } = await world.rules.read(rows);
  await world.rules.have(FRIENDS, { steps: [] });
  const { id } = await world.rules.now(FRIENDS);
  const client = await world.client();
  const { text } = await client.request("rules.export", { ids: [id] });
  const file = JSON.parse(text) as { rules: { actions: unknown }[] };
  file.rules[0]!.actions = { type: "sequence", stopOnError: false, steps };
  await client.request("rules.remove", { id });
  await (await world.disk()).write(`D:\\Downloads\\${name}`, JSON.stringify(file));
});
const CHOICES: Record<string, (world: World, client: Client, name: string) => Promise<unknown>> = {
  ".showsteward": async (world, client, name) => {
    const text = (await readsFile(world, name)).toString("utf8");
    await client.request("rules.import", { text, mode: "add" });
    await world.rules.takesIn(FRIENDS);
  },
  ".exe": async (world, client, name) => {
    const it = await withProgram(world);
    const step = { ...programOf(it), program: await programCalled(world, name) };
    await saves(world, it, { ...step, program: await allows(client, step) });
  },
};
const readsFile = async (world: World, name: string): Promise<Buffer> => {
  const { readFile } = await import("node:fs/promises");
  return readFile(await (await world.disk()).find(name));
};
Core.When("I export the rule {string} to the file {string}", async (world: World, rule: string, name: string) => {
  const { writeFile } = await import("node:fs/promises");
  const mine = await world.rules.named(rule);
  if (!mine) throw new Error(`I have no rule "${rule}"`);
  const { text } = await (await world.client()).request("rules.export", { ids: [mine.id] });
  const disk = await world.disk();
  const file = `${await disk.folder("Downloads")}/${name}`;
  await writeFile(file, text);
  disk.called.set(name, file);
});
/** The one that says it, of the steps in it. */
const IN_A_RULE_FILE: Record<string, (params: Record<string, unknown>) => unknown> = { Address: ({ url }) => url, Arguments: ({ args }) => args };
inAFile(".showsteward", async (world, name, rows) => {
  const { rules } = JSON.parse(await readsFile(world, name).then(String)) as { rules: Rule[] };
  const steps = rules.flatMap(({ actions }) => topSteps(actions)).flatMap((step) => (step.type === "action" ? [step.params] : []));
  return rows.map(({ what = "" }) => {
    const reads = IN_A_RULE_FILE[what];
    if (!reads) throw new Error(`Say where a rule file has "${what}", in steps/lights/rule-steps.ts`);
    return { what, is: steps.map(reads).find((one) => typeof one === "string") ?? "not there" };
  });
});
Core.When("I choose the file {string}", async (world: World, name: string) => {
  const ending = /\.\w+$/.exec(name)?.[0].toLowerCase() ?? "";
  const choose = CHOICES[ending === ".bat" || ending === ".cmd" ? ".exe" : ending];
  if (!choose) throw new Error(`Say what comes of choosing "${name}"`);
  await world.does((client) => choose(world, client, name));
});
/** Not through ShowSteward's pages, and not mine: my assistant saves the rule with this in its step. */
async function assistantChanges(world: World, name: string, change: Partial<ProgramStep>): Promise<void> {
  await world.assistant.isConnected();
  const rule = await world.rules.now(name);
  const steps = topSteps(rule.actions).map((one) =>
    one.type === "action" && one.action === RUN_PROGRAM_ACTION ? { ...one, params: { ...one.params, ...change } } : one,
  );
  await world.assistant.calls({ tool: "save_rule", args: { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps } } } });
  // I am asked first, as it is about a program, and I say yes.
  for (const one of await world.assistant.approvals()) await world.assistant.answer(one, true);
  await world.time.settle();
  expect(programOf(await withProgram(world))).toMatchObject(change);
}
When("my assistant changes the arguments of {string} to {string}", (world: World, name: string, args: string) => assistantChanges(world, name, { args }));
When("my assistant changes the program of {string} to {string}", async (world: World, name: string, program: string) =>
  assistantChanges(world, name, { program: await programCalled(world, program) }),
);

// ------------------------------------------------------------ whether it can work

const reads = async (world: World): Promise<{ rule: Rule; problems: { path: string; reason: string; action: string | null }[] }[]> => {
  await world.time.settle();
  return (await (await world.client()).request("rules.list", {})).rules;
};
const needs = async (world: World, name: string): Promise<string[]> => {
  const { id } = await world.rules.now(name);
  return (await reads(world)).find(({ rule }) => rule.id === id)!.problems.map(({ reason }) => reason);
};
Then("the rule {string} doesn't need a look", async (world: World, name: string) => expect(await needs(world, name)).toEqual([]));
Core.Then("the Automation page says {string}", async (world: World, words: string) => {
  const said = (await reads(world)).map(({ rule, problems }) => problemWords(problems, rule.actions).text).filter(Boolean);
  if (!said.some((one) => one.includes(words))) throw new Error(`The Automation page says: ${said.join(" · ") || "nothing is wrong"}`);
});

// ------------------------------------------------------------ "Test" in a step

interface Testing {
  step: string;
  /** What came of it, once it is over. */
  result: StepTestResult | null;
  /** Why there is none. */
  failed: Error | null;
}
const tests = new WeakMap<World, Testing>();
/** Its own "Test", which does it for real. It may take a while: what I do next, I do meanwhile. */
async function testsStep(world: World, title: string, name: string, sample?: RuleSample): Promise<void> {
  const rule = await world.rules.now(name);
  const step = topSteps(rule.actions).find((one): one is Step => one.type === "action" && stepTitle(one, NO_LABELS) === title);
  if (!step) throw new Error(`The rule "${name}" has no step "${title}"`);
  const client = await world.client();
  const testing: Testing = { step: title, result: null, failed: null };
  tests.set(world, testing);
  world.answered = [];
  const { action, params } = step;
  void client.request("rules.testStep", { triggers: rule.triggers, action: action as typeof WEB_REQUEST_ACTION, params, ...(sample ? { sample } : {}) }).then(
    (result) => (testing.result = result),
    (err: Error) => (testing.failed = err),
  );
  await world.time.settle();
}
When("I test the step {string} of {string}", testsStep);
When("I test the step {string} of {string} with what they said", (world: World, step: string, name: string) => {
  const last = world.onTwitch.spoken.at(-1);
  if (!last) throw new Error("Nobody has said anything in chat");
  return testsStep(world, step, name, { user: last.who.name, message: last.text });
});
/** As the step has it: what came of it, how long that took, what was run, and the reply. */
const saidOf = ({ ok, words, ms, ran, reply }: StepTestResult): string[] =>
  [words, ...(ok ? [`${Math.max(0.1, ms / 1000).toFixed(1)} s`] : []), ran, reply].filter((one): one is string => !!one);
const tested = async (world: World): Promise<string[]> => {
  await world.time.settle();
  const { result, failed } = tests.get(world) ?? {};
  if (failed) throw failed;
  return result ? saidOf(result) : [];
};
alsoTold(tested);

// ------------------------------------------------------------ what a step says

/** The run that was the last when I changed something: what a step said of itself then is no more on its page. */
const old = new WeakMap<World, unknown>();
const lastRun = (world: World): ReturnType<World["rules"]["latest"]> | null => {
  try {
    return world.rules.latest();
  } catch {
    return null;
  }
};
justBefore(/^(I change the rule|I choose the file|I set "|I make the header|I press "Use this step"|I test the step|my assistant changes)/, (world) => {
  tests.delete(world);
  old.set(world, lastRun(world));
});
async function says(world: World, title: string): Promise<string[]> {
  await world.time.settle();
  if (tests.get(world)?.step === title) return tested(world);
  const { rule, step } = await ruleWith(world, (one) => stepTitle(one, NO_LABELS) === title, `a step "${title}"`);
  const run = lastRun(world);
  if (run !== null && run !== old.get(world)) {
    // It is over once the last of its steps is.
    await world.time.sees(() => expect(run.over).toBe(true));
    return run.steps.filter(({ action }) => action === step.action).flatMap(({ says: lines }) => lines);
  }
  const { problems } = (await reads(world)).find((one) => one.rule.id === rule.id)!;
  return [stepDetail(step, NO_LABELS) ?? "", ...problems.filter(({ action }) => action === step.action).map(({ reason }) => reason)];
}
const missing = (words: string, said: string[]): boolean => !said.some((one) => one.includes(words));
Core.Then("the step {string} says {string}", async (world: World, step: string, words: string) => {
  const said = await says(world, step);
  // What is said in chat is said whole: with nothing after it, where a reply was left out.
  const isWrong =
    step === "Send a chat message"
      ? !said.some((one) =>
          one
            .replace(/["”.]+$/, "")
            .trimEnd()
            .endsWith(words),
        )
      : missing(words, said);
  if (isWrong) throw new Error(`The step "${step}" says: ${said.join("\n  ") || "nothing"}`);
});
Core.Then("the step {string} says:", async (world: World, step: string, { rows }: Under) => {
  const said = await says(world, step);
  for (const { words = "" } of rows)
    if (missing(words, said)) throw new Error(`The step "${step}" doesn't say "${words}". It says: ${said.join("\n  ") || "nothing"}`);
});
