/**
 * The web deck (roadmap 11.3 and 11.5; mock-ups S-22 and K-01 to K-05): its layouts, what a press
 * on it may run, and the pairing wire.
 *
 * A deck has two layouts, one for phones and one for tablets ("Tablets keep their own layout").
 * Each is pages of buttons, swiped or tapped between on the device. A page is one of:
 * - "buttons": a grid of buttons from the one action list (remote-actions.ts), each with its own
 *   label, icon, colour, "Ask before running" and "Show its state"; it may also show the next ad
 *   and what is playing on top (K-02's tiles), the OBS scenes (K-03) and the two volume sliders;
 * - "scenes": every OBS scene, following OBS, and the mic (K-02's Scenes page);
 * - "music": what is playing, the transport, both volumes, playlists and Hold to lower (K-04), and the
 *   mixer's sounds, each with a volume and a mute for the stream and the headphones, while the mixer is on (decision 81).
 *
 * A paired device presses buttons, never actions: it sends which page and which button, and the
 * Core runs what that button holds (`resolveDeckPress`). So a device can do what its deck shows
 * and nothing else, whatever it sends.
 */
import { z } from "zod";
import { NEVER_FOR_MODS_ACTIONS, NEVER_FOR_MODS_GROUPS } from "./modview.js";
import { checkPollDraft, checkPredictionDraft } from "./polls.js";
import {
  mixerActionParts,
  mixerHeard,
  mixerMuteIcon,
  mixerSound,
  remoteAction,
  remoteActionIdSchema,
  remoteActionInputSchema,
  remoteActionLit,
  remoteInputProblem,
  REMOTE_LIMITS,
  showTimeLeft,
  widgetShown,
  type RemoteActionCall,
  type RemoteActionId,
  type RemoteActionInfo,
  type RemoteActionInput,
  type RemoteState,
  type RemoteStateView,
} from "./remote-actions.js";

export const DECK_FORMS = ["phone", "tablet"] as const;
export const deckFormSchema = z.enum(DECK_FORMS);
export type DeckForm = z.output<typeof deckFormSchema>;

export const DECK_LIMITS = {
  pages: 8,
  /** Buttons on one page. */
  buttons: 48,
  label: 24,
  pageName: 16,
} as const;

/** S-22 "Buttons across": phones 2 to 4 (3 to start), tablets 4 to 6 (6 to start, as K-03). */
export const DECK_COLUMNS: Readonly<Record<DeckForm, readonly number[]>> = { phone: [2, 3, 4], tablet: [4, 5, 6] };

/** S-22's colour swatches: the theme's key colour, cyan, amber, green, or the plain key. */
export const DECK_COLOURS = ["plain", "pink", "cyan", "amber", "green"] as const;
export type DeckColour = (typeof DECK_COLOURS)[number];

/** The icons a button may have (the design system's names): the action list's, and S-22's extra few. */
export const DECK_ICONS = [
  "command",
  "sparkle",
  "zap",
  "star",
  "heart",
  "smile",
  "pause",
  "skip",
  "repeat",
  "volume",
  "volumeoff",
  "headphones",
  "clock",
  "play",
  "next",
  "prev",
  "music",
  "mic",
  "micoff",
  "obs",
  "tv",
  "filter",
  "disc",
  "flag",
  "video",
  "film",
  "megaphone",
  "pin",
  "users",
  "chat",
  "eye",
  "eyeoff",
  "sort",
  "stop",
  "award",
  "lock",
  "shield",
  "plus",
  "min",
  "hash",
  "refresh",
  "gift",
  "bell",
  "bolt",
  "send",
  "siren",
  "history",
  "left",
  "right",
  "check",
  "alert",
  "dice",
  "coin",
  "sliders",
] as const;
export type DeckIcon = (typeof DECK_ICONS)[number];

export const DECK_PAGE_KINDS = ["buttons", "scenes", "music"] as const;
export type DeckPageKind = (typeof DECK_PAGE_KINDS)[number];

export const deckButtonSchema = z
  .object({
    action: remoteActionIdSchema,
    input: remoteActionInputSchema,
    label: z.string().trim().min(1).max(DECK_LIMITS.label),
    icon: z.enum(DECK_ICONS),
    colour: z.enum(DECK_COLOURS),
    /** A second tap to confirm. Always on for actions that cost something (an ad). */
    askFirst: z.boolean(),
    /** Lights up, and says so in words, while what it controls is on. */
    showState: z.boolean(),
    /**
     * S-22-mods (decision record 64): "Mods can press this" on the mod view (MV-16). Left out means no. A button that is
     * never for mods (`deckButtonNeverForMods`) can't have it, and the Core checks again when a mod presses it.
     */
    forMods: z.boolean().optional(),
  })
  .strict();
export type DeckButton = z.output<typeof deckButtonSchema>;

export const deckPageIdSchema = z.string().regex(/^[a-z0-9]{1,12}$/, "not a page id");

export const deckPageSchema = z
  .object({
    id: deckPageIdSchema,
    name: z.string().trim().min(1).max(DECK_LIMITS.pageName),
    icon: z.enum(DECK_ICONS).or(z.literal("grid")),
    kind: z.enum(DECK_PAGE_KINDS),
    /** Buttons pages: the next ad and what is playing, on top (K-02). */
    tiles: z.boolean(),
    /** Buttons pages: the OBS scenes, on top (K-03). */
    scenes: z.boolean(),
    /** Buttons pages: the Stream and Listen sliders, underneath (K-03, S-22). */
    sliders: z.boolean(),
    /** The grid, in order, left to right then down; null is an empty place. Empty for scenes and music pages. */
    buttons: z.array(deckButtonSchema.nullable()).max(DECK_LIMITS.buttons),
  })
  .strict();
export type DeckPage = z.output<typeof deckPageSchema>;

export const deckLayoutSchema = z
  .object({
    columns: z.number().int().min(2).max(6),
    pages: z.array(deckPageSchema).min(1).max(DECK_LIMITS.pages),
  })
  .strict()
  .refine((l) => new Set(l.pages.map((p) => p.id)).size === l.pages.length, "two pages have the same id");
export type DeckLayout = z.output<typeof deckLayoutSchema>;

/** The settings area "deck". */
export const deckSettingsSchema = z.object({ phone: deckLayoutSchema, tablet: deckLayoutSchema }).strict();
export type DeckSettings = z.output<typeof deckSettingsSchema>;

// ---------------------------------------------------------------- buttons

/** S-22's "Does": the action's words, with what it points at. */
export function deckButtonFor(action: RemoteActionId, input: RemoteActionInput = {}, targetName?: string): DeckButton {
  const info = remoteAction(action)!;
  // The microphone's id in the mixer is its kind (MIXER_FIXED), and its Mute has a microphone's icon.
  const icon = action === "mixer.mute" && input.target === "mic" ? mixerMuteIcon("mic") : info.icon;
  return {
    action,
    input,
    label: defaultLabel(info, input, targetName).slice(0, DECK_LIMITS.label),
    icon: (DECK_ICONS as readonly string[]).includes(icon) ? (icon as DeckIcon) : "zap",
    colour: "plain",
    askFirst: info.askFirst === true,
    showState: true,
  };
}

function defaultLabel(info: RemoteActionInfo, input: RemoteActionInput, targetName: string | undefined): string {
  if (info.id === "twitch.ad") return `Run ad ${input.value ?? info.value?.default ?? 90}s`;
  if (info.id === "commands.run" && targetName) return `!${targetName}`;
  if (info.id === "polls.start" && input.poll) return input.poll.question;
  if (info.id === "predictions.start" && input.prediction) return input.prediction.question;
  if (info.target === "counter" && targetName) {
    if (info.id === "counters.add") return `${targetName} +`;
    if (info.id === "counters.subtract") return `${targetName} −`;
    if (info.id === "counters.reset") return `Reset ${targetName}`;
    return `Set ${targetName}`;
  }
  const mixer = mixerActionParts(info.id);
  if (mixer && targetName) {
    // "for me" is what tells the headphones' key from the stream's, so a long name gives way to it.
    const after = `${mixer.does === "volume" || mixer.does === "mute" ? "" : ` ${mixer.does}`}${mixer.ears ? " for me" : ""}`;
    const before = mixer.does === "mute" ? "Mute " : "";
    return `${before}${targetName.slice(0, DECK_LIMITS.label - before.length - after.length).trimEnd()}${after}`;
  }
  if (targetName) return targetName;
  if (info.target === "filter" && input.target) return input.target;
  return info.short;
}

const b = (action: RemoteActionId, input: RemoteActionInput = {}): DeckButton => deckButtonFor(action, input);
const page = (
  id: string,
  name: string,
  icon: DeckPage["icon"],
  kind: DeckPageKind,
  buttons: (DeckButton | null)[] = [],
  extra: Partial<DeckPage> = {},
): DeckPage => ({
  id,
  name,
  icon,
  kind,
  tiles: false,
  scenes: false,
  sliders: false,
  buttons,
  ...extra,
});

const MOD_BUTTONS = (): DeckButton[] => [
  b("chat.slow"),
  b("chat.followers-only"),
  b("chat.subs-only"),
  b("chat.emotes-only"),
  b("chat.unique"),
  b("shield.toggle"),
  b("alerts.pause"),
  b("twitch.marker"),
  b("twitch.shoutout-raider"),
];

/** The starting set (S-22 Reset): K-02's pages on phones, K-03's on tablets. */
export function deckDefaults(): DeckSettings {
  return {
    phone: {
      columns: 3,
      pages: [
        page(
          "main",
          "Main",
          "grid",
          "buttons",
          [
            b("alerts.pause"),
            b("alerts.skip"),
            b("alerts.replay"),
            b("twitch.ad", { value: 90 }),
            b("twitch.snooze-ad"),
            b("chat.slow"),
            b("twitch.clip"),
            b("twitch.marker"),
            b("twitch.shoutout-raider"),
            b("music.mute"),
            b("music.next"),
            b("obs.mic"),
          ],
          { tiles: true },
        ),
        page("scenes", "Scenes", "obs", "scenes"),
        page("music", "Music", "music", "music"),
        page("mod", "Mod", "shield", "buttons", MOD_BUTTONS()),
      ],
    },
    tablet: {
      columns: 6,
      pages: [
        page(
          "main",
          "Main",
          "grid",
          "buttons",
          [
            b("alerts.pause"),
            b("alerts.skip"),
            b("alerts.replay"),
            b("alerts.hold"),
            b("twitch.ad", { value: 90 }),
            b("twitch.snooze-ad"),
            b("chat.slow"),
            b("chat.followers-only"),
            b("chat.emotes-only"),
            b("shield.toggle"),
            b("twitch.clip"),
            b("twitch.marker"),
            b("twitch.shoutout-raider"),
            b("music.play-pause"),
            b("music.next"),
            b("music.mute"),
          ],
          { scenes: true, sliders: true },
        ),
        page("music", "Music", "music", "music"),
        page("mod", "Mod", "shield", "buttons", MOD_BUTTONS()),
      ],
    },
  };
}

/** What a new page holds (S-22 "Add a page"). */
export function newDeckPage(kind: DeckPageKind, id: string): DeckPage {
  if (kind === "scenes") return page(id, "Scenes", "obs", "scenes");
  if (kind === "music") return page(id, "Music", "music", "music");
  return page(id, "Page", "grid", "buttons");
}

/** Every button on every page of both layouts, with where it is. */
export function deckButtons(settings: DeckSettings): { form: DeckForm; page: DeckPage; slot: number; button: DeckButton }[] {
  const found: { form: DeckForm; page: DeckPage; slot: number; button: DeckButton }[] = [];
  for (const form of DECK_FORMS)
    for (const p of settings[form].pages)
      p.buttons.forEach((button, slot) => {
        if (button) found.push({ form, page: p, slot, button });
      });
  return found;
}

/** Why a button can't be saved as it is, in plain words; null when it can. S-22 shows it beside the button. */
export function deckButtonProblem(button: DeckButton): string | null {
  const info = remoteAction(button.action);
  if (!info || !(info.surfaces as readonly string[]).includes("deck")) return "That can't be a deck button.";
  // A slider's level comes from the device; everything else must be complete.
  const problem = info.kind === "slider" ? null : remoteInputProblem(info, button.input);
  if (problem) return problem;
  if (button.input.poll) {
    const poll = checkPollDraft(button.input.poll);
    if (!poll.ok) return poll.error;
  }
  if (button.input.prediction) {
    const prediction = checkPredictionDraft(button.input.prediction);
    if (!prediction.ok) return prediction.error;
  }
  if (info.askFirst && !button.askFirst) return "It always asks before it runs.";
  return null;
}

/**
 * Why a button can never be pressed by mods (S-22-mods), in plain words; null when it may be ticked. Only the action
 * itself is judged here: OBS, ads and the windows. A command, rule or effect is judged by the Core from what it would run
 * (a Run a program, Web request or Home Assistant step, an OBS step, an ad), at the tick and again at each press.
 */
export function deckButtonNeverForMods(button: Pick<DeckButton, "action">): string | null {
  const info = remoteAction(button.action);
  if (!info) return "That can't be a deck button.";
  if ((NEVER_FOR_MODS_ACTIONS as readonly string[]).includes(button.action)) return "Ads are never for mods.";
  if ((NEVER_FOR_MODS_GROUPS as readonly string[]).includes(info.group))
    return info.group === "obs" ? "OBS is never for mods." : info.group === "mixer" ? "The mixer is never for mods." : "That is never for mods.";
  return null;
}

/** Why a layout can't be saved, in plain words; null when it can. */
export function deckLayoutProblem(form: DeckForm, layout: DeckLayout): string | null {
  if (!DECK_COLUMNS[form].includes(layout.columns)) return `A ${form} deck has ${DECK_COLUMNS[form].join(", ").replace(/, (\d)$/, " or $1")} buttons across.`;
  for (const p of layout.pages) {
    if (p.kind !== "buttons" && p.buttons.some(Boolean)) return `The "${p.name}" page shows ${p.kind === "music" ? "the music" : "your scenes"}, not buttons.`;
    for (const button of p.buttons) {
      const problem = button ? deckButtonProblem(button) : null;
      if (problem) return `"${button!.label}" on the "${p.name}" page: ${problem}`;
    }
  }
  return null;
}

// ---------------------------------------------------------------- what a button shows

export interface DeckButtonLook {
  /** Lit: a toggle that is on, the scene on air. */
  lit: boolean;
  /** A short line under the label: "On · 10s", "Paused", "12". Null when there is nothing to say. */
  note: string | null;
  /** D-45's Warnings key says what is wrong in place of its own label and icon, in red. */
  says?: { label: string; icon: "check" | "micoff" | "clock" | "alert"; warn: boolean };
}

/** D-45's Warnings key: "All good", the one thing wrong ("Mic silent"), or how many ("2 problems"). Null while it can't be known. */
export function warningsKeyLook(warnings: RemoteState["warnings"] | null): DeckButtonLook {
  if (!warnings) return { lit: false, note: null };
  if (warnings.count === 0) return { lit: false, note: null, says: { label: "All good", icon: "check", warn: false } };
  const first = warnings.count === 1 ? warnings.first : null;
  return {
    lit: true,
    note: "Press to see",
    says: first ? { label: first.short, icon: first.icon, warn: true } : { label: `${warnings.count} problems`, icon: "alert", warn: true },
  };
}

/** How a button looks from the state feed, the same on every deck and in S-22's preview. `now`: the PC's time, for what counts down. */
export function deckButtonLook(button: DeckButton, state: RemoteStateView | null, now: number = state?.at ?? 0): DeckButtonLook {
  if (!state) return { lit: false, note: null };
  const counter = button.action.startsWith("counters.") ? state.counters?.find((c) => c.id === button.input.target) : undefined;
  if (counter) return { lit: false, note: counter.value.toLocaleString("en-GB") };
  // The key is there to say how things are, so it always does.
  if (button.action === "warnings.show") return warningsKeyLook(state.warnings);
  if (!button.showState) return { lit: false, note: null };
  if (button.action.startsWith("mixer.")) return mixerButtonLook(button, state);
  const lit = remoteActionLit(button.action, button.input, state) === true;
  switch (button.action) {
    case "alerts.pause":
      return { lit, note: lit ? "Paused" : null };
    case "alerts.hold":
      return { lit, note: lit ? `Held · ${state.alerts?.heldCount ?? 0}` : null };
    case "alerts.mute-sounds":
    case "music.mute":
    case "obs.mic":
      return { lit, note: lit ? "Muted" : null };
    case "music.play-pause":
      return { lit, note: lit ? "Playing" : null };
    case "music.lower":
      return { lit, note: lit ? "Lowered" : null };
    case "obs.scene":
      return { lit, note: lit ? "Live now" : null };
    case "obs.record":
      return { lit, note: lit ? "Recording" : null };
    case "chat.slow":
      return { lit, note: lit && state.chat?.slowSeconds ? `On · ${state.chat.slowSeconds}s` : null };
    case "shows.start-end":
      return { lit, note: state.show?.part ?? null };
    case "shows.next":
      return { lit, note: state.show ? showTimeLeft(state.show, now) : null };
    case "polls.end":
      return { lit: state.poll?.running === true, note: state.poll?.running ? "Running" : null };
    case "predictions.lock":
      return { lit: state.prediction?.status === "open", note: state.prediction?.status === "open" ? "Open" : null };
    case "read-aloud.skip":
      return { lit: state.readingAloud === true, note: state.readingAloud ? "Reading" : null };
    case "read-aloud.pause":
      return { lit, note: lit ? "Paused" : null };
    case "overlay.widget": {
      const shown = state.overlay && button.input.target ? widgetShown(state.overlay, button.input.target, button.input.layout) : null;
      return { lit, note: shown === null ? null : shown ? "Showing" : "Hidden" };
    }
    case "overlay.whole":
      return { lit, note: state.overlay?.hiddenBy === "panic" ? "Hidden by panic" : lit ? "Hidden" : null };
    default:
      return { lit, note: lit ? "On" : null };
  }
}

/** Decision 81: a sound's Mute is lit while it is muted; Louder and Quieter say how loud it is. Dark while the mixer is off. */
function mixerButtonLook(button: DeckButton, state: RemoteStateView): DeckButtonLook {
  if (!state.mixer) return { lit: false, note: null };
  if (!state.mixer.on) return { lit: false, note: "Mixer is off" };
  const sound = mixerSound(state, button.input.target);
  const action = mixerActionParts(button.action);
  if (!sound || !action) return { lit: false, note: button.input.target ? "Taken out" : null };
  const { volume, muted } = mixerHeard(sound, action.ears);
  return { lit: action.does === "mute" && muted, note: muted ? "Muted" : `${Math.round(volume)}%` };
}

// ---------------------------------------------------------------- presses

/** The controls a scenes or music page (or a buttons page's scenes and sliders) has without buttons. */
export const DECK_BUILT_IN_ACTIONS = [
  "obs.scene",
  "obs.mic",
  "music.play-pause",
  "music.next",
  "music.previous",
  "music.stream-volume",
  "music.listen-volume",
  "music.lower",
  "music.playlist",
  "mixer.volume",
  "mixer.mute",
  "mixer.ears-volume",
  "mixer.ears-mute",
] as const satisfies readonly RemoteActionId[];
export type DeckBuiltInAction = (typeof DECK_BUILT_IN_ACTIONS)[number];

/** What a deck sends: a button (by its place), or one of its page's own controls. */
export const deckPressSchema = z
  .object({
    form: deckFormSchema,
    page: deckPageIdSchema,
    /** A button's place on the page. */
    slot: z
      .number()
      .int()
      .min(0)
      .max(DECK_LIMITS.buttons - 1)
      .optional(),
    /** One of the page's own controls (a scene, a slider, the transport). */
    control: z.enum(DECK_BUILT_IN_ACTIONS).optional(),
    /** What the pressed button did when it was shown. The press runs only if the button there still does that. */
    shown: z.object({ action: remoteActionIdSchema, input: remoteActionInputSchema }).strict().optional(),
    /** The scene, playlist, microphone or mixer's sound a control is for. */
    target: z.string().min(1).max(REMOTE_LIMITS.target).optional(),
    /** A slider's level. */
    value: z.number().int().min(0).max(100).optional(),
    /** A hold: true when pressed, false when let go. */
    down: z.boolean().optional(),
    /** A toggle: what it should be after (the action call's `on`), from what the button showed. */
    on: z.boolean().optional(),
    /** The device asked first, and the person said yes. */
    confirmed: z.boolean().optional(),
  })
  .strict();
export type DeckPress = z.output<typeof deckPressSchema>;

const PAGE_CONTROLS: Readonly<Record<"scenes" | "sliders" | "music", readonly DeckBuiltInAction[]>> = {
  scenes: ["obs.scene", "obs.mic"],
  sliders: ["music.stream-volume", "music.listen-volume"],
  music: [
    "music.play-pause",
    "music.next",
    "music.previous",
    "music.stream-volume",
    "music.listen-volume",
    "music.lower",
    "music.playlist",
    "mixer.volume",
    "mixer.mute",
    "mixer.ears-volume",
    "mixer.ears-mute",
  ],
};
/** The controls that are for something the page shows by name. */
const CONTROLS_WITH_TARGET: ReadonlySet<DeckBuiltInAction> = new Set([
  "obs.scene",
  "obs.mic",
  "music.playlist",
  "mixer.volume",
  "mixer.mute",
  "mixer.ears-volume",
  "mixer.ears-mute",
]);

/** A value as text with its keys in order, so two of the same read the same however they were written. */
const stable = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [z]) => (a < z ? -1 : 1))) : v,
  );

const DECK_CHANGED = "The deck has changed. Look at it, then press again.";

/**
 * The action a press runs, or why it can't: only a button that is on the deck, or a control its
 * page has, and only while the button is still the one the device showed. The button's own input is
 * used, never one from the device (only a slider's level), and "Ask before running" is kept here too:
 * without `confirmed` the answer is `needsConfirm`. Letting a hold go is never refused for a change:
 * whatever the button does now, the music comes back up.
 */
export function resolveDeckPress(
  settings: DeckSettings,
  press: DeckPress,
): { ok: true; call: RemoteActionCall } | { ok: false; reason: string; needsConfirm?: boolean } {
  const extra = {
    ...(press.down !== undefined ? { down: press.down } : {}),
    ...(press.on !== undefined ? { on: press.on } : {}),
    ...(press.confirmed !== undefined ? { confirmed: press.confirmed } : {}),
  };
  const held = press.control ?? press.shown?.action;
  if (press.down === false && held && remoteAction(held)?.kind === "hold")
    return { ok: true, call: { action: held, input: press.shown?.input ?? {}, down: false } };
  const p = settings[press.form].pages.find((x) => x.id === press.page);
  if (!p) return { ok: false, reason: DECK_CHANGED };
  if (press.slot !== undefined) {
    const button = p.kind === "buttons" ? p.buttons[press.slot] : null;
    if (!button) return { ok: false, reason: DECK_CHANGED };
    if (!press.shown) return { ok: false, reason: "The deck has changed. Reload this page, then press again." };
    if (press.shown.action !== button.action || stable(press.shown.input) !== stable(button.input)) return { ok: false, reason: DECK_CHANGED };
    const info = remoteAction(button.action)!;
    // A slider and a held key are not tapped, so there is nothing to ask before.
    if (button.askFirst && press.confirmed !== true && info.kind !== "slider" && info.kind !== "hold")
      return { ok: false, reason: `"${button.label}" asks before it runs.`, needsConfirm: true };
    const input = info.kind === "slider" ? { ...button.input, ...(press.value !== undefined ? { value: press.value } : {}) } : button.input;
    return { ok: true, call: { action: button.action, input, ...extra } };
  }
  if (press.control) {
    const allowed = [
      ...(p.kind === "scenes" || (p.kind === "buttons" && p.scenes) ? PAGE_CONTROLS.scenes : []),
      ...(p.kind === "buttons" && p.sliders ? PAGE_CONTROLS.sliders : []),
      ...(p.kind === "music" ? PAGE_CONTROLS.music : []),
    ];
    if (!allowed.includes(press.control)) return { ok: false, reason: "That control is not on this page of the deck." };
    const input: RemoteActionInput = {
      ...(press.target !== undefined && CONTROLS_WITH_TARGET.has(press.control) ? { target: press.target } : {}),
      ...(press.value !== undefined && remoteAction(press.control)?.kind === "slider" ? { value: press.value } : {}),
    };
    return { ok: true, call: { action: press.control, input, ...extra } };
  }
  return { ok: false, reason: "Say which button was pressed." };
}

// ---------------------------------------------------------------- what the deck page reads

/** `GET /api/v1/deck`: the layouts, and the names the deck shows. */
export const deckInfoSchema = z.object({
  /** This device's name in ShowSteward ("iPhone · Safari"). */
  device: z.string().max(60),
  /** The PC's name ("STREAM-PC"). */
  pc: z.string().max(64),
  layouts: deckSettingsSchema,
  /** K-06: the panic key is pinned to this device's pages (S-21 can switch it off for a device). */
  panicKey: z.boolean().default(true),
});
export type DeckInfo = z.output<typeof deckInfoSchema>;

/**
 * `POST /api/v1/deck/panic`: the pinned panic key (K-06), from a device whose key is on. "press" is
 * sent once the key has been held for PANIC_HOLD_MS (or clicked, when S-33 says so); "drop" is the
 * "Drop everything held" box, with what it was changed to.
 */
export const deckPanicSchema = z.discriminatedUnion("do", [
  z.object({ do: z.literal("press") }).strict(),
  z.object({ do: z.literal("undo") }).strict(),
  z.object({ do: z.literal("drop"), on: z.boolean() }).strict(),
]);
export type DeckPanic = z.output<typeof deckPanicSchema>;

/** `GET /api/v1/recent`: the read-only chat and events strip of K-03. */
export const deckRecentSchema = z.object({
  chat: z
    .array(
      z.object({
        key: z.string().max(80),
        name: z.string().max(64),
        colour: z.string().max(7),
        badge: z.enum(["mod", "vip"]).nullable(),
        text: z.string().max(600),
        at: z.number().int().nonnegative(),
      }),
    )
    .max(60),
  events: z
    .array(
      z.object({
        id: z.string().max(80),
        icon: z.string().max(20),
        who: z.string().max(100),
        text: z.string().max(400),
        at: z.number().int().nonnegative(),
      }),
    )
    .max(40),
});
export type DeckRecent = z.output<typeof deckRecentSchema>;

// ---------------------------------------------------------------- pairing (K-01)

/** How long a pairing code, and a pairing request made with it, lasts: two minutes (K-01). */
export const PAIRING_MS = 120_000;
/** Wrong codes one device may type for a pairing code. After that it is refused until there is a new code; other devices aren't. */
export const PAIRING_MAX_WRONG = 5;
/** Wrong codes a pairing code takes from every device together before it stops working: thirty guesses at a million. */
export const PAIRING_MAX_WRONG_IN_ALL = 30;
/** The page's path a pairing link opens; the code is after the #, so it never reaches a request line or a log. */
export const DECK_PAIR_PATH = "/pair";

export const pairOpenParamsSchema = z.object({ code: z.string().trim().min(1).max(80) }).strict();
export const pairRequestParamsSchema = z.object({ request: z.string().regex(/^[A-Za-z0-9_-]{43}$/, "not a pairing request") }).strict();

/** The phone's answer after opening a code: the check code both screens show. */
export const pairOpenResultSchema = z.object({
  request: z.string(),
  check: z.string().regex(/^\d{4}$/),
  pc: z.string().max(64),
  name: z.string().max(60),
  expiresAt: z.number().int().nonnegative(),
  /** How long is left, in milliseconds: the phone's clock may not agree with the PC's. */
  leftMs: z.number().int().nonnegative().optional(),
});
export type PairOpenResult = z.output<typeof pairOpenResultSchema>;

export const PAIR_STATUSES = ["ready", "waiting", "allowed", "refused", "expired", "cancelled"] as const;
export type PairStatus = (typeof PAIR_STATUSES)[number];
/** The key comes once, with "allowed", and the request is gone after. */
export const pairStatusResultSchema = z.object({
  status: z.enum(PAIR_STATUSES),
  expiresAt: z.number().int().nonnegative(),
  leftMs: z.number().int().nonnegative().optional(),
  token: z.string().max(100).optional(),
  name: z.string().max(60).optional(),
});
export type PairStatusResult = z.output<typeof pairStatusResultSchema>;

/** S-21's code: what the QR code holds, and the code to type on the phone instead. */
export const pairStartResultSchema = z.object({
  /** The link in the QR code: http://<address>:<port>/pair#<secret>. */
  url: z.string().max(200),
  /** "482913", for "Can't scan?". */
  code: z.string().regex(/^\d{6}$/),
  /** Where to type it: http://<address>:<port>. */
  address: z.string().max(100),
  expiresAt: z.number().int().nonnegative(),
});
export type PairStartResult = z.output<typeof pairStartResultSchema>;
