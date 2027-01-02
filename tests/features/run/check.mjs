// Every scenario there is, held to the rules together (read.mjs holds each file to its own):
//
//   node tests/features/run/check.mjs [part ...]     every part, or some: "music", "looks"
//   node tests/features/run/check.mjs 9t 40          some groups of the plan: which of their steps have no scenario yet
//   node tests/features/run/check.mjs --sentences    every sentence, with how often it is said. What changes in it (quoted
//                                                    words, numbers, who) doesn't make it another one
//
// No sentence with code twice, none that can't fail (words.mjs), no name twice, no step of the plan (docs/v2/plan) lost, and no reason kept for a step that has a scenario after all. A step
// leaves the plan, with its test, once its scenario runs or is for a person: not while that is still to be built.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LEVELS, read } from "./read.mjs";
import { cannotFail, codeLines } from "./words.mjs";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const slashes = (file) => file.replaceAll("\\", "/");

/** Every feature, read; and what is wrong with those that can't be. */
export function features() {
  const found = [];
  const problems = [];
  for (const name of readdirSync(root, { recursive: true }).map(slashes).sort()) {
    if (!name.endsWith(".feature")) continue;
    try {
      found.push({ part: name.split("/")[0], ...read(readFileSync(path.join(root, name), "utf8"), `tests/features/${name}`) });
    } catch (err) {
      problems.push(err.message);
    }
  }
  return { found, problems };
}

/** A sentence without what changes in it: one piece of code can say them all. */
export const patternOf = (text) =>
  text
    .replace(/'[^']*"[^']*'|"[^"]*"/g, '"…"')
    .replace(/\b(?:Kettle_Kat|Rookwood|NewHere|SubSam|VipVera|ModMina|OtherStreamer)\b/g, "Kettle_Kat")
    .replace(/\b\d[\d,.:]*\b/g, "5");

/** The sentences a file of code has, and the words it gives them: "Given I have the show {string}, at screen". `at` (steps.ts) says which name in it is for which level. */
export function sentencesIn(code) {
  const levels = new Map(["Given", "When", "Then"].map((kind) => [kind, { kind, level: null }]));
  for (const [, names, level] of code.matchAll(/const \{([^}]*)\} = at\((?:"(\w+)"|null)\)/g))
    for (const one of names.split(",")) {
      const [kind, name = kind] = one.split(":").map((word) => word.trim());
      if (kind) levels.set(name, { kind, level: level ?? null });
    }
  for (const [, name, level] of code.matchAll(/const (\w+) = at\((?:"(\w+)"|null)\)/g))
    for (const kind of ["Given", "When", "Then"]) levels.set(`${name}.${kind}`, { kind, level: level ?? null });
  const words = [...code.matchAll(/^(?:export )?(?:word|shape)(?:<[^(]*>)?\(\s*"(\w+)"/gm)].map(([, name]) => `the word {${name}}`);
  const sentences = [...code.matchAll(/^((?:\w+\.)?\w+)\(\s*(["'`])((?:(?!\2).)*)\2,/gm)].flatMap(([, name, , words]) => {
    const { kind, level } = levels.get(name) ?? {};
    return kind && !words.includes("${") ? [`${kind} ${words}${level ? `, at ${level}` : ""}`] : [];
  });
  // What by-name.ts gives a name: a button and a setting of the same name are two things.
  const named = [...code.matchAll(/^(button|setting|aSwitch|list|aList|place)\(\s*"([^"]*)"/gm)].map(
    ([, what, name]) => `the ${{ aSwitch: "setting", aList: "rows of the list" }[what] ?? what} "${name}"`,
  );
  return [...words, ...named, ...sentences];
}
/** Sentences with code twice, of [part, file, code]. A feature has its own part's code and what is shared, and none of it runs then. */
export function codeTwice(files) {
  const has = new Map();
  for (const [part, file, code] of files) for (const sentence of sentencesIn(code)) has.set(sentence, [...(has.get(sentence) ?? []), { part, file }]);
  return [...has].flatMap(([sentence, all]) => {
    const meet = all.filter((one, i) => all.some((other, j) => i !== j && (one.part === other.part || one.part === "shared" || other.part === "shared")));
    return meet.length > 0
      ? [`${sentence.startsWith("the ") ? sentence : `"${sentence}"`} has code twice: ${meet.map(({ part, file }) => `steps/${part}/${file}`).join(" and ")}`]
      : [];
  });
}
function stepFiles() {
  const steps = path.join(root, "steps");
  return readdirSync(steps, { recursive: true })
    .map(slashes)
    .filter((name) => name.endsWith(".ts") && name.includes("/"))
    .map((name) => [name.split("/")[0], name.slice(name.indexOf("/") + 1), readFileSync(path.join(steps, name), "utf8")]);
}

/** Why some steps have no scenario: left-out/<group>.json. */
export function reasons() {
  const all = {};
  const problems = [];
  for (const name of readdirSync(path.join(root, "left-out"))) {
    if (!name.endsWith(".json")) continue;
    try {
      const own = JSON.parse(readFileSync(path.join(root, "left-out", name), "utf8"));
      for (const step of Object.keys(own))
        if (step.split("/")[0] !== name.slice(0, -5)) problems.push(`left-out/${name} has ${step}, which is another group's`);
      Object.assign(all, own);
    } catch (err) {
      problems.push(`left-out/${name} can't be read: ${err.message}`);
    }
  }
  return { all, problems };
}

/** What is wrong with them together. `steps`: every step of the plan. `leftOut`: why some have no scenario. */
export function together(found, steps, leftOut) {
  const problems = [];
  const where = new Map();
  for (const { file, scenarios } of found)
    for (const { names, line, level, toBuild } of scenarios) {
      const at = `${file}:${line}`;
      for (const name of names) {
        if (where.has(name) && where.get(name) !== at) problems.push(`${at} has the name ${name}, which ${where.get(name)} has`);
        else where.set(name, at);
        if (toBuild && level !== "by-hand" && /^\d/.test(name) && !steps.includes(name))
          problems.push(`${at} is still to be built, and its step isn't in the plan: ${name}`);
      }
    }
  for (const step of steps) if (!where.has(step) && !leftOut[step]) problems.push(`${step} has no scenario, and left-out doesn't say why`);
  for (const step of Object.keys(leftOut)) {
    if (!steps.includes(step)) problems.push(`left-out has ${step}, which isn't in the plan`);
    else if (where.has(step)) problems.push(`left-out has ${step}, which ${where.get(step)} has`);
  }
  return problems;
}

/**
 * What is left for a person in the areas that have moved: their @by-hand scenarios, each with its area. An area has moved once
 * a step its scenarios are named after has left the plan. A scenario whose own step is still there isn't given: the plan has it.
 */
export function leftForAPerson(found, steps) {
  const inPlan = new Set(steps);
  const gone = (name) => /^\d/.test(name) && !inPlan.has(name);
  const moved = new Set(found.filter(({ scenarios }) => scenarios.some(({ names }) => names.some(gone))).map(({ part }) => part));
  return found
    .filter(({ part }) => moved.has(part))
    .flatMap(({ part, scenarios }) =>
      scenarios.filter(({ level, names }) => level === "by-hand" && !names.some((name) => inPlan.has(name))).map((scenario) => ({ part, ...scenario })),
    );
}

async function main() {
  const args = process.argv.slice(2);
  const wanted = args.filter((arg) => !arg.startsWith("--"));
  const groups = wanted.filter((arg) => /^\d/.test(arg)).map((arg) => arg.replace(/^0(?=\d)/, ""));
  const parts = wanted.filter((arg) => !/^\d/.test(arg));
  const { found, problems } = features();
  const scenarios = found.filter(({ part }) => parts.length === 0 || parts.includes(part)).flatMap((feature) => feature.scenarios);
  if (args.includes("--sentences")) {
    const said = new Map();
    for (const { steps } of scenarios) for (const { text } of steps) said.set(patternOf(text), (said.get(patternOf(text)) ?? 0) + 1);
    const lines = [...said].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([text, times]) => `${times}\t${text}`);
    process.stdout.write(`${lines.join("\n")}\n`);
    return;
  }
  const { readPlan } = await import("../../../tools/docs/plan.mjs");
  const repo = path.join(root, "../..");
  const steps = readPlan(repo).steps.map((step) => step.name);
  const why = reasons();
  problems.push(...why.problems, ...together(found, steps, why.all), ...cannotFail(found, (...search) => codeLines(repo, ...search)));
  // Whatever part is asked for: one in what is shared stops them all.
  const twice = codeTwice(stepFiles());
  const about = (problem) =>
    parts.some((part) => problem.includes(`tests/features/${part}/`)) ||
    groups.some((group) => problem.startsWith(`${group}/`) || problem.startsWith(`left-out/${group}.json`) || problem.includes(` has ${group}/`));
  const mine = [...twice, ...problems.filter((problem) => wanted.length === 0 || about(problem))];
  const names = new Set(scenarios.map(({ id }) => id));
  const counts = LEVELS.map((level) => `${new Set(scenarios.filter((one) => one.level === level).map(({ id }) => id)).size} @${level}`).join(", ");
  const said = scenarios.filter(({ level }) => level !== "by-hand").flatMap((one) => one.steps.map(({ text }) => patternOf(text)));
  const sentences = `${new Set(said).size} different sentences said ${said.length} times`;
  process.stdout.write(`${[...mine, `scenarios: ${names.size} (${counts}), ${sentences}, ${mine.length} problems`].join("\n")}\n`);
  process.exitCode = mine.length > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
