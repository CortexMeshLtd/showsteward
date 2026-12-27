/**
 * Shield mode in the chat panel (mock-up D-34, decision record 40): the Shield button in the
 * header, the red "on" bar under it, and the banner when turning it on or off did not work. One
 * click turns it on at once, with no check first, because it is for emergencies. What shield mode
 * does is set on Twitch. The Core follows Twitch (`shield.state`), so when a mod turns it on
 * elsewhere the button and the bar follow.
 */
import type { ReactElement } from "react";
import type { ShieldModeState } from "@showsteward/protocol";
import { Banner, Button, Icon } from "@showsteward/ui";
import { shieldBarWho, shieldButtonLook } from "./chat-format.js";

/** The Shield button in each state (D-34 "The button in each state"). */
export function ShieldButton({
  state,
  disabled,
  short = false,
  onToggle,
}: {
  state: ShieldModeState | null;
  disabled: boolean;
  /** The header is short of room: the icon alone, its name for screen readers and in a tip (UX-009). */
  short?: boolean;
  onToggle: (on: boolean) => void;
}): ReactElement {
  const look = shieldButtonLook(state);
  if (look === "on")
    return (
      <button
        type="button"
        className="chip bad chat-shield-on"
        title="Shield mode is on. Click to turn it off."
        aria-label="Shield mode on. Turn it off."
        disabled={disabled}
        onClick={() => onToggle(false)}
      >
        <Icon name="shield" size="sm" /> Shield mode on
      </button>
    );
  if (look === "turning-on" || look === "turning-off") {
    const words = look === "turning-on" ? "Turning on…" : "Turning off…";
    return <Button variant="ghost" size="sm" icon="refresh" label={words} iconOnly={short} title={short ? words : undefined} disabled />;
  }
  return (
    <Button
      variant="ghost"
      size="sm"
      icon="shield"
      label="Shield"
      iconOnly={short}
      title="Turn on shield mode"
      disabled={disabled}
      onClick={() => onToggle(true)}
    />
  );
}

/**
 * The red bar under the header while shield mode is on: who turned it on and when, and Turn off.
 * `panic`: "turned on by the panic button at 21:04" (D-38). While shield mode is on the header has no
 * Shield button (the bar, or its chip in the strip, says it is on: UX-012), so Turn off is here then too,
 * beside the panic bar's Undo.
 */
export function ShieldBar({
  state,
  panic = null,
  disabled,
  onOff,
}: {
  state: ShieldModeState;
  panic?: string | null;
  disabled: boolean;
  onOff: () => void;
}): ReactElement {
  return (
    <div className="chat-shieldbar" role="status">
      <Icon name="shield" size="sm" />
      <div className="grow">
        <b>Shield mode is on</b> <span className="muted">· {panic ?? shieldBarWho(state)}</span>
        <div className="small muted">Twitch is using the shield mode settings you chose on Twitch.</div>
      </div>
      <Button size="sm" label={state.changing === "off" ? "Turning off…" : "Turn off"} busy={state.changing === "off"} disabled={disabled} onClick={onOff} />
    </div>
  );
}

/** "Couldn't turn on shield mode": chat is as it was; Try again, or Allow on Twitch when the permission is missing. */
export function ShieldProblem({
  failure,
  onRetry,
  onAllow,
}: {
  failure: NonNullable<ShieldModeState["failure"]>;
  onRetry: () => void;
  onAllow: (() => void) | null;
}): ReactElement {
  return (
    <Banner
      tone="bad"
      className="chat-shield-problem"
      title={`Couldn't turn ${failure.to} shield mode`}
      text={failure.reason}
      asWritten
      actions={onAllow ? <Button size="sm" label="Allow it on Twitch" onClick={onAllow} /> : <Button size="sm" label="Try again" onClick={onRetry} />}
    />
  );
}
