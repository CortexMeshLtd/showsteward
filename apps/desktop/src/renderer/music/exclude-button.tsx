/** "Exclude" (S-M18): the track that is playing never plays by itself again, and the next one starts. */
import { useLayoutEffect, useState, type ReactElement } from "react";
import type { MusicStateView, MusicTrack } from "@showsteward/protocol";
import { Button, useToaster } from "@showsteward/ui";
import { useMusicActions } from "./actions.js";
import { ExcludePress } from "./exclude-press.js";
import { excludable, trackKey } from "./music-format.js";

const WHAT = "never play this track again, and skip to the next one";

/** `icon`: the small form, beside the player's other buttons. `oneMessage`: there is room for one message with Undo at a time. */
export function ExcludeButton({
  state,
  connected,
  icon = false,
  oneMessage = false,
}: {
  state: MusicStateView | null;
  connected: boolean;
  icon?: boolean;
  oneMessage?: boolean;
}): ReactElement | null {
  const { exclude } = useMusicActions();
  const toaster = useToaster();
  const [presses] = useState(() => new ExcludePress<MusicTrack>(trackKey));
  const track = excludable(state);
  // Kept while the button is away between two tracks, so the second of two quick presses is known for what it is.
  const heardAt = state?.at;
  useLayoutEffect(() => presses.show(track, heardAt), [presses, track, heardAt]);
  if (!track) return null;

  const press = async (): Promise<void> => {
    const meant = presses.press();
    if (!meant) return;
    if ("tooSoon" in meant) {
      toaster.show({ kind: "info", title: "Nothing was excluded", text: `The track had only just changed. Press again to exclude ${meant.tooSoon.title}.` });
      return;
    }
    if (!(await exclude(meant.track, true, oneMessage))) presses.failed();
  };
  return (
    <Button
      label="Exclude"
      title={icon ? `Exclude: ${WHAT}` : `N${WHAT.slice(1)}`}
      icon="ban"
      iconOnly={icon}
      size="sm"
      variant="ghost"
      className="music-exclude"
      disabled={!connected}
      onPointerDown={() => presses.hold()}
      // A key held down is one press.
      onKeyDown={(event) => event.repeat && event.preventDefault()}
      onClick={() => void press()}
    />
  );
}
