/**
 * Wording, filtering, sorting, form reading and error placement for the Commands screens
 * (mock-ups S-12, S-13 and S-16, docs/v2/mockups/studio.html). Pure.
 */
import {
  commandPriceSchema,
  POINTS_TAKE_ACTION,
  READ_ALOUD_ACTION,
  type ActionNode,
  type ChatCommandMessage,
  type CommandPrice,
  type CommandPermissionLevel,
  type Rule,
  type RuleTestResult,
  type TimedMessageMessage,
  type Trigger,
} from "@showsteward/protocol";
import { timeOfDay } from "../clock.js";
import { reportPath, stepNumber, topStepIndex } from "../rules/rule-form.js";
import {
  checksLine,
  eventWords,
  lowerFirst,
  pointsNameOf,
  stepsLine,
  stepTitle,
  topSteps,
  triggersLine,
  triggerTitle,
  type RuleLabels,
} from "../rules/rule-words.js";
import { dayMonthWords } from "../language.js";

/** How screens say a part of the mock-up is not built yet (as the rail does). */
export const LATER = "comes in a later version";

// ---------- who can use it ----------

/** The "Who can use it" choices in the editor, as the mock-up (S-13) lists them. Each includes the ones to its right. */
export const PERMISSION_CHOICES: readonly { value: CommandPermissionLevel; label: string }[] = [
  { value: "everyone", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "subscribers", label: "Subs" },
  { value: "vips", label: "VIPs" },
  { value: "moderators", label: "Mods" },
];

/**
 * The "Who can use it" cell in the list (S-12): text, or the "mods" badge. With roles picked (decision record 63)
 * it reads as the button and the roles, "Subs, Friend, Artist"; with Everyone the roles add nothing.
 */
export function whoCanUse(permission: CommandPermissionLevel, roleNames: readonly string[] = []): { text: string; badge: boolean } {
  if (roleNames.length > 0 && permission !== "everyone") {
    const button = permission === "broadcaster" ? "Only you" : (PERMISSION_CHOICES.find((c) => c.value === permission)?.label ?? "");
    return { text: [button, ...roleNames].join(", "), badge: false };
  }
  switch (permission) {
    case "everyone":
      return { text: "Everyone", badge: false };
    case "followers":
      return { text: "Followers", badge: false };
    case "subscribers":
      return { text: "Subs, VIPs", badge: false };
    case "vips":
      return { text: "VIPs", badge: false };
    case "moderators":
      return { text: "mods", badge: true };
    case "broadcaster":
      return { text: "Only you", badge: false };
  }
}

// ---------- the list (S-12) ----------

/** "30 s", "60 s", "2 min", "5 min 30 s", "1 h 30 min". Up to 119 seconds stays in seconds, as the mock-up writes "60 s each". */
export function duration(seconds: number): string {
  if (seconds < 120) return `${seconds} s`;
  if (seconds < 3600) {
    const s = seconds % 60;
    return s ? `${Math.floor(seconds / 60)} min ${s} s` : `${seconds / 60} min`;
  }
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** The Cooldown cell: "30 s", "60 s each", "30 s, 2 min each" or "None". */
export function cooldownCell(command: Pick<ChatCommandMessage, "cooldownSeconds" | "userCooldownSeconds">): string {
  const { cooldownSeconds: all, userCooldownSeconds: each } = command;
  if (all <= 0 && each <= 0) return "None";
  if (each <= 0) return duration(all);
  if (all <= 0) return `${duration(each)} each`;
  return `${duration(all)}, ${duration(each)} each`;
}

/**
 * The small line under "What it does" when the list has under 1,100 px (UX-015): who can use it
 * and the cooldown, whose own columns fold away. "Everyone · 30 s", "Only you · no cooldown".
 */
export function foldedLine(who: string, cooldown: string): string {
  return `${who} · ${cooldown === "None" ? "no cooldown" : cooldown}`;
}

/** The same for a built-in command, whose "Who can use it" stays a list in its row: "Waits 2 min", "No wait". */
export const foldedWait = (wait: string): string => (wait === "None" ? "No wait" : `Waits ${wait}`);

/** Text on one line, cut to `max` characters with an ellipsis. */
export function preview(text: string, max = 60): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1).trimEnd()}…`;
}

/** The built-in `!commands` reply, as the Core first sets it. */
const COMMANDS_LIST_REPLY = "Commands: {commands}";

/**
 * Whether a command's steps are only what the simple form makes: at most one animation or sound, one
 * chat reply and one Read aloud, one after the other. Those read as before ("Animation "Gold rain"
 * with sound, and a chat reply"); any other list is counted ("14 steps: …").
 */
export function formShaped(steps: readonly ActionNode[]): boolean {
  const seen = new Map<string, number>();
  for (const step of steps) {
    if (step.type !== "action") return false;
    const kind = step.action === "chat.send" ? "chat.command-reply" : step.action;
    if (!["overlay.animation", "chat.command-reply", "sound.play", READ_ALOUD_ACTION].includes(kind)) return false;
    seen.set(kind, (seen.get(kind) ?? 0) + 1);
  }
  return [...seen.values()].every((n) => n === 1) && !(seen.has("overlay.animation") && seen.has("sound.play"));
}

/**
 * The "What it does" cell (S-12, UX-056): one line. A command made of the simple form's steps names
 * its animation ("Animation "Hype burst" with sound"), or the sound it plays on its own (`soundName`,
 * "Sound "Airhorn""), or its chat reply, adding ", and a chat reply" and ", and Read aloud" when it
 * also does those. A command with more steps (built up in the rule editor) counts them and says what
 * kinds they are, in the rule editor's words (`labels`): '14 steps: "Confetti burst", a sound, 4 chat
 * messages, Read aloud, 2 OBS scenes, music'; `lead` is the count, shown in bold. The built-in
 * `!commands`, as it came, says what its list is. `animation` is the form's animation's name from the
 * catalogue (its id if unknown), and `deleted` when it is one of the streamer's own that was deleted.
 */
export function whatItDoes(
  command: Pick<ChatCommandMessage, "reply" | "enabled"> & Partial<Pick<ChatCommandMessage, "animation" | "sound" | "builtIn" | "steps" | "readAloud">>,
  animation?: { name: string; hasSound: boolean; deleted?: boolean },
  soundName?: string,
  labels?: RuleLabels,
): { kind: "animation" | "sound" | "reply" | "steps"; text: string; lead?: string } {
  const off = command.enabled ? "" : " · switched off";
  const steps = command.steps;
  if (steps && labels && !formShaped(steps)) {
    const line = stepsLine(steps, labels);
    return { kind: command.animation ? "animation" : "steps", text: `${line.text}${off}`, ...(line.lead ? { lead: line.lead } : {}) };
  }
  const reply = command.reply.trim() !== "";
  const readAloud = steps ? steps.some((s) => s.type === "action" && s.action === READ_ALOUD_ACTION) : Boolean(command.readAloud);
  const and = (words: string): string => `${words}${reply ? ", and a chat reply" : ""}${readAloud ? ", and Read aloud" : ""}${off}`;
  if (command.animation && animation?.deleted) return { kind: "animation", text: `An animation that was deleted: edit the command to pick another${off}` };
  if (command.animation) {
    const name = animation?.name ?? command.animation;
    const sound = playsSound(command.sound, animation?.hasSound === true) ? " with sound" : "";
    return { kind: "animation", text: and(`Animation "${name}"${sound}`) };
  }
  if (chosenSound(command.sound)) return { kind: "sound", text: and(`Sound "${soundName ?? "a sound"}"`) };
  if (command.builtIn && command.reply.trim() === COMMANDS_LIST_REPLY)
    return { kind: "reply", text: `Chat reply: a list of the commands that are switched on${off}` };
  if (!reply && readAloud) {
    const step = steps?.find((s) => s.type === "action" && s.action === READ_ALOUD_ACTION);
    return { kind: "reply", text: `${step && labels ? stepTitle(step, labels) : "Read aloud"}${off}` };
  }
  if (!reply && steps?.length === 0) return { kind: "reply", text: `Does nothing yet${off}` };
  // The whole reply on one line: the cell cuts it with "…" where its column ends.
  return { kind: "reply", text: `Chat reply: "${preview(command.reply, 500)}"${readAloud ? ", and Read aloud" : ""}${off}` };
}

/** A sound chosen for the command (S-13 "Sound"): one of ShowSteward's or one of the streamer's files. */
const chosenSound = (sound: ChatCommandMessage["sound"]): boolean => sound?.source === "library" || sound?.source === "file";

/** Whether a command's animation plays with a sound: a chosen one, or the one that comes with it. */
export function playsSound(sound: ChatCommandMessage["sound"], animationHasSound: boolean): boolean {
  return chosenSound(sound) || ((sound === undefined || sound.source === "animation") && animationHasSound);
}

/**
 * The filter tabs. Sounds: commands that play a sound on their own, with no animation (made in the
 * rule editor). Cost points: those with a price switched on (decision record 60). `counted`: the
 * tab says how many (UX-056).
 */
export type CommandFilter = "all" | "replies" | "animations" | "sounds" | "price" | "off";
export const FILTERS: readonly { value: CommandFilter; label: string; available: boolean; counted: boolean }[] = [
  { value: "all", label: "All", available: true, counted: true },
  { value: "replies", label: "Chat replies", available: true, counted: false },
  { value: "animations", label: "Animations", available: true, counted: false },
  { value: "sounds", label: "Sounds", available: true, counted: false },
  { value: "price", label: "Cost points", available: true, counted: true },
  { value: "off", label: "Off", available: true, counted: true },
];

/**
 * What a command costs (decision record 60): the price the Core read from its rule, or, when its steps
 * were rearranged in the rule editor so the price is no longer first, the "Take points" step among them.
 */
export function commandPrice(c: Pick<ChatCommandMessage, "price" | "steps">): CommandPrice | null {
  if (c.price) return c.price;
  for (const step of c.steps ?? []) {
    if (step.type !== "action" || step.action !== POINTS_TAKE_ACTION) continue;
    const parsed = commandPriceSchema.safeParse(step.params);
    if (parsed.success) return parsed.data;
  }
  return null;
}

function inFilter(c: ChatCommandMessage, filter: CommandFilter): boolean {
  switch (filter) {
    case "animations":
      return Boolean(c.animation);
    case "replies":
      return !c.animation && Boolean(c.reply);
    case "sounds":
      return !c.animation && chosenSound(c.sound);
    case "price":
      return commandPrice(c)?.on === true;
    case "off":
      return !c.enabled;
    case "all":
      return true;
  }
}

/** "All 45", "Cost points 11", "Off 6": a tab's words, with its count where the mock-up shows one. */
export function filterLabel(filter: (typeof FILTERS)[number], list: readonly ChatCommandMessage[] | null): string {
  if (!filter.counted || !list) return filter.label;
  return `${filter.label} ${countText(list.filter((c) => inFilter(c, filter.value)).length)}`;
}

export type CommandSort = "used" | "name" | "newest";
export const SORTS: readonly { value: CommandSort; label: string; available: boolean }[] = [
  { value: "used", label: "Most used", available: true },
  { value: "name", label: "A to Z", available: true },
  { value: "newest", label: "Newest first", available: true },
];

/** By Most used with nothing used yet the list is A to Z, and the sort button says so (UX-056). */
export function sortNote(list: readonly Pick<ChatCommandMessage, "uses">[], sort: CommandSort): string {
  return sort === "used" && list.length > 0 && list.every((c) => (c.uses ?? 0) <= 0) ? "(none yet: A to Z)" : "";
}

/** The commands to show, in order. `list` is in the Core's order (oldest first). */
export function visibleCommands(
  list: readonly ChatCommandMessage[],
  options: { filter: CommandFilter; search: string; sort: CommandSort },
): ChatCommandMessage[] {
  const words = options.search.toLowerCase().replace(/!/g, " ").split(/\s+/).filter(Boolean);
  const shown = list.filter((c) => {
    if (!inFilter(c, options.filter)) return false;
    const haystack = [c.name, ...c.aliases, c.reply].join(" ").toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
  if (options.sort === "newest") return shown.reverse();
  if (options.sort === "used") return shown.sort((a, b) => (b.uses ?? 0) - (a.uses ?? 0) || a.name.localeCompare(b.name));
  return shown.sort((a, b) => a.name.localeCompare(b.name));
}

export function showingText(shown: number, total: number): string {
  return `Showing ${shown} of ${total}. Uses are counted since you installed ShowSteward.`;
}

/** What S-13's form edits is the same in both, so neither changes the other ("On" is followed on its own). */
export function sameCommandForm(a: ChatCommandMessage, b: ChatCommandMessage): boolean {
  const form = (c: ChatCommandMessage): string =>
    JSON.stringify([
      c.editable !== false,
      c.name,
      c.aliases,
      c.reply,
      c.permission,
      c.cooldownSeconds,
      c.userCooldownSeconds,
      c.animation ?? null,
      c.sound ?? null,
      c.soundVolume ?? 1,
      c.modsSkipCooldown ?? true,
      c.liveOnly ?? false,
      c.readAloud ?? null,
      c.price ?? null,
      // UX-001: the steps, and what the rule editor added round them.
      c.steps ?? null,
      c.extraTriggers ?? [],
      c.extraChecks ?? [],
      // S-12 "Commands in groups".
      c.group ?? null,
      c.groupWho ?? true,
      c.groupWait ?? true,
    ]);
  return form(a) === form(b);
}

/** "1,204" */
export const countText = (n: number): string => n.toLocaleString("en-GB");

// ---------- testing a command (S-12 and S-13 "Test") ----------

/**
 * What a command's test says, from the Core's answer to `rules.test`. A test plays on the overlay
 * only; its chat reply goes to the Chat screen, marked as a test, and never to Twitch.
 */
export function testToast(
  name: string,
  playsAnimation: boolean,
  result: Pick<RuleTestResult, "fired" | "message" | "report">,
  from: "list" | "editor" = "list",
): { kind: "done" | "warning"; title: string; text: string } {
  if (!result.fired) return { kind: "warning", title: `${name} did not run`, text: result.message };
  if (result.report && result.report.failures.length > 0)
    return { kind: "warning", title: `${name} ran with a problem`, text: result.report.failures[0]?.reason ?? result.message };
  if (!playsAnimation) return { kind: "done", title: "Reply shown in Chat", text: "Marked as a test. Nothing was sent to Twitch." };
  return { kind: "done", title: from === "editor" ? `${name} played on your overlay in OBS` : `Playing ${name}`, text: "A test: nothing was sent to Twitch." };
}

/** A test still running when the window stopped waiting (the bridge gives up after a while; the Core does not). */
export const TEST_STILL_RUNNING = "The test is still running. Its reply shows in Chat as it happens.";

// ---------- the editor (S-13) ----------

/** Seconds as minutes for the "For each person" box: 120 -> "2", 30 -> "0.5". */
export function minutesText(seconds: number): string {
  return String(Number((seconds / 60).toFixed(2)));
}

/**
 * A number box: the number, or a plain reason when it is not one. Whole numbers and ranges are
 * left to the Core, which says what is allowed in its own words.
 */
export function readNumber(text: string, what: string): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: false, error: `Enter ${what}.` };
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return { ok: false, error: `Enter ${what} using digits only.` };
  return { ok: true, value };
}

/** A name as typed, without the "!" and spaces around it. */
export function stripBang(text: string): string {
  return text.trim().replace(/^!+/, "");
}

/** A free name for a copy: hype -> hype2, or hype3 if that is taken. `taken` holds names and other names. */
export function copyName(name: string, taken: ReadonlySet<string>): string {
  const stem = name.replace(/\d+$/, "") || name;
  for (let n = 2; ; n++) {
    const candidate = `${stem}${n}`.slice(-50);
    if (!taken.has(candidate)) return candidate;
  }
}

/** Puts `token` in place of the selection and returns the new text and where the caret goes. */
export function insertAt(value: string, start: number | null, end: number | null, token: string): { value: string; caret: number } {
  const from = Math.max(0, Math.min(start ?? value.length, value.length));
  const to = Math.max(from, Math.min(end ?? from, value.length));
  return { value: `${value.slice(0, from)}${token}${value.slice(to)}`, caret: from + token.length };
}

/** "Saved a moment ago" for the first minute, then "Saved at 20:43". */
export function savedText(savedAt: number, now: number): string {
  if (now - savedAt < 60_000) return "Saved a moment ago";
  return `Saved at ${timeOfDay(savedAt)}`;
}

/** "20:43" */
export function clockText(at: number): string {
  return timeOfDay(at);
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "at 20:43" today, "on Tuesday at 21:14" this week, "on 3 December at 21:14" before that. */
export function whenText(at: number, now: number): string {
  const d = new Date(at);
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const day = new Date(at);
  day.setHours(0, 0, 0, 0);
  const daysAgo = Math.round((today.getTime() - day.getTime()) / 86_400_000);
  if (daysAgo <= 0) return `at ${clockText(at)}`;
  if (daysAgo === 1) return `yesterday at ${clockText(at)}`;
  if (daysAgo < 7) return `on ${DAYS[d.getDay()] ?? ""} at ${clockText(at)}`;
  return `on ${dayMonthWords(d.getDate(), MONTHS[d.getMonth()] ?? "")} at ${clockText(at)}`;
}

/** The editor's line under the name (S-13): "Used 1,204 times. Last used by tin_can_tom at 20:43." */
export function usesLine(uses: number, lastUsed: { by: string | null; at: number } | null | undefined, now: number): string {
  if (uses <= 0 && !lastUsed) return "Not used yet.";
  const used = uses === 1 ? "Used once." : `Used ${countText(uses)} times.`;
  if (!lastUsed) return used;
  return `${used} Last used ${lastUsed.by ? `by ${lastUsed.by} ` : ""}${whenText(lastUsed.at, now)}.`;
}

// ---------- placeholders ----------

/** The "Click to insert" chips: the mock-up's five first, then the Core's others. Unavailable ones are shown but cannot be used yet. */
export interface PlaceholderChip {
  token: string;
  help: string;
  available: boolean;
}

const HELP: Record<string, string> = {
  user: "Who used the command",
  count: "How many times this command has been used",
  input: "Whatever they typed after the command",
  args: "Whatever they typed after the command (the same as {input})",
  game: "Your current game",
  uptime: "How long you have been live",
  login: "Their Twitch login name",
  command: "The command's name",
  commands: "A list of the commands that are switched on",
  song: "The track viewers can hear",
  song_artist: "Who that track is by",
  top_cheerer: "Who has cheered the most bits this stream, and how many",
  top_gifter: "Who has gifted the most subs this stream, and how many",
  top_donation: "The biggest donation this stream, and who gave it",
  next_stream: "When your next stream is, from your Twitch schedule",
};

export function placeholderChips(core: readonly string[]): PlaceholderChip[] {
  const has = new Set(core);
  const chip = (name: string): PlaceholderChip => ({ token: `{${name}}`, help: HELP[name] ?? "Filled in by ShowSteward", available: has.has(name) });
  const MOCK = ["user", "count", "input", "game", "uptime"];
  const first = MOCK.map(chip);
  const rest = core.filter((n) => !/^\d$/.test(n) && !MOCK.includes(n)).map(chip);
  const numbered = has.has("1") ? [{ token: "{1}", help: "The first word typed after the command. {2} to {9} are the next ones.", available: true }] : [];
  return [...first, ...rest, ...numbered];
}

/** The reply as the preview shows it: placeholders filled with sample values, {{ and }} as braces. Unknown ones stay as typed. */
export function fillReply(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{\{|\}\}|\{([A-Za-z0-9_]{1,32})\}/g, (match, name: string | undefined) => {
    if (match === "{{") return "{";
    if (match === "}}") return "}";
    if (name !== undefined && name in values) return values[name] ?? "";
    if (name !== undefined && (name === "args" || name === "input" || /^\d$/.test(name))) return "";
    return match;
  });
}

// ---------- the Advanced view: the command as a rule ----------

export interface RuleBlock {
  title: string;
  detail: string | null;
}

const cooldownWords = (all: number, each: number): string =>
  [all > 0 && `${duration(all)} everyone`, each > 0 && `${duration(each)} each`].filter(Boolean).join(" · ");

/**
 * The command's checks, in the order the Core builds its rule (packages/core/src/commands/compile.ts):
 * live, who can use it, its own cooldowns, then the cooldowns every command shares.
 */
export function ruleChecks(
  command: Pick<ChatCommandMessage, "permission" | "cooldownSeconds" | "userCooldownSeconds"> & { liveOnly?: boolean | undefined },
  shared?: { sharedCooldownSeconds: number; sharedUserCooldownSeconds: number } | null,
): RuleBlock[] {
  const checks: RuleBlock[] = [];
  if (command.liveOnly) checks.push({ title: "Stream is live", detail: null });
  if (command.permission !== "everyone") {
    const label = PERMISSION_CHOICES.find((c) => c.value === command.permission)?.label ?? "Only you";
    checks.push({ title: "Who can use it", detail: label });
  }
  if (command.cooldownSeconds > 0 || command.userCooldownSeconds > 0)
    checks.push({ title: "Cooldown has passed", detail: cooldownWords(command.cooldownSeconds, command.userCooldownSeconds) });
  if (shared && (shared.sharedCooldownSeconds > 0 || shared.sharedUserCooldownSeconds > 0)) {
    checks.push({ title: "Cooldown every command shares", detail: cooldownWords(shared.sharedCooldownSeconds, shared.sharedUserCooldownSeconds) });
  }
  return checks;
}

/** The command's actions: its animation in the Full-screen effects lane, then its reply. */
export function ruleActions(animationName: string | null, reply: string): RuleBlock[] {
  const actions: RuleBlock[] = [];
  if (animationName !== null) actions.push({ title: `Play "${animationName}"`, detail: "Full-screen effects lane" });
  // The rule editor's words for the step (UX-060), as the form calls it.
  if (reply.trim()) actions.push({ title: "Reply in chat", detail: preview(reply, 40) });
  return actions;
}

/**
 * "also by hand", "also when someone raids you": what else starts a command besides its chat
 * command (its `extraTriggers`), for the line under "What it does" in a narrow list.
 */
export function alsoStarts(triggers: readonly Trigger[] | undefined, labels: RuleLabels): string {
  const [first] = triggers ?? [];
  if (!first || !triggers) return "";
  if (triggers.every((t) => t.event === "manual.fired")) return "also by hand";
  const more = triggers.length - 1;
  return `also when ${lowerFirst(triggerTitle(first, labels))}${more > 0 ? ` and ${more} more` : ""}`;
}

// ---------- timers (S-16) ----------

/** The Message cell: the first message, and on a line of its own how many more take turns with it ("and 2 more, in turn"). */
export function timerMessageCell(timed: Pick<TimedMessageMessage, "messages">): { first: string; more: string } {
  const more = timed.messages.length - 1;
  return { first: preview(timed.messages[0] ?? "", 200), more: more > 0 ? `and ${more} more, in turn` : "" };
}

/** The Timers heading's count (UX-059): "12 · 10 on". */
export function timersCount(timers: readonly Pick<TimedMessageMessage, "enabled">[]): string {
  return `${countText(timers.length)} · ${countText(timers.filter((t) => t.enabled).length)} on`;
}

/**
 * The folded Timers line (UX-059): "12 timed messages · 10 on · next: Long build reminder in 13:26".
 * The next one due is the switched-on timer with the soonest time the Core gave.
 */
export function timersLine(timers: readonly (Pick<TimedMessageMessage, "name" | "enabled"> & { nextAt?: number | null | undefined })[], now: number): string {
  const head = `${countText(timers.length)} timed ${timers.length === 1 ? "message" : "messages"} · ${countText(timers.filter((t) => t.enabled).length)} on`;
  let next: { name: string; at: number } | null = null;
  for (const t of timers) if (t.enabled && typeof t.nextAt === "number" && (next === null || t.nextAt < next.at)) next = { name: t.name, at: t.nextAt };
  return next ? `${head} · next: ${next.name} in ${countdown(next.at - now)}` : head;
}

/** Where the page keeps whether Timers is open or folded (UX-059). */
export const TIMERS_OPEN_KEY = "showsteward.automation.timersOpen";

/** Timers open or folded: as the streamer last left them; otherwise open with up to four timers, folded with more. */
export function timersOpen(saved: string | null, count: number): boolean {
  if (saved === "true") return true;
  if (saved === "false") return false;
  return count <= 4;
}

/** The note under the timers, true to how each timer is set. */
export function timersNote(timers: readonly Pick<TimedMessageMessage, "onlyWhenLive">[]): string {
  const base = "A timer waits for both: the minutes and the chat lines. That stops it talking to an empty room.";
  if (timers.every((t) => t.onlyWhenLive)) return `${base} Timers only run while you are live.`;
  return `${base} Timers only run while you are live, unless "Only while I'm live" is switched off for one.`;
}

/** "8:12", "1:02:03". */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** A timer's Next cell (S-16): "in 8:12", or "off". Empty when the Core has no time for it. */
export function timerNextText(timer: Pick<TimedMessageMessage, "enabled"> & { nextAt?: number | null | undefined }, now: number): string {
  if (!timer.enabled) return "off";
  if (timer.nextAt === undefined || timer.nextAt === null) return "";
  return `in ${countdown(timer.nextAt - now)}`;
}

// ---------- your rules (S-16) ----------

/**
 * One line saying what a rule does (S-16 "Your rules", UX-060): its own description when it has
 * one, otherwise when it runs, its first check and what it does, all in the rule editor's words
 * (rule-words.ts): 'Someone raids you · if live · Send a chat message, wait 2 seconds, switch OBS
 * to "Live Scene"'. `when` is the part shown in bold.
 */
export function ruleSummary(
  rule: Pick<Rule, "triggers" | "conditions" | "actions" | "meta">,
  labels: RuleLabels,
): { when: string; rest: string; text: string } {
  const own = rule.meta.description.trim();
  if (own) return { when: "", rest: own, text: own };
  const when = triggersLine(rule.triggers, labels);
  const checks = checksLine(rule.conditions, pointsNameOf(rule.triggers, labels), labels.roleName);
  const steps = stepsLine(topSteps(rule.actions), labels).text;
  const rest = [checks, lowerFirst(steps)].filter(Boolean).join(" · ");
  return { when, rest, text: `${when} · ${rest}` };
}

/** Which rules show (S-16): all, those switched on or off, or those that need a look. */
export type RuleFilter = "all" | "on" | "off" | "look";
export const RULE_FILTERS: readonly { value: RuleFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
  { value: "look", label: "Needs a look" },
];

type RuleRow = { rule: Pick<Rule, "id" | "name" | "enabled" | "triggers" | "meta">; problems: readonly unknown[] };

function ruleInFilter(view: RuleRow, filter: RuleFilter): boolean {
  if (filter === "on") return view.rule.enabled;
  if (filter === "off") return !view.rule.enabled;
  if (filter === "look") return view.problems.length > 0;
  return true;
}

/** How many rules each filter shows. */
export function ruleFilterCounts(views: readonly RuleRow[]): Record<RuleFilter, number> {
  return {
    all: views.length,
    on: views.filter((v) => ruleInFilter(v, "on")).length,
    off: views.filter((v) => ruleInFilter(v, "off")).length,
    look: views.filter((v) => ruleInFilter(v, "look")).length,
  };
}

/**
 * The rules to show, in their running order: those in the filter, started by `startsOn` (an event,
 * or "" for anything), with every word typed somewhere in the name or the line (`line`).
 */
export function visibleRules<V extends RuleRow>(
  views: readonly V[],
  options: { filter: RuleFilter; startsOn: string; search: string; line: (view: V) => string },
): V[] {
  const words = options.search.toLowerCase().split(/\s+/).filter(Boolean);
  return views.filter((v) => {
    if (!ruleInFilter(v, options.filter)) return false;
    if (options.startsOn && !v.rule.triggers.some((t) => t.event === options.startsOn)) return false;
    const haystack = `${v.rule.name} ${options.line(v)} ${v.rule.meta.description}`.toLowerCase();
    return words.every((w) => haystack.includes(w));
  });
}

/** "Starts on" (S-16): anything, then each event the rules start on, in the editor's words, A to Z. */
export function startsOnChoices(views: readonly RuleRow[], labels: Pick<RuleLabels, "events">): { value: string; label: string }[] {
  const events = [...new Set(views.flatMap((v) => v.rule.triggers.map((t) => t.event)))];
  const choices = events.map((event) => ({ value: event, label: eventWords(event, labels) })).sort((a, b) => a.label.localeCompare(b.label));
  return [{ value: "", label: "anything" }, ...choices];
}

/**
 * What "Needs a look" is about (S-16): "Step 12 is missing" for a step whose action this copy does
 * not have, "Step 3 needs a look" for one whose settings are wrong, and how many more. `title`
 * holds every reason in the Core's words.
 */
export function problemWords(problems: readonly { path: string; reason: string }[], actions: ActionNode): { text: string; title: string } {
  const [first] = problems;
  if (!first) return { text: "", title: "" };
  const at = topStepIndex(actions, reportPath(first.path));
  const n = at === null ? null : stepNumber(actions, at);
  const step = n === null ? "A step" : `Step ${n}`;
  const what = /^No action called\b/.test(first.reason) ? `${step} is missing` : `${step} needs a look`;
  const more = problems.length - 1;
  return { text: more > 0 ? `${what}, and ${more} more` : what, title: problems.map((p) => p.reason).join(" ") };
}

/** The words by a rule's Edit button (S-16): "ran 4 times", or "off". */
export function ranText(enabled: boolean, runs: number): string {
  if (!enabled) return "off";
  if (runs <= 0) return "not run yet";
  return runs === 1 ? "ran once" : `ran ${countText(runs)} times`;
}

// ---------- errors ----------

export type CommandField = "name" | "aliases" | "reply" | "permission" | "cooldown" | "userCooldown" | "price";
export type TimedField = "name" | "messages" | "interval" | "minChatLines" | "onlyWhenLive";

/**
 * Which field a Core message is about, so it can be shown next to that field. Null: show it at the
 * top of the form. The words themselves are always the Core's. `typedName` is the name in the
 * form, to tell "your name is taken" from "one of your other names is taken".
 */
export function commandErrorField(message: string, typedName = ""): CommandField | null {
  if (/^The command name\b/.test(message)) return "name";
  if (/^Each other name\b|^The other names\b|^A command can have at most\b|^!\w+ is used twice\b/.test(message)) return "aliases";
  const taken = /^!(\w+) is already used by\b/.exec(message);
  if (taken) return taken[1] === stripBang(typedName).toLowerCase() ? "name" : "aliases";
  if (/^The reply\b|^A command or timed message cannot hold\b/.test(message)) return "reply";
  if (/^Who can use it\b/.test(message)) return "permission";
  if (/^The price\b/.test(message)) return "price";
  if (/^The cooldown for each viewer\b/.test(message)) return "userCooldown";
  if (/^The cooldown\b/.test(message)) return "cooldown";
  return null;
}

/** As commandErrorField, for a timer. `index` is the message it names (0 for the first). */
export function timedErrorField(message: string): { field: TimedField; index: number | null } | null {
  if (/^The name\b/.test(message)) return { field: "name", index: null };
  const numbered = /^Message (\d+)\b/.exec(message);
  if (numbered) return { field: "messages", index: Number(numbered[1]) - 1 };
  if (/^The message\b|^The messages\b|^A timed message (needs|can rotate)\b|^A command or timed message cannot hold\b/.test(message))
    return { field: "messages", index: 0 };
  if (/^How often\b/.test(message)) return { field: "interval", index: null };
  if (/^The chat lines\b/.test(message)) return { field: "minChatLines", index: null };
  if (/^Only while live\b/.test(message)) return { field: "onlyWhenLive", index: null };
  return null;
}

/** The words to show when a save, switch or delete fails. `error` is what the bridge threw. */
export function failureText(error: unknown, doing: "save" | "change" | "delete"): string {
  const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  const message = error instanceof Error ? error.message : "";
  // The Core's commands module speaks for itself; the IPC layer's own messages are not for streamers.
  if ((code === "bad_request" || code === "internal") && message && !/^params of |^The Core could not complete/.test(message)) return message;
  if (code === "bad_request") return "ShowSteward could not read this form. Check each value and try again.";
  const what = doing === "save" ? "Nothing was saved" : doing === "delete" ? "Nothing was deleted" : "Nothing was changed";
  return `${what} because ShowSteward's background service did not answer. Try again in a moment.`;
}

/**
 * S-13-lights: what the Core says would stop a step working now ("Home Assistant isn't connected"), by where the step is
 * in the list shown. `problems` are in the steps as saved ("actions.steps[2]"); `shownAt[i]` is where saved step i is shown
 * (a chat step still waiting for its words isn't saved). A problem whose step isn't shown any more is left out.
 */
export function commandStepProblems(
  problems: NonNullable<ChatCommandMessage["problems"]>,
  shownAt: readonly number[],
): { path: (string | number)[]; reason: string }[] {
  return problems.flatMap((p) => {
    const [first, index, ...rest] = reportPath(p.path);
    if (first !== "steps" || typeof index !== "number") return [];
    const shown = shownAt[index];
    return shown === undefined ? [] : [{ path: ["steps", shown, ...rest], reason: p.reason }];
  });
}

const isChatStep = (n: ActionNode): boolean => n.type === "action" && (n.action === "chat.command-reply" || n.action === "chat.send");
/** A chat step still waiting for its words. */
const emptyMessage = (n: ActionNode): boolean => isChatStep(n) && n.type === "action" && (typeof n.params.text === "string" ? n.params.text : "").trim() === "";

/**
 * The steps as they are saved: a chat step still waiting for its words is left out until it has some, so adding
 * one does not stop the rest saving. `at`: for each step saved, where it is in the list shown.
 */
export function sendableSteps(steps: readonly ActionNode[]): { steps: ActionNode[]; at: number[] } {
  const kept: ActionNode[] = [];
  const at: number[] = [];
  steps.forEach((step, i) => {
    if (emptyMessage(step)) return;
    kept.push(withoutEmptyMessages(step));
    at.push(i);
  });
  return { steps: kept, at };
}

/** Nothing, where a chat step waiting for its words stood in a random choice or a case, so its place is kept. */
const NOTHING: ActionNode = { type: "sequence", steps: [], stopOnError: false };

/**
 * AUD5-2 (lesson 195): a chat step waiting for its words is left out at every depth, in a group, a same-time group, a
 * random choice or a case, so it never stops the rest saving. In a list it is taken out; where a place must hold a
 * step (a random choice, a case, Otherwise), it holds nothing until the words are typed.
 */
function withoutEmptyMessages(node: ActionNode): ActionNode {
  const inPlace = (n: ActionNode): ActionNode => (emptyMessage(n) ? NOTHING : withoutEmptyMessages(n));
  switch (node.type) {
    case "sequence":
      return { ...node, steps: node.steps.filter((s) => !emptyMessage(s)).map(withoutEmptyMessages) };
    case "parallel":
      return { ...node, branches: node.branches.filter((s) => !emptyMessage(s)).map(withoutEmptyMessages) };
    case "random":
      return { ...node, choices: node.choices.map((c) => ({ ...c, action: inPlace(c.action) })) };
    case "first":
      return { ...node, cases: node.cases.map((c) => ({ ...c, action: inPlace(c.action) })), otherwise: node.otherwise ? inPlace(node.otherwise) : null };
    default:
      return node;
  }
}
