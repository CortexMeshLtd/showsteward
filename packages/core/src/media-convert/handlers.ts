/**
 * Import jobs as windows see them (S-A04): `assets.importStart`, `assets.importCancel`,
 * `assets.importDismiss` and `assets.importJobs`, plus `assets.import` through the same queue so
 * a file added the older way is converted too. The jobs also go out on the `assets.imports` topic
 * (wired in app/core.ts). A file that cannot be added is a job outcome, never an error.
 *
 * Like `assets.import`, `assets.importStart` takes a path: only the window's main process should
 * send one, from a file dialog the streamer used; the store checks the file's content whatever the path.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { mediaImportSettingsSchema, type MediaImportSettings } from "@showsteward/protocol";
import type { ImportQueue } from "./import-queue.js";

export type ImportMethod = "assets.import" | "assets.importStart" | "assets.importCancel" | "assets.importDismiss" | "assets.importJobs";

/** S-A04's "Wait to convert videos while I am live", remembered. On by default. */
export const mediaImportArea = defineArea<MediaImportSettings>({
  name: "media-import",
  version: 1,
  defaults: { waitWhileLive: true },
  parse: (data) => mediaImportSettingsSchema.parse(data),
});

export function createImportHandlers(queue: ImportQueue): Pick<AppMethodHandlers, ImportMethod> {
  return {
    "assets.import": ({ path, name, streamSafety, forTheme }) =>
      queue.run({ path, ...(name !== undefined ? { name } : {}), ...(streamSafety ? { streamSafety } : {}), ...(forTheme ? { forTheme } : {}) }),
    "assets.importStart": ({ path, name, streamSafety, waitWhileLive }) => ({
      job: queue.start({
        path,
        ...(name !== undefined ? { name } : {}),
        ...(streamSafety ? { streamSafety } : {}),
        ...(waitWhileLive !== undefined ? { waitWhileLive } : {}),
      }),
    }),
    "assets.importCancel": ({ id }) => ({ cancelled: queue.cancel(id) }),
    "assets.importDismiss": ({ id }) => {
      queue.dismiss(id);
      return null;
    },
    "assets.importJobs": () => queue.state(),
  };
}
