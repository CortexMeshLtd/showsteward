// Reads a .feature file, and holds it to the rules a sentence can't break (TESTING.md, "Writing a scenario"): one level, a name
// for ever, and every When answered by a Then. An outline gives a scenario for each row of its table, all under the one name.
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator } from "@cucumber/messages";

export const LEVELS = ["core", "screen", "journey", "by-hand"];
/** "@9t/starts-and-ends-with-stream", or "@music/starts-with-stream" for one that was never in the plan. */
const NAME = /^@([0-9a-z]+(?:-[0-9a-z]+)*\/[0-9a-z]+(?:-[0-9a-z]+)*)$/;

/** A story longer than this is two stories: nobody reads it at one go, and a failure hides too much of what follows. */
const MOST_WHENS = 5;
const MOST_LINES = 18;

/** What is wrong with the order of a scenario's sentences, or null. "And" and "But" carry on from the word above them. */
function orderOf(steps) {
  let now = null;
  let whens = 0;
  for (const { keywordType } of steps) {
    if (keywordType === "Context" && whens > 0) return "has a Given after a When: a story carries on from where it is";
    if (keywordType === "Action") {
      if (now === "Action") return "has two Whens with no Then between them: say what the first one did, or join them with And";
      whens++;
    }
    if (keywordType !== "Conjunction") now = keywordType;
  }
  if (whens === 0) return "has no When";
  if (now !== "Outcome") return "has no Then at its end";
  if (whens > MOST_WHENS) return `has ${whens} Whens: a story has ${MOST_WHENS} at most`;
  return steps.length > MOST_LINES ? `has ${steps.length} lines: a story has ${MOST_LINES} at most` : null;
}

/** Every scenario under a feature, those inside a Rule too, with the background each has. */
function* scenariosIn(children, background = []) {
  let own = background;
  for (const child of children) {
    if (child.background) own = [...own, ...child.background.steps];
    if (child.scenario) yield { scenario: child.scenario, background: own };
    if (child.rule) yield* scenariosIn(child.rule.children, own);
  }
}

export function read(text, file) {
  const newId = IdGenerator.uuid();
  let document;
  try {
    document = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher()).parse(text);
  } catch (err) {
    throw new Error(`${file} isn't right Gherkin: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
  if (!document.feature) throw new Error(`${file} has no feature in it`);
  const wrong = (line, why) => new Error(`${file}:${line} ${why}`);

  /** What a pickle's ids point to. */
  const steps = new Map();
  const written = new Map();
  const names = new Map();
  for (const { scenario, background } of scenariosIn(document.feature.children)) {
    for (const step of [...background, ...scenario.steps]) steps.set(step.id, step.location.line);
    written.set(scenario.id, scenario);
    const line = scenario.location.line;
    if (background.length > 3) throw wrong(line, "has a Background of more than three lines");
    // Gherkin takes a mistyped first line ("Givn I am live") for a description, and the scenario would run without it.
    if (scenario.description.trim()) throw wrong(line, `has a line that isn't a step: "${scenario.description.trim().split("\n")[0]}"`);
    const why = orderOf(scenario.steps);
    if (why) throw wrong(line, why);
  }

  const scenarios = compile(document, file, newId).map((pickle) => {
    const { location, name } = written.get(pickle.astNodeIds[0]);
    const tags = pickle.tags.map((tag) => tag.name);
    const levels = tags.filter((tag) => LEVELS.includes(tag.slice(1)));
    const ids = tags.flatMap((tag) => NAME.exec(tag)?.[1] ?? []);
    if (levels.length !== 1) throw wrong(location.line, `needs one level of @${LEVELS.join(", @")}`);
    if (ids.length === 0) throw wrong(location.line, "needs a name for ever, such as @music/starts-with-stream");
    const other = tags.find(
      (tag) => !levels.includes(tag) && !NAME.test(tag) && !["@to-build", "@real-sound", "@real-overlay", "@windows", "@mac"].includes(tag),
    );
    if (other) throw wrong(location.line, `has a tag nothing knows: ${other}`);
    for (const id of ids) {
      if ((names.get(id) ?? location.line) !== location.line) throw wrong(location.line, `has the name of the one on line ${names.get(id)}`);
      names.set(id, location.line);
    }
    return {
      id: ids[0],
      names: ids,
      // An outline whose name has no <word> in it: the row is said, so that each has a title of its own.
      name: pickle.name === name && pickle.astNodeIds.length > 1 ? `${name} (${rowOf(written.get(pickle.astNodeIds[0]), pickle.astNodeIds[1])})` : pickle.name,
      line: location.line,
      level: levels[0].slice(1),
      toBuild: tags.includes("@to-build"),
      realSound: tags.includes("@real-sound"),
      realOverlay: tags.includes("@real-overlay"),
      // About something only Windows has (a file on another computer, by its name on the network): left out on any other system.
      windows: tags.includes("@windows"),
      // About ShowSteward on a Mac: told on every system, and the only ones GitHub's Mac tells (vitest.config.ts).
      mac: tags.includes("@mac"),
      steps: pickle.steps.map((step) => ({
        text: step.text,
        // "And" and "But" carry on from the word above them.
        kind: { Context: "Given", Action: "When", Outcome: "Then" }[step.type],
        line: steps.get(step.astNodeIds[0]),
        table: step.argument?.dataTable?.rows.map((row) => row.cells.map((cell) => cell.value)) ?? null,
        words: step.argument?.docString?.content ?? null,
      })),
    };
  });
  return { file, name: document.feature.name, scenarios };
}

const rowOf = (scenario, id) =>
  scenario.examples
    .flatMap((examples) => examples.tableBody)
    .find((row) => row.id === id)
    .cells.map((cell) => cell.value)
    .join(", ");
