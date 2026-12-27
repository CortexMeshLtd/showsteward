/**
 * The one checker for a widget's own HTML and CSS (decision 72; S-O33, O-34), as the Core asks it. Every way in uses it: the
 * editor, a file, a theme, a backup, an older version put back and an assistant. What it says is in
 * packages/protocol/src/look-check.
 *
 * What it says is about one exact version, named by its hash: "Use on stream", a yes to an assistant, "Keep it" on a look
 * that arrives and what the page is sent all name the same one. The same version always gets the same answer, so answers
 * are kept by hash.
 */
import { createHash } from "node:crypto";
import { checkLookSource, LOOK_LIMITS, MOST_LOOK_PROBLEMS, type LookCheck, type LookContent, type LookProblem, type LookType } from "@showsteward/protocol";

/** The version, by everything that decides what is drawn. */
export function lookHash(type: LookType, content: LookContent): string {
  const files = content.files.map((f) => [f.name, f.asset]).sort((a, b) => (a[0]! < b[0]! ? -1 : 1));
  return (
    createHash("sha256")
      // Only where there is one, so every version from before looks for alerts keeps the hash it has.
      .update(
        JSON.stringify([type, content.html, content.css, files, ...(type === "alert" && content.ownWay ? [[content.ownWay.inMs, content.ownWay.outMs]] : [])]),
      )
      .digest("hex")
  );
}

const answers = new Map<string, LookCheck>();
const KEPT = 400;

/** What the checks say about exactly this HTML, CSS and list of files. */
export function checkLook(type: LookType, content: LookContent): LookCheck {
  const hash = lookHash(type, content);
  const kept = answers.get(hash);
  if (kept) return kept;
  const { html, css, files, ownWay } = content;
  const answer: LookCheck = { hash, ...checkLookSource(type, { html, css, files: files.map((f) => f.name), ownWay }) };
  if (answers.size >= KEPT) answers.delete(answers.keys().next().value!);
  answers.set(hash, answer);
  return answer;
}

/** What a picture takes in memory goes by its size on screen, not by the size of its file. An SVG is drawn as it is needed. */
export interface PictureSize {
  readonly format: string;
  readonly width: number | null;
  readonly height: number | null;
}
const pixelsOf = (picture: PictureSize | null): number => (!picture || picture.format === "svg" ? 0 : (picture.width ?? 0) * (picture.height ?? 0));
const millions = (pixels: number): string => String(Math.ceil(pixels / 100_000) / 10);
/** Why a look's pictures are too large together, or null. The largest is the one to make smaller. */
export function tooManyPixels(
  pictures: readonly { readonly name: string; readonly size: PictureSize | null }[],
): { readonly name: string; readonly text: string } | null {
  const sized = pictures.map(({ name, size }) => ({ name, size, pixels: pixelsOf(size) })).sort((a, b) => b.pixels - a.pixels);
  const total = sized.reduce((sum, p) => sum + p.pixels, 0);
  const [largest] = sized;
  if (!largest || total <= LOOK_LIMITS.pixels) return null;
  return {
    name: largest.name,
    text: `Its pictures come to ${millions(total)} million pixels, and it can have ${LOOK_LIMITS.pixels / 1_000_000} million. The largest is ${largest.name}, at ${largest.size!.width} x ${largest.size!.height}: make it smaller.`,
  };
}

/**
 * The same with what depends on this PC: the files must be in the media library now, and not take too much memory together.
 * A version in use from before there was a limit is `kept`: it plays on, and is only told of it.
 */
export function checkLookHere(type: LookType, content: LookContent, library: (asset: string) => PictureSize | null, kept = false): LookCheck {
  const answer = checkLook(type, content);
  const placeOf = (name: string): Pick<LookProblem, "where" | "line"> => {
    const lineIn = (text: string): number => text.split("\n").findIndex((l) => l.includes(name));
    const inHtml = lineIn(content.html);
    return inHtml >= 0 ? { where: "html", line: inHtml + 1 } : { where: "css", line: Math.max(0, lineIn(content.css)) + 1 };
  };
  const here = content.files.map((f) => ({ name: f.name, size: library(f.asset) }));
  const missing = here
    .filter((f) => f.size === null)
    .map((f): LookProblem => ({
      severity: "error",
      ...placeOf(f.name),
      short: "File missing",
      text: `${f.name} isn't in your media library any more. Add it again with "Picture or font…".`,
    }));
  const large = tooManyPixels(here);
  const problems = large
    ? [...missing, { severity: kept ? "warning" : "error", ...placeOf(large.name), short: "Pictures too large", text: large.text } as const]
    : missing;
  if (problems.length === 0) return answer;
  return {
    ...answer,
    ok: answer.ok && problems.every((p) => p.severity !== "error"),
    problems: [...problems, ...answer.problems].slice(0, MOST_LOOK_PROBLEMS),
  };
}
