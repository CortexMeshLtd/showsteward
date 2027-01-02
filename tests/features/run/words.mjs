// "The page has no "See it on a phone"" is true of any words at all, so the words have to be ones that could be there: those the
// app's code writes, whole or made from parts (`Hide these ${n} in OBS`), or those another sentence finds or puts in.
import { spawnSync } from "node:child_process";

/**
 * Words that are right though they are found nowhere, and why: a step's own word for something it looks for, or a piece out of the
 * middle of what the app makes up.
 */
const RIGHT = {
  "a folder of my PC": "steps/shell looks for its path in what was copied",
  "my name in Windows": "steps/shell looks for the name in what was copied",
  "donations through Ko-fi don't show as alerts": "provider-cards-format.ts writes it of any service, in the middle of a longer line",
};

const QUOTED = /"([^"]*)"|(?<=^|\s)'([^']*"[^']*)'/g;
const ISNT_THERE = /\b(?:doesn't say|has no|has none of these)\b/;
/** What the app's screens are drawn from. */
const CODE = [":(glob)apps/**/*.ts", ":(glob)apps/**/*.tsx", ":(glob)packages/**/*.ts", ":(glob)packages/**/*.tsx", ":(exclude,glob)**/*.test.ts*"];

const plain = (text) =>
  text
    .replace(/\\(["'`])/g, "$1")
    .replace(/&(?:apos|rsquo);|[‘’]/g, "'")
    .replace(/&quot;|[“”]/g, '"')
    .replace(/\s+/g, " ");
const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const letters = (text) => text.replace(/[^\p{L}]/gu, "").length;

/** What a sentence says isn't there: its last words, or the first cell of each row under it. [] for any other sentence. */
export function saidMissing({ kind, text, table }) {
  if (kind !== "Then" || !ISNT_THERE.test(text.replace(QUOTED, '""'))) return [];
  if (table) return table.slice(1).map(([first]) => first);
  const last = [...text.matchAll(QUOTED)].at(-1);
  return last ? [last[1] ?? last[2]] : [];
}

/** Those of `words` that aren't in the text, whole. */
function notIn(text, words) {
  const all = plain(text);
  return words.filter((one) => !all.includes(one) || !new RegExp(`(?<![\\p{L}\\d])${escaped(one)}(?![\\p{L}\\d])`, "u").test(all));
}
/** The app's lines with one of these in them. Its comments draw nothing. */
export function codeLines(repo, ...search) {
  const { stdout, status, stderr } = spawnSync("git", ["grep", "-h", "--untracked", ...search, "--", ...CODE], { cwd: repo, encoding: "utf8", maxBuffer: 1e9 });
  if (status !== 0 && status !== 1) throw new Error(`The app's words can't be looked up: ${stderr}`);
  return stdout
    .split("\n")
    .filter((line) => !/^\s*(?:\/?\*|\/\/)/.test(line))
    .map((line) => line.replace(/\/\*.*?\*\//g, "").replace(/(^|\s)\/\/.*/, "$1"))
    .join("\n");
}

/** The sentences on a screen that nothing could make fail. `lines`: `codeLines`, of what is being looked for. */
export function cannotFail(found, lines, right = RIGHT) {
  const places = new Map();
  const others = [];
  for (const { file, scenarios } of found)
    for (const { level, steps, toBuild } of scenarios)
      for (const step of level === "by-hand" ? [] : steps) {
        const missing = saidMissing(step).map(plain);
        if (missing.length === 0) others.push(step.text, ...(step.table ?? []).flat(), step.words ?? "");
        // What is still to be built has words the app doesn't write yet.
        else if (level !== "core" && !toBuild) for (const words of missing) places.set(words, new Set([...(places.get(words) ?? []), `${file}:${step.line}`]));
      }
  const unused = Object.keys(right).filter((words) => !places.has(plain(words)));
  let left = notIn(others.join("\n"), [...places.keys()]).filter((words) => !(words in right));
  if (left.length > 0) left = notIn(lines("-F", ...left.flatMap((words) => ["-e", words])), left);
  if (left.length > 0) {
    // Made from parts. One with next to nothing of its own, `${name} ${what}`, could be anything.
    const made = [...plain(lines("-E", "-e", "`[^`]*\\$\\{[^`]*`")).matchAll(/`([^`]*\$\{[^`]*)`/g)].map(([, text]) => {
      const own = text.split(/\$\{(?:[^{}]|\{[^{}]*\})*\}/);
      return { own: letters(own.join("")), is: new RegExp(`^${own.map(escaped).join(".*")}$`) };
    });
    left = left.filter((words) => !made.some(({ own, is }) => own >= 4 && own >= letters(words) * 0.2 && is.test(words)));
  }
  return [
    ...left.flatMap((words) =>
      [...places.get(words)].map(
        (at) =>
          `${at} can't fail: "${words}" is written nowhere in the app, and no other sentence finds it. Use the app's own words (or say in run/words.mjs why they are right)`,
      ),
    ),
    ...unused.map((words) => `run/words.mjs says why "${words}" is right, and no sentence has it`),
  ];
}
