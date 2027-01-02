/**
 * The words and choices of Sounds (S-56 to S-59, S-56-moved, and the Sounds parts of S-09, S-12, S-13 and S-14;
 * decision record 66). Pure, so it is tested alone; the screens are sounds-view.tsx, sound-editor.tsx,
 * sounds-settings.tsx, starter-sounds.tsx and sounds-links.tsx.
 */
import {
  BUILT_IN_SOUNDS,
  SOUND_ALERT_PLACES,
  SOUND_NAME,
  SOUND_REWARD_COST,
  SOUND_STARTER_GROUPS,
  SOUNDS_LIMITS,
  soundRewardTitle,
  type ActionNode,
  type Sound,
  type SoundAlertPlace,
  type SoundFileFacts,
  type SoundInput,
  type SoundsMoved,
  type SoundsSettings,
  type SoundStarter,
  type SoundStarterGroup,
  type SoundView,
} from "@showsteward/protocol";
import { possessive } from "../overlays/layouts-format.js";

// ---------------------------------------------------------------- routes

/**
 * Sounds' routes:
 *   #sounds            the list (S-56)
 *   #sounds/settings   its Settings tab (S-58)
 *   #sounds/new        adding a sound (S-57): the file first, then the editor
 *   #sounds/<id>       one sound in the editor (S-57)
 */
export type SoundsPage = { page: "list" } | { page: "settings" } | { page: "new" } | { page: "edit"; id: string };

export function soundsPageOf(hash: string): SoundsPage {
  const part = hash.split("/")[1] ?? "";
  if (part === "settings") return { page: "settings" };
  if (part === "new") return { page: "new" };
  if (/^[a-z0-9]{6,32}$/.test(part)) return { page: "edit", id: part };
  return { page: "list" };
}

export const soundRoute = (id: string): string => `#sounds/${id}`;

// ---------------------------------------------------------------- numbers as words

/** "2.1 s", one decimal, as S-56 and S-57 draw lengths. */
export const secondsText = (ms: number): string => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/** A wait as S-56's Wait column words it: "30 s", "1 min", "1 min 30 s", "2 h", "None". */
export function waitWords(seconds: number): string {
  if (seconds <= 0) return "None";
  if (seconds < 60) return `${seconds} s`;
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`;
}

/** "21 of 80 characters". */
export const charactersLine = (text: string, max: number): string => `${text.length} of ${max} characters`;

const points = (n: number): string => n.toLocaleString("en-GB");

/** A box's whole number from `min` to `max`, or null. */
export function readCount(text: string, min: number, max: number): number | null {
  const plain = text.replace(/[,\s]/g, "");
  if (!/^\d+$/.test(plain)) return null;
  const n = Number(plain);
  return Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
}

/** Why a box's number can't be used, in the contract's words. */
export const countProblem = (what: string, min: number, max: number): string => `${what}: write a whole number from ${points(min)} to ${points(max)}.`;

// ---------------------------------------------------------------- one row of S-56

/** S-56 Kind: "Sound · 2.1 s", "Video · 4.5 s" (the file's length). */
export const kindCell = (sound: Pick<Sound, "kind" | "fileMs">): string => `${sound.kind === "video" ? "Video" : "Sound"} · ${secondsText(sound.fileMs)}`;

/** S-56 In chat: free, its points price, or not from chat at all. */
export function chatCell(sound: Pick<Sound, "chat" | "price">, currencyName: (id: string) => string): { text: string; dim: boolean; title?: string } {
  if (!sound.chat) return { text: "Not from chat", dim: true, title: "Played only by redeeming its reward" };
  if (sound.price.on) return { text: `${points(sound.price.amount)} ${currencyName(sound.price.currency)}`, dim: false };
  return { text: "Free", dim: false };
}

/** S-56 Channel point reward: its name and cost, or none. */
export const rewardCell = (sound: Pick<Sound, "reward">): { title: string; cost: string } | null =>
  sound.reward.on ? { title: sound.reward.title || soundRewardTitle(""), cost: points(sound.reward.cost) } : null;

/** The line under a sound's name: its file, "Starter sound", or "rimshot.mp3 · was !rimshot". */
export function fileLine(sound: Pick<Sound, "fileName" | "origin">): string {
  switch (sound.origin.kind) {
    case "starter":
      return "Starter sound";
    case "command":
      return `${sound.fileName} · was !${sound.origin.word}`;
    case "own":
      return sound.fileName;
  }
}

/** While it plays here: "Playing here · 1.2 of 3.0 s". */
export const playingLine = (atMs: number, partMs: number): string =>
  `Playing here · ${secondsText(Math.min(atMs, partMs)).replace(" s", "")} of ${secondsText(partMs)}`;

// ---------------------------------------------------------------- finding and ordering (S-56)

export const SOUND_FILTERS = ["all", "videos", "reward", "price", "off"] as const;
export type SoundFilter = (typeof SOUND_FILTERS)[number];
const FILTER_WORDS: Readonly<Record<SoundFilter, string>> = { all: "All", videos: "Videos", reward: "With a reward", price: "Cost points", off: "Off" };

export const SOUND_ORDERS = ["played", "az", "newest"] as const;
export type SoundOrder = (typeof SOUND_ORDERS)[number];
export const ORDER_LABELS: Readonly<Record<SoundOrder, string>> = { played: "Most played", az: "A to Z", newest: "Newest first" };
const ORDER_TAIL: Readonly<Record<SoundOrder, string>> = { played: "most played first", az: "A to Z", newest: "newest first" };

const inFilter = (v: SoundView, filter: SoundFilter): boolean => {
  switch (filter) {
    case "all":
      return true;
    case "videos":
      return v.sound.kind === "video";
    case "reward":
      return v.sound.reward.on;
    case "price":
      return v.sound.chat && v.sound.price.on;
    case "off":
      return !v.sound.on;
  }
};

/** "All 18", "Videos 3". */
export const filterLabel = (filter: SoundFilter, views: readonly SoundView[]): string =>
  `${FILTER_WORDS[filter]} ${views.filter((v) => inFilter(v, filter)).length}`;

/** What is typed in the search as a sound's name: "#Air" finds #airhorn. */
export const searchName = (search: string): string => search.trim().replace(/^#+/, "").toLowerCase();

export function visibleSounds(views: readonly SoundView[], { filter, search, order }: { filter: SoundFilter; search: string; order: SoundOrder }): SoundView[] {
  const find = searchName(search);
  const shown = views.filter((v) => inFilter(v, filter) && (!find || v.sound.name.includes(find)));
  const byName = (a: SoundView, b: SoundView): number => a.sound.name.localeCompare(b.sound.name, "en-GB");
  return shown.sort((a, b) => {
    if (order === "played") return b.plays - a.plays || byName(a, b);
    if (order === "newest") return b.sound.addedAt - a.sound.addedAt || byName(a, b);
    return byName(a, b);
  });
}

/** Under the table while not all are shown: "Showing 9 of 18, most played first." */
export const shownLine = (shown: number, of: number, order: SoundOrder): string => `Showing ${shown} of ${of}, ${ORDER_TAIL[order]}.`;

/** S-56's search that finds nothing: the name looked for, and whether "Add #yeet" can be offered. */
export function noneFound(search: string): { title: string; add: string | null } {
  const name = searchName(search);
  return { title: `No sound is called #${name}`, add: SOUND_NAME.test(name) ? name : null };
}

// ---------------------------------------------------------------- the page's states (S-56)

/** "Sounds are off": what does nothing, and how many rewards are paused. */
export function offText(views: readonly SoundView[]): string {
  const rewards = views.filter((v) => v.sound.reward.on && v.sound.reward.id !== null).length;
  const base = "A #name in chat does nothing and #sounds gets no answer.";
  if (rewards === 0) return base;
  if (rewards === 1) return `${base} The reward for one sound is paused on Twitch until you switch Sounds on again.`;
  return `${base} The ${rewards} rewards for sounds are paused on Twitch until you switch Sounds on again.`;
}

/** The question before deleting (S-56 and S-57). */
export function deleteQuestion(sound: Pick<Sound, "name" | "reward">): { title: string; body: string } {
  const title = `Delete #${sound.name}?`;
  if (sound.reward.on && sound.reward.id !== null)
    return {
      title,
      body: `Its channel point reward "${sound.reward.title}" is deleted from Twitch too. Viewers whose redemptions are still waiting get their points back. The file stays in your media library.`,
    };
  return { title, body: "The file stays in your media library." };
}

// ---------------------------------------------------------------- the moved commands (S-56-moved)

/** "3 commands that only played a sound are now sounds", and the line under it. */
export function movedWords(moved: SoundsMoved): { title: string; text: string } {
  const words = moved.moved.map((m) => `!${m.word}`);
  const n = words.length;
  if (n === 1)
    return {
      title: "1 command that only played a sound is now a sound",
      text: `Viewers type # instead of ! to play it. The command was removed, so ${words[0]} no longer answers.`,
    };
  const which = n === 2 ? `${words[0]} and ${words[1]}` : `${words[0]} and the others`;
  return {
    title: `${n} commands that only played a sound are now sounds`,
    text: `Viewers type # instead of ! to play them. The commands were removed, so ${which} no longer answer.`,
  };
}

// ---------------------------------------------------------------- a new sound (S-57)

/** The longest part a sound of this kind plays, ms. */
export const longestPart = (kind: Sound["kind"]): number => (kind === "video" ? SOUNDS_LIMITS.videoMs : SOUNDS_LIMITS.soundMs);

/** The volume a new sound starts with, as S-57 draws it. */
export const STARTING_VOLUME = 80;
/** The price a sound's points price starts with, until changed (the same as a command's). */
export const STARTING_PRICE = 100;
/** The currency used before viewer points have said which they have. */
export const FIRST_CURRENCY = "coins";

/** A name made from any word: a command's "air_horn" becomes "air-horn". */
export function soundNameFrom(word: string): string {
  return word
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SOUNDS_LIMITS.name)
    .replace(/-+$/, "");
}

/** The file's own part of a sound: what changes when the file does. The part that plays starts at the start. */
export function fileParts(facts: SoundFileFacts): Pick<Sound, "asset" | "fileName" | "kind" | "fileMs" | "startMs" | "endMs"> {
  const kind = facts.kind ?? "sound";
  const fileMs = facts.durationMs ?? 0;
  return {
    asset: facts.asset,
    fileName: facts.fileName.slice(0, SOUNDS_LIMITS.fileName),
    kind,
    fileMs,
    startMs: 0,
    endMs: Math.max(1, Math.min(fileMs, longestPart(kind))),
  };
}

/** What a sound made from a command brings: its wait, price, switch and volume (S-56-moved, S-13 "Make it a sound"). */
export interface SoundStart {
  name?: string;
  on?: boolean;
  waitSeconds?: number;
  volumePercent?: number;
  price?: { on: boolean; amount: number; currency: string };
  origin?: Sound["origin"];
}

/**
 * A new sound, as S-57 opens with it once the file is chosen: the name made from the file's name, the wait and the
 * small alert from Settings, free, played by #, and the reward off, named after the sound and costing 500.
 */
export function newSound(facts: SoundFileFacts, settings: SoundsSettings, currency: string, start: SoundStart = {}): SoundInput {
  const name = start.name && SOUND_NAME.test(start.name) ? start.name : facts.name;
  return {
    name,
    on: start.on ?? true,
    ...fileParts(facts),
    volumePercent: start.volumePercent ?? STARTING_VOLUME,
    waitSeconds: start.waitSeconds ?? settings.waitSeconds,
    chat: true,
    price: start.price ?? { on: false, amount: STARTING_PRICE, currency },
    reward: { on: false, id: null, title: soundRewardTitle(name), cost: SOUND_REWARD_COST },
    alert: { on: settings.alert.on, text: settings.alert.text },
    origin: start.origin ?? { kind: "own" },
  };
}

/** A new name, and the reward's name with it while that is still the one made from the old name. */
export function renamed<S extends Pick<Sound, "name" | "reward">>(sound: S, name: string): S {
  const follows = sound.reward.title === soundRewardTitle(sound.name);
  return { ...sound, name, reward: follows ? { ...sound.reward, title: soundRewardTitle(name).slice(0, SOUNDS_LIMITS.rewardTitle) } : sound.reward };
}

/** The name as typed, as it is stored: without a # and in small letters. */
export const typedName = (text: string): string => text.trim().replace(/^#+/, "").toLowerCase();

// ---------------------------------------------------------------- the part that plays (S-57)

export interface Part {
  startMs: number;
  endMs: number;
}

/**
 * Moves one handle of the part that plays, kept inside the file, at least SOUNDS_LIMITS.minPartMs long and at most
 * as long as its kind may play: a handle stops where the other one makes it so.
 */
export function movePart(which: "start" | "end", toMs: number, part: Part, fileMs: number, kind: Sound["kind"]): Part {
  const min = SOUNDS_LIMITS.minPartMs;
  const longest = longestPart(kind);
  const ms = Math.round(toMs);
  if (which === "start") {
    const lo = Math.max(0, part.endMs - longest);
    const hi = Math.max(0, part.endMs - min);
    return { startMs: Math.min(hi, Math.max(lo, ms)), endMs: part.endMs };
  }
  const lo = Math.min(fileMs, part.startMs + min);
  const hi = Math.min(fileMs, part.startMs + longest);
  return { startMs: part.startMs, endMs: Math.max(lo, Math.min(hi, ms)) };
}

/** "Starts at 0.0 s", "Plays for 4.3 s", "Ends at 4.3 s of 4.5 s". */
export const partWords = (part: Part, fileMs: number): { starts: string; plays: string; ends: string; of: string } => ({
  starts: secondsText(part.startMs),
  plays: secondsText(part.endMs - part.startMs),
  ends: secondsText(part.endMs),
  of: secondsText(fileMs),
});

// ---------------------------------------------------------------- the name refused (S-57)

/** A piece of the name's problem: words, a link to open ("open #airhorn", "!hype"), or the name that would work. */
export type ProblemPart = { text: string } | { text: string; href: string } | { text: string; suggest: string };

/**
 * The Core's words for a refused name with its ways out made into links: "open #airhorn" opens that sound, the
 * command's "!hype" opens it, and "#big-wow" puts that name in. A way out the words don't name is added after them.
 */
export function problemParts(
  problem: string,
  ways: { clash: { id: string; name: string } | null; command: string | null; suggest: string | null },
): ProblemPart[] {
  const parts: ProblemPart[] = [{ text: problem }];
  const link = (find: RegExp, make: (text: string) => ProblemPart, fallback: ProblemPart): void => {
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i]!;
      if (Object.keys(part).length !== 1) continue;
      const matches = [...part.text.matchAll(find)];
      const m = matches[matches.length - 1];
      if (!m || m.index === undefined) continue;
      parts.splice(i, 1, { text: part.text.slice(0, m.index) }, make(m[0]), { text: part.text.slice(m.index + m[0].length) });
      return;
    }
    parts.push({ text: " " }, fallback);
  };
  const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (ways.clash) {
    const href = soundRoute(ways.clash.id);
    link(new RegExp(`open #${escape(ways.clash.name)}\\b`, "gi"), (text) => ({ text, href }), { text: `Open #${ways.clash.name}`, href });
  }
  if (ways.command) {
    const href = `#commands/${encodeURIComponent(ways.command)}`;
    link(/![a-z0-9_]+/gi, (text) => ({ text, href }), { text: "Open the command", href });
  }
  if (ways.suggest) {
    const name = ways.suggest;
    link(new RegExp(`#${escape(name)}\\b`, "g"), (text) => ({ text, suggest: name }), { text: `Use #${name}`, suggest: name });
  }
  return parts.filter((p) => p.text !== "" || "href" in p || "suggest" in p);
}

// ---------------------------------------------------------------- where it plays (S-57, S-58)

export const PLACE_WORDS: Readonly<Record<SoundAlertPlace, string>> = {
  "top-left": "Top left",
  top: "Top",
  "top-right": "Top right",
  "bottom-left": "Bottom left",
  "bottom-right": "Bottom right",
};
export const placeIndex = (place: SoundAlertPlace): number => SOUND_ALERT_PLACES.indexOf(place);

interface LayoutLook {
  name: string;
  widget: string | null;
  onAir: boolean;
}

/** S-57's chat preview: "Plays in its turn: the sound, the small alert at the top left, and the video in Gameplay's Sounds widget." */
export function playsLine(sound: Pick<Sound, "kind" | "alert">, place: SoundAlertPlace, layouts: readonly LayoutLook[]): string {
  const parts = ["the sound"];
  if (sound.alert.on) parts.push(`the small alert at the ${PLACE_WORDS[place].toLowerCase()}`);
  if (sound.kind === "video") {
    const air = layouts.find((l) => l.onAir);
    if (air?.widget) parts.push(`the video in ${possessive(air.name)} Sounds widget`);
    else if (air) parts.push(`no video, as ${air.name} has no Sounds widget`);
    else parts.push("the video in the Sounds widget of the layout on air");
  }
  const list = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
  return `Plays in its turn: ${list}.`;
}

/** S-58 Videos: "1 of your 3 layouts has one (Gameplay). In the others only the sound plays." */
export function videosLine(layouts: readonly LayoutLook[]): string {
  const withWidget = layouts.filter((l) => l.widget !== null);
  const n = layouts.length;
  if (n === 0) return "A sound's video shows in the Sounds widget of the layout on air.";
  const lead = "A sound's video shows in the Sounds widget of the layout on air.";
  if (withWidget.length === 0) return `${lead} None of your ${n === 1 ? "layouts" : `${n} layouts`} has one yet, so only the sound plays.`;
  if (withWidget.length === n) return `${lead} ${n === 1 ? "Your layout has one" : `All ${n} of your layouts have one`}.`;
  const names = withWidget.map((l) => l.name).join(", ");
  const has = withWidget.length === 1 ? "has one" : "have one";
  return `${lead} ${withWidget.length} of your ${n} layouts ${has} (${names}). In the others only the sound plays.`;
}

/** S-57's reward line: "13 of your 50 rewards are in use." Twitch allows 50. */
export const TWITCH_REWARDS = 50;
export const rewardsInUseLine = (count: number): string => `${count} of your ${TWITCH_REWARDS} rewards are in use.`;

/** S-58: "15 sounds are on it. It changes as you change your sounds." */
export const pageListedLine = (listed: number): string =>
  `${listed === 1 ? "1 sound is" : `${listed} sounds are`} on it. It changes as you change your sounds.`;

// ---------------------------------------------------------------- the starter sounds (S-59)

export interface StarterGroup {
  group: SoundStarterGroup;
  starters: SoundStarter[];
}

/** The starter sounds by group, in S-59's order, narrowed to one group and what is typed in the search. */
export function starterGroups(starters: readonly SoundStarter[], only: SoundStarterGroup | null, search: string): StarterGroup[] {
  const find = searchName(search);
  return SOUND_STARTER_GROUPS.filter((g) => only === null || g === only)
    .map((group) => ({
      group,
      starters: starters.filter((s) => s.group === group && (!find || s.name.includes(find) || (s.addedAs ?? "").includes(find))),
    }))
    .filter((g) => g.starters.length > 0);
}

/** "9 ticked", and "2 already added" after it. */
export function tickedWords(ticked: number, added: number): { ticked: string; added: string | null } {
  return { ticked: `${ticked} ticked`, added: added > 0 ? `${added} already added` : null };
}

/** S-59's main button: "Add 9 sounds", "Add 1 sound", greyed "Add sounds" until one is ticked. */
export const addStartersLabel = (n: number): string => (n === 0 ? "Add sounds" : n === 1 ? "Add 1 sound" : `Add ${n} sounds`);

/** S-59's "Each: free, a 30 s wait, the small alert, no reward", from Settings. */
export const eachStarterLine = (settings: Pick<SoundsSettings, "waitSeconds" | "alert">): string =>
  `Each: free, ${settings.waitSeconds > 0 ? `a ${waitWords(settings.waitSeconds)} wait` : "no wait"}, ${settings.alert.on ? "the small alert" : "no small alert"}, no reward`;

/** After Add: "9 sounds added", "They're on, free, with a 30 s wait. #applause, #cheer, #gasp and 6 more." */
export function addedWords(names: readonly string[], waitSeconds: number): { title: string; text: string } {
  const n = names.length;
  const tags = names.map((name) => `#${name}`);
  const listed = n <= 4 ? (n === 1 ? tags[0]! : `${tags.slice(0, -1).join(", ")} and ${tags[n - 1]}`) : `${tags.slice(0, 3).join(", ")} and ${n - 3} more`;
  const wait = waitSeconds > 0 ? `with a ${waitWords(waitSeconds)} wait` : "with no wait";
  return { title: n === 1 ? "1 sound added" : `${n} sounds added`, text: `${n === 1 ? "It's" : "They're"} on, free, ${wait}. ${listed}.` };
}

// ---------------------------------------------------------------- a command that only plays a sound (S-13)

/**
 * The sound of a command whose only step is "Play a sound" (S-13 "This command only plays a sound"), as a file:
 * one of ShowSteward's own sounds is its built-in file. Null for anything else.
 */
export function onlySoundStep(steps: readonly ActionNode[] | undefined): { asset: string; volumePercent: number } | null {
  if (!steps || steps.length !== 1) return null;
  const step = steps[0]!;
  if (step.type !== "action" || step.action !== "sound.play") return null;
  const sound = step.params["sound"] as { source?: unknown; asset?: unknown; id?: unknown } | undefined;
  let asset: string | undefined;
  if (sound?.source === "file" && typeof sound.asset === "string") asset = sound.asset;
  else if (sound?.source === "library" && typeof sound.id === "string") asset = BUILT_IN_SOUNDS.find((s) => s.id === sound.id)?.asset;
  if (!asset) return null;
  const volume = step.params["volume"];
  const volumePercent = typeof volume === "number" && Number.isFinite(volume) ? Math.round(Math.max(0, Math.min(1, volume)) * 100) : 100;
  return { asset, volumePercent };
}

// ---------------------------------------------------------------- the editor's own lines (S-57)

/** "Played 233 times. Last by mossy_owl at 20:38." */
export function playedLine(plays: number, last: { by: string; at: number } | null, time: (at: number) => string): string {
  const played = plays === 0 ? "Not played yet." : plays === 1 ? "Played once." : `Played ${points(plays)} times.`;
  return last ? `${played} Last by ${last.by} at ${time(last.at)}.` : played;
}

/** The file's line: "Video with sound · 4.5 s · 1280 × 720 · 3.1 MB", "Sound · 2.1 s · 410 KB". */
export function factsLine(facts: Pick<SoundFileFacts, "kind" | "durationMs" | "width" | "height" | "bytes">, bytes: (n: number) => string): string {
  return [
    facts.kind === "video" ? "Video with sound" : "Sound",
    facts.durationMs !== null ? secondsText(facts.durationMs) : null,
    facts.kind === "video" && facts.width && facts.height ? `${facts.width} × ${facts.height}` : null,
    bytes(facts.bytes),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Under "In chat": whether it is on the list #sounds links to, and why. */
export function chatNote(sound: Pick<Sound, "chat" | "price">): string {
  if (!sound.chat) return "Only its channel point reward plays it, so it isn't on the list #sounds links to.";
  if (sound.price.on) return "With a price it still plays from chat, but isn't on the list #sounds links to.";
  return "Free, so it is on the list #sounds links to. With a price it still plays from chat, but isn't listed there.";
}

/** The footer's words for a sound being changed: saved, and whether its reward is on Twitch yet (S-57). */
export function editorStatus({ saving, problem, rewardOn, rewardSent }: { saving: boolean; problem: string | null; rewardOn: boolean; rewardSent: boolean }): {
  text: string;
  tone: "quiet" | "saved" | "warn" | "bad";
} {
  if (problem) return { text: `Not saved: ${problem}`, tone: "bad" };
  if (saving) return { text: "Saving…", tone: "quiet" };
  if (rewardOn && !rewardSent) return { text: "All changes saved. The reward isn't on Twitch yet", tone: "warn" };
  if (rewardOn) return { text: "All changes saved, and the reward on Twitch", tone: "saved" };
  return { text: "All changes saved", tone: "saved" };
}

// ---------------------------------------------------------------- the small alert as the previews draw it (S-57, S-58)

export type AlertPart = { text: string; kind: "plain" | "user" | "sound" };

/** The small alert's words with {user}, {sound} and {count} filled in, each part marked for its look. */
export function alertParts(text: string, fill: { user: string; sound: string; count: number }): AlertPart[] {
  const parts: AlertPart[] = [];
  for (const piece of text.split(/(\{user\}|\{sound\}|\{count\})/)) {
    if (piece === "") continue;
    if (piece === "{user}") parts.push({ text: fill.user, kind: "user" });
    else if (piece === "{sound}") parts.push({ text: fill.sound, kind: "sound" });
    else if (piece === "{count}") parts.push({ text: fill.count.toLocaleString("en-GB"), kind: "plain" });
    else parts.push({ text: piece, kind: "plain" });
  }
  return parts;
}

/** S-58, while the relay doesn't take the list. */
export const PAGE_TROUBLE = { title: "Your list page may be out of date", again: "Try now" } as const;

// ---------------------------------------------------------------- how far the music dips (S-58)

/** S-58 "Lower the music": the music's own dip, shared with alerts (`music.setSettings({ duckBy })`). */
export const DUCK_STEPS = [
  { label: "A little", duckBy: 0.3 },
  { label: "By half", duckBy: 0.5 },
  { label: "A lot", duckBy: 0.8 },
] as const;

/** Which step shows as chosen: the nearest to the music's own dip (0.6 reads as By half, 0.7 as A lot). */
export function duckStep(duckBy: number): number {
  let best = 0;
  DUCK_STEPS.forEach((step, i) => {
    if (Math.abs(step.duckBy - duckBy) < Math.abs(DUCK_STEPS[best]!.duckBy - duckBy)) best = i;
  });
  return best;
}
