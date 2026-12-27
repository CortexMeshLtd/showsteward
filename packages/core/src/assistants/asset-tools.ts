/**
 * The assistants' tool for adding files to the media library (decision 79): pictures, moving pictures, videos, sounds and
 * fonts, for a theme, a widget's HTML, an animation or an alert. A picture the assistant drew itself (SVG, or the file's own
 * bytes) is added at once, as nothing uses it yet. A file on the streamer's PC, or one from the internet, waits for a yes on
 * the PC to a question that names every one of them, whatever "Ask me first" says. All of them go through the media
 * library's own import, with its checks, and no tool can read a file back.
 *
 * Nothing here uses tools.ts while it loads, as the two import each other.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { AssistantToolInput } from "@showsteward/protocol";
import { isFarAway } from "../obs-actions/index.js";
import { downloadProblem } from "./asset-download.js";
import { ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

export interface AssetsUndo {
  kind: "assets-remove";
  files: { id: string; name: string }[];
}
export const isAssetsUndo = (step: { readonly kind: string }): step is AssetsUndo => step.kind === "assets-remove";

type Incoming = AssistantToolInput<"add_assets">["files"][number];

const quote = (name: string): string => `"${name}"`;
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
/** As long as the question's words can be (assistantApprovalSchema). */
const WHY_MAX = 1000;

/** What is wrong with one before anything is asked or added. */
function problemOf({ name, file, url }: Incoming): string | null {
  if (url !== undefined) return downloadProblem(url);
  if (file === undefined) return null;
  if (!path.isAbsolute(file)) return `Give the whole path of ${quote(name)}, from the drive or the root.`;
  return isFarAway(file) ? `${quote(name)} is on another computer outside the streamer's network, which ShowSteward doesn't open.` : null;
}

function questionFor(files: readonly Incoming[]): { title: string; why: string } | null {
  const local = files.flatMap((f) => (f.file === undefined ? [] : [f.file]));
  const web = files.flatMap((f) => (f.url === undefined ? [] : [f.url]));
  if (local.length + web.length === 0) return null;
  const why = [
    ...(local.length > 0 ? [`It copies from this computer: ${local.join(", ")}.`] : []),
    ...(web.length > 0 ? [`It downloads from the internet: ${web.join(", ")}.`] : []),
    "Nothing is shown on stream by adding it.",
  ].join(" ");
  if (why.length > WHY_MAX) throw new ToolFailure("The question to the streamer has to name every file and address, and these don't fit. Add fewer at a time.");
  return { title: `Add ${plural(local.length + web.length, "file")} to your media library`, why };
}

export const ASSET_RUNNERS = {
  async add_assets({ files }: AssistantToolInput<"add_assets">, { call, ask, download }: ToolDeps): Promise<ToolOutput> {
    for (const file of files) {
      const problem = problemOf(file);
      if (problem) throw new ToolFailure(`${problem} Nothing was added.`);
    }
    if (files.some((f) => f.url !== undefined) && !download)
      throw new ToolFailure("Downloads are switched off in this copy of ShowSteward. Nothing was added.");
    const question = questionFor(files);
    if (question) {
      if (!ask) throw new ToolFailure("ShowSteward can't ask the streamer right now. Nothing was added.");
      await ask(question);
    }

    const results: { name: string; added: boolean; id?: string; [key: string]: unknown }[] = [];
    const made: AssetsUndo["files"] = [];
    const folder = await mkdtemp(path.join(tmpdir(), "showsteward-added-"));
    try {
      for (const [i, { name, svg, data, file, url }] of files.entries()) {
        try {
          const at = file ?? path.join(folder, String(i));
          if (svg !== undefined) await writeFile(at, svg);
          else if (data !== undefined) await writeFile(at, Buffer.from(data, "base64"));
          else if (url !== undefined) await download!(url, at);
          const result = await call("assets.import", { path: at, name });
          if (!result.added) {
            results.push({ name, added: false, reason: result.reason });
            continue;
          }
          const { id, name: called, kind, width, height } = result.asset;
          if (!result.duplicate) made.push({ id, name: called });
          results.push({
            name: called,
            added: true,
            id,
            kind,
            ...(width && height ? { size: `${width} x ${height}` } : {}),
            ...(result.duplicate ? { wasThereAlready: true } : {}),
            ...(result.warnings.length > 0 ? { warnings: result.warnings } : {}),
          });
        } catch (err) {
          results.push({ name, added: false, reason: err instanceof Error ? err.message : "It couldn't be added." });
        }
      }
    } finally {
      await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => undefined);
    }

    const there = results.filter((r) => r.added);
    const not = results.filter((r) => !r.added);
    return {
      data: { files: results },
      untrusted: true,
      ...(there.length === 0 ? { failed: true } : {}),
      title:
        there.length === 0
          ? "Could not add to the media library"
          : made.length === 0
            ? "Found the files in the media library already"
            : `Added ${made.length === 1 ? quote(made[0]!.name) : plural(made.length, "file")} to the media library`,
      detail:
        [made.length > 1 ? made.map((m) => m.name).join(", ") : null, ...not.map((r) => `${quote(r.name)} was not added: ${String(r.reason)}`)]
          .filter(Boolean)
          .join("; ") || null,
      change: made.length > 0,
      undo: made.length > 0 ? { kind: "assets-remove", files: made } : null,
    };
  },
} satisfies Record<string, (args: never, deps: ToolDeps) => Promise<ToolOutput>>;

/** Takes the files out again (S-26 "Undo"), all of them or none: one that is used by now stays. Returns the toast's words. */
export async function runAssetsUndo({ files }: AssetsUndo, call: CallCore): Promise<string> {
  const { assets } = await call("assets.list", {});
  const there = files.filter((f) => assets.some((a) => a.id === f.id));
  const used = assets.filter((a) => a.useCount > 0 && there.some((f) => f.id === a.id));
  if (used.length > 0)
    throw new ToolFailure(`${used.map((a) => quote(a.name)).join(", ")} ${used.length === 1 ? "is" : "are"} used now, so nothing was taken away.`);
  for (const { id } of there) {
    const removed = await call("assets.remove", { id });
    if (!removed.removed) throw new ToolFailure(removed.reason);
  }
  return there.length === 0 ? "Those files have already been deleted." : "Taken away again.";
}
