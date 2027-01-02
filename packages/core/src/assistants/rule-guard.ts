/**
 * What an assistant may put in a rule without asking (decision record 46). An assistant may write
 * any rule, but a rule keeps its power after it is saved: one that does something the assistant
 * may not do itself is saved, or switched on, only once the streamer says yes on the PC.
 *
 * The check is on the Core's methods, not on the tools, so every tool that writes a rule (or a running
 * order, whose parts run actions as a rule does) goes
 * through it. RULE_METHODS below says how each of those methods is treated; a new one doesn't build until it is there. A rule that runs other rules (rule.run) counts as doing what they do. An action this
 * file does not know asks, so a new one is never let through by being forgotten here.
 */
import {
  actionChildren,
  actionNodeSchema,
  actionTreeSchema,
  assistantGroupLabel,
  builtInAnimation,
  holdChanged,
  LOOK_FIRST_ACTIONS,
  needsLook,
  OVERLAY_THEMES,
  type ActionNode,
  type AppContract,
  type AssistantGroup,
  type MethodName,
  type MethodParamsInput,
  type MethodResult,
  type MixerAddParams,
  type MixerApp,
  type MixerDevice,
  type MixerUpdateParams,
  type RemoteActionCallInput,
  type RemoteState,
  type Rule,
  type Show,
} from "@showsteward/protocol";
import {
  actionOpens,
  clip,
  listed,
  micKinds,
  mixerKey,
  mixerOpenings,
  mixerOpeningWords,
  named,
  pinned,
  stepsIn,
  type ActionStep,
  type MicKind,
  type SceneHeard,
} from "./mic-guard.js";
import type { MicReader } from "./mic-heard.js";
import { createMicQuestions, type MicQuestion } from "./mic-questions.js";
import type { AssistantActions } from "./run-and-setup.js";
import { builtInDocument, kindWords, ToolFailure, type CallCore } from "./tools.js";

export { clip };

type Params = Readonly<Record<string, unknown>>;

/** What an action needs: nothing more than "Set up", a permission, or always the streamer's yes. */
type Needs = "nothing" | Extract<AssistantGroup, "control" | "moderate"> | "always";

interface ActionReach {
  readonly needs: Needs;
  /** "switch OBS to "Just Chatting"", for the question on the PC. */
  readonly does: (p: Params) => string;
}

/** What a Home Assistant step does, for the question: "run the action "fan.turn_on"". */
const haDoes = (p: Params): string => {
  const id = (v: unknown): unknown => (typeof v === "object" && v !== null ? (v as Params).id : undefined);
  if (p.what === "action") return `run the action ${named(id(p.action))}`;
  if (p.what === "script") return `run the script ${named(id(p.script))}`;
  if (p.what === "scene") return `turn on the scene ${named(id(p.scene))}`;
  return "change your lights";
};

/**
 * What a Run a program step does, for the question (WEB5-2): the program, its arguments and its folder,
 * and when it runs. The question can't see the chosen list, so it says both ways.
 */
const programDoes = (p: Params): string => {
  if (typeof p.program !== "string" || !p.program) return "run a program on this computer, once you have chosen it in the rule editor";
  const args = typeof p.args === "string" && p.args.trim() ? `with the arguments ${named(p.args, 200)}` : "with no arguments";
  const folder = typeof p.startIn === "string" && p.startIn ? `starting in ${named(p.startIn, 200)}` : "starting in its own folder";
  return `run the program ${named(p.program, 260)} ${args}, ${folder}. It runs at once if you have chosen that program with exactly these on this PC; if not, it waits until you choose it in the rule editor`;
};

const free: ActionReach = { needs: "nothing", does: () => "" };
const control = (does: ActionReach["does"]): ActionReach => ({ needs: "control", does });
const moderate = (does: ActionReach["does"]): ActionReach => ({ needs: "moderate", does });
const turn = (to: unknown): string => (to === "on" ? "turn on" : to === "off" ? "turn off" : "switch");

/**
 * Every action a rule can hold. The permissions are those the Remote API asks for the same thing
 * (REMOTE_ACTIONS): the stream is "Control the stream", chat and viewers are "Moderate".
 */
export const ACTION_REACH: Readonly<Record<string, ActionReach>> = {
  // ShowSteward's own overlay, words and numbers: what "Set up" is for.
  log: free,
  "rule.run": free, // followed to the rule it runs, below
  "overlay.animation": free,
  "overlay.animation.hide": free,
  "overlay.countdown.start": free,
  "overlay.emote-wall": free,
  "sound.play": free,
  "read-aloud": free,
  "chat.send": free,
  "chat.command-reply": free,
  "chat.next-message": free,
  "counter.add": free,
  "counter.subtract": free,
  "counter.set": free,
  "counter.reset": free,
  "counter.show": free,
  "wheel.spin": free,
  // A command's price (decision record 60): only ever from the viewer who typed the command.
  "points.take": free,

  // The stream itself.
  "overlay.widget.show": control(
    (p) => `${p.to === "on" ? "show" : p.to === "off" ? "hide" : "show or hide"} ${p.widget === "*" ? "your overlay" : "part of your overlay"}`,
  ),
  "obs.switch-scene": control((p) => `switch OBS to the scene ${named(p.scene)}`),
  "obs.set-source-visible": control((p) => `${p.visible === false ? "hide" : "show"} ${named(p.source)} in the scene ${named(p.scene)}`),
  "obs.set-muted": control((p) => `${p.muted === true ? "mute" : "unmute"} ${named(p.input)} in OBS`),
  "obs.set-filter": control((p) => `${turn(p.to)} the filter ${named(p.filter)} on ${named(p.source)}`),
  "obs.set-text": control((p) => `change the text of ${named(p.source)} in OBS`),
  "obs.media": control((p) => `${typeof p.do === "string" ? clip(p.do, 10) : "control"} ${named(p.source)} in OBS`),
  "obs.set-volume": control((p) => `set the volume of ${named(p.source)} in OBS to ${String(p.percent)}%`),
  "obs.recording": control((p) => `${p.start === false ? "stop" : "start"} recording in OBS`),
  "obs.chapter": control(() => "add a chapter to the recording"),
  "obs.replay": control(() => "save a replay in OBS"),
  "alerts.hold": control(() => "hold your alerts"),
  "alerts.release": control(() => "let held alerts play"),
  "alerts.mute-sounds": control(() => "mute or unmute your alert sounds"),
  "alerts.sound-volume": control(() => "change your alert volume"),
  "read-aloud.skip": control(() => "skip what is being read aloud"),
  "music.control": control((p) =>
    p.do === "lower" || p.do === "raise" || p.do === "volume"
      ? "change how loud your music is"
      : p.do === "exclude"
        ? "exclude the track that is playing, so it never plays by itself again"
        : "play, pause or skip your music",
  ),
  "music.play": control(() => "choose the music that plays"),
  "chat.highlight.show": control(() => "show a chat message on stream"),
  "chat.highlight.hide": control(() => "hide the chat message on stream"),
  "twitch.set-title": control(
    (p) => `set your stream title to ${named(p.title, 140)}${p.category === undefined ? "" : ` and your category to ${named(p.category)}`}`,
  ),
  "twitch.set-category": control((p) => `set your category to ${named(p.category)}`),
  "twitch.clip": control(() => "make a clip"),
  "twitch.marker": control(() => "add a stream marker"),
  "twitch.shoutout": control((p) => (p.who === "channel" ? `shout out ${named(p.channel)}` : "shout out a viewer")),
  "twitch.poll.start": control(() => "start a poll"),
  "twitch.poll.end": control(() => "end a poll"),
  "twitch.prediction.start": control(() => "start a prediction"),
  "twitch.prediction.lock": control(() => "lock a prediction"),
  "twitch.prediction.resolve": control(() => "pay out or cancel a prediction"),
  // Starting or ending the stream with the show is always asked in ShowSteward's own window.
  "show.start": control(() => "start your show"),
  "show.next": control(() => "move your show on to its next part"),
  "show.back": control(() => "take your show back to the part before"),
  "show.end": control(() => "end your show"),
  // Decision 68: a giveaway talks in chat and can take Coins; a raffle gives Coins away. The deck buttons ask "Control the stream".
  "giveaway.run": control((p) => `run the giveaway ${named(p.giveaway)}`),
  "giveaway.close": control(() => "close entries to the giveaway that is open"),
  "raffle.start": control((p) => (typeof p.pot === "number" ? `start a Coins raffle for ${p.pot.toLocaleString("en-GB")}` : "start a Coins raffle")),
  // Who wins is never left to an assistant without you: as ads, raids and bans are, it is always asked here.
  "giveaway.draw": { needs: "always", does: () => "draw a giveaway winner" },
  // It can switch followers-only and subs-only off for a while.
  "raid.welcome": moderate(() => "welcome the last raid: shout them out, say hello in chat and let everyone chat for a while"),

  // Chat and viewers.
  "twitch.shield-mode": moderate((p) => `${turn(p.to)} shield mode`),
  "twitch.reward-done": moderate((p) => (p.status === "canceled" ? "refund channel point rewards" : "mark channel point rewards as done")),
  "chat.pin": moderate(() => "pin a chat message"),

  "hue.lights": control(() => "change your Philips Hue lights"),
  // It can use anything in the home Home Assistant reaches (locks, heating), so no permission covers it.
  // A scene, script or action step an assistant adds or changes waits until you have checked it (HA5-2, needs-look.ts).
  "home-assistant.run": {
    needs: "always",
    does: (p) => `use your Home Assistant: ${haDoes(p)}${needsLook(p) ? ", once you have checked it in the rule editor" : ""}`,
  },

  // It can put any file on this computer on the stream, so no permission covers it.
  "obs.set-file": { needs: "always", does: (p) => `show the file ${named(p.file, 260)} in ${named(p.source)} in OBS` },
  // Decision record 63: they reach another site or another program, so no permission covers them. A web request an assistant
  // adds or changes waits until you have checked it in the rule editor (the fifth review, WEB5-1). A program runs only with the
  // arguments and folder you chose it with on this PC yourself (WEB5-2).
  "web.request": {
    needs: "always",
    does: (p) => `send a web request to ${named(p.url, 200)}${needsLook(p) ? ", once you have checked it in the rule editor" : ""}`,
  },
  "program.run": { needs: "always", does: (p) => programDoes(p) },
  // Decision record 34: it posts in your Discord server, and can ping people there.
  "discord.post": {
    needs: "always",
    does: (p) => `post to your Discord: ${named(p.words, 200)}${needsLook(p) ? ", once you have checked it in the rule editor" : ""}`,
  },
};

const unknownAction = (name: string): ActionReach => ({ needs: "always", does: () => `use ${named(name)}` });

/** What could do the most harm, said first wherever the rule has it. The rest follow in the rule's order. */
const RISKIEST: readonly string[] = [
  "obs.set-file",
  "obs.set-muted",
  "obs.set-volume",
  "obs.set-source-visible",
  "twitch.shield-mode",
  "obs.switch-scene",
  "show.start",
  "show.next",
  "show.back",
  "show.end",
  "twitch.set-title",
  "twitch.set-category",
  "obs.recording",
];
export const harmlessness = (action: string): number => {
  if (!Object.hasOwn(ACTION_REACH, action)) return -1;
  const place = RISKIEST.indexOf(action);
  return place < 0 ? RISKIEST.length : place;
};

/** What an action needs and does; one this file does not know always asks. */
export const reachOf = (action: string): ActionReach => (Object.hasOwn(ACTION_REACH, action) ? ACTION_REACH[action]! : unknownAction(action));

export interface Reach {
  /** Permissions the assistant lacks for it. */
  readonly missing: readonly AssistantGroup[];
  /** Some of it asks whatever the permissions say. */
  readonly always: boolean;
  /** Everything it would do, in words, the riskiest first. */
  readonly does: readonly string[];
  /** The steps themselves, to tell whether they are still what was asked about. */
  readonly steps: string;
}

/**
 * What these steps would do that an assistant with these permissions may not do itself, or null. One that lets viewers hear a
 * microphone always asks: `micOf` says which, in words (mic-questions.ts).
 */
export function ruleReach(
  steps: readonly ActionStep[],
  groups: readonly AssistantGroup[],
  micOf: (step: ActionStep, does: string) => string | null,
): Reach | null {
  const missing = new Set<AssistantGroup>();
  let always = false;
  const asks: { step: ActionStep; does: string }[] = [];
  for (const step of steps) {
    const { needs, does } = reachOf(step.action);
    const mic = micOf(step, does(step.params));
    const lacks = needs !== "nothing" && needs !== "always" && !groups.includes(needs);
    if (needs === "always" || mic !== null) always = true;
    if (lacks) missing.add(needs);
    if (needs === "always" || mic !== null || lacks) asks.push({ step, does: mic ?? does(step.params) });
  }
  if (asks.length === 0) return null;
  asks.sort((a, b) => harmlessness(a.step.action) - harmlessness(b.step.action));
  const does = new Set(asks.map((a) => a.does));
  return { missing: [...missing], always, does: [...does], steps: JSON.stringify(asks.map((a) => a.step)) };
}

interface HeldInFile {
  /** Of its web requests, as written ("board.example.com"). */
  sites: string[];
  /** It uses Home Assistant beyond the lights. */
  home: boolean;
  discord: boolean;
  /** It shows a file in OBS from another computer. */
  farFile: boolean;
}
/** What in a rule file waits for a look (LOOK_FIRST_ACTIONS). */
function heldIn(text: unknown): HeldInFile {
  let doc: unknown;
  try {
    doc = typeof text === "string" ? JSON.parse(text) : null;
  } catch {
    return { sites: [], home: false, discord: false, farFile: false };
  }
  const sites = new Set<string>();
  let [home, discord, farFile] = [false, false, false];
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (typeof value !== "object" || value === null) return;
    const v = value as Record<string, unknown>;
    if (v.action === "web.request" && typeof v.params === "object" && v.params !== null) {
      const url = (v.params as Record<string, unknown>).url;
      const site = typeof url === "string" ? /^[a-z][a-z0-9+.-]*:\/\/([^/?#]*)/i.exec(url.trim())?.[1] : undefined;
      sites.add(site ? clip(site.replace(/^[^@]*@/, ""), 60) : "an address");
    }
    if (v.action === "home-assistant.run" && typeof v.params === "object" && v.params !== null) {
      const what = (v.params as Record<string, unknown>).what;
      if (what !== undefined && what !== "lights") home = true;
    }
    if (v.action === "discord.post") discord = true;
    if (v.action === "obs.set-file" && typeof v.params === "object" && v.params !== null)
      farFile ||= LOOK_FIRST_ACTIONS["obs.set-file"]!(v.params as Record<string, unknown>);
    Object.values(v).forEach(walk);
  };
  walk(doc);
  return { sites: [...sites], home, discord, farFile };
}

/** "Import rules": what the file can do, and the steps in it that wait for a look (WEB5-1). */
function importWords(text: unknown): string {
  const base = "Imported rules can change your stream and your chat.";
  const { sites, home, discord, farFile } = heldIn(text);
  const where = sites.slice(0, 5).join(", ") + (sites.length > 5 ? ` and ${sites.length - 5} more` : "");
  const reach = [
    ...(sites.length > 0 ? [`send web requests (to ${where})`] : []),
    ...(home ? ["use your Home Assistant beyond the lights"] : []),
    ...(discord ? ["post to your Discord"] : []),
    ...(farFile ? ["show a file from another computer in OBS"] : []),
  ];
  if (reach.length === 0) return base;
  return `${base} They ${listed(reach)}, and each such step does nothing until you have checked it in the rule editor.`;
}

/** The contract's limit for `why`. */
const WHY_MAX = 1000;

/** The question's reason: "It will switch OBS to the scene "Brb". You have not given this assistant ...". Null when it would not all fit. */
export function reachWords(reach: Reach): string | null {
  const { does } = reach;
  const groups = reach.missing.map((g) => `"${assistantGroupLabel(g)}"`).join(" or ");
  const words = `When it runs, it will ${listed(does)}. ${groups ? `You have not given this assistant ${groups}.` : "That always needs your yes."}`;
  return words.length > WHY_MAX ? null : words;
}

export interface RuleQuestion {
  /** "Save the rule "Hype"". */
  title: string;
  why: string;
}

/** Every method that writes, switches on or runs a rule: a rule is also an alert, a command, a timed message and what a reward does. */
type RuleFamily =
  | "rules"
  | "alerts"
  | "commands"
  | "timedMessages"
  | "rewards"
  | "shows"
  | "commandPacks"
  | "builtinCommands"
  | "settingsImport"
  // Decision 72: not rules, but the streamer's alone. The tools read and suggest HTML another way (widget-look-tools.ts).
  | "widgetLooks"
  | "alertLooks"
  | "lookSuggestions"
  // Decision 76: a theme brings its HTML with it, so which one is in use, and what is in one, is guarded too.
  | "overlayTheme"
  | "overlayThemes"
  // Decision 77: a game brings its theme with it, so picking one can be a change of theme.
  | "layoutGroups"
  | "gameLayouts"
  // Decision 90: it changes the scene in OBS by itself.
  | "layoutDemo"
  // Decision 92: what a theme's alerts play, and animations, which may be HTML.
  | "themeAlerts"
  | "animations"
  // Decision 81: what viewers hear. Switching it, or another microphone in it, is the streamer's to say.
  | "mixer"
  // Decision 87: not rules either, but what is on stream, and which microphone is heard with it.
  | "obs"
  | "obsBuild"
  | "obsBuilt";
export type RuleMethod = Extract<MethodName<AppContract>, `${RuleFamily}.${string}`>;

/**
 * What the guard does with each (lesson 24):
 * - "judged": the streamer is asked when the actions it writes or switches on do more than the assistant may, or when the
 *   theme it switches to, or from, has HTML of its own, or when it puts an animation's HTML on stream, or when it puts a microphone or capture card in the mixer or lets
 *   viewers hear one where they can't now, by the mixer, by OBS or by a game's mix. A change to a theme that is the streamer's alone is refused (themeRefusal).
 * - "asks": they are always asked.
 * - "free": it only reads, takes away or switches off, plays a test, or changes nothing but an animation.
 * - "refused": no tool uses it, so the guard lets none. To offer it, decide here which of the others it is.
 */
export const RULE_METHODS: Readonly<Record<RuleMethod, "judged" | "asks" | "free" | "refused">> = {
  "rules.save": "judged",
  "rules.setEnabled": "judged",
  "rules.import": "asks",
  "rules.list": "free",
  "rules.get": "free",
  "rules.catalogue": "free",
  "rules.export": "free",
  "rules.remove": "free",
  "rules.test": "free",
  "rules.animationUsage": "free",
  "rules.channelRewards": "free",
  "rules.useAnimation": "judged", // an animation with HTML
  "rules.testAnimation": "free",
  "rules.seenChatters": "free",
  "rules.putBack": "refused", // an Undo's, which is the streamer's own press
  "rules.move": "refused",
  "rules.runNow": "refused",
  "rules.testStep": "refused",
  "rules.forgetChatters": "refused",

  "alerts.save": "judged",
  "alerts.setEnabled": "judged",
  "alerts.list": "free",
  "alerts.get": "free",
  "alerts.catalogue": "free",
  "alerts.remove": "free",
  "alerts.test": "free",
  "alerts.preview": "free",
  "alerts.tryAmount": "free",
  "alerts.saveVariations": "refused",
  "alerts.reset": "refused",

  "commands.save": "judged",
  "commands.setEnabled": "judged",
  "commands.saveGroup": "judged",
  "commands.setGroupEnabled": "judged",
  "commands.removeGroup": "judged",
  "commands.list": "free",
  "commands.packs": "free",
  "commands.remove": "free",
  "commands.restoreGroup": "refused", // an Undo's
  "commands.duplicate": "refused",
  "commands.addPacks": "refused",
  "commands.saveSettings": "refused",

  "timedMessages.save": "judged",
  "timedMessages.setEnabled": "judged",
  "timedMessages.remove": "free",
  "timedMessages.postNow": "refused",

  "rewards.save": "judged",
  "rewards.list": "free",
  "rewards.requests": "free",
  "rewards.remove": "free",
  "rewards.setEnabled": "refused",
  "rewards.recreate": "refused",
  "rewards.move": "refused",
  "rewards.resolve": "refused",

  "shows.save": "judged",
  "shows.get": "free",
  "shows.create": "free", // a template or a copy; it does nothing until the streamer starts it
  "shows.remove": "free",
  "shows.restore": "refused",
  "shows.pick": "refused",
  "shows.start": "refused",
  "shows.next": "refused",
  "shows.back": "refused",
  "shows.goTo": "refused",
  "shows.stay": "refused",
  "shows.retry": "refused",
  "shows.end": "refused",
  "shows.answer": "refused",
  "shows.try": "refused",

  "commandPacks.export": "refused",
  "commandPacks.inspect": "refused",
  "commandPacks.apply": "refused",
  "commandPacks.cancel": "refused",

  "builtinCommands.list": "free",
  "builtinCommands.save": "refused",
  "builtinCommands.resolveClash": "refused",

  "settingsImport.detect": "refused",
  "settingsImport.read": "refused",
  "settingsImport.apply": "refused",
  "settingsImport.findV1": "refused",
  "settingsImport.hideV1": "refused",
  "settingsImport.last": "refused",
  "settingsImport.undo": "refused",
  "settingsImport.listText": "refused",
  "settingsImport.places": "refused",
  "settingsImport.place": "refused",
  "settingsImport.undoPreview": "refused",

  "widgetLooks.list": "refused",
  "widgetLooks.get": "refused",
  "widgetLooks.open": "refused",
  "widgetLooks.start": "refused",
  "widgetLooks.source": "refused",
  "widgetLooks.saveDraft": "refused",
  "widgetLooks.dropDraft": "refused",
  "widgetLooks.version": "refused",
  "widgetLooks.accept": "refused",
  "widgetLooks.tryAgain": "refused",
  "widgetLooks.showPreview": "refused",
  "widgetLooks.inspectFile": "refused",
  "widgetLooks.importFile": "refused",
  "widgetLooks.exportCheck": "refused",
  "widgetLooks.export": "refused",
  "alertLooks.list": "refused",
  "alertLooks.seen": "refused",
  "lookSuggestions.list": "refused",
  "lookSuggestions.get": "refused",
  "lookSuggestions.use": "refused",
  "lookSuggestions.keep": "refused",
  "lookSuggestions.turnDown": "refused",

  "overlayTheme.get": "free",
  "overlayTheme.use": "judged",
  "overlayTheme.tweak": "free", // a built-in theme's accent and font; those have no HTML
  "overlayThemes.list": "free",
  "overlayThemes.create": "judged", // never one that goes on the overlay by itself; a copy's HTML is asked about when it is used
  "overlayThemes.save": "judged", // never with HTML: that is the streamer's
  "overlayThemes.discard": "refused", // the streamer's own drafts
  "overlayThemes.remove": "refused", // an Undo's
  "overlayThemes.inspect": "refused",
  "overlayThemes.import": "refused",
  "overlayThemes.undoImport": "refused",
  "overlayThemes.exportCheck": "refused",
  "overlayThemes.makePage": "refused",
  "overlayThemes.export": "refused",

  "themeAlerts.list": "free",
  "themeAlerts.pick": "judged",
  "animations.list": "free",
  "animations.get": "free",
  "animations.open": "free",
  "animations.save": "judged", // over one that something plays
  "animations.duplicate": "free",
  "animations.move": "free",
  "animations.rename": "free",
  "animations.remove": "free",
  "animations.test": "judged", // it shows on the overlay
  "animations.hide": "free",

  "layoutGroups.create": "free",
  "layoutGroups.rename": "free",
  "layoutGroups.remove": "free", // a tool that asks first
  "layoutGroups.duplicate": "refused", // create copies one
  "layoutGroups.restore": "refused", // an Undo's
  "gameLayouts.get": "free",
  "gameLayouts.add": "free",
  "gameLayouts.use": "judged",
  "gameLayouts.update": "judged",
  "gameLayouts.remove": "judged",
  "gameLayouts.restore": "refused", // an Undo's
  "gameLayouts.exportCheck": "refused", // files are for the streamer, as a theme's are
  "gameLayouts.export": "refused",
  "gameLayouts.inspect": "refused",
  "gameLayouts.import": "refused",
  "gameLayouts.undoImport": "refused",

  "layoutDemo.show": "refused", // the layout editor's own
  "layoutDemo.setOn": "refused",
  "layoutDemo.drawing": "refused",

  "mixer.get": "free",
  "mixer.choices": "free",
  "mixer.switch": "asks",
  "mixer.update": "judged",
  "mixer.add": "judged", // always asked about
  "mixer.remove": "free",
  "mixer.setScene": "judged", // a microphone heard in a scene where it is silent
  "mixer.setHeadphones": "free", // what the streamer hears, never what viewers hear
  "mixer.restore": "refused", // an Undo's
  "mixer.sample": "refused", // an assistant never starts the microphone
  "mixer.setSplit": "refused", // off, it ends "Exclude music from VODs"
  "mixer.restart": "refused",
  "mixer.repair": "refused",

  "obs.getState": "free",
  "obs.getInputs": "free",
  "obs.getInputMuted": "free",
  "obs.getSceneItems": "free",
  "obs.switchScene": "judged",
  "obs.setSourceVisible": "judged",
  "obs.setInputMuted": "judged",
  "obs.toggleInputMute": "judged",
  "obs.removeSources": "free", // the overlay's own, taken out
  "obs.retry": "refused",
  "obs.configure": "refused",
  "obs.planSources": "refused",
  "obs.ensureSources": "refused",
  "obs.getServerGuide": "refused",
  "obs.launch": "refused",
  "obs.getInstall": "refused",
  "obs.turnOnServer": "refused",
  "obs.restart": "refused",
  "obs.cancelServerSwitch": "refused",
  "obs.getServerSwitch": "refused",
  "obs.getSourceCheck": "refused",
  "obs.checkSources": "refused",
  "obs.getSourceFilters": "refused",
  "obs.setRecording": "refused",
  "obs.getRecording": "refused",
  "obs.answerRecording": "refused",
  "obsBuild.info": "free",
  "obsBuild.devices": "free",
  "obsBuild.check": "free",
  "obsBuild.build": "judged",
  "obsBuild.chooseDevice": "judged", // it shows the source too
  "obsBuild.arrange": "judged",
  "obsBuild.setTransition": "free",
  "obsBuilt.get": "free",
  "obsBuilt.remove": "free", // never the scene on air
  "obsBuilt.undo": "refused", // an Undo's
};
/** Those that can change the overlay's theme. */
const THEME_METHODS: ReadonlySet<string> = new Set<RuleMethod>(["overlayTheme.use", "gameLayouts.use", "gameLayouts.update", "gameLayouts.remove"]);
const isRuleMethod = (method: string): method is RuleMethod => Object.hasOwn(RULE_METHODS, method);

/** A command's own list of steps, when a save gives one; null when it is not one the command store would take. */
function stepsOf(command: Record<string, unknown>): ActionNode[] | null | undefined {
  if (command.steps === undefined) return undefined;
  const steps = actionNodeSchema.array().safeParse(command.steps);
  return steps.success ? steps.data : null;
}

interface Subject {
  title: string;
  actions: readonly ActionNode[];
  /** The animations played there before. */
  had?: readonly string[];
  /** One it plays that is no step yet: a command's own. */
  plays?: unknown;
}

/** The animations these steps play, as they name them. */
const animationsIn = (trees: readonly ActionNode[]): string[] =>
  trees.flatMap((tree) => [
    ...(tree.type === "action" && tree.action === "overlay.animation" && typeof tree.params.animation === "string" ? [tree.params.animation] : []),
    ...animationsIn(actionChildren(tree)),
  ]);

/** An animation that is HTML: its name, and the HTML and CSS to tell whether it is still the same. Null for any other. */
function htmlOf(document: unknown): { name: string; source: string } | null {
  if (typeof document !== "object" || document === null || !("html" in document)) return null;
  const { name, html, css } = document as { name?: unknown; html: unknown; css?: unknown };
  return { name: typeof name === "string" ? name : "", source: JSON.stringify([html, css ?? null]) };
}

/** A question with what was asked about, to tell whether it is still so after the yes. */
type Asked = RuleQuestion & {
  steps: string;
  /** What the yes is remembered by, for the rest of the same tool call. */
  keys?: readonly string[];
};

export interface Guard {
  /** The Core's methods, with the check in front of every one that writes or switches on a rule, or lets a microphone be heard. */
  readonly call: CallCore;
  /**
   * Asks about the whole of a change to one of the mixer's sounds at once. The calls that then make it don't ask again, and nor
   * do those that take it back when a part fails.
   */
  hear(id: string, change: MixerUpdateParams["change"], scenes: readonly SceneHeard[]): Promise<void>;
  /**
   * Asks a tool's own question (null: it has had its yes) and what else has to be asked about the call it is for, as one question.
   * That call then doesn't ask again.
   */
  askFor(own: RuleQuestion | null, change: ObsChange): Promise<void>;
  /** The remote runner with the same check in front, as its actions don't go through `call`. */
  actions(runner: AssistantActions): AssistantActions;
}

/** A call that changes OBS, for `askFor`. */
export type ObsChange = { [M in "obsBuild.build" | "obsBuild.arrange"]: { method: M; params: MethodParamsInput<AppContract, M> } }[
  "obsBuild.build" | "obsBuild.arrange"];

/**
 * The guard of one tool call. `ask` puts the question to the streamer; it throws when the answer is not yes, and then nothing is
 * changed. `mics` reads what viewers hear now.
 */
export function createGuard(call: CallCore, groups: readonly AssistantGroup[], ask: (question: RuleQuestion) => Promise<void>, mics: MicReader): Guard {
  const heardBy = createMicQuestions(call, mics);
  /** What of the mixer, and of OBS, has had its yes in this tool call, or was so before the call changed it. */
  const may = new Set<string>();
  const existing = async (id: unknown): Promise<Rule> => (await call("rules.get", { id: String(id) })).rule;

  /** What the commands with these ids do. */
  const actionsOf = async (ids: ReadonlySet<string>): Promise<ActionNode[]> =>
    (await call("rules.list", { kind: "command" })).rules.filter((r) => ids.has(r.rule.id)).map((r) => r.rule.actions);

  async function subjectOf(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Subject | null> {
    switch (method) {
      case "rules.save": {
        const rule = params.rule as Record<string, unknown>;
        // As the method reads it: an id changes that rule, and what is left out stays as it was.
        const before = typeof rule.id === "string" && rule.id ? await existing(rule.id) : null;
        const tree = "actions" in rule ? actionTreeSchema.safeParse(rule.actions) : null;
        // Not a tree the rule store would take either: it says what is wrong.
        if (tree && !tree.success) return null;
        const actions = tree?.data ?? before?.actions;
        if (!actions) return null;
        return {
          title: before ? `Change ${kindWords(before)}` : `Add the rule ${named(rule.name, 120)}`,
          actions: [actions],
          had: before ? animationsIn([before.actions]) : [],
        };
      }
      case "commands.save": {
        const command = params.command as Record<string, unknown>;
        const before = typeof command.id === "string" && command.id ? await existing(command.id) : null;
        const steps = stepsOf(command);
        // Not steps the command store would take either: it says what is wrong.
        if (steps === null) return null;
        const actions = steps ?? (before ? [before.actions] : null);
        return {
          title: before ? `Change ${kindWords(before)}` : `Add the command ${named(`!${String(command.name)}`, 120)}`,
          actions: actions ?? [],
          had: before ? animationsIn([before.actions]) : [],
          plays: command.animation,
        };
      }
      case "commands.saveGroup": {
        // Who may use its commands changes for those in it, those moved in and those moved out.
        const group = params.group as { id?: string; name?: unknown };
        const { commands, groups: all = [] } = await call("commands.list", {});
        const before = group.id ? all.find((g) => g.id === group.id) : undefined;
        const ids = new Set(Array.isArray(params.commands) ? (params.commands as string[]) : []);
        if (group.id) for (const c of commands) if (c.group === group.id) ids.add(c.id);
        return {
          title: before ? `Change the command group ${named(before.name, 120)}` : `Make the command group ${named(group.name, 120)}`,
          actions: await actionsOf(ids),
        };
      }
      case "commands.setGroupEnabled":
      case "commands.removeGroup": {
        if (method === "commands.setGroupEnabled" && params.enabled !== true) return null;
        const { commands, groups: all = [] } = await call("commands.list", {});
        const before = all.find((g) => g.id === params.id);
        if (!before) return null;
        // Deleting a group that is off lets its commands answer again.
        if (method === "commands.removeGroup" && before.enabled) return null;
        return {
          title: `${method === "commands.removeGroup" ? "Delete" : "Switch on"} the command group ${named(before.name, 120)}`,
          actions: await actionsOf(new Set(commands.filter((c) => c.group === before.id).map((c) => c.id))),
        };
      }
      case "alerts.save":
      case "timedMessages.save": {
        // These are given no actions of their own; a rule being changed may already have some.
        const input = Object.values(params)[0] as { id?: string };
        if (!input.id) return null;
        const before = await existing(input.id);
        return { title: `Change ${kindWords(before)}`, actions: [before.actions] };
      }
      case "rules.setEnabled":
      case "alerts.setEnabled":
      case "commands.setEnabled":
      case "timedMessages.setEnabled": {
        if (params.enabled !== true) return null;
        const before = await existing(params.id);
        return { title: `Switch on ${kindWords(before)}`, actions: [before.actions] };
      }
      case "rewards.save": {
        // Letting viewers redeem a reward again starts its rules again.
        const reward = params.reward as { enabled?: boolean; paused?: boolean };
        if (typeof params.id !== "string" || reward.enabled === false || reward.paused === true) return null;
        const before = (await call("rewards.list", {})).rewards.find((r) => r.id === params.id);
        if (!before || (before.enabled && !before.paused)) return null;
        const { rules } = await call("rules.list", {});
        const started = rules.filter(
          ({ rule }) =>
            rule.enabled && rule.triggers.some((t) => t.event === "twitch.reward.redeemed" && (!t.reward || t.reward.id === null || t.reward.id === params.id)),
        );
        return { title: `Switch the reward ${named(before.title)} back on`, actions: started.map((r) => r.rule.actions) };
      }
      case "shows.save": {
        // A running order's parts do their things when the part starts, as a rule's actions run.
        const show = params.show as { name?: unknown; parts?: { things?: { action?: unknown }[] }[] };
        const actions = (show.parts ?? []).flatMap((p) =>
          (p.things ?? []).flatMap((t) => {
            const tree = actionTreeSchema.safeParse(t.action);
            return tree.success ? [tree.data] : [];
          }),
        );
        const saved = (await call("shows.get", {})).shows.find((s) => s.show.id === (params.show as Show).id)?.show;
        const had = animationsIn((saved?.parts ?? []).flatMap((p) => p.things.map((t) => t.action)));
        return actions.length > 0 ? { title: `Save the show ${named(show.name, 120)}`, actions, had } : null;
      }
      default:
        return null;
    }
  }

  /** An animation of the streamer's own that is HTML, as it is now; null for a built-in one, a video, or one that isn't there. */
  async function ownHtml(id: unknown): Promise<{ name: string; source: string } | null> {
    if (typeof id !== "string" || builtInAnimation(id)) return null;
    const found = await call("animations.open", { id }).catch(() => null);
    return found && htmlOf(found.document);
  }

  /**
   * Decisions 72 and 92: an animation can be HTML, which an assistant may have written, so it goes on stream only once the
   * streamer has said yes: picked for something, shown as a test, or changed while something plays it. A new one that nothing
   * plays is only kept. `had`: what plays there already.
   */
  async function animationQuestion(animations: readonly unknown[], had: ReadonlySet<unknown>, title: string): Promise<Asked | null> {
    const found = (await Promise.all([...new Set(animations)].filter((id) => !had.has(id)).map(ownHtml))).filter((a) => a !== null);
    if (found.length === 0) return null;
    const names = listed(found.map((a) => named(a.name)));
    const why = `${names} ${found.length === 1 ? "is an animation" : "are animations"} with HTML of ${found.length === 1 ? "its" : "their"} own, and your overlay would show ${found.length === 1 ? "it" : "them"}. Look at ${found.length === 1 ? "it" : "them"} first, in the Studio under Themes, Animations.`;
    if (why.length > WHY_MAX) throw new ToolFailure("It plays more animations than one question can list. Do it in smaller parts.");
    const steps = JSON.stringify(found.map((a) => a.source));
    return may.has(steps) ? null : { title, why, steps, keys: [steps] };
  }
  async function animationsQuestion(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Asked | null> {
    switch (method) {
      case "themeAlerts.pick": {
        const at = (await call("themeAlerts.list", { theme: String(params.theme) })).alerts.find((a) => a.key === params.key);
        return at ? animationQuestion([params.animation], new Set([at.pick]), `Change what ${named(at.label, 120)} plays`) : null;
      }
      case "rules.useAnimation": {
        const before = typeof params.id === "string" ? await existing(params.id) : null;
        const what = before ? kindWords(before) : `the reward ${named((params.reward as { title?: unknown } | undefined)?.title)}`;
        return animationQuestion([params.animation], new Set(before ? animationsIn([before.actions]) : []), `Change what ${what} plays`);
      }
      case "animations.test": {
        const html = htmlOf(params.document);
        // A built-in as ShowSteward has it: the id alone is only what the assistant calls it.
        const builtIn = builtInDocument(String((params.document as { id?: unknown }).id));
        if (!html || (builtIn && JSON.stringify(builtIn) === JSON.stringify(params.document))) return null;
        return {
          title: `Show ${named(html.name)} on your overlay as a test`,
          why: "It is an animation with HTML of its own, and anybody watching would see it too.",
          steps: html.source,
        };
      }
      case "animations.save": {
        const html = htmlOf(params.document);
        const id = (params.document as { id?: unknown } | null)?.id;
        if (!html || typeof id !== "string") return null;
        const before = await ownHtml(id);
        if (before?.source === html.source) return null;
        const { usedBy = [] } = (await call("animations.list", {})).animations.find((a) => a.id === id) ?? {};
        if (usedBy.length === 0) return null;
        const names = usedBy.slice(0, 5).map((u) => named(u.name));
        return {
          title: `Change the HTML of the animation ${named(html.name)}`,
          why: `Your overlay would show the new HTML from now on. ${listed(usedBy.length > 5 ? [...names, `${usedBy.length - 5} more`] : names)} ${usedBy.length === 1 ? "plays" : "play"} it.`,
          steps: JSON.stringify([before?.source ?? null, usedBy]),
        };
      }
      default:
        return null;
    }
  }

  /** Decision 76: a theme's own HTML shows on the overlay with it, so switching to or from one that has any is the streamer's to say. */
  async function themeQuestion(to: unknown, title?: string): Promise<Asked | null> {
    const [{ theme: now }, { themes }] = await Promise.all([call("overlayTheme.get", {}), call("overlayThemes.list", {})]);
    if (to === now) return null;
    const next = themes.find((t) => t.id === to);
    const current = themes.find((t) => t.id === now);
    /** "has HTML of its own for 2 kinds of widget and 1 single widget or alert"; null for none. */
    const html = (theme: typeof next): string | null => {
      const kinds = Object.keys(theme?.looks ?? {}).length;
      const ones = Object.keys(theme?.ones?.widgets ?? {}).length + Object.keys(theme?.ones?.alerts ?? {}).length;
      const parts = [
        ...(kinds > 0 ? [`${kinds} ${kinds === 1 ? "kind" : "kinds"} of widget`] : []),
        ...(ones > 0 ? [`${ones} single ${ones === 1 ? "widget or alert" : "widgets or alerts"}`] : []),
      ];
      return parts.length > 0 ? `has HTML of its own for ${parts.join(" and ")}` : null;
    };
    const why = [
      ...(html(next) ? [`The theme ${named(next!.name)} ${html(next)}, and your overlay would start showing it.`] : []),
      ...(html(current) ? [`The theme you use now, ${named(current!.name)}, ${html(current)}, and your overlay would stop showing it.`] : []),
    ];
    if (why.length === 0) return null;
    const steps = JSON.stringify([now, current?.looks ?? null, current?.ones ?? null, next?.looks ?? null, next?.ones ?? null]);
    return {
      title: title ?? `Switch the overlay theme to ${named(next?.name ?? OVERLAY_THEMES.find((t) => t.id === to)?.name ?? to)}`,
      why: why.join(" "),
      steps,
    };
  }

  /** Decision 77: the theme a change of the games puts on stream, asked about as a switch to it is. Null when it changes none. */
  async function gameQuestion(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Asked | null> {
    const state = await call("gameLayouts.get", {});
    const id = params.id ?? null;
    const game = state.games.find((g) => g.id === id);
    // One that isn't there: the method says so.
    if (id !== null && !game) return null;
    // One that has been deleted since is not used: the theme there is without a game is.
    const usable = (theme: string | undefined): string => (theme === undefined || game?.wrong.includes("theme-gone") ? state.themeWithoutGame : theme);
    /** Its mix goes on stream with it (decision 82), with the microphones that are heard in it. */
    const both = async (theme: string, to: string | null, title: string): Promise<Asked | null> =>
      joined(await themeQuestion(theme, title), to === state.game ? null : inObs(await heardBy.game(to, title)));
    if (method === "gameLayouts.use") {
      if (id === null && state.game === null) return null;
      return both(usable(game?.theme), game?.id ?? null, game ? `Put the game layout ${named(game.name)} on stream` : "Go back to the Default layouts");
    }
    if (state.game !== id) return null;
    if (method === "gameLayouts.remove") return both(state.themeWithoutGame, null, `Delete the game ${named(game?.name)}, which is on stream`);
    return params.theme === undefined ? null : themeQuestion(params.theme, `Change the theme of the game ${named(game?.name)}, which is on stream`);
  }

  /** Decision 79: an assistant makes and changes themes, but not their HTML, nor one that goes on the overlay by its first Save. */
  async function themeRefusal(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<string | null> {
    if (method === "overlayThemes.create" && params.useOnSave) return "An assistant can't do that in ShowSteward.";
    if (method !== "overlayThemes.save") return null;
    if (Array.isArray(params.html) && params.html.length > 0) return "An assistant can only suggest HTML, with suggest_widget_look.";
    const theme = (await call("overlayThemes.list", {})).themes.find((t) => t.id === params.id);
    return theme?.useOnSave ? "The streamer has just made that theme and hasn't saved it yet. Ask them to press Save first, or make another." : null;
  }

  /**
   * Decision 81: the whole mixer on or off changes everything viewers hear, so it is asked about every time, with the OBS sources
   * it mutes or gives back. So is anything new that viewers would hear: a microphone, a capture card, or a program, which could be
   * a private call. A program is named by its file as well, as the assistant writes its name. So is a microphone or a capture card
   * that is there already, before viewers hear it where they can't now.
   */
  async function mixerQuestion(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Asked | null> {
    if (method === "mixer.switch") {
      const { replaces } = await call("mixer.get", {});
      const list = replaces.map((name) => named(name)).join(", ");
      const sources = replaces.length === 0 ? null : list.length > 700 ? `all ${replaces.length} OBS sources it replaces` : `these OBS sources: ${list}`;
      const why = params.on
        ? `Viewers would hear the mixer's sound from now on.${sources ? ` It mutes ${sources}.` : ""}`
        : `Viewers would no longer hear the mixer's sound.${sources ? ` It unmutes ${sources}.` : ""}`;
      return { title: `Switch the mixer ${params.on ? "on" : "off"}`, why, steps: JSON.stringify(replaces) };
    }
    if (method === "mixer.add") {
      const add = params as MixerAddParams;
      const what = add.kind === "rest" ? "everything else on this PC" : add.kind === "app" ? program(add.app) : input(add.device);
      return {
        title: `Add ${what} to the mixer`,
        why: heard(add.kind === "rest" ? "every program that isn't in the mixer already" : `the sound from ${what}`),
        steps: "",
      };
    }
    if (method === "mixer.setScene") return soundQuestion(String(params.id), {}, [{ scene: String(params.scene), heard: params.heard === true }]);
    if (method !== "mixer.update") return null;
    const { id, change } = params as MixerUpdateParams;
    return soundQuestion(id, change, []);
  }

  const heard = (what: string): string => `Viewers would hear ${what} whenever the mixer is on.`;
  const program = (app: MixerApp): string => `${named(app.name)} (${clip(app.exe, 120)})`;
  const input = (device: MixerDevice | null): string => (device === null ? "the computer's default microphone" : named(device.name, 120));

  /** What of a change to one of the mixer's sounds is the streamer's to say, less what has had its yes. */
  async function soundQuestion(id: string, change: MixerUpdateParams["change"], scenes: readonly SceneHeard[]): Promise<Asked | null> {
    const opens = change.muted === false || (change.volume ?? 0) > 0 || scenes.some((s) => s.heard);
    if (change.device === undefined && change.apps === undefined && !opens) return null;
    const state = await call("mixer.get", {});
    const sound = state.channels.find((c) => c.id === id);
    // One that isn't there: the method says so.
    if (!sound) return null;
    const more = (change.apps ?? [])
      .filter((app) => !sound.apps.some((a) => a.exe === app.exe))
      .map((app) => ({ key: mixerKey(id, "app", app.exe), words: program(app) }));
    if (change.device !== undefined && change.device?.id !== sound.device?.id)
      more.unshift({ key: mixerKey(id, "device", change.device?.id ?? null), words: input(change.device) });
    const fresh = more.filter((o) => !may.has(o.key));
    const opened = mixerOpenings(sound, change, scenes, state).filter((o) => !may.has(o.key));
    if (fresh.length === 0 && opened.length === 0) return null;
    // Every one is named (lesson 99), and what was asked about is what has to be there still.
    const what = listed(fresh.map((o) => o.words));
    const keys = [...fresh, ...opened].map((o) => o.key);
    return {
      title:
        fresh.length > 0
          ? `Use ${fresh.length === 1 ? what : `${fresh.length} new sounds`} for ${named(sound.name)} in the mixer`
          : `Let viewers hear ${named(sound.name)}`,
      why: [
        ...(fresh.length > 0 ? [heard(`the sound from ${what}`)] : []),
        ...(opened.length > 0 ? [mixerOpeningWords(sound, opened, change, state.on)] : []),
      ].join(" "),
      steps: JSON.stringify(keys),
      keys,
    };
  }

  /** What a change is about to alter was so already: putting it back when a later part fails needs no question. */
  async function noteBefore(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<void> {
    if (method !== "mixer.update" && method !== "mixer.setScene") return;
    const sound = (await call("mixer.get", {})).channels.find((c) => c.id === params.id);
    if (!sound) return;
    if (method === "mixer.setScene") {
      if (!sound.silentIn.includes(String(params.scene))) may.add(mixerKey(sound.id, "scene", params.scene));
      return;
    }
    const { change } = params as MixerUpdateParams;
    if (change.muted !== undefined && !sound.muted) may.add(mixerKey(sound.id, "muted"));
    if (change.volume !== undefined) may.add(mixerKey(sound.id, "volume", sound.volume));
    if (change.device !== undefined) may.add(mixerKey(sound.id, "device", sound.device?.id ?? null));
    if (change.apps !== undefined) for (const app of sound.apps) may.add(mixerKey(sound.id, "app", app.exe));
  }

  /** OBS's own mute: an assistant that may "Control the stream" mutes freely, and unmutes only what is known not to be a microphone. */
  async function obsQuestion(params: Record<string, unknown>): Promise<Asked | null> {
    const target = params as MethodParamsInput<AppContract, "obs.getInputMuted">;
    const source = "inputName" in target ? target.inputName : target.inputUuid;
    if (!(await call("obs.getInputMuted", target)).muted) return null;
    const kind = (await micKinds(call, mics.mixSource()))(source);
    return kind === "no" ? null : unmuteWords(source, kind);
  }
  const unmuteWords = (source: unknown, kind: Exclude<MicKind, "no">): Asked => ({
    title: `Unmute ${named(source, 120)} in OBS`,
    why: {
      mic: `Viewers will hear the microphone ${named(source, 120)}.`,
      maybe: `Viewers will hear ${named(source, 120)}, and it may be a microphone or a capture card.`,
      mix: "Viewers will hear the mixer, with your microphone in it.",
    }[kind],
    steps: "",
  });

  /** A question about what is on stream, unless it has had its yes in this tool call. */
  function inObs(asked: MicQuestion | null): Asked | null {
    if (!asked) return null;
    if (asked.why.length > WHY_MAX) throw new ToolFailure("It lets viewers hear more things than one question can list. Ask the streamer to do it in OBS.");
    const key = JSON.stringify(["heard", asked.why]);
    return may.has(key) ? null : { ...asked, title: clip(asked.title, 300), steps: key, keys: [key] };
  }
  /** Two reasons to ask about the same thing, as one question. */
  const joined = (first: Asked | null, second: Asked | null): Asked | null =>
    first && second
      ? { title: first.title, why: `${first.why} ${second.why}`, steps: first.steps + second.steps, keys: [...(first.keys ?? []), ...(second.keys ?? [])] }
      : (first ?? second);
  /** Decision 87: what a change to OBS lets viewers hear that is silent now. */
  async function sceneQuestion(method: MethodName<AppContract>, params: unknown): Promise<Asked | null> {
    switch (method) {
      case "obs.switchScene":
        return inObs(await heardBy.scene(params as MethodParamsInput<AppContract, "obs.switchScene">));
      case "obs.setSourceVisible":
        return inObs(await heardBy.shown(params as MethodParamsInput<AppContract, "obs.setSourceVisible">));
      case "obsBuild.build":
        return inObs(await heardBy.build(params as MethodParamsInput<AppContract, "obsBuild.build">));
      case "obsBuild.arrange":
        return inObs(await heardBy.arrange(params as MethodParamsInput<AppContract, "obsBuild.arrange">));
      case "obsBuild.chooseDevice":
        return inObs(await heardBy.device(params as MethodParamsInput<AppContract, "obsBuild.chooseDevice">));
      default:
        return null;
    }
  }

  /** What an action of the remote runner lets viewers hear. */
  async function actionQuestion(asked: RemoteActionCallInput, state: RemoteState): Promise<Asked | null> {
    const opens = await actionOpens(asked, state, call);
    switch (opens?.kind) {
      case "obs-mic":
        return opens.name === null
          ? { title: "Unmute your microphone in OBS", why: "Viewers will hear your microphone.", steps: "" }
          : unmuteWords(opens.name, "mic");
      case "mixer":
        return soundQuestion(opens.id, opens.change, []);
      case "scene":
        return inObs(await heardBy.scene({ sceneName: opens.scene }));
      case "filter":
        return inObs(await heardBy.filter(opens.source, opens.filter));
      case "panic":
        return inObs(await heardBy.panic(opens.scene, opens.filters));
      case "panic-undo": {
        const back = opens.scene ? await heardBy.panicBack(opens.scene) : null;
        const why = [
          ...(opens.did.length > 0
            ? [
                `Viewers will hear again what the panic button muted, and it may be your microphone. It did this: ${listed(opens.did.map((d) => clip(d, 200)))}.`,
              ]
            : []),
          ...(back ? [back] : []),
        ];
        return why.length > 0 ? { title: "Undo the panic button", why: clip(why.join(" "), WHY_MAX), steps: JSON.stringify(opens.did) } : null;
      }
      case "steps": {
        const rules = (await call("rules.list", {})).rules.map((r) => r.rule);
        const steps = stepsIn(opens.trees, rules);
        const micOf = await heardBy.steps(steps, rules, "now");
        const words = new Set(steps.flatMap((step) => micOf(step, reachOf(step.action).does(step.params)) ?? []));
        if (words.size === 0) return null;
        const why = `It will ${listed([...words])}.`;
        if (why.length > WHY_MAX) throw new ToolFailure("It lets viewers hear more things than one question can list. Ask the streamer to run it.");
        return { title: opens.title, why, steps: "" };
      }
      default:
        return null;
    }
  }

  async function question(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Asked | null> {
    if (method.startsWith("mixer.")) return mixerQuestion(method, params);
    if (method === "obs.toggleInputMute" || (method === "obs.setInputMuted" && params.muted !== true)) return obsQuestion(params);
    if (method.startsWith("obs")) return sceneQuestion(method, params);
    if (method === "rules.useAnimation" || method.startsWith("animations.") || method.startsWith("themeAlerts.")) return animationsQuestion(method, params);
    if (method === "overlayTheme.use") return themeQuestion(params.theme);
    if (THEME_METHODS.has(method)) return gameQuestion(method, params);
    // A file of rules could hold anything, so it always asks.
    if (method === "rules.import") return { title: "Import rules", why: importWords(params.text), steps: "" };
    const subject = await subjectOf(method, params);
    if (!subject) return null;
    const rules = (await call("rules.list", {})).rules.map((r) => r.rule);
    const steps = stepsIn(subject.actions, rules);
    const reach = ruleReach(steps, groups, await heardBy.steps(steps, rules, "later"));
    // What it plays with HTML in it, where it writes its steps (switching on or renaming one plays nothing new).
    const plays = subject.had
      ? await animationQuestion([...animationsIn(subject.actions), ...(subject.plays ? [subject.plays] : [])], new Set(subject.had), clip(subject.title, 300))
      : null;
    if (!reach) return plays;
    const why = reachWords(reach);
    if (why === null)
      throw new ToolFailure(
        "This rule does more things that need the streamer's yes than one question can list. Make it smaller, or split it into several rules.",
      );
    return joined({ title: clip(subject.title, 300), why, steps: reach.steps }, plays);
  }

  /**
   * A rule, a command or a running order an assistant saves holds every web request it adds or changes until the
   * streamer has looked at it, and can't take that off one (protocol needs-look.ts; the fifth review, WEB5-1).
   */
  async function held(method: MethodName<AppContract>, params: Record<string, unknown>): Promise<Record<string, unknown>> {
    if (method === "commands.save") {
      const command = params.command as Record<string, unknown>;
      const steps = stepsOf(command);
      if (!steps) return params;
      const before = typeof command.id === "string" && command.id ? await existing(command.id) : null;
      return { ...params, command: { ...command, steps: steps.map((step) => holdChanged(step, before?.actions ?? null)) } };
    }
    if (method === "shows.save") {
      const show = params.show as Show;
      const saved = (await call("shows.get", {})).shows.find((s) => s.show.id === show.id)?.show;
      const before: ActionNode = { type: "sequence", steps: (saved?.parts ?? []).flatMap((p) => p.things.map((t) => t.action)), stopOnError: false };
      const parts = show.parts.map((p) => ({ ...p, things: p.things.map((t) => ({ ...t, action: holdChanged(t.action, before) })) }));
      return { ...params, show: { ...show, parts } };
    }
    if (method !== "rules.save") return params;
    const rule = params.rule as Record<string, unknown> | undefined;
    if (!rule || !("actions" in rule)) return params;
    const tree = actionTreeSchema.safeParse(rule.actions);
    if (!tree.success) return params;
    const before = typeof rule.id === "string" && rule.id ? await existing(rule.id) : null;
    return { ...params, rule: { ...rule, actions: holdChanged(tree.data, before?.actions ?? null) } };
  }

  /** Asks what `read` finds to ask. The yes is for what the question said: when that has changed while it waited, nothing is done. */
  async function allow(read: () => Promise<Asked | null>, whose: string): Promise<void> {
    const asked = await read();
    if (!asked) return;
    await ask({ title: asked.title, why: asked.why });
    const still = await read();
    if (still && (still.why !== asked.why || still.steps !== asked.steps))
      throw new ToolFailure(`${whose} changed while the streamer was being asked, so nothing was done. Read them again and try once more.`);
    for (const key of asked.keys ?? []) may.add(key);
  }
  const whose = (method: string): string =>
    THEME_METHODS.has(method)
      ? "The overlay's themes"
      : method.startsWith("mixer.")
        ? "The mixer"
        : method.startsWith("obs")
          ? "OBS"
          : method.startsWith("animations.")
            ? "The animation"
            : "Your rules";

  const guarded: CallCore = async <M extends MethodName<AppContract>>(
    method: M,
    given: MethodParamsInput<AppContract, M>,
  ): Promise<MethodResult<AppContract, M>> => {
    if (isRuleMethod(method) && RULE_METHODS[method] === "refused") throw new ToolFailure("An assistant can't do that in ShowSteward.");
    // It would change a rule without the questions an id brings: only the app's own forms send it.
    if ("asNew" in given) throw new ToolFailure("An assistant can't choose the id of a new one.");
    const no = await themeRefusal(method, given);
    if (no) throw new ToolFailure(no);
    const params = (await held(method, given)) as MethodParamsInput<AppContract, M>;
    await allow(() => question(method, params), whose(method));
    await noteBefore(method, params);
    return call(method, params);
  };

  return {
    call: guarded,
    hear: (id, change, scenes) => allow(() => soundQuestion(id, change, scenes), "The mixer"),
    askFor: (own, { method, params }) => allow(async () => joined(own && { ...own, steps: "" }, await sceneQuestion(method, params)), "OBS"),
    actions: (runner) => ({
      ...runner,
      async run(given) {
        const state = await runner.state();
        const asked = pinned(given, state);
        await allow(async () => actionQuestion(asked, await runner.state()), "Your stream");
        return runner.run(asked);
      },
    }),
  };
}
