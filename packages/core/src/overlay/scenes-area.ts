/**
 * The OBS scenes last seen and whether the overlay was in each, in the `overlay-scenes` settings area:
 * S-O20's list while OBS is closed ("These are the scenes ShowSteward last saw"), and the scenes still
 * to be given the overlay when OBS next connects. About the OBS on this PC, so it never travels in a
 * set-up file (protocol's NEVER_EXPORTED).
 */
import { parseOverlayScenesSeen, type OverlayScenesSeen } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

export const overlayScenesArea = defineArea<OverlayScenesSeen>({
  name: "overlay-scenes",
  version: 1,
  defaults: {
    seen: [],
    addTo: [],
    placed: [],
    pending: [],
    made: [],
    retired: [],
    retiredBlank: [],
    leftOut: [],
    bothKept: [],
    takenOut: [],
    asleep: [],
    collection: null,
    collections: [],
    behind: false,
  },
  parse(data) {
    const parsed = parseOverlayScenesSeen(data);
    if (!parsed.ok) throw new Error(parsed.error);
    return parsed.value;
  },
});
