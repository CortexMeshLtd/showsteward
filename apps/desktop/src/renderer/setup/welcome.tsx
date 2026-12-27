/** Welcome to ShowSteward (mock-up W-01). */
import type { ReactElement } from "react";
import { Button, Chip, Icon } from "@showsteward/ui";
import { SetupFrame } from "./setup-frame.js";

/**
 * Two main choices (decision 67, the owner's change): Set up ShowSteward, or Restore a backup, which opens W-28 and,
 * after the restore, skips the rest of setup. `found`: where a backup was found in the usual places ("OneDrive"), for
 * the card's chip; null when none was.
 *
 * `onFrom`: when neither Firebot nor Intermission V1 was found on this PC, Set up ShowSteward skips "Coming from
 * another app?" (W-19), and this line offers it instead (decision 62, UX-118).
 */
export function Welcome({
  onStart,
  onLater,
  onFrom,
  onRestore,
  found,
}: {
  onStart: () => void;
  onLater: () => void;
  onFrom?: () => void;
  onRestore: () => void;
  found: string | null;
}): ReactElement {
  return (
    <SetupFrame
      step="none"
      centre
      heading={
        <span className="setup-welcome">
          <Icon name="sparkle" size="xl" />
          Welcome to ShowSteward
        </span>
      }
      lead="ShowSteward runs your Twitch chat, alerts, commands and music from one window, and puts them on your stream through OBS. It comes with ready-made themes and animations, so your stream looks finished from day one."
      left={<span className="where">Nothing is changed on Twitch or in OBS until you say so.</span>}
      primary={<Button label="Skip setup for now" variant="ghost" onClick={onLater} />}
    >
      <div className="row wrap setup-chips">
        <Chip icon="clock">About five minutes</Chip>
        <Chip icon="heart">All of it is free</Chip>
        <Chip icon="right">Skip any step and come back later</Chip>
      </div>
      <div className="from rb-start" role="group" aria-label="How to start">
        <button type="button" className="card pick col" data-testid="welcome-set-up" onClick={onStart}>
          <span className="row">
            <span className="logo si-logo-v1" aria-hidden="true">
              <Icon name="sparkle" />
            </span>
          </span>
          <b className="si-from-name">Set up ShowSteward</b>
          <span className="small muted">About five minutes, one step at a time.</span>
        </button>
        <button type="button" className="card pick col" data-testid="welcome-restore" onClick={onRestore}>
          <span className="row">
            <span className="logo rb-logo" aria-hidden="true">
              <Icon name="history" />
            </span>
            <span className="grow" />
            {found && (
              <span className="chip good">
                <Icon name="check" size="sm" /> Found in {found}
              </span>
            )}
          </span>
          <b className="si-from-name">Restore a backup</b>
          <span className="small muted">Everything from a ShowSteward backup, and you&apos;re straight in.</span>
        </button>
      </div>
      {onFrom && (
        <p className="small muted setup-from-line">
          Coming from Firebot or Intermission V1?{" "}
          <button type="button" className="linklike" onClick={onFrom}>
            Bring your settings first
          </button>
          .
        </p>
      )}
    </SetupFrame>
  );
}
