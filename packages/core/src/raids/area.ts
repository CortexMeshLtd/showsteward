import { raidsStoreSchema, type RaidsStore } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/**
 * Raiding out (D-11 to D-13): each channel's favourites and raids sent, and the raid whose countdown runs. Other
 * streamers' names and one channel's raids: never exported (protocol NEVER_EXPORTED) and left out of support
 * bundles (BUNDLE_LEFT_OUT).
 */
export const raidsArea = defineArea<RaidsStore>({
  name: "raids",
  version: 1,
  defaults: { favourites: [], history: [], pending: null },
  parse: (data) => raidsStoreSchema.parse(data),
});
