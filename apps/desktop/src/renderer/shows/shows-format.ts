/**
 * The running order's words and sums (mock-ups D-41 to D-43, S-37, S-38): lengths, the clock of the
 * part under way, what each part does as chips, and what the questions say. The Core runs the show;
 * the windows count the time themselves from the times it gives.
 */
import {
  SHOW_STAY_MS,
  type ActionNode,
  type RunningShow,
  type Show,
  type ShowEntry,
  type ShowPart,
  type ShowQuestion,
  type ShowThing,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import { musicStepTitle } from "../rules/music-words.js";
import { durationWords, stepTitle, type RuleLabels } from "../rules/rule-words.js";
import { readTitleThing, thingGap } from "./show-things.js";

// ---------- where things are ----------

export const SHOWS_ROUTE = "#running-order";
export const CHECK_ROUTE = `${SHOWS_ROUTE}/check`;
export const showRoute = (show: string): string => `${SHOWS_ROUTE}/${show}`;
export const partRoute = (show: string, part: string): string => `${SHOWS_ROUTE}/${show}/${part}`;

/** #running-order/<show>/<part>, either of them left out. */
export function readShowsRoute(hash: string): { show: string | null; part: string | null } {
  const [, show, part] = /^#running-order(?:\/([^/]+)(?:\/([^/]+))?)?$/.exec(hash) ?? [];
  return { show: show && show !== "check" ? show : null, part: show && show !== "check" ? (part ?? null) : null };
}

// ---------- lengths ----------

const hoursAnd = (minutes: number): [number, number] => [Math.floor(minutes / 60), minutes % 60];
const some = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** "10 min", "2 h", "1 h 30 min". */
export function shortLength(minutes: number): string {
  const [h, m] = hoursAnd(minutes);
  return [h > 0 ? `${h} h` : "", m > 0 || h === 0 ? `${m} min` : ""].filter(Boolean).join(" ");
}

/** "10 minutes", "2 hours", "1 hour 30 minutes". */
export function longLength(minutes: number): string {
  const [h, m] = hoursAnd(minutes);
  return [h > 0 ? some(h, "hour") : "", m > 0 || h === 0 ? some(m, "minute") : ""].filter(Boolean).join(" ");
}

export const partsWords = (count: number): string => (count === 0 ? "No parts yet" : some(count, "part"));

/** A show's line on its card: "4 parts · 2 h 35 min". Parts without a length say nothing about the whole, so then it is "planned". */
export function showLine(show: Show): string {
  const planned = show.parts.reduce((sum, p) => sum + (p.minutes ?? 0), 0);
  if (planned === 0) return partsWords(show.parts.length);
  const all = show.parts.every((p) => p.minutes !== null);
  return `${partsWords(show.parts.length)} · ${shortLength(planned)}${all ? "" : " planned"}`;
}

/** A part's length on S-37, and what happens when it is over. */
export function partLength(part: ShowPart, last: boolean): { text: string; then: string } {
  return {
    text: part.minutes === null ? "No length" : longLength(part.minutes),
    then: last ? "the last part" : part.movesOn ? "moves on by itself" : "waits for Next",
  };
}

// ---------- the part under way ----------

const SECOND = 1_000;

/** "12:40", "1:59:48", "0:05". */
export function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / SECOND));
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export interface PartClock {
  /** "12:40", "+4:10". */
  text: string;
  /** "left of 20 min", "over 20 min". */
  under: string;
  over: boolean;
  /** 0 to 100, how much of it has gone. */
  percent: number;
}

/** The clock of a part that started at `startedAt`; null when it has no length. A PC clock that was put back never shows more than the whole length. */
export function partClock(part: ShowPart, startedAt: number, now: number): PartClock | null {
  if (part.minutes === null) return null;
  const whole = part.minutes * 60_000;
  const gone = Math.max(0, now - startedAt);
  // Whole seconds, so the two ends agree: 0:00 shows for the last second, then +0:01.
  const left = Math.ceil((whole - gone) / SECOND) * SECOND;
  const over = left < 0;
  return {
    text: over ? `+${clock(-left)}` : clock(left),
    under: `${over ? "over" : "left of"} ${shortLength(part.minutes)}`,
    over,
    percent: Math.min(100, Math.round((gone / whole) * 100)),
  };
}

export interface RunningView {
  show: Show;
  part: ShowPart;
  /** 0 is the first. */
  at: number;
  next: ShowPart | null;
  previous: ShowPart | null;
  clock: PartClock | null;
  /** "Part 2 of 4". */
  where: string;
  /** "Moves on to Chat by itself", for the last minute before it does. */
  movesOnTo: string | null;
}

/** The show that is running, as it is now. Null when the Core's show and what is running don't fit together (they do a moment later). */
export function runningView(entries: readonly ShowEntry[], running: RunningShow, now: number): RunningView | null {
  const show = entries.find((e) => e.show.id === running.show)?.show;
  const at = show?.parts.findIndex((p) => p.id === running.part) ?? -1;
  const part = show?.parts[at];
  if (!show || !part) return null;
  const next = show.parts[at + 1] ?? null;
  const soon = running.movesAt !== null && running.movesAt - now <= SHOW_STAY_MS;
  return {
    show,
    part,
    at,
    next,
    previous: show.parts[at - 1] ?? null,
    clock: partClock(part, running.partStartedAt, now),
    where: `Part ${at + 1} of ${show.parts.length}`,
    movesOnTo: soon && next ? `Moves on to ${next.name} by itself` : null,
  };
}

/** How often the clock is worth drawing: each second while there is one, else never. */
export const tickMs = (view: Pick<RunningView, "clock"> | null): number | null => (view?.clock ? SECOND : null);

/** What a screen reader hears when the part changes: "Now in Chat, part 2 of 4." Never the seconds. */
export function spokenPart(view: RunningView): string {
  const length = view.part.minutes === null ? "" : ` Planned for ${longLength(view.part.minutes)}.`;
  return `Now in ${view.part.name}, ${view.where.toLowerCase()}.${length}`;
}

/** The same for the last minute. `stayHere`: the button is there to press. */
export const spokenMove = (movesOnTo: string, stayHere: boolean): string => `${movesOnTo} within a minute.${stayHere ? ' "Stay here" is on the panel.' : ""}`;

export type PartLook = "was" | "now" | "later";

/** How a part looks in the list during the show. */
export const partLook = (part: ShowPart, running: RunningShow): PartLook =>
  part.id === running.part ? "now" : running.been.includes(part.id) ? "was" : "later";

/**
 * UX-047: during the show the parts done before the one under way fold into one row, so what is still to come is in
 * view: "6 parts done · Starting soon to Break". `ids`: the parts it holds, in their order. Null when there are none.
 * A done part after the one under way (after Back) keeps its own row, where it is.
 */
export function doneFold(parts: readonly ShowPart[], running: RunningShow): { ids: string[]; text: string } | null {
  const at = parts.findIndex((p) => p.id === running.part);
  const done = parts.slice(0, Math.max(0, at)).filter((p) => partLook(p, running) === "was");
  if (done.length === 0) return null;
  const first = done[0]!.name;
  const last = done.at(-1)!.name;
  return { ids: done.map((p) => p.id), text: `${some(done.length, "part")} done · ${done.length === 1 ? first : `${first} to ${last}`}` };
}

// ---------- what a part does, as chips (S-37) ----------

export interface ThingChip {
  key: string;
  icon: IconName;
  text: string;
  warn?: boolean;
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const MUSIC_CHIPS: Readonly<Record<string, string>> = {
  lower: "Music lower",
  raise: "Music back up",
  pause: "Pause the music",
  play: "Play the music",
  toggle: "Play or pause the music",
  next: "Next track",
  exclude: "Exclude the track",
};

function thingChips(thing: ShowThing, labels: RuleLabels): Omit<ThingChip, "key">[] {
  const { action } = thing;
  const titled = readTitleThing(action);
  if (titled)
    return [
      ...(titled.title ? [{ icon: "edit" as const, text: `Title: ${titled.title}` }] : []),
      ...(titled.category ? [{ icon: "edit" as const, text: `Category: ${titled.category}` }] : []),
    ];
  if (action.type === "action") {
    const p = action.params;
    switch (action.action) {
      case "obs.switch-scene":
        return [{ icon: "tv", text: str(p.scene) || "Switch scene" }];
      case "chat.send":
        return [{ icon: "chat", text: "Message" }];
      case "music.play": {
        const name = str(p.playlist) ? labels.playlistName?.(str(p.playlist)) : undefined;
        return [{ icon: "music", text: name ? `Playlist: ${name}` : (musicStepTitle(action, labels.playlistName) ?? "Music") }];
      }
      case "music.control":
        return [
          { icon: "music", text: p.do === "volume" ? `Music at ${typeof p.percent === "number" ? p.percent : "?"}%` : (MUSIC_CHIPS[str(p.do)] ?? "Music") },
        ];
      case "rule.run": {
        const name = labels.ruleName(str(p.rule));
        return [{ icon: "zap", text: name ? `Run ${name}` : "Run a command or a rule" }];
      }
    }
  }
  return [{ icon: action.type === "wait" ? "clock" : "zap", text: stepTitle(action, labels) }];
}

export const missingSceneText = (scene: string): string => `No scene "${scene}" in OBS now`;

/** What a part does, one chip for each thing; a scene that has gone says so in its place, and so does something not finished yet. */
export function partChips(part: ShowPart, labels: RuleLabels, missing: readonly string[]): ThingChip[] {
  return part.things.flatMap((thing) => {
    if (thingGap(thing.action) !== null)
      return [{ key: thing.id, icon: "alert" as const, text: `Not finished: ${thingName(thing.action, labels)}`, warn: true }];
    const scene = sceneOf(thing);
    if (scene !== null && missing.includes(scene)) return [{ key: thing.id, icon: "alert" as const, text: missingSceneText(scene), warn: true }];
    return thingChips(thing, labels).map((chip, i) => ({ ...chip, key: `${thing.id}-${i}` }));
  });
}

export const sceneOf = (thing: ShowThing): string | null =>
  thing.action.type === "action" && thing.action.action === "obs.switch-scene" ? str(thing.action.params.scene) : null;

/** A thing's name on S-38: the four it has rows of its own for, else the rule editor's words. */
export function thingName(action: ShowThing["action"], labels: RuleLabels): string {
  if (readTitleThing(action)) return "Title and category";
  if (action.type === "action")
    switch (action.action) {
      case "obs.switch-scene":
        return "Switch scene";
      case "music.play":
      case "music.control":
        return "Music";
      case "chat.send":
        return "Send a message in chat";
    }
  if (action.type === "wait") return "Wait a moment";
  return stepTitle(action, labels);
}

/** Every step inside a group, groups in groups counted by what they hold. */
function stepsInside(node: ActionNode): number {
  switch (node.type) {
    case "sequence":
      return node.steps.reduce((n, s) => n + stepsInside(s), 0);
    case "parallel":
      return node.branches.reduce((n, s) => n + stepsInside(s), 0);
    case "random":
      return node.choices.reduce((n, c) => n + stepsInside(c.action), 0);
    case "first":
      return node.cases.reduce((n, c) => n + stepsInside(c.action), 0) + (node.otherwise ? stepsInside(node.otherwise) : 0);
    case "action":
    case "wait":
    case "set":
      return 1;
  }
}

/**
 * What a closed "Settings" fold says is set (S-38, UX-019): what the row's name and line don't
 * already say, such as how long something shown stays. Null when there is nothing more to say.
 */
export function foldSummary(action: ShowThing["action"]): string | null {
  if (action.type === "sequence" || action.type === "parallel" || action.type === "random" || action.type === "first") {
    const n = stepsInside(action);
    return n === 0 ? "Nothing in it yet" : `${some(n, "step")} in it`;
  }
  if (action.type !== "action") return null;
  const p = action.params;
  const forMs = typeof p.forMs === "number" && p.forMs > 0 ? p.forMs : null;
  const lasting = (to: unknown): string | null => {
    if (to === "toggle") return "The other way round from now, until a part changes it";
    const on = to === "on" || to === true;
    if (forMs !== null) return `${on ? "Shown" : "Hidden"} for ${durationWords(forMs / 1000)}, then back`;
    return on ? "Stays on until a part hides it" : "Stays hidden until a part shows it";
  };
  switch (action.action) {
    case "overlay.widget.show":
    case "counter.show":
    case "overlay.emote-wall":
      return typeof p.to === "string" ? lasting(p.to) : null;
    case "obs.set-source-visible":
      return lasting(p.visible !== false);
    case "obs.set-muted":
      return p.muted === false ? "Stays unmuted until a part mutes it" : "Stays muted until a part unmutes it";
    case "overlay.animation":
    case "sound.play":
      return p.wait === false ? "Carries on without waiting for it" : "The next thing waits for it to finish";
    default:
      return null;
  }
}

// ---------- the questions (D-43) ----------

export interface QuestionWords {
  title: string;
  /** Null for "Not quite ready", which shows the check's lines. */
  body: string | null;
  no: string;
  /** The middle answer: "Start the show, not the stream". */
  only: string | null;
  yes: string;
  danger?: boolean;
}

export function questionWords(q: ShowQuestion): QuestionWords {
  switch (q.kind) {
    case "not-ready":
      return { title: "Not quite ready", body: null, no: "Not now", only: null, yes: "Start anyway" };
    case "go-live": {
      const does = q.scene ? `ShowSteward switches OBS to "${q.scene}", then presses Start Streaming.` : "ShowSteward presses Start Streaming in OBS.";
      const as = q.title ? ` as "${q.title}"` : "";
      const where = q.category ? ` in ${q.category}` : "";
      const live = as || where ? ` You will be live${as}${as && where ? "," : ""}${where}.` : "";
      return { title: "Go live on Twitch now?", body: `${does}${live}`, no: "Not now", only: "Start the show, not the stream", yes: "Go live" };
    }
    case "end-stream": {
      const watching =
        q.viewers === null ? "You are live." : `You are live with ${q.viewers.toLocaleString("en-GB")} ${q.viewers === 1 ? "viewer" : "viewers"}.`;
      return {
        title: "End the stream as well?",
        body: `${watching} Ending the stream presses Stop Streaming in OBS.`,
        no: "Keep going",
        only: "End the show only",
        yes: "End the stream",
        danger: true,
      };
    }
    case "end-early":
      return {
        title: "End the show now?",
        body: `You are in ${q.part}${q.partsLeft > 0 ? `, with ${some(q.partsLeft, "part")} to go` : ""}. Your stream, scene and music stay as they are.`,
        no: "Keep going",
        only: null,
        yes: "End show",
      };
  }
}
