/**
 * The overlay page build being served: the id the page build script writes beside the page
 * (OVERLAY_PAGE_BUILD_FILE, {"build": "<id>"}). Sent to each page in its hello, so a page still
 * running older code in OBS after an update reloads itself (packages/player/src/page-reload.ts).
 *
 * Read again for each page that connects (a small file, and pages connect rarely), so a page
 * rebuilt while the Core runs is noticed too. Null when the file is missing or not a build id:
 * then no build is sent and pages never reload for it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { OVERLAY_PAGE_BUILD_FILE, overlayPageBuildSchema } from "@showsteward/protocol";

export function readPageBuild(pageDir: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(pageDir, OVERLAY_PAGE_BUILD_FILE), "utf8"));
    const build = (parsed as { build?: unknown } | null)?.build;
    return overlayPageBuildSchema.safeParse(build).success ? (build as string) : null;
  } catch {
    return null;
  }
}
