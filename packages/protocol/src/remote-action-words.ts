/**
 * What a key says under its label while a press is on its way and once it has worked (K-02's feedback:
 * "Clip · Saving…", "Marker · Added"). One entry for every action, so a new action can't be added
 * without its words (lesson 27). Kept apart from the action list so the list itself stays as it is.
 *
 * A toggle's finished words follow which way it went: `on` is the way the action list lights it
 * (remoteActionLit: alerts paused, the mic muted, the widget showing, the whole overlay hidden).
 */
import type { RemoteActionId } from "./remote-actions.js";

export interface RemoteActionWords {
  /** While the press is on its way: "Saving…". */
  readonly pressing: string;
  /** Once it has worked: "Added". A toggle has one for each way. */
  readonly done: string | { readonly on: string; readonly off: string };
}

const press = (pressing: string, done: string): RemoteActionWords => ({ pressing, done });
const toggle = (pressing: string, on: string, off: string): RemoteActionWords => ({ pressing, done: { on, off } });

export const REMOTE_ACTION_WORDS: Readonly<Record<RemoteActionId, RemoteActionWords>> = {
  "panic.press": press("Starting…", "Panic on"),
  "panic.undo": press("Undoing…", "Undone"),
  "shows.next": press("Moving on…", "Next part"),
  "shows.back": press("Going back…", "Part before"),
  "shows.start-end": toggle("Sending…", "Started", "Ended"),
  "warnings.show": press("Opening…", "On the PC"),
  "warnings.quiet": press("Sending…", "Quiet for 30m"),
  "alerts.pause": toggle("Sending…", "Paused", "Playing"),
  "alerts.skip": press("Skipping…", "Skipped"),
  "alerts.replay": press("Sending…", "Replaying"),
  "alerts.mute-sounds": toggle("Sending…", "Muted", "Sounds on"),
  "alerts.hold": toggle("Sending…", "Held", "Let go"),
  "music.play-pause": toggle("Sending…", "Playing", "Paused"),
  "music.next": press("Skipping…", "Next track"),
  "music.previous": press("Going back…", "Track before"),
  "music.exclude": press("Excluding…", "Excluded"),
  "music.volume-up": press("Sending…", "Louder"),
  "music.volume-down": press("Sending…", "Quieter"),
  "music.stream-volume": press("Sending…", "Set"),
  "music.listen-volume": press("Sending…", "Set"),
  "music.mute": toggle("Sending…", "Muted", "Back on"),
  "music.lower": press("Lowering…", "Lowered"),
  "music.playlist": press("Starting…", "Playing"),
  "mixer.volume": press("Sending…", "Set"),
  "mixer.louder": press("Sending…", "Louder"),
  "mixer.quieter": press("Sending…", "Quieter"),
  "mixer.mute": toggle("Sending…", "Muted", "Back on"),
  "mixer.ears-volume": press("Sending…", "Set"),
  "mixer.ears-louder": press("Sending…", "Louder"),
  "mixer.ears-quieter": press("Sending…", "Quieter"),
  "mixer.ears-mute": toggle("Sending…", "Muted", "Back on"),
  "commands.run": press("Running…", "Ran"),
  "effects.play": press("Starting…", "Playing"),
  "rules.run": press("Running…", "Ran"),
  "overlay.widget": toggle("Sending…", "Shown", "Hidden"),
  "overlay.whole": toggle("Sending…", "Hidden", "Shown"),
  "overlay.game": press("Switching…", "On stream"),
  "obs.scene": press("Switching…", "Live now"),
  "obs.mic": toggle("Sending…", "Muted", "Mic on"),
  "obs.filter": toggle("Sending…", "On", "Off"),
  "obs.record": toggle("Sending…", "Recording", "Stopped"),
  "obs.chapter": press("Adding…", "Added"),
  "obs.replay": press("Saving…", "Asked for"),
  "twitch.ad": press("Starting…", "Ad running"),
  "twitch.snooze-ad": press("Snoozing…", "Snoozed"),
  "twitch.clip": press("Saving…", "Asked for"),
  "twitch.marker": press("Adding…", "Added"),
  "twitch.shoutout-raider": press("Sending…", "Sent"),
  "twitch.welcome-raid": press("Sending…", "Welcomed"),
  "chat.slow": toggle("Sending…", "On", "Off"),
  "chat.followers-only": toggle("Sending…", "On", "Off"),
  "chat.subs-only": toggle("Sending…", "On", "Off"),
  "chat.emotes-only": toggle("Sending…", "On", "Off"),
  "chat.unique": toggle("Sending…", "On", "Off"),
  "chat.hide-highlight": press("Hiding…", "Hidden"),
  "polls.start": press("Starting…", "Started"),
  "polls.end": press("Ending…", "Ended"),
  "predictions.start": press("Starting…", "Started"),
  "predictions.lock": press("Locking…", "Locked"),
  "shield.toggle": toggle("Sending…", "On", "Off"),
  "read-aloud.skip": press("Skipping…", "Skipped"),
  "read-aloud.pause": toggle("Sending…", "Paused", "Resumed"),
  "counters.add": press("Adding…", "Added"),
  "counters.subtract": press("Taking away…", "Taken away"),
  "counters.set": press("Setting…", "Set"),
  "counters.reset": press("Resetting…", "Reset"),
  "wheels.spin": press("Sending…", "Spinning"),
  "giveaways.run": press("Opening…", "Open"),
  "giveaways.close": press("Closing…", "Closed"),
  "giveaways.draw": press("Drawing…", "Drawn"),
  "giveaways.accept": press("Accepting…", "Accepted"),
  "giveaways.redraw": press("Drawing…", "Drawn again"),
  "giveaways.pick": press("Picking…", "Picked"),
  "giveaways.raffle": press("Starting…", "Started"),
  "windows.dashboard": press("Opening…", "Done"),
  "windows.compact": press("Switching…", "Done"),
};

/**
 * A key's words for one press. `on`: the way a toggle was asked to go (the call's `on`), or the way it is lit
 * now when a press flips it; null when that isn't known, and then a toggle says only "Done".
 */
export function pressWords(action: RemoteActionId, on: boolean | null): { pressing: string; done: string } {
  const words = REMOTE_ACTION_WORDS[action];
  if (typeof words.done === "string") return { pressing: words.pressing, done: words.done };
  return { pressing: words.pressing, done: on === null ? "Done" : on ? words.done.on : words.done.off };
}
