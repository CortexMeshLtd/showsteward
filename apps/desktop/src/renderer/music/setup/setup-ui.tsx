/** What the music set-up screens share: their addresses, and what shows before anything is known. */
import type { ReactElement } from "react";
import { Banner, Button, Icon } from "@showsteward/ui";
import type { Live } from "../live.js";

/** The music pages (part E's routes). */
export const MUSIC_ROUTES = {
  library: "#music",
  web: "#music/web",
  plex: "#music/plex",
  connectPlex: "#music/connect-plex",
  sources: "#music/sources",
  settings: "#music/settings",
  routing: "#music/routing",
} as const;

export const go = (route: string): void => {
  location.hash = route;
};

/** While nothing is known yet: a quiet line, or why it could not be read with a way to try again. */
export function NotYet({ what, live }: { what: string; live: Omit<Live<unknown>, "put"> }): ReactElement | null {
  if (live.value !== null) return null;
  if (live.problem && live.connected)
    return (
      <div role="alert">
        <Banner
          tone="bad"
          title={`${what} could not be read`}
          text={live.problem}
          asWritten
          actions={<Button label="Try again" size="sm" onClick={() => void live.refresh()} />}
        />
      </div>
    );
  return (
    <p className="muted" role="status">
      <Icon name="clock" size="sm" /> {live.connected ? "One moment…" : "Waiting for the background service."}
    </p>
  );
}
