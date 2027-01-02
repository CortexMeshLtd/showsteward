/**
 * Every warning there is now, red first and in D-18's order: OBS's own, the Core's (D-45), the overlay in the scene on
 * air (decision record 61) and the music in OBS (decision record 3). The one list for the dashboard's strip and for
 * compact mode, so what one warns about the other does too. Pure.
 */
import type { MusicRouting, MusicStateView, ObsWindowState, OverlayLayoutsState, WarningsState } from "@showsteward/protocol";
import { musicWarnings } from "../dashboard/music-format.js";
import { overlayWarning } from "../dashboard/overlay-scene-format.js";
import { inOrder, visibleWarnings, type WarningCode, type WarningLook } from "../status/stream-warnings.js";
import { ownWarningLooks } from "./warnings-format.js";

export interface WarningFacts {
  obs: ObsWindowState | null;
  /** OBS's own that were put away. */
  dismissed: ReadonlySet<WarningCode>;
  own: WarningsState | null;
  layouts: OverlayLayoutsState | null;
  routing: MusicRouting | null;
  music: MusicStateView | null;
}

export function allWarnings({ obs, dismissed, own, layouts, routing, music }: WarningFacts): WarningLook[] {
  const overlay = overlayWarning(layouts);
  return inOrder([...visibleWarnings(obs, dismissed, own?.off), ...ownWarningLooks(own), ...(overlay ? [overlay] : []), ...musicWarnings(routing, music)]);
}
