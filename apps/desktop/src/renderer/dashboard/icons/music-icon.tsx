/**
 * The Music icon (D-63): three bars that move while something plays, in a ring that fills as the song goes. Its corner
 * says when only the streamer hears it, or when it isn't reaching the stream. With nothing playing it is the plain icon.
 * Still when less motion is asked for (rail.css).
 */
import type { ReactElement } from "react";
import type { MusicStateView } from "@showsteward/protocol";
import { Icon } from "@showsteward/ui";
import { useNow } from "../../connections/use-now.js";
import { songPercent, type MusicLook } from "./icons-format.js";

export function MusicIcon({ state, look }: { state: MusicStateView | null; look: MusicLook }): ReactElement {
  // The ring moves on by itself, and nothing but this small drawing is drawn again for it.
  const now = useNow(look.mark === "playing" ? 1_000 : null);
  if (look.mark === "none" || !state) return <Icon name="music" />;
  const gone = songPercent(state, Math.max(now, state.at));
  return (
    <span className="rail-music" data-mark={look.mark} data-badge={look.badge ?? undefined} aria-hidden="true">
      <svg className="rail-music-ring" viewBox="0 0 36 36">
        <circle cx="18" cy="18" r="16.2" />
        {gone > 0 && <circle cx="18" cy="18" r="16.2" pathLength="100" strokeDasharray={`${gone} 100`} />}
      </svg>
      {look.mark === "paused" ? (
        <Icon name="pause" size="sm" />
      ) : (
        <span className="rail-music-bars">
          <i />
          <i />
          <i />
        </span>
      )}
      {look.badge && (
        <span className="rail-music-badge">
          <Icon name={look.badge === "me" ? "headphones" : "alert"} size="sm" />
        </span>
      )}
    </span>
  );
}
