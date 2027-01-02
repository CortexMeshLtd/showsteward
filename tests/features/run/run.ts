/** Runs a feature's @core and @screen scenarios in Vitest, each with a Core of its own, or its @journey ones, each with a whole app (app/app-world.ts). plugin.mjs hands it what read.mjs read. */
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import type { Feature, Level, Scenario } from "./read.mjs";
import { find, looksBefore, NONE_YET, readyFor } from "./steps.js";

/** The sentence that failed goes first: the owner reads that, and not the code under it. */
function failed(err: unknown, said: string): Error {
  const error = err instanceof Error ? err : new Error(String(err));
  error.message = `${said}\n${error.message}`;
  return error;
}

/** Those of a whole app have a run of their own (`pnpm test:journeys`), and the rest are for a person. */
const JOURNEYS = Boolean(process.env.SHOWSTEWARD_JOURNEYS);
/** On GitHub only some are told (ci.yml): "core", those with no page, or "mac", those about a Mac. Anywhere else, all of them. */
const ONLY = process.env.SHOWSTEWARD_SCENARIOS ?? "";
if (!["", "core", "mac"].includes(ONLY)) throw new Error(`SHOWSTEWARD_SCENARIOS is "core" or "mac", not "${ONLY}"`);
const RUN_HERE: readonly Level[] = JOURNEYS ? ["journey"] : ONLY === "core" ? ["core"] : ["core", "screen"];

export function run({ file, name, scenarios: all }: Feature): void {
  const scenarios = ONLY === "mac" ? all.filter(({ mac }) => mac) : all;
  const at = (line: number): string => `${file}:${line}`;
  /** The rows of a story's table that haven't passed yet, by the line it is on: it is built once they all have. */
  const toPass = new Map<number, number>();
  for (const { line } of scenarios) toPass.set(line, (toPass.get(line) ?? 0) + 1);
  /** One that ran out of time goes on until its step is over and it has closed. The next waits for that: they share the window code. */
  let running: Promise<unknown> = Promise.resolve();
  const test = (scenario: Scenario): void => {
    const title = `${scenario.id} ${scenario.name}`;
    const steps = scenario.steps.map((step) => ({ step, code: find(step, scenario.level) }));
    const looks = looksBefore(scenario.steps.map(({ text }) => text));
    const missing = steps.flatMap(({ step, code }) => (typeof code === "string" ? [`  ${at(step.line)} ${step.text}: ${code}`] : []));
    const isRun = RUN_HERE.includes(scenario.level) && missing.length === 0;
    // TO_BUILD=1 runs those as well, while their code is being written: what has none yet is listed.
    if (scenario.toBuild && !process.env.TO_BUILD) {
      // One whose sentences all have code now is tried: it passes, or something in it is still to put right.
      if (isRun)
        it(title, async ({ signal, skip }) => {
          const wrong = await tell(signal).then(
            () => null,
            (err: unknown) => err as Error,
          );
          if (wrong) skip(`still to build: ${wrong.message}`);
          const left = (toPass.get(scenario.line) ?? 1) - 1;
          toPass.set(scenario.line, left);
          if (left > 0) skip("passes, and another row of its table is still to build");
          throw new Error(`${at(scenario.line)} passes: take @to-build off`);
        });
      else it.todo(title);
      return;
    }
    if (scenario.windows && process.platform !== "win32") return void it.skip(title);
    it(title, ({ signal }) => tell(signal));

    function tell(signal: AbortSignal): Promise<void> {
      const telling = tells(signal);
      running = telling.catch(() => undefined);
      return telling;
    }
    async function tells(signal: AbortSignal): Promise<void> {
      let now = "";
      let busy = (): string => "";
      signal.addEventListener("abort", () => console.error(`Time ran out at: ${now}${busy()}`));
      if (missing.length > 0) throw new Error(`These sentences can't be run:\n${missing.join("\n")}`);
      // Here and not at the top: a file whose scenarios are all still to build never loads the Core.
      const world = JOURNEYS ? new (await import("./app/app-world.js")).AppWorld() : new (await import("./world.js")).World(scenario.level === "screen");
      busy = () => world.realOverlay.unrest;
      world.music.realSound = scenario.realSound;
      if (scenario.realOverlay) world.realOverlay.isUsed = true;
      world.story = scenario.steps.flatMap(({ text, table }) => [text, ...(table?.flat() ?? [])]);
      world.part = file.split("/")[2] ?? "";
      try {
        for (const [i, { step, code }] of steps.entries()) {
          signal.throwIfAborted();
          world.next = steps[i + 1]?.step.text ?? "";
          world.nextWhen = steps.slice(i + 1).find(({ step: { kind } }) => kind === "When")?.step.text ?? "";
          world.toCome = steps.slice(i + 1).map(({ step: { text } }) => text);
          now = `${step.text} (${at(step.line)})`;
          try {
            if (step.kind !== "Given" && (i === 0 || steps[i - 1]!.step.kind === "Given")) await world.overlay.isThereForIt();
            if (step.kind === "When" && steps[i - 1]?.step.kind !== "When") {
              await world.acts();
              for (const look of looks) await look(world);
            }
            if (step.kind === "When") world.nextThing();
            await readyFor(world, step.text);
            if (typeof code !== "string") {
              try {
                await code(world);
              } catch (err) {
                if ((err as Error).name !== NONE_YET) throw err;
                // The story says none, so it is the one ShowSteward opens with.
                await world.windows.show("dashboard");
                world.windows.asked.length = 0;
                await code(world);
              }
            }
          } catch (err) {
            const pictures = await world.windows.pictures(scenario.id);
            throw failed(
              err,
              [
                now,
                ...pictures.map((file) => `(a picture: ${file})`),
                ...world.windows.broken.map((what) => `(and on the page: ${what})`),
                ...world.said().map((what) => `(and ${what})`),
              ].join("\n"),
            );
          }
        }
        if (world.windows.broken.length > 0) throw new Error(`Something went wrong on a page by itself:\n${world.windows.broken.join("\n")}`);
      } finally {
        now += ", or in closing everything after it";
        await world.close();
      }
    }
  };
  const here = scenarios.filter((scenario) => RUN_HERE.includes(scenario.level) || (!JOURNEYS && scenario.toBuild && !process.env.TO_BUILD));
  describe(name, () => {
    const told = here.filter(
      (scenario) =>
        RUN_HERE.includes(scenario.level) &&
        (!scenario.toBuild || process.env.TO_BUILD || scenario.steps.every((step) => typeof find(step, scenario.level) !== "string")),
    );
    if (told.some((scenario) => scenario.level !== "core" || scenario.realSound || scenario.realOverlay)) {
      // Not inside a scenario: the way to the browser is made in real time.
      // Two steps, so that one that never finishes is named by its own line.
      beforeAll(async () => void (await import("./windows.js")));
      beforeAll(async () => (await import("./windows.js")).openBrowser());
      afterAll(async () => (await import("./windows.js")).closeBrowser());
    }
    // Not inside the first scenario, whose time it would take: loading the Core is several seconds on a busy computer. After the
    // way to the browser: every connection made once the Core is loaded counts as its own, and is waited for (ports/testing.ts).
    if (told.length > 0) beforeAll(async () => void (await import(JOURNEYS ? "./app/app-world.js" : "./world.js")));
    if (told.length > 0) afterEach(() => running);
    here.forEach(test);
  });
}
