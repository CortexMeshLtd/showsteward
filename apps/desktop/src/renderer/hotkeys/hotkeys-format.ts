/**
 * S-20 Hotkeys and S-28's hotkey rows, the parts without React (tested alone): the table's lines in
 * the mock-up's groups, the paired "Stream volume up / down" row, each status's chip, the banner for
 * keys another program has, the choices "Add a hotkey" offers, and reading pressed keys from a
 * keyboard event into the one spelling (protocol hotkeys.ts).
 */
import {
  ADDABLE_HOTKEY_ACTIONS,
  hotkeyWords,
  keyCapText as capText,
  mixerActionLabel,
  parseHotkey,
  REMOTE_ACTION_GROUP_LABELS,
  REMOTE_ACTION_GROUPS,
  remoteAction,
  type HotkeyRow,
  type HotkeyStatus,
  type HotkeysState,
  type RemoteActionGroup,
  type RemoteActionId,
  type RemoteActionInput,
  type RemoteChoices,
} from "@showsteward/protocol";
import type { IconName, Tone } from "@showsteward/ui";

/** The switch for the media buttons, which is on Hotkeys (S-20) and in Music settings (S-M12). */
export const MEDIA_BUTTONS = {
  title: "Use the media buttons on my headphones and keyboard",
  text: "Play, pause and skip there control ShowSteward's music. Switch it off if your headphones stop and start the music when you take them off and put them on. A site in the web player still answers them.",
} as const;

/** One line of S-20's table. */
export type HotkeyLine =
  | { kind: "group"; group: RemoteActionGroup; label: string }
  /** One action, or the two volume rows shown as one ("Stream volume up / down"). */
  | { kind: "row"; key: string; label: string; rows: readonly HotkeyRow[]; status: HotkeyStatus; sameAs: string | null }
  | { kind: "media"; on: boolean }
  | { kind: "add" };

/** The groups S-20 always shows, even with no rows in them; the others only when they have one. */
const ALWAYS: ReadonlySet<RemoteActionGroup> = new Set(["alerts", "music", "commands", "windows"]);
const PAIRED = { up: "music.volume-up", down: "music.volume-down" } as const;

const groupOf = (row: HotkeyRow): RemoteActionGroup => remoteAction(row.action)?.group ?? "windows";

/** Which of two statuses the paired row shows: a problem first, then working, then not set. */
const RANK: Readonly<Record<HotkeyStatus, number>> = { taken: 0, same: 1, unavailable: 2, waiting: 3, working: 4, "not-set": 5 };

export function hotkeyLines(state: HotkeysState): HotkeyLine[] {
  const lines: HotkeyLine[] = [];
  for (const group of REMOTE_ACTION_GROUPS) {
    const rows = state.rows.filter((r) => groupOf(r) === group);
    if (rows.length === 0 && !ALWAYS.has(group)) continue;
    lines.push({ kind: "group", group, label: REMOTE_ACTION_GROUP_LABELS[group] });
    const up = rows.find((r) => r.action === PAIRED.up);
    const down = rows.find((r) => r.action === PAIRED.down);
    for (const row of rows) {
      if (up && down && row === down) continue;
      if (up && down && row === up) {
        const shown = RANK[up.status] <= RANK[down.status] ? up : down;
        lines.push({ kind: "row", key: "music.volume", label: "Stream volume up / down", rows: [up, down], status: shown.status, sameAs: shown.sameAs });
        continue;
      }
      lines.push({ kind: "row", key: row.id, label: row.label, rows: [row], status: row.status, sameAs: row.sameAs });
    }
    if (group === "music") lines.push({ kind: "media", on: state.mediaKeys });
    if (group === "commands") lines.push({ kind: "add" });
  }
  return lines;
}

/** The same, a group at a time: each begins with its heading. */
export function hotkeyGroups(state: HotkeysState): { id: string; label: string; lines: HotkeyLine[] }[] {
  const groups: { id: string; label: string; lines: HotkeyLine[] }[] = [];
  for (const line of hotkeyLines(state)) {
    if (line.kind === "group") groups.push({ id: line.group, label: line.label, lines: [] });
    groups.at(-1)?.lines.push(line);
  }
  return groups;
}

/** A status's chip; null for none (a row that is not set shows "Not set" instead). */
export function statusChip(status: HotkeyStatus, sameAs: string | null): { tone: Tone | undefined; icon: IconName | undefined; text: string } | null {
  switch (status) {
    case "working":
      return { tone: "good", icon: "check", text: "Working" };
    case "taken":
      return { tone: "warn", icon: "alert", text: "Taken by another program" };
    case "same":
      return { tone: "warn", icon: "alert", text: `Same as ${sameAs ?? "another hotkey"}` };
    case "unavailable":
      return { tone: "warn", icon: "alert", text: "Can't work on this system" };
    case "waiting":
      return { tone: undefined, icon: "clock", text: "Starting" };
    case "not-set":
      return null;
  }
}

/** Taken and "Same as" rows get a filled Change button, as the mock-up draws them. */
export const needsChange = (status: HotkeyStatus): boolean => status === "taken" || status === "same";

/** As this computer's own keyboard has them: a Mac has Command where others have the Windows key. */
const onMac = (): boolean => navigator.userAgent.includes("Macintosh");
export const keyCapText = (part: string): string => capText(part, onMac());
/** "Ctrl + Alt + P", for screen readers and toasts. */
export const wordsOfKeys = (keys: string): string => hotkeyWords(keys, onMac());

/** The key caps for a shortcut: "Ctrl+Alt+Up" is Ctrl, Alt, ↑. */
export const keyCaps = (keys: string): string[] => keys.split("+").map(keyCapText);

/**
 * The paired row's two shortcuts, as the mock-up writes them: the shared Ctrl and Alt once, then
 * "↑ / ↓". Shortcuts that don't share their modifiers are each written in full.
 */
export function pairedCaps(up: string | null, down: string | null): { shared: string[]; first: string[] | null; second: string[] | null } {
  if (up === null || down === null) return { shared: [], first: up === null ? null : keyCaps(up), second: down === null ? null : keyCaps(down) };
  const a = up.split("+");
  const b = down.split("+");
  const sameMods = a.length === b.length && a.slice(0, -1).every((m, i) => m === b[i]);
  if (!sameMods) return { shared: [], first: keyCaps(up), second: keyCaps(down) };
  return { shared: a.slice(0, -1).map(keyCapText), first: [keyCapText(a.at(-1)!)], second: [keyCapText(b.at(-1)!)] };
}

/** The words a system uses for itself in S-20's banner. */
export const systemName = (userAgent: string): string => (userAgent.includes("Windows") ? "Windows" : userAgent.includes("Mac") ? "macOS" : "Your system");

/** S-20's warning banner, for the rows another program has the keys of; null when there are none. */
export function takenBanner(state: HotkeysState, system: string): { title: string; text: string; first: HotkeyRow } | null {
  const taken = state.rows.filter((r) => r.status === "taken" && r.keys !== null);
  const first = taken[0];
  if (!first) return null;
  if (taken.length === 1)
    return {
      title: `${wordsOfKeys(first.keys!)} is already taken by another program`,
      text: `${system} gives a shortcut to whichever program asks first, so "${first.label}" won't work at the moment. Choose different keys, or close the other program and try again.`,
      first,
    };
  return {
    title: `${taken.length} shortcuts are already taken by other programs`,
    text: `${system} gives a shortcut to whichever program asks first, so the ones marked below won't work at the moment. Choose different keys, or close the other programs and try again.`,
    first,
  };
}

// ---------------------------------------------------------------- reading the keys pressed

/** What a keydown says, from the fields a KeyboardEvent has. */
export interface PressedKeys {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  /** What the keys type ("p", "ś"), or a key's name ("Control", "Dead"). */
  key: string;
  /**
   * Alt Gr is held, or Ctrl and Alt are and type a character on this keyboard layout: the browser then
   * says AltGraph and leaves Ctrl and Alt out.
   */
  altGraph: boolean;
}

const CODE_KEYS: Readonly<Record<string, string>> = {
  Space: "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  Delete: "Delete",
  Backspace: "Backspace",
  Tab: "Tab",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Escape: "Escape",
  Minus: "-",
  Equal: "=",
  BracketLeft: "[",
  BracketRight: "]",
  Semicolon: ";",
  Quote: "'",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Backslash: "\\",
  IntlBackslash: "\\",
  Backquote: "`",
  NumpadDecimal: "numdec",
  NumpadAdd: "numadd",
  NumpadSubtract: "numsub",
  NumpadMultiply: "nummult",
  NumpadDivide: "numdiv",
};

const MODIFIER_CODES = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/;

/** The key a KeyboardEvent.code names ("KeyP" is P), or null for one a hotkey can't use. */
export function keyOfCode(code: string): string | null {
  const letter = /^Key([A-Z])$/.exec(code);
  if (letter) return letter[1]!;
  const digit = /^Digit(\d)$/.exec(code);
  if (digit) return digit[1]!;
  const numpad = /^Numpad(\d)$/.exec(code);
  if (numpad) return `num${numpad[1]}`;
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  return CODE_KEYS[code] ?? null;
}

/**
 * Reads one keydown while "Press the keys you want" is open:
 *   modifiers  only Ctrl, Alt, Shift or the Windows key so far ("Ctrl + Alt + ..." is shown)
 *   cancel     Esc on its own
 *   keys       a whole shortcut in the one spelling; `types` is the character the same keys type on this
 *              keyboard layout (Windows counts Alt Gr as Ctrl + Alt), or null
 *   problem    a shortcut that can't be a hotkey, and why
 */
export type CaptureStep =
  { kind: "modifiers"; held: string[] } | { kind: "cancel" } | { kind: "keys"; keys: string; types: string | null } | { kind: "problem"; reason: string };

/** The modifiers held down, in the one spelling. */
export const modifiersOf = (held: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): string[] =>
  [held.ctrlKey && "Ctrl", held.altKey && "Alt", held.shiftKey && "Shift", held.metaKey && "Super"].filter((m): m is string => Boolean(m));

export function readPress(e: PressedKeys): CaptureStep {
  const mods = modifiersOf({ ...e, ctrlKey: e.ctrlKey || e.altGraph, altKey: e.altKey || e.altGraph });
  if (MODIFIER_CODES.test(e.code)) return { kind: "modifiers", held: mods.map(keyCapText) };
  const key = keyOfCode(e.code);
  if (key === "Escape" && mods.length === 0) return { kind: "cancel" };
  if (key === null) return { kind: "problem", reason: "ShowSteward can't use that key in a hotkey. Try a letter, a number or an F key." };
  const parsed = parseHotkey([...mods, key].join("+"));
  if (!parsed.ok) return { kind: "problem", reason: parsed.reason };
  const types = !e.altGraph || e.metaKey ? null : e.key === "Dead" ? "an accent" : [...e.key].length === 1 && e.key !== " " ? `"${e.key}"` : null;
  return { kind: "keys", keys: parsed.keys, types };
}

/** What the capture says when the keys also type something: they may be used, on a second press. */
export const typesNote = (keys: string, types: string): string =>
  `${wordsOfKeys(keys)} types ${types} on your keyboard, so typing that would set this off. Press it again to use it anyway, or choose other keys.`;

// ---------------------------------------------------------------- "Add a hotkey"

/** One choice in "Add a hotkey": an action, with what it points at if it needs one. */
export interface AddChoice {
  value: string;
  label: string;
  action: RemoteActionId;
  input: RemoteActionInput;
}

/** The choices, in groups: commands, effects and rules first (the button's words), then everything else. */
export function addChoices(choices: RemoteChoices | null, rows: readonly HotkeyRow[]): { label: string; options: AddChoice[] }[] {
  const have = (action: string, target?: string): boolean => rows.some((r) => r.action === action && (target === undefined || r.input.target === target));
  const groups: { label: string; options: AddChoice[] }[] = [];
  const push = (label: string, options: AddChoice[]): void => {
    const left = options.filter((o) => !have(o.action, o.input.target));
    if (left.length > 0) groups.push({ label, options: left });
  };
  const c = choices;
  push(
    "Commands",
    (c?.commands ?? []).map((x) => ({ value: `commands.run:${x.id}`, label: `Run !${x.name}`, action: "commands.run", input: { target: x.id } })),
  );
  push(
    "Effects",
    (c?.animations ?? []).map((x) => ({ value: `effects.play:${x.id}`, label: `Play "${x.name}"`, action: "effects.play", input: { target: x.id } })),
  );
  push(
    "Rules",
    (c?.rules ?? []).map((x) => ({ value: `rules.run:${x.id}`, label: `Run "${x.name}"`, action: "rules.run", input: { target: x.id } })),
  );
  for (const group of REMOTE_ACTION_GROUPS) {
    if (group === "commands" || group === "windows") continue;
    const options: AddChoice[] = [];
    for (const info of ADDABLE_HOTKEY_ACTIONS.filter((a) => a.group === group)) {
      const id = info.id as RemoteActionId;
      if (!info.target || info.targetOptional) options.push({ value: id, label: info.label, action: id, input: {} });
      if (info.target === "scene")
        for (const scene of c?.scenes ?? []) options.push({ value: `${id}:${scene}`, label: `Switch to "${scene}"`, action: id, input: { target: scene } });
      if (info.target === "input")
        for (const input of c?.inputs ?? [])
          options.push({ value: `${id}:${input}`, label: `Mute or unmute "${input}"`, action: id, input: { target: input } });
      if (info.target === "playlist")
        for (const list of c?.playlists ?? [])
          options.push({ value: `${id}:${list.id}`, label: `Play the playlist "${list.name}"`, action: id, input: { target: list.id } });
      if (info.target === "counter")
        for (const counter of c?.counters ?? []) {
          const what = id === "counters.add" ? `add ${counter.step}` : id === "counters.subtract" ? `take ${counter.step} away` : "reset";
          options.push({ value: `${id}:${counter.id}`, label: `${counter.name}: ${what}`, action: id, input: { target: counter.id } });
        }
      if (info.target === "wheel")
        for (const wheel of c?.wheels ?? [])
          options.push({ value: `${id}:${wheel.id}`, label: `Spin "${wheel.name}"`, action: id, input: { target: wheel.id } });
      if (info.target === "giveaway")
        for (const g of c?.giveaways ?? [])
          options.push({ value: `${id}:${g.id}`, label: `Run the giveaway "${g.name}"`, action: id, input: { target: g.id } });
      // Decision 77: a hotkey for each game, and one for Default.
      if (info.target === "game-layout")
        for (const g of c?.gameLayouts ?? []) options.push({ value: `${id}:${g.id}`, label: `Game layout: ${g.name}`, action: id, input: { target: g.id } });
      // Decision 81: louder, quieter and mute for each of the mixer's sounds.
      if (info.target === "mixer-channel")
        for (const s of c?.mixerChannels ?? [])
          options.push({
            value: `${id}:${s.id}`,
            label: mixerActionLabel(id, s.name),
            action: id,
            input: { target: s.id },
          });
      // Decision record 48: a hotkey switches a widget, in every layout that has it.
      if (info.target === "widget")
        for (const w of c?.widgets ?? []) options.push({ value: `${id}:${w.id}`, label: `Show or hide "${w.name}"`, action: id, input: { target: w.id } });
    }
    push(REMOTE_ACTION_GROUP_LABELS[group], options);
  }
  return groups;
}

/**
 * Decision 68: the pot a Coins raffle's hotkey carries, as typed ("5,000" is 5000). Empty is the raffle's own pot
 * (value undefined); anything else that isn't a whole number in range says why.
 */
export function readPot(typed: string, min: number, max: number): { value: number | undefined } | { problem: string } {
  const raw = typed.replace(/[,\s]/g, "");
  if (raw === "") return { value: undefined };
  if (!/^\d+$/.test(raw)) return { problem: "Type a whole number, or leave it empty." };
  const n = Number(raw);
  if (n < min || n > max) return { problem: `Between ${min.toLocaleString("en-GB")} and ${max.toLocaleString("en-GB")}.` };
  return { value: n };
}

// ---------------------------------------------------------------- S-28's rows

export type CounterHotkeyAction = "counters.add" | "counters.subtract" | "counters.reset";
export const COUNTER_HOTKEY_ACTIONS: readonly CounterHotkeyAction[] = ["counters.add", "counters.subtract", "counters.reset"];

/** A counter's row for one action, if it has one. */
export const counterRow = (state: HotkeysState | null, counterId: string, action: CounterHotkeyAction): HotkeyRow | null =>
  state?.rows.find((r) => r.action === action && r.input.target === counterId && r.input.value === undefined) ?? null;
