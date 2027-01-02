/**
 * Words and small sums for S-21 Decks and S-22 the deck layout editor. Pure, so it is tested alone.
 */
import {
  DECK_LIMITS,
  DISCORD_ACTION,
  HA_ACTION,
  RUN_PROGRAM_ACTION,
  WEB_REQUEST_ACTION,
  actionStepsOf,
  deckButtonNeverForMods,
  REMOTE_ACTION_GROUP_LABELS,
  REMOTE_ACTION_GROUPS,
  TARGET_WORDS,
  needsTarget,
  deckButtonFor,
  mixerActionParts,
  remoteAction,
  remoteActionsFor,
  type ActionNode,
  type DeckButton,
  type DeckLayout,
  type DeckPage,
  type DeckSettings,
  type LocalAppId,
  type RemoteActionId,
  type RemoteActionInput,
  type RemoteApiState,
  type RemoteChoices,
  type RemoteDeviceForm,
  secondsWords,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";
import type { AppPluginLink, AppSystemLink } from "../../bridge/app-pages-api.js";
import { timeOfDay } from "../clock.js";
import { dateLocale } from "../language.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

type Client = RemoteApiState["clients"][number];

/** "1:47": what is left of a code or a request. */
export function countdown(until: number, now: number): string {
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

/** "tonight at 20:31", "yesterday", "9 days ago", "on 3 December". */
export function usedWhen(at: number, now: number): string {
  const then = new Date(at);
  const today = new Date(now);
  if (today.toDateString() === then.toDateString()) {
    if (now - at < MINUTE) return "just now";
    return `${then.getHours() >= 17 ? "tonight" : "today"} at ${timeOfDay(then)}`;
  }
  const yesterday = new Date(now - DAY);
  if (yesterday.toDateString() === then.toDateString()) return "yesterday";
  const days = Math.floor((now - at) / DAY);
  if (days < 31) return `${days} days ago`;
  return `on ${then.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`;
}

/** S-21's row line: "Paired 3 December · last used tonight at 20:31". */
export function pairedLine(client: Client, now: number): string {
  const made = new Date(client.createdAt);
  const parts = [`${client.kind === "device" ? "Paired" : "Added"} ${made.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" })}`];
  parts.push(client.lastUsedAt === null ? "not used yet" : `last used ${usedWhen(client.lastUsedAt, now)}`);
  if (client.kind === "device" && !client.scopes.includes("moderate")) parts.push("no moderation keys");
  if (client.kind === "device" && client.panicKey === false) parts.push("no panic key");
  return parts.join(" · ");
}

/**
 * What a paired device is, as its browser said; for one paired before that was kept, what its first name shows
 * ("iPhone · Safari"). Null where neither says, such as an older one that was given another name.
 */
export function deviceForm(client: Pick<Client, "name" | "form">): RemoteDeviceForm | null {
  if (client.form) return client.form;
  if (/^(iPhone|Android phone|Pixel \d)/.test(client.name)) return "phone";
  if (/^(iPad|Android tablet|Pixel Tablet)/.test(client.name)) return "tablet";
  return /^(Windows PC|Mac|Chromebook|Linux PC)\b/.test(client.name) ? "computer" : null;
}

/** "one phone", "two tablets": the paired devices by what they are, each with its number in words (`inWords`). */
export function devicesByForm(clients: readonly Pick<Client, "kind" | "name" | "form">[], inWords: (n: number) => string): string[] {
  const devices = clients.filter((c) => c.kind === "device").map(deviceForm);
  return (["phone", "tablet", "computer", null] as const).flatMap((form) => {
    const n = devices.filter((d) => d === form).length;
    const word = form ?? "device";
    return n === 0 ? [] : [`${inWords(n)} ${n === 1 ? word : `${word}s`}`];
  });
}

/** A tablet's icon is a screen; a phone's a phone. */
export const deviceIcon = (client: Pick<Client, "name" | "form">): IconName => {
  const form = deviceForm(client);
  return form === "tablet" || form === "computer" || (form === null && /tablet|tab\b/i.test(client.name) && !/phone/i.test(client.name)) ? "monitor" : "phone";
};

/** S-21's heading: "Paired devices · 2". */
export const devicesHeading = (state: RemoteApiState | null): string => `Paired devices · ${state?.clients.filter((c) => c.kind === "device").length ?? 0}`;

/** One hardware deck's row on S-21. */
export interface HardwareRow {
  id: LocalAppId;
  name: string;
  icon: IconName;
  connected: boolean;
  text: string;
  /** The plugin's download, by the name the window process knows it by. */
  plugin: AppPluginLink;
  /** While connected: the deck maker's app, where its keys are set up ("Open Stream Deck"); null where there is no official way to open it. */
  open: { label: string; link: AppSystemLink } | null;
}

/** "Stream Deck + connected · 14 ShowSteward buttons showing": what the plugin says is plugged in, from the deck maker's SDK. */
export function devicesText(devices: readonly { model: string; keys: number }[]): string | null {
  if (devices.length === 0) return null;
  const models = devices.map((d) => d.model);
  const named = models.length === 1 ? models[0]! : `${models.slice(0, -1).join(", ")} and ${models.at(-1)!}`;
  const keys = devices.reduce((n, d) => n + d.keys, 0);
  return `${named} connected · ${keys === 0 ? "no" : keys} ShowSteward button${keys === 1 ? "" : "s"} showing`;
}

/**
 * S-21's Stream Deck and Loupedeck rows. ShowSteward only knows a plugin while it is connected, so a
 * row never says "installed" or "not installed": it says what is connected, or how one connects.
 * `connected`: while the background service is gone no plugin is connected to it.
 */
export function hardwareRows(state: RemoteApiState | null, now: number, connected: boolean): HardwareRow[] {
  const row = (id: LocalAppId, name: string, icon: IconName, what: string, plugin: AppPluginLink, open: HardwareRow["open"]): HardwareRow => {
    const seen = state?.localApps.find((a) => a.id === id);
    const here = connected && seen?.connected === true;
    // The Stream Deck's SDK tells its plugin what is plugged in; the Loupedeck's does not, so that row says what it can do.
    const plugged = here ? devicesText(seen.devices) : null;
    const text = here
      ? `Plugin ${seen.version} · ${plugged ?? what}`
      : `${what}. ${seen ? `Last connected ${usedWhen(seen.lastSeenAt, now)}` : "The ShowSteward plugin connects by itself once it is installed"}.`;
    return { id, name, icon, connected: here, text, plugin, open: here ? open : null };
  };
  return [
    row("stream-deck", "Elgato Stream Deck", "grid", "Keys, and dials on a Stream Deck +", "streamDeckPlugin", {
      label: "Open Stream Deck",
      link: "streamDeckApp",
    }),
    // Logi's plugin SDK has no way to open its app, nor says which device is plugged in.
    row("loupedeck", "Loupedeck", "sliders", "Buttons and dials, including music volume on a dial", "loupedeckPlugin", null),
  ];
}

// ---------------------------------------------------------------- S-22: the Actions list

/** One entry of the Actions list: what a dropped or picked action puts on a button. */
export interface ActionEntry {
  key: string;
  label: string;
  icon: IconName;
  action: RemoteActionId;
  input: RemoteActionInput;
  /** The name of what it points at ("hype" for !hype), for the button's label. */
  targetName?: string;
  /** Monospace in the list, as the mock-up draws commands. */
  mono?: boolean;
}

/** The Actions list's groups in S-22's order: commands, effects and rules from the streamer's own, then the one action list. */
export function actionGroups(choices: RemoteChoices | null): { label: string; entries: ActionEntry[] }[] {
  const groups: { label: string; entries: ActionEntry[] }[] = [];
  for (const group of REMOTE_ACTION_GROUPS) {
    const entries: ActionEntry[] = [];
    if (group === "commands") {
      for (const c of choices?.commands ?? [])
        entries.push({
          key: `cmd:${c.id}`,
          label: `!${c.name}`,
          icon: "command",
          action: "commands.run",
          input: { target: c.id },
          targetName: c.name,
          mono: true,
        });
      for (const a of choices?.animations ?? [])
        entries.push({ key: `fx:${a.id}`, label: a.name, icon: "sparkle", action: "effects.play", input: { target: a.id }, targetName: a.name });
      for (const r of choices?.rules ?? [])
        entries.push({ key: `rule:${r.id}`, label: r.name, icon: "zap", action: "rules.run", input: { target: r.id }, targetName: r.name });
    }
    for (const info of remoteActionsFor("deck").filter((a) => a.group === group)) {
      // Commands, effects and rules are listed by name above; each of them needs one chosen.
      if (group === "commands") continue;
      // Decision record 48: a button for each widget in the layouts, by name.
      if (info.id === "overlay.widget") {
        for (const w of choices?.widgets ?? [])
          entries.push({ key: `widget:${w.id}`, label: w.name, icon: "eye", action: "overlay.widget", input: { target: w.id }, targetName: w.name });
        continue;
      }
      // Decision 68 (S-22-giveaways): "Run Elden Ring key", a button for each saved giveaway.
      if (info.id === "giveaways.run") {
        for (const g of choices?.giveaways ?? [])
          entries.push({ key: `giveaway:${g.id}`, label: `Run ${g.name}`, icon: "gift", action: "giveaways.run", input: { target: g.id }, targetName: g.name });
        continue;
      }
      entries.push({ key: info.id, label: info.label, icon: info.icon as IconName, action: info.id as RemoteActionId, input: {} });
    }
    if (entries.length > 0) groups.push({ label: REMOTE_ACTION_GROUP_LABELS[group], entries });
  }
  return groups;
}

/** The entries whose words contain the search, group by group (empty groups go). */
export function filterGroups(groups: ReturnType<typeof actionGroups>, search: string): ReturnType<typeof actionGroups> {
  const q = search.trim().toLowerCase();
  if (!q) return groups;
  return groups
    .map((g) => ({ label: g.label, entries: g.entries.filter((e) => e.label.toLowerCase().includes(q) || g.label.toLowerCase().includes(q)) }))
    .filter((g) => g.entries.length > 0);
}

/** A new button for an entry: the action's words, its icon, and asks first when the action costs something. */
export function buttonFromEntry(entry: ActionEntry): DeckButton {
  const info = remoteAction(entry.action)!;
  const input: RemoteActionInput = { ...entry.input };
  if (info.value && info.value.default !== null && input.value === undefined && info.kind !== "slider") input.value = info.value.default;
  return deckButtonFor(entry.action, input, entry.targetName);
}

/** The name of what a button points at, from the choices; undefined when it is not known. */
export function targetName(button: DeckButton, choices: RemoteChoices | null): string | undefined {
  const t = button.input.target;
  if (!t || !choices) return undefined;
  switch (remoteAction(button.action)?.target) {
    case "command":
      return choices.commands.find((c) => c.id === t)?.name;
    case "rule":
      return choices.rules.find((r) => r.id === t)?.name;
    case "animation":
      return choices.animations.find((a) => a.id === t)?.name;
    case "counter":
      return choices.counters.find((c) => c.id === t)?.name;
    case "playlist":
      return choices.playlists.find((p) => p.id === t)?.name;
    case "wheel":
      return choices.wheels.find((w) => w.id === t)?.name;
    case "giveaway":
      return choices.giveaways.find((g) => g.id === t)?.name;
    case "game-layout":
      return choices.gameLayouts.find((g) => g.id === t)?.name;
    case "mixer-channel":
      return choices.mixerChannels.find((s) => s.id === t)?.name;
    case "widget":
      return choices.widgets.find((w) => w.id === t)?.name;
    default:
      return t;
  }
}

/**
 * The button pointed at one of the mixer's sounds (decision 81). A label and an icon still as they came follow the choice, so
 * two sliders never both say "Volume"; ones the streamer chose stay.
 */
export function pointAtSound(button: DeckButton, target: string | undefined, choices: RemoteChoices | null): DeckButton {
  const was = deckButtonFor(button.action, button.input, targetName(button, choices));
  const { target: _was, ...rest } = button.input;
  const next = { ...button, input: target ? { ...rest, target } : rest };
  const is = deckButtonFor(button.action, next.input, targetName(next, choices));
  return { ...next, label: button.label === was.label ? is.label : button.label, icon: button.icon === was.icon ? is.icon : button.icon };
}

/** S-22's "Does": "Run the command !hype", "Switch to "BRB"", "Pause or resume alerts". */
export function doesText(button: DeckButton, choices: RemoteChoices | null): string {
  const info = remoteAction(button.action);
  if (!info) return button.label;
  const name = targetName(button, choices);
  if (info.target && needsTarget(info) && !button.input.target) return `${info.label}: choose a ${TARGET_WORDS[info.target]}`;
  switch (button.action) {
    case "commands.run":
      return name ? `Run the command !${name}` : "Run a command that has been deleted";
    case "effects.play":
      return name ? `Play the effect "${name}"` : "Play an effect that has been deleted";
    case "rules.run":
      return name ? `Run the rule "${name}"` : "Run a rule that has been deleted";
    case "obs.scene":
      return `Switch to "${button.input.target}"`;
    case "music.playlist":
      return name ? `Play the playlist "${name}"` : "Play a playlist that has been deleted";
    case "polls.start":
      return button.input.poll?.question ? `Start the poll "${button.input.poll.question}"` : info.label;
    case "predictions.start":
      return button.input.prediction?.question ? `Start the prediction "${button.input.prediction.question}"` : info.label;
    case "twitch.ad":
      return `Run a ${button.input.value ?? 90} second ad`;
    case "wheels.spin":
      return name ? `Spin "${name}"` : "Spin a wheel that has been deleted";
    case "giveaways.run":
      return name ? `Run the giveaway "${name}"` : "Run a giveaway that has been deleted";
    case "giveaways.raffle":
      return button.input.value ? `Start a Coins raffle for ${button.input.value.toLocaleString("en-GB")}` : "Start a Coins raffle with its own pot";
    case "overlay.widget": {
      if (!name) return "Show or hide a widget that is no longer in your layouts";
      const verb = button.input.show === undefined ? "Show or hide" : button.input.show ? "Show" : "Hide";
      const layout = button.input.layout ? choices?.layouts.find((l) => l.id === button.input.layout)?.name : undefined;
      const where = button.input.layout ? ` in "${layout ?? "a deleted layout"}"` : "";
      return `${verb} "${name}"${where}${backAfter(button.input.value)}`;
    }
    case "mixer.volume":
    case "mixer.louder":
    case "mixer.quieter":
    case "mixer.mute":
    case "mixer.ears-volume":
    case "mixer.ears-louder":
    case "mixer.ears-quieter":
    case "mixer.ears-mute": {
      if (!name) return "A sound that is no longer in the mixer";
      const { does, ears } = mixerActionParts(button.action)!;
      const what = does === "volume" ? `Set the volume of "${name}"` : does === "mute" ? `Mute or unmute "${name}"` : `Make "${name}" ${does}`;
      return `${what}${ears ? " in your headphones" : ""}`;
    }
    case "overlay.game":
      return name ? `Put the game layout "${name}" on stream` : "Put a game layout that has been deleted on stream";
    case "overlay.whole": {
      const verb = button.input.show === undefined ? "Hide or show" : button.input.show ? "Show" : "Hide";
      return `${verb} the whole overlay${backAfter(button.input.value)}`;
    }
    default:
      return name ? `${info.label}: ${name}` : info.label;
  }
}

/** ", then put it back after 30 seconds", for the overlay's buttons with a time set. */
const backAfter = (seconds: number | undefined): string => (seconds ? `, then put it back after ${secondsWords(seconds)}` : "");

// ---------------------------------------------------------------- S-22: the grid

/** How many places the editor shows: the buttons, filled out to whole rows, and one more row to add to (at most the limit). */
export function slotCount(page: DeckPage, columns: number): number {
  let last = -1;
  page.buttons.forEach((b, i) => {
    if (b) last = i;
  });
  const rows = Math.ceil((last + 1) / columns) + 1;
  return Math.min(DECK_LIMITS.buttons, Math.max(columns * 4, rows * columns));
}

/** The page with `button` at `slot` (null clears it); empty places at the end are dropped. */
export function putButton(page: DeckPage, slot: number, button: DeckButton | null): DeckPage {
  const buttons = [...page.buttons];
  while (buttons.length <= slot) buttons.push(null);
  buttons[slot] = button;
  while (buttons.length > 0 && buttons[buttons.length - 1] === null) buttons.pop();
  return { ...page, buttons };
}

/** Moves the button at `from` to `to`; whatever was at `to` takes its place. */
export function moveButton(page: DeckPage, from: number, to: number): DeckPage {
  if (from === to) return page;
  const a = page.buttons[from] ?? null;
  const b = page.buttons[to] ?? null;
  return putButton(putButton(page, to, a), from, b);
}

/** A page id not yet used in the layout. */
export function newPageId(layout: DeckLayout): string {
  for (let n = layout.pages.length + 1; ; n++) {
    const id = `p${n}`;
    if (!layout.pages.some((p) => p.id === id)) return id;
  }
}

/** The page moved one place left (-1) or right (1). */
export function movePage(layout: DeckLayout, index: number, by: -1 | 1): DeckLayout {
  const to = index + by;
  if (to < 0 || to >= layout.pages.length) return layout;
  const pages = [...layout.pages];
  [pages[index], pages[to]] = [pages[to]!, pages[index]!];
  return { ...layout, pages };
}

// ---------------------------------------------------------------- S-27 and S-28: a counter's deck buttons

/** Every deck button for a counter, with the page it is on. */
export function counterButtons(settings: DeckSettings | null, counterId: string): { page: string; label: string; form: "phone" | "tablet" }[] {
  if (!settings) return [];
  const found: { page: string; label: string; form: "phone" | "tablet" }[] = [];
  for (const form of ["phone", "tablet"] as const)
    for (const page of settings[form].pages)
      for (const b of page.buttons)
        if (b && b.action.startsWith("counters.") && b.input.target === counterId) found.push({ page: page.name, label: b.label, form });
  return found;
}

/** S-28: "1 deck button: "Deaths" on your Main page"; "3 deck buttons, on Main and Mod". */
export function counterButtonsText(found: ReturnType<typeof counterButtons>): string {
  if (found.length === 0) return "No deck buttons yet";
  const pages = [...new Set(found.map((f) => f.page))];
  if (found.length === 1) return `1 deck button: "${found[0]!.label}" on your ${found[0]!.page} page`;
  return `${found.length} deck buttons, on ${pages.length === 1 ? `your ${pages[0]} page` : `${pages.slice(0, -1).join(", ")} and ${pages[pages.length - 1]}`}`;
}

/**
 * S-28's "Add a deck button": an Add button for the counter in the first free place on the phone
 * deck's first page of buttons with room; null when that deck has no page of buttons, or they are all full.
 */
export function addCounterButton(settings: DeckSettings, counterId: string, counterName: string): { layout: DeckLayout; page: string } | null {
  const layout = settings.phone;
  /** The first empty place, else the one after the last button. */
  const freeSlot = (page: DeckPage): number => {
    const empty = page.buttons.indexOf(null);
    return empty === -1 ? page.buttons.length : empty;
  };
  const page = layout.pages.find((p) => p.kind === "buttons" && freeSlot(p) < DECK_LIMITS.buttons);
  if (!page) return null;
  const next = putButton(page, freeSlot(page), deckButtonFor("counters.add", { target: counterId }, counterName));
  return { layout: { ...layout, pages: layout.pages.map((p) => (p === page ? next : p)) }, page: page.name };
}

// ---------- S-22-mods (decision record 64): "Mods can press this" ----------

/** A rule as S-22-mods judges it: its name and what it runs. */
export interface RuleSteps {
  name: string;
  actions: ActionNode;
}

/** The kinds of rule step never for mods (MODVIEW_NEVER_WORDS), in the words S-22-mods uses; as the Core's desk-never.ts. */
function neverStep(action: string): string | null {
  if (action === RUN_PROGRAM_ACTION) return "a Run a program step";
  if (action === WEB_REQUEST_ACTION) return "a web request step";
  if (action === HA_ACTION) return "a Home Assistant step";
  if (action === DISCORD_ACTION) return "a Post to Discord step";
  if (action.startsWith("obs.")) return "an OBS step";
  return null;
}

/** Deck actions the Core never lets a mod press, besides deckButtonNeverForMods (desk-never.ts's NEVER_DECK, in its words). */
const NEVER_DECK: Readonly<Record<string, string>> = {
  "twitch.snooze-ad": "Ads are never for mods.",
  "warnings.show": "That opens a window on the streamer's computer, so it is never for mods.",
  "warnings.quiet": "The microphone warning is the streamer's own, so it is never for mods.",
};

type Never = { rule: string; step: string } | { problem: string };

/** The first thing in a rule never for mods, following "Run one of my rules" steps; null when there is none. */
function neverIn(id: string, rules: ReadonlyMap<string, RuleSteps>, seen: Set<string>): Never | null {
  if (seen.has(id)) return null;
  seen.add(id);
  const rule = rules.get(id);
  if (!rule) return { problem: "a rule that has been deleted" };
  for (const step of actionStepsOf(rule.actions)) {
    const never = neverStep(step.action);
    if (never) return { rule: rule.name, step: never };
    if (step.action !== "rule.run") continue;
    if (typeof step.params.rule !== "string") return { problem: "a rule that isn't chosen" };
    const other = neverIn(step.params.rule, rules, seen);
    if (other) return other;
  }
  return null;
}

/**
 * Why a deck button can never be pressed by mods (S-22-mods), in plain words; null when it can be ticked. It follows the
 * Core's deckPressNever (packages/core/src/modview/desk-never.ts), which judges again at every press: OBS, ads, the
 * windows and the microphone warning by the action itself; a held button or a slider; a command or rule by what it
 * would run (a Run a program, web request, Home Assistant, Post to Discord or OBS step, in it or in a rule it runs; what the running
 * order would do is judged at the press, decision 71).
 * `rules` is null until they are read: not knowing allows nothing (lesson 54).
 */
export function modsReason(
  button: Pick<DeckButton, "action" | "input">,
  rules: ReadonlyMap<string, RuleSteps> | null,
  choices: RemoteChoices | null,
): string | null {
  const own = deckButtonNeverForMods(button) ?? (Object.hasOwn(NEVER_DECK, button.action) ? NEVER_DECK[button.action]! : null);
  if (own) return own;
  const info = remoteAction(button.action);
  if (info?.kind === "hold") return "A button that is held down can't be pressed from the mod view.";
  if (info?.kind === "slider") return "A slider can't be pressed from the mod view.";
  if (button.action !== "commands.run" && button.action !== "rules.run") return null;
  const target = button.input.target;
  if (!target) return null;
  if (rules === null) return "ShowSteward is still checking what it runs.";
  if (!rules.has(target)) return button.action === "commands.run" ? "That command has been deleted." : "That rule has been deleted.";
  const found = neverIn(target, rules, new Set());
  if (!found) return null;
  const first = rules.get(target)?.name ?? "";
  const named =
    button.action === "commands.run"
      ? `!${choices?.commands.find((c) => c.id === target)?.name ?? first}`
      : `"${choices?.rules.find((r) => r.id === target)?.name ?? first}"`;
  if ("problem" in found) return `${named} runs ${found.problem}, so mods can't press it.`;
  return found.rule === first
    ? `${named} has ${found.step}, which is never for mods.`
    : `${named} runs "${found.rule}", which has ${found.step}. That is never for mods.`;
}
