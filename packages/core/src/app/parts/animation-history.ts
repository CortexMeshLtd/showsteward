/** S-O87: what the HTML editor of an animation of the streamer's own keeps between visits, beside the library's folder. */
import path from "node:path";
import { createAnimationHistory } from "../../animation-history/index.js";
import type { AnimationDraft } from "@showsteward/protocol";
import type { AnimationLibrary } from "../../animations/index.js";
import type { AssetStore } from "../../assets/index.js";
import type { SettingsFileSystem } from "../../settings/index.js";
import type { Shared } from "./shared.js";

export function assembleAnimationHistory(
  { deps, logger, steps, cleanups }: Pick<Shared, "deps" | "logger" | "steps" | "cleanups">,
  { library, assets, fs }: { library: AnimationLibrary; assets: Pick<AssetStore, "addUsageSource">; fs: SettingsFileSystem },
) {
  const history = createAnimationHistory({ dir: path.join(deps.dataRoot, "animation-history"), fs, library, logger });
  // After the library's own: a file the animation itself has is said once, by its name.
  assets.addUsageSource(() => history.assetUses());
  return {
    handlers: {
      "animationHistory.get": ({ id }: { id: string }) => history.get(id),
      "animationHistory.keepDraft": async ({ id, draft }: { id: string; draft: AnimationDraft | null }) => {
        await history.keepDraft(id, draft);
        return {};
      },
      "animationHistory.version": ({ id, number }: { id: string; number: number }) => history.version(id, number),
    },
    /** Once the library is open. */
    start: (): Promise<unknown> => steps.start("Earlier versions of your animations", () => cleanups.push(history.start())),
  };
}
