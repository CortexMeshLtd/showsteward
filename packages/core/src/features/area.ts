/** Decision 85: the pages in the Studio's menu, in the `features` settings area. */
import { FEATURES, isFeature, type FeatureId } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export interface FeaturesSettings {
  /** null: never chosen, so everything is there. A copy from before there was a choice, and a backup from one, lose no page. */
  shown: FeatureId[] | null;
}

export const featuresArea = defineArea<FeaturesSettings>({
  name: "features",
  version: 1,
  defaults: { shown: null },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("the menu's pages must be an object");
    const { shown } = data as { shown?: unknown };
    if (!Array.isArray(shown)) return { shown: null };
    // A page that is gone (Queues, a tab of Alerts since decision 99) is dropped from a choice made with an older version.
    const known = new Set(shown.filter((id): id is FeatureId => typeof id === "string" && isFeature(id)));
    return { shown: FEATURES.filter((id) => known.has(id)) };
  },
});
