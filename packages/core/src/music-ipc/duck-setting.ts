/**
 * "Lower the music while an alert plays" was a Queues setting (S-18) before it became a music
 * setting (S-M12, decision record 50). A choice saved there, or brought back by an old profile or
 * backup, is moved across once, and taken out of the Queues settings.
 */
import type { Music } from "../music/index.js";
import type { Logger } from "../ports/index.js";
import { schedulerArea } from "../scheduler/index.js";
import type { Settings } from "../settings/index.js";

/** After the settings are open and the player has started. Returns a function that stops watching for old values. */
export function moveDuckSetting(deps: {
  settings: Pick<Settings, "get" | "set" | "subscribe">;
  music: Pick<Music, "setPreferences">;
  logger: Logger;
}): () => void {
  const move = (): void => {
    const { duckMusicForAlerts: duck, ...rest } = deps.settings.get(schedulerArea);
    if (duck === undefined) return;
    deps.music.setPreferences({ duck });
    deps.settings
      .set(schedulerArea, rest)
      .catch((err: unknown) => deps.logger.child("music").warn("Could not tidy the old music setting out of the queue settings", { reason: String(err) }));
  };
  move();
  return deps.settings.subscribe(schedulerArea, move);
}
