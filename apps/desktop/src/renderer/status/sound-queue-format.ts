/**
 * Sounds in the alert queue (mock-up D-54, decision record 66). Sounds wait their turn in the Alerts lane with
 * follows and subs, so the queue row names a sound when it is playing ("Playing: tin_can_tom played #airhorn"),
 * counts it among those waiting, and the count opens "Waiting, in turn", with Take out on each waiting sound.
 * Pure: the Core's scheduler owns the queue and sends it on `queues.state`.
 *
 * How the Core marks a sound's play in the queue: its `eventType` is "sounds.play", its `ruleId` is
 * `sound-<soundId>`, its `ruleName` is `#<name>`, and its `label` is `#<name> · <viewer>`, with ", a reward"
 * added for a channel point redemption. Held sounds are counted under "sounds.play" in `heldCounts.byEventType`.
 */
import type { QueueItem, QueueLaneState, QueueReleaseResult, QueueState } from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";

/** A sound's play, as the Core names its event. */
export const SOUND_EVENT_TYPE = "sounds.play";
const SOUND_RULE_PREFIX = "sound-";
const REWARD_TAIL = ", a reward";
/** How many waiting plays "Waiting, in turn" lists; the rest are counted. */
export const WAITING_SHOWN = 10;

type PlayFacts = Pick<QueueItem, "ruleId" | "ruleName" | "eventType" | "label">;

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const isSoundPlay = (item: Pick<QueueItem, "ruleId" | "eventType">): boolean =>
  item.eventType === SOUND_EVENT_TYPE || item.ruleId.startsWith(SOUND_RULE_PREFIX);

/** A sound's play in parts: "#airhorn", who played it, and whether a channel point reward paid for it. Null for anything else. */
export interface SoundPlayParts {
  name: string;
  viewer: string | null;
  reward: boolean;
}

export function soundPlayParts(item: PlayFacts): SoundPlayParts | null {
  if (!isSoundPlay(item)) return null;
  const name = item.ruleName.startsWith("#") ? item.ruleName : `#${item.ruleName}`;
  const head = `${name} · `;
  let rest = item.label.startsWith(head) ? item.label.slice(head.length) : null;
  const reward = rest !== null && rest.endsWith(REWARD_TAIL);
  if (rest !== null && reward) rest = rest.slice(0, -REWARD_TAIL.length);
  return { name, viewer: rest?.trim() || null, reward };
}

/** What the queue row says is playing: "tin_can_tom played #airhorn" for a sound, the Core's label for anything else. */
export function playingWords(item: PlayFacts): string {
  const sound = soundPlayParts(item);
  if (!sound) return item.label;
  return sound.viewer ? `${sound.viewer} played ${sound.name}` : sound.name;
}

/** The alerts and sounds that wait in a lane. While held, the Core's held counts (sounds under "sounds.play"); else what is queued. */
export function waitingSplit(lane: QueueLaneState): { alerts: number; sounds: number } {
  if (lane.held) {
    const sounds = lane.heldCounts.byEventType[SOUND_EVENT_TYPE] ?? 0;
    return { alerts: Math.max(0, lane.heldCounts.total + lane.heldCounts.test + lane.heldPastLimit - sounds), sounds };
  }
  const sounds = lane.queued.filter(isSoundPlay).length;
  return { alerts: lane.queued.length - sounds, sounds };
}

/** What waits in the queue now, split: for Clear's toast ("Cleared 3: 1 alert and 2 sounds"). */
export function queuedSplit(lane: QueueLaneState | null): { alerts: number; sounds: number } {
  const sounds = lane?.queued.filter(isSoundPlay).length ?? 0;
  return { alerts: (lane?.queued.length ?? 0) - sounds, sounds };
}

/**
 * The count beside what is playing. While alerts are paused or held and a sound waits, what is held, split:
 * "4 held: 1 alert, 3 sounds" (D-54). Otherwise "3 waiting", sounds counted among them. Null when nothing waits.
 */
export function waitingWords(lane: QueueLaneState): string | null {
  const waiting = lane.queued.length;
  if (lane.paused || lane.held) {
    const { alerts, sounds } = waitingSplit(lane);
    if (sounds > 0)
      return alerts > 0
        ? `${alerts + sounds} held: ${count(alerts, "alert", "alerts")}, ${count(sounds, "sound", "sounds")}`
        : `${count(sounds, "sound", "sounds")} held`;
  }
  return waiting > 0 ? `${waiting} waiting` : null;
}

/** The icon of a play in "Waiting, in turn", from its event's type. */
export function playIcon(item: Pick<QueueItem, "ruleId" | "eventType">): IconName {
  if (isSoundPlay(item)) return "volume";
  const type = item.eventType;
  if (type.includes("follow")) return "heart";
  if (type.includes("gift") || type.includes("pay_it_forward")) return "gift";
  if (type.includes("sub")) return "star";
  if (type.includes("cheer") || type.includes("bits")) return "zap";
  if (type.includes("raid")) return "send";
  if (type.includes("hype")) return "bolt";
  if (type.includes("donation") || type.includes("tip")) return "dollar";
  if (type.includes("reward")) return "award";
  if (type.includes("command")) return "command";
  return "bell";
}

/** One line of "Waiting, in turn": the one playing first (▶), then each waiting one in turn. */
export interface WaitingRow {
  jobId: string;
  /** Its place, 1 next; null for one playing now. */
  place: number | null;
  icon: IconName;
  /** "#bonk" (bold) for a sound; else the first part of the Core's label ("Follow"). */
  name: string;
  bold: boolean;
  /** "· mossy_owl", "· Rookwood, a reward"; null when there is none. */
  who: string | null;
  /** On the right: "playing", "waiting for you", "next stream", "Test". */
  note: string | null;
  /** Take out, on a waiting sound. `paid`: what goes back ("50 Coins", "500 points"); null when nothing was paid. */
  takeOut: { title: string; sound: string; viewer: string | null; reward: boolean; paid: string | null } | null;
}

function rowOf(item: QueueItem, place: number | null, note: string | null): WaitingRow {
  const sound = soundPlayParts(item);
  if (sound) {
    const who = sound.viewer ? `· ${sound.viewer}${sound.reward ? ", a reward" : ""}` : sound.reward ? "· a reward" : null;
    return {
      jobId: item.jobId,
      place,
      icon: "volume",
      name: sound.name,
      bold: true,
      who,
      note,
      takeOut:
        place === null
          ? null
          : {
              title: sound.reward
                ? `Take ${sound.name} out and refund it`
                : item.paid
                  ? `Take ${sound.name} out and give back ${item.paid}`
                  : `Take ${sound.name} out`,
              sound: sound.name,
              viewer: sound.viewer,
              reward: sound.reward,
              paid: item.paid ?? null,
            },
    };
  }
  const at = item.label.indexOf(" · ");
  return {
    jobId: item.jobId,
    place,
    icon: playIcon(item),
    name: at > 0 ? item.label.slice(0, at) : item.label,
    bold: false,
    who: at > 0 ? `· ${item.label.slice(at + 3)}` : null,
    note,
    takeOut: null,
  };
}

const testNote = (item: Pick<QueueItem, "test" | "replay">): string | null => (item.replay ? "Replay" : item.test ? "Test" : null);

/** "Waiting, in turn" (D-54): what plays now, then what waits in order. `more`: waiting but not listed. */
export function waitingList(lane: QueueLaneState | null, shown = WAITING_SHOWN): { rows: WaitingRow[]; more: number } {
  if (!lane) return { rows: [], more: 0 };
  const playing = lane.running.map((item) => rowOf(item, null, "playing"));
  const queued = [...lane.queued].sort((a, b) => a.position - b.position);
  const waiting = queued
    .slice(0, shown)
    .map((item) => rowOf(item, item.position, item.awaitingApproval ? "waiting for you" : item.keptForNextStream ? "next stream" : testNote(item)));
  return { rows: [...playing, ...waiting], more: Math.max(0, queued.length - shown) };
}

/** The toast after Take out: what the Core answered (`taken` is how many it took out). */
export function takenOutText(takeOut: NonNullable<WaitingRow["takeOut"]>, taken: number): { done: boolean; title: string } {
  if (taken === 0) return { done: false, title: `${takeOut.sound} had already left the queue` };
  const whose = takeOut.viewer ? `${takeOut.viewer}'s` : "the";
  // D-54: "#drumroll taken out, and Rookwood's 500 points refunded". The amount, when the queue carried it.
  if (takeOut.reward) return { done: true, title: `${takeOut.sound} taken out, and ${whose} ${takeOut.paid ?? "points"} refunded` };
  if (takeOut.paid) return { done: true, title: `${takeOut.sound} taken out, and ${whose} ${takeOut.paid} given back` };
  return { done: true, title: `${takeOut.sound} taken out of the queue` };
}

/** The toast after Skip: "Skipped #airhorn" when the one playing was a sound. `playing`: what was playing when it was pressed. */
export function skippedText(skipped: number, playing: readonly PlayFacts[]): string {
  if (skipped === 0) return "Nothing was playing";
  const only = playing.length === 1 ? playing[0] : undefined;
  const sound = only ? soundPlayParts(only) : null;
  return sound ? `Skipped ${sound.name}` : "Skipped";
}

/** The toast after Replay: a sound goes back in the queue ("#airhorn queued again"); an alert is "Replaying …". */
export function replayedText(queue: QueueState | null, jobId: string, label: string): string {
  for (const lane of queue?.lanes ?? []) {
    const played = lane.recent.find((o) => o.jobId === jobId);
    const sound = played ? soundPlayParts(played) : null;
    if (sound) return `${sound.name} queued again`;
    if (played) break;
  }
  return `Replaying ${label}`;
}

/** Held sounds that "Catch up in one" drops: how many, while alerts are held and a catch-up can be played. */
export function heldSounds(lane: QueueLaneState): number {
  return lane.held ? (lane.heldCounts.byEventType[SOUND_EVENT_TYPE] ?? 0) : 0;
}

/**
 * D-28 with sounds held: what "Catch up in one" does to them, for the held strip, or (`inMenu`) under the menu's
 * "Catch up in one". Null when none is held.
 */
export function catchUpSoundsNote(sounds: number, inMenu = false): string | null {
  if (sounds === 0) return null;
  const them = sounds === 1 ? "it" : "them";
  return inMenu
    ? `The ${count(sounds, "held sound is", "held sounds are")} dropped, and points paid for ${them} go back.`
    : `"Catch up in one" drops the ${count(sounds, "held sound", "held sounds")}, and points paid for ${them} go back.`;
}

/** After a catch-up: the held sounds it dropped. Null when none were, or no catch-up was played. */
export function droppedSoundsText(result: Pick<QueueReleaseResult, "byEventType" | "caughtUp" | "summary">): string | null {
  const sounds = result.byEventType[SOUND_EVENT_TYPE] ?? 0;
  if (sounds === 0 || !result.summary || result.caughtUp === 0) return null;
  return `${count(sounds, "held sound", "held sounds")} ${sounds === 1 ? "wasn't" : "weren't"} played`;
}
