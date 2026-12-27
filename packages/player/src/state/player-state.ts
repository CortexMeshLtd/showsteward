/**
 * The player's state: the `state` of an overlay `state` message. The schema and types are
 * protocol's (`playerStateSchema` in packages/protocol/src/overlay-player.ts); this module adds the
 * name rule its widget registry uses.
 */
import { PLAYER_LIMITS } from "@showsteward/protocol";

export {
  parsePlayerState,
  type PlayerAudioState,
  type PlayerDuck,
  type PlayerLayout,
  type PlayerRegion,
  type PlayerState,
  type PlayerView,
  type PlayerWidget,
} from "@showsteward/protocol";

/** Protocol's PLAYER_LIMITS. */
export const LIMITS = PLAYER_LIMITS;

/** A lower-case word: widget types, view names and audio bus names (protocol's playerNameSchema). */
export const NAME = /^[a-z][a-z0-9-]{0,31}$/;
