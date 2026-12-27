/**
 * What each assistant tool does (the action list's names and inputs are the protocol's
 * ASSISTANT_TOOLS). Every tool goes through the same methods the Studio's screens call, with the
 * same checks: a document is checked by the animation library on save, a use by the alert and rule
 * stores. Built-in documents and templates are built by the player package, as the window builds
 * them. Nothing here reaches Twitch or OBS directly; "Send a test" plays on the overlay page.
 *
 * Each tool returns what the assistant gets (`data`, as JSON) and how the activity list (S-26)
 * should describe it, with an undo where the change can be put back.
 */
import {
  ALERT_SET_SLOTS,
  ALERT_SETS,
  ANIMATION_GROUP_LABELS,
  ANIMATION_LIMITS,
  ANIMATION_MAX_BYTES,
  ANIMATION_TEMPLATES,
  ASSISTANT_TOOLS,
  BUILT_IN_FONTS,
  BUILT_IN_SOUNDS,
  DEFAULT_SET_LOOK,
  EASINGS,
  EXIT_MARKER,
  MARQUEE_THEME_COLOURS,
  PRESETS_BY_KIND,
  SET_PALETTES,
  SETUP_PART_WORDS,
  TEMPLATE_STAGES,
  TEXT_ICONS,
  THEME_COLOUR_INFO,
  actionChildren,
  allLayers,
  animationDocumentJsonSchema,
  animationDocumentSchema,
  animationTemplate,
  animationTextVariables,
  parseAnimationDocument,
  sameRuleData,
  type AnimationDocument,
  type AnimationEntry,
  type AnimationLayer,
  type ActionNode,
  type AnimationSet,
  type AppContract,
  type AssistantToolInput,
  type AssistantToolName,
  type LookToolName,
  type MixerToolName,
  type MethodName,
  type MethodParamsInput,
  type MethodResult,
  type ChatModerateParams,
  type ChatModes,
  type CommandGroupMessage,
  type Reward,
  type RewardFieldsInput,
  type SetupSettingsPart,
  type QueueLane,
  type Rule,
  type RuleView,
  RULE_TEMPLATES,
} from "@showsteward/protocol";
import { builtInLibrary, checkFlashing, sampleLayer, templateDocument } from "@showsteward/player";
import { actionRequest, RUN_AND_SETUP_RUNNERS, runSetupUndo, type AssistantActions, type RunAndSetupToolName, type SetupUndo } from "./run-and-setup.js";
// Building in OBS and the overlay's layouts (decision records 19, 20 and 61): their own files, looked up by name.
import { describeObsRequest, isObsTool, OBS_UNDO_KINDS, runObsTool, runObsUndo, type ObsToolName, type ObsUndo } from "./obs-build-tools.js";
import {
  describeOverlayRequest,
  isOverlayTool,
  OVERLAY_UNDO_KINDS,
  runOverlayTool,
  runOverlayUndo,
  type OverlayToolName,
  type OverlayUndo,
} from "./overlay-tools.js";
// Layout groups and game layouts (decision 77), looked up by name as well.
import { describeGameRequest, GAME_UNDO_KINDS, isGameTool, runGameTool, runGameUndo, type GameToolName, type GameUndo } from "./game-layout-tools.js";
// Themes of the streamer's own and files for the media library (decision 79), looked up by name as well.
import { isThemeTool, runThemeTool, runThemeUndo, THEME_UNDO_KINDS, type ThemeToolName, type ThemeUndo } from "./theme-tools.js";
import { ASSET_RUNNERS, isAssetsUndo, runAssetsUndo, type AssetsUndo } from "./asset-tools.js";
import type { Download } from "./asset-download.js";
import type { Guard, ObsChange } from "./rule-guard.js";
// The mixer (decision 81), looked up by name as well.
import { isMixerTool, isMixerUndo, runMixerTool, runMixerUndo, type MixerUndo } from "./mixer-tools.js";
// A widget's own HTML and CSS (decision 72), looked up by name as well.
import { isLookTool, runLookTool, type CallersLooks, type LookUndo } from "./widget-look-tools.js";

/** Calls one of the Core's own methods, checked as the window's calls are. Throws a ToolFailure with the Core's words. */
export type CallCore = <M extends MethodName<AppContract>>(method: M, params: MethodParamsInput<AppContract, M>) => Promise<MethodResult<AppContract, M>>;

/** A tool that could not do what was asked; the message goes to the assistant as it is. */
export class ToolFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolFailure";
  }
}

/**
 * How a change is put back from S-26's "Undo". `made` is what the assistant's change left there: when
 * it is something else by now, it has been changed since, and Undo leaves it as it is. What an
 * assistant made is taken away as assistants left it: `left` holds each way they did (`noteLater`).
 */
export type ToolUndo =
  | { kind: "remove-animation"; id: string; name: string; left: Left[] }
  | { kind: "restore-animation"; document: AnimationDocument; made: AnimationDocument }
  | { kind: "restore-rule"; rule: Rule; made: RuleContent }
  | { kind: "remove-rule"; id: string; left: Left[] }
  | { kind: "restore-rules"; rules: { before: Rule; made: RuleContent }[] }
  | { kind: "remove-set"; id: string; name: string; left: Left[] }
  | { kind: "restore-set"; id: string; name: string; members: Record<string, string | null>; before: SetContent; made: SetContent }
  /** A deleted rule (alert, command, timed message, ...) comes back from its export, with its id. */
  | { kind: "import-rules"; text: string; name: string }
  | { kind: "set-rule-enabled"; id: string; enabled: boolean; before: RuleContent }
  | { kind: "remove-reward"; id: string; title: string; left: Left[] }
  /** The reward's fields as they were, through the Channel rewards page's own save. */
  | { kind: "restore-reward"; id: string; title: string; reward: RewardFieldsInput; made: RewardFieldsInput }
  | { kind: "untimeout"; user: string }
  | { kind: "unban"; user: string }
  | { kind: "restore-chat-modes"; change: Partial<ChatModes>; made: Partial<ChatModes> }
  | { kind: "cancel-raid" }
  | { kind: "switch-scene"; scene: string; made: string }
  | { kind: "set-source-visible"; scene: string; source: string; visible: boolean }
  | { kind: "pause-alerts"; paused: boolean; lane: QueueLane | null }
  | { kind: "restore-obs-muted"; input: string; muted: boolean; made: boolean }
  /** A deleted set: its own animations saved again with their ids, the set put back, and the rules moved off them put back. */
  | { kind: "restore-animation-set"; set: AnimationSet; animations: AnimationDocument[]; rules: { before: Rule; made: RuleContent }[] }
  /**
   * Command groups (S-12; stage 5 of 2026-12-23). `made`: the group as the assistant left it. `rules`: the commands the
   * change rewrote, as they were and as it left them; each is checked before anything is put back (lesson 222).
   */
  | { kind: "remove-command-group"; id: string; name: string; made: CommandGroupMessage; rules: { before: Rule; made: RuleContent }[] }
  | { kind: "restore-command-group"; before: CommandGroupMessage; made: CommandGroupMessage; rules: { before: Rule; made: RuleContent }[] }
  | { kind: "set-command-group-enabled"; id: string; name: string; enabled: boolean; made: CommandGroupMessage }
  /** A deleted group back with its id, and its commands put back in it. */
  | { kind: "bring-back-command-group"; group: CommandGroupMessage; rules: { before: Rule; made: RuleContent }[] }
  | SetupUndo
  | ObsUndo
  | OverlayUndo
  | GameUndo
  | ThemeUndo
  | AssetsUndo
  | MixerUndo;
/** With the one no tool makes: the streamer's yes to HTML an assistant suggested (widget-look-tools.ts). */
export type Undo = ToolUndo | LookUndo;

export interface ToolOutput {
  /** What the assistant gets, as JSON. */
  data: unknown;
  /** Extra text for the assistant, before the JSON. */
  note?: string;
  /** The result holds words people typed (names, rule names): marked as untrusted for the assistant. */
  untrusted?: boolean;
  /** Plain words for the activity list: "Created the animation "Falling leaves follow"". */
  title: string;
  detail?: string | null;
  /** It was refused with more than words (`data` says what to put right): an error to the assistant, and not done in the list. */
  failed?: boolean;
  /** The HTML it suggested, which waits for the streamer (S-O36). */
  suggestion?: string;
  /** It changed something (S-26's "Changes"). */
  change?: boolean;
  animation?: string | null;
  undo?: ToolUndo | null;
  /** Where S-26's "Open" goes when it is not an animation: a Studio page ("#rewards/<id>"). */
  open?: string | null;
  /** What it made ("reward <id>"), and what else it changed or used: a later change for the same request joins the entry that made it. */
  made?: string[];
  touches?: string[];
  /** What it added, for a joined entry's words ("reward, rule and sound added together"). */
  parts?: string[];
  /** What it uses, for the entry it joins: [`the animation "Streamer cannons"`, `the sound "Whoopee"`]. Those its title names already are left out. */
  joinWords?: string[];
}

export interface ToolDeps {
  call: CallCore;
  /** The remote runner (run_action and its undo). */
  actions?: AssistantActions;
  /**
   * Asks the streamer on their PC (once per call: nothing more is asked when they already allowed it, but whether viewers may hear
   * a microphone). `change`: the call it is for. Throws unless they allow it.
   */
  ask?: (question: { title: string; why: string }, change?: ObsChange) => Promise<void>;
  /** Asks first about all of a change to a sound in the mixer that lets viewers hear a microphone (rule-guard.ts). Without it `call` asks part by part. */
  hear?: Guard["hear"];
  /** The assistant calling, as S-05 and S-26 name it. */
  caller?: { name: string };
  /** Widgets' own HTML, to read, check and suggest (decisions 72 and 76). */
  looks?: CallersLooks;
  /** Fetches a file from the internet (add_assets); absent in a copy that doesn't. */
  download?: Download;
}

export type Runner<N extends AssistantToolName> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;

const quote = (name: string): string => `"${name}"`;
const capital = (words: string): string => words.charAt(0).toUpperCase() + words.slice(1);

// ---------- Documents ----------

/** A built-in animation's document, as the player builds it. */
export function builtInDocument(id: string): AnimationDocument | undefined {
  return builtInLibrary().get(id);
}

/** Any animation by id: built-in (built here) or the streamer's own (the library). */
async function documentOf(id: string, call: CallCore): Promise<AnimationDocument> {
  const builtIn = builtInDocument(id);
  if (builtIn) return builtIn;
  return call("animations.get", { id });
}

/** One of the streamer's own, refusing a built-in one with a plain reason. */
const CHANGED_SINCE =
  "The animation has changed since you read it, so nothing was saved over it. Read it again with get_animation and make your change to that.";

async function ownDocument(id: string, call: CallCore): Promise<{ document: AnimationDocument; updatedAt: number }> {
  if (builtInDocument(id)) throw new ToolFailure(`"${id}" is a built-in animation, which cannot be changed. Copy it first with duplicate_animation.`);
  const opened = await call("animations.open", { id });
  if (!opened) throw new ToolFailure("That animation is not in the streamer's library any more.");
  return opened;
}

function parseDocument(raw: unknown): AnimationDocument {
  const parsed = parseAnimationDocument(raw);
  if (!parsed.ok) throw new ToolFailure(`The document is not valid: ${parsed.error}`);
  return parsed.value;
}

/** "My text pop" -> "my-text-pop", then "my-text-pop-2" and on while taken (as S-A02 does). */
export function freeAnimationId(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize("NFKD")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 56)
      .replace(/-+$/, "") || "animation";
  const reserved = ["new", "assets"];
  const free = (id: string): boolean => !taken.has(id) && !reserved.includes(id);
  if (free(base)) return base;
  for (let n = 2; ; n++) if (free(`${base}-${n}`)) return `${base}-${n}`;
}

const takenIds = async (call: CallCore): Promise<Set<string>> => new Set((await call("animations.list", {})).animations.map((a) => a.id));

/** RFC 7396 JSON merge patch. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (typeof patch !== "object" || patch === null || Array.isArray(patch)) return patch;
  const out: Record<string, unknown> =
    typeof target === "object" && target !== null && !Array.isArray(target) ? { ...(target as Record<string, unknown>) } : {};
  for (const [key, value] of Object.entries(patch)) {
    if (key === "__proto__") continue;
    if (value === null) delete out[key];
    else out[key] = mergePatch(out[key], value);
  }
  return out;
}

const entryView = (a: AnimationEntry) => ({
  id: a.id,
  name: a.name,
  group: a.group,
  set: a.set,
  forAlert: a.forAlert,
  seconds: a.durationMs / 1000,
  footprint: a.footprint ?? "part",
  variables: a.variables,
  sound: a.sound,
  builtIn: a.builtIn,
  usedBy: a.usedBy.map((u) => `${u.kind}: ${u.name}`),
  ...(a.builtIn ? {} : { basedOn: a.basedOn, madeBy: a.madeBy }),
});

// ---------- Checks (check_animation) ----------

const fontAsset = (layer: AnimationLayer): string[] => {
  if (layer.type !== "text") return [];
  const face = layer.font.face;
  if (face.kind === "asset") return [face.asset];
  if (face.kind !== "built-in") return [];
  const font = BUILT_IN_FONTS.find((f) => f.id === face.id);
  const file = layer.font.italic ? (font?.italicAsset ?? font?.asset) : font?.asset;
  return file ? [file] : [];
};

/** The files a document uses, by id. */
export function documentAssets(doc: AnimationDocument): string[] {
  return [...new Set(allLayers(doc).flatMap((l) => ("asset" in l ? [l.asset] : fontAsset(l))))];
}

/** Layers that reach past the stage at some moment they are shown (sampled every 100 ms; groups' children are left out). */
function reachPastStage(doc: AnimationDocument): string[] {
  const out: string[] = [];
  for (const layer of doc.layers) {
    if (layer.type === "sound") continue;
    for (let t = 0; t <= doc.durationMs; t += 100) {
      const f = sampleLayer(layer, t, doc);
      if (!f.visible || f.opacity <= 0.01) continue;
      const w = layer.width * Math.abs(f.scale[0]);
      const h = layer.height * Math.abs(f.scale[1]);
      const left = f.position[0] - f.anchor[0] * w;
      const top = f.position[1] - f.anchor[1] * h;
      if (left < 0 || top < 0 || left + w > doc.stage.width || top + h > doc.stage.height) {
        out.push(`${layer.name || layer.id} (${layer.id}) at ${(t / 1000).toFixed(1)} s`);
        break;
      }
    }
  }
  return out;
}

async function checks(doc: AnimationDocument, call: CallCore): Promise<{ ok: boolean; problems: string[]; notes: string[]; facts: Record<string, unknown> }> {
  const problems: string[] = [];
  const notes: string[] = [];
  const bytes = new TextEncoder().encode(JSON.stringify(doc)).length;
  if (bytes > ANIMATION_MAX_BYTES)
    problems.push(`It is too big to send to the overlay: ${Math.ceil(bytes / 1024)} KB, at most ${ANIMATION_MAX_BYTES / 1024} KB.`);
  const flashing = checkFlashing(doc);
  for (const f of flashing.findings) {
    const when = `${(f.start / 1000).toFixed(1)}–${(f.end / 1000).toFixed(1)} s`;
    const strong = f.strong;
    (strong ? problems : notes).push(
      `${strong ? "Strong flashing" : "Flashing"} (${f.flashesPerSecond} a second, ${f.kind === "red" ? "saturated red" : "brightness"}) at ${when} in ${f.layers.join(", ")}: more than 3 flashes a second can harm viewers with photosensitive epilepsy.`,
    );
  }
  if (flashing.notChecked.length > 0) notes.push(`Particle layers are not checked for flashing: ${flashing.notChecked.join(", ")}.`);
  const missing: string[] = [];
  for (const asset of documentAssets(doc)) {
    try {
      await call("assets.get", { id: asset });
    } catch {
      missing.push(asset);
    }
  }
  if (missing.length > 0) problems.push(`Files it uses are not in the media library: ${missing.join(", ")}. Pick ids from list_assets.`);
  const reach = reachPastStage(doc);
  if (reach.length > 0) notes.push(`Reaches past the edge of the stage (fine while sliding in or out; cut off otherwise): ${reach.join("; ")}.`);
  const layers = allLayers(doc);
  if (layers.length >= ANIMATION_LIMITS.maxLayers - 4) notes.push(`It has ${layers.length} layers; at most ${ANIMATION_LIMITS.maxLayers}.`);
  if (doc.untilHidden) notes.push(`It stays on screen at its "${EXIT_MARKER}" marker until it is hidden (hide_animation).`);
  else if (!doc.markers.some((m) => m.name === EXIT_MARKER)) notes.push(`It has no "${EXIT_MARKER}" marker, so an alert cannot play it for a set time.`);
  const variables = [...new Set(layers.flatMap((l) => (l.type === "text" ? animationTextVariables(l.text) : [])))];
  return {
    ok: problems.length === 0,
    problems,
    notes,
    facts: {
      name: doc.name,
      stage: `${doc.stage.width} x ${doc.stage.height}`,
      seconds: doc.durationMs / 1000,
      layers: layers.length,
      variables,
      sizeKb: Math.ceil(bytes / 1024),
      sounds: layers.filter((l) => l.type === "sound").length,
      flashingChecked: flashing.ok,
    },
  };
}

// ---------- The tools ----------

const RUNNERS: {
  [
    N in Exclude<
      AssistantToolName,
      RunAndSetupToolName | ObsToolName | OverlayToolName | GameToolName | ThemeToolName | "add_assets" | LookToolName | MixerToolName
    >
  ]: Runner<N>;
} = {
  async list_animations({ group, set }, { call }) {
    const list = await call("animations.list", {});
    const animations = list.animations.filter((a) => (group === undefined || a.group === group) && (set === undefined || a.set === set)).map(entryView);
    return {
      data: { animations, tabs: ANIMATION_GROUP_LABELS, sets: list.sets, maxOwn: list.limits.maxMine },
      untrusted: true,
      title: "Read the animation list",
    };
  },

  async get_animation({ id }, { call }) {
    const builtIn = builtInDocument(id);
    const own = builtIn ? null : await ownDocument(id, call);
    const document = builtIn ?? own!.document;
    return {
      data: { builtIn: builtIn !== undefined, document, ...(own ? { updatedAt: own.updatedAt } : {}) },
      untrusted: true,
      title: `Read the animation ${quote(document.name)}`,
      animation: id,
    };
  },

  get_animation_format() {
    return Promise.resolve({
      data: animationDocumentJsonSchema(animationDocumentSchema),
      note: FORMAT_GUIDE,
      title: "Read how animations are written",
    });
  },

  list_templates() {
    const templates = ANIMATION_TEMPLATES.map((t) => ({
      key: t.key,
      name: t.name,
      description: t.description,
      needs: t.needs,
      seconds: t.durationMs === null ? "as long as the video, up to 60" : t.durationMs / 1000,
      youGet: t.gets.map((g) => g.text),
    }));
    return Promise.resolve({ data: { templates, stages: TEMPLATE_STAGES }, title: "Read the templates" });
  },

  async list_assets({ kind }, { call }) {
    const list = await call("assets.list", kind ? { kind } : {});
    const assets = list.assets.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      builtIn: a.origin === "built-in",
      ...(a.width && a.height ? { size: `${a.width} x ${a.height}` } : {}),
      ...(a.durationMs !== null ? { seconds: Math.round(a.durationMs / 100) / 10 } : {}),
      ...(a.alpha !== null ? { seeThrough: a.alpha } : {}),
    }));
    return { data: { assets }, untrusted: true, title: kind ? `Read the media library (${kind})` : "Read the media library" };
  },

  list_theme_looks() {
    return Promise.resolve({
      data: {
        sets: ALERT_SETS.map((s) => ({ id: s.id, name: s.title, matchesTheme: s.name, description: s.description })),
        themeColours: THEME_COLOUR_INFO.map((c) => ({ role: c.role, label: c.label, write: { theme: c.role }, marqueeValue: MARQUEE_THEME_COLOURS[c.role] })),
        fonts: BUILT_IN_FONTS.map((f) => ({ write: { kind: "built-in", id: f.id }, family: f.family, weights: f.weights })),
        presets: PRESETS_BY_KIND,
        easings: EASINGS,
        textIcons: TEXT_ICONS,
        stages: TEMPLATE_STAGES,
      },
      title: "Read the looks",
    });
  },

  async list_alert_sets(_args, { call }) {
    const list = await call("animations.list", {});
    const sets = list.sets.map((s) => {
      const own = list.animations.filter((a) => a.set === s.id);
      const forAlert: Record<string, { id: string; name: string }[]> = {};
      for (const a of own) if (a.forAlert) (forAlert[a.forAlert] ??= []).push({ id: a.id, name: a.name });
      return { id: s.id, name: s.name, available: s.available, animations: forAlert };
    });
    return { data: { sets }, untrusted: true, title: "Read the alert sets" };
  },

  async list_animation_uses({ animation }, { call }) {
    const usage = await call("rules.animationUsage", animation ? { animation } : {});
    return {
      data: {
        targets: usage.fits.length > 0 ? usage.fits : undefined,
        plays: usage.uses,
        ...(animation ? { known: usage.known } : {}),
      },
      untrusted: true,
      title: animation ? `Read what could play "${animation}"` : "Read what plays which animation",
      animation: animation ?? null,
    };
  },

  async list_channel_rewards(_args, { call }) {
    const rewards = await call("rules.channelRewards", {});
    return { data: rewards, untrusted: true, title: "Read the channel point rewards" };
  },

  async check_animation({ id, document }, { call }) {
    const doc = id !== undefined ? await documentOf(id, call) : parseAnimationDocumentOrReport(document);
    if ("invalid" in doc)
      return { data: { ok: false, problems: [doc.invalid], notes: [] }, title: "Checked an animation that is not valid", detail: doc.invalid };
    const report = await checks(doc, call);
    return {
      data: report,
      untrusted: true,
      title: `Checked the animation ${quote(doc.name)}`,
      detail: report.ok ? "No problems" : report.problems.join(" "),
      animation: id ?? null,
    };
  },

  async create_animation_from_template({ template, name, vertical, asset }, { call }) {
    const info = animationTemplate(template);
    if (!info) throw new ToolFailure(`There is no template "${template}". See list_templates.`);
    if (info.needs && !asset)
      throw new ToolFailure(`The "${info.name}" template needs a ${info.needs === "image" ? "picture" : "video"}: give its asset id from list_assets.`);
    let assetDurationMs: number | null = null;
    if (asset) {
      const file = await call("assets.get", { id: asset });
      const fits = info.needs === "image" ? file.kind === "image" || file.kind === "animated-image" : info.needs === "video" ? file.kind === "video" : true;
      if (!fits) throw new ToolFailure(`"${asset}" is a ${file.kind}; the "${info.name}" template needs a ${info.needs === "image" ? "picture" : "video"}.`);
      assetDurationMs = file.durationMs;
    }
    // Text pop's "Soft chime", if this copy has it (a missing one leaves it silent, as S-A02 does).
    let sound: string | undefined;
    if (info.gets.some((g) => g.icon === "volume" && g.text.includes("Soft chime"))) {
      sound = await call("assets.get", { id: "soft-chime.ogg" }).then(
        (a) => a.id,
        () => undefined,
      );
    }
    const finalName = (name ?? info.defaultName).trim().slice(0, 80);
    const id = freeAnimationId(finalName, await takenIds(call));
    const document = templateDocument(info.key, {
      id,
      name: finalName,
      stage: TEMPLATE_STAGES[vertical ? 1 : 0],
      ...(asset ? { asset, assetDurationMs } : {}),
      ...(sound ? { sound } : {}),
    });
    const entry = await call("animations.save", { document });
    const saved = await call("animations.get", { id });
    return {
      data: { id, document: saved, updatedAt: entry.updatedAt },
      title: `Created the animation ${quote(finalName)}`,
      detail: `From the ${info.name} template`,
      change: true,
      animation: id,
      undo: { kind: "remove-animation", id, name: finalName, left: [await animationLeft(id, call)] },
      made: [`animation ${id}`],
      parts: ["animation"],
    };
  },

  async duplicate_animation({ id, name }, { call }) {
    const source = builtInDocument(id);
    let entry = await call("animations.duplicate", source ? { id, source } : { id });
    if (name) {
      const copy = await call("animations.get", { id: entry.id });
      entry = await call("animations.save", { document: { ...copy, name: name.trim().slice(0, 80) } });
    }
    return {
      data: { id: entry.id, name: entry.name, basedOn: id },
      untrusted: true,
      title: `Copied an animation as ${quote(entry.name)}`,
      detail: `A copy of "${id}"`,
      change: true,
      animation: entry.id,
      undo: { kind: "remove-animation", id: entry.id, name: entry.name, left: [await animationLeft(entry.id, call)] },
      made: [`animation ${entry.id}`],
      parts: ["animation"],
    };
  },

  async create_animation({ document }, { call }) {
    const doc = parseDocument(document);
    if ((await takenIds(call)).has(doc.id))
      throw new ToolFailure(`The id "${doc.id}" is taken. Choose another, or use update_animation to replace one of the streamer's own.`);
    const entry = await call("animations.save", { document: doc });
    return {
      data: { id: entry.id, name: entry.name, updatedAt: entry.updatedAt },
      title: `Created the animation ${quote(entry.name)}`,
      change: true,
      animation: entry.id,
      undo: { kind: "remove-animation", id: entry.id, name: entry.name, left: [await animationLeft(entry.id, call)] },
      made: [`animation ${entry.id}`],
      parts: ["animation"],
    };
  },

  async update_animation({ document, updatedAt }, { call }) {
    const doc = parseDocument(document);
    const before = await ownDocument(doc.id, call);
    if (before.updatedAt !== updatedAt) throw new ToolFailure(CHANGED_SINCE);
    const entry = await call("animations.save", { document: doc, madeFrom: updatedAt });
    return {
      data: { id: entry.id, name: entry.name, updatedAt: entry.updatedAt },
      title: `Changed the animation ${quote(entry.name)}`,
      detail: "Replaced the whole document",
      change: true,
      animation: entry.id,
      undo: { kind: "restore-animation", document: before.document, made: { ...doc, group: "mine" } },
      touches: [`animation ${doc.id}`],
    };
  },

  async patch_animation({ id, changes, updatedAt }, { call }) {
    const before = await ownDocument(id, call);
    // A patch of layers puts back every layer as it was read, so it must say which version that was.
    if (updatedAt === undefined && "layers" in changes)
      throw new ToolFailure("To change layers, give the updatedAt that get_animation (or your last change) gave with them.");
    if (updatedAt !== undefined && before.updatedAt !== updatedAt) throw new ToolFailure(CHANGED_SINCE);
    const merged = mergePatch(before.document, changes) as Record<string, unknown>;
    if (merged.id !== id) throw new ToolFailure("A patch cannot change the animation's id.");
    const doc = parseDocument(merged);
    const entry = await call("animations.save", { document: doc, madeFrom: before.updatedAt });
    const made: AnimationDocument = { ...doc, group: "mine" };
    return {
      data: { id: entry.id, name: entry.name, document: made, updatedAt: entry.updatedAt },
      title: `Changed the animation ${quote(entry.name)}`,
      detail: `Changed ${Object.keys(changes).join(", ").slice(0, 200)}`,
      change: true,
      animation: id,
      undo: { kind: "restore-animation", document: before.document, made },
      touches: [`animation ${id}`],
    };
  },

  async rename_animation({ id, name }, { call }) {
    const before = await ownDocument(id, call);
    const entry = await call("animations.rename", { id, name: name.trim().slice(0, 80) });
    return {
      data: { id, name: entry.name },
      title: `Renamed ${quote(before.document.name)} to ${quote(entry.name)}`,
      change: true,
      animation: id,
      undo: { kind: "restore-animation", document: before.document, made: { ...before.document, name: entry.name } },
      touches: [`animation ${id}`],
    };
  },

  async use_animation_for({ animation, rule, reward, variation }, { call }) {
    const name = animation === null ? null : (await documentOf(animation, call)).name;
    const what = name === null ? "no animation" : quote(name);
    if (reward) {
      const before = (await call("rules.list", { kind: "reward" })).rules.map((r) => r.rule);
      const result = await call("rules.useAnimation", { reward, animation });
      const existed = before.find((r) => r.id === result.id);
      return {
        data: result,
        untrusted: true,
        title: `Set the channel point reward ${quote(reward.title)} to play ${what}`,
        change: true,
        animation,
        undo: await undoRule(existed ?? null, result.id, call),
        open: `#rewards/${reward.id}`,
        ...(existed ? {} : { made: [`rule ${result.id}`] }),
        touches: [`reward ${reward.id}`, `rule ${result.id}`],
        parts: ["rule", "animation"],
        ...(name !== null ? { joinWords: [`the animation ${quote(name)}`] } : {}),
      };
    }
    const id = rule as string;
    const view = await call("rules.get", { id });
    const before = view.rule;
    const playedBefore = (await call("rules.animationUsage", {})).uses.filter((u) => u.id === id).map((u) => u.animation);
    const was = playedBefore.length > 0 ? `was ${playedBefore.map(quote).join(", ")}` : null;
    let label: string;
    if (before.kind === "alert") {
      await call("alerts.useAnimation", { id, animation, ...(variation ? { variation } : {}) });
      label = `the ${quote(before.name)} alert${variation ? ` (variation ${variation})` : ""}`;
    } else if (before.kind === "command") {
      if (variation) throw new ToolFailure("Only alerts have variations.");
      const command = (await call("commands.list", {})).commands.find((c) => c.id === id);
      if (!command) throw new ToolFailure(`There is no command "${id}".`);
      await call("commands.save", { command: { id, name: command.name, animation } });
      label = `the !${command.name} command`;
    } else {
      if (variation) throw new ToolFailure("Only alerts have variations.");
      await call("rules.useAnimation", { id, animation });
      label = `${quote(before.name)}`;
    }
    return {
      data: { rule: id, animation, plays: name },
      untrusted: true,
      title: `Set ${label} to play ${what}`,
      detail: was,
      change: true,
      animation,
      undo: await undoRule(before, id, call),
      open: ruleRoute(before),
      touches: [`rule ${id}`],
    };
  },

  async use_alert_set({ set }, { call }) {
    const before = (await call("rules.list", { kind: "alert" })).rules.map((r) => r.rule);
    const result = await call("alerts.useSet", { set });
    const after = new Map((await call("rules.list", { kind: "alert" })).rules.map((r) => [r.rule.id, ruleContent(r.rule)]));
    const rules = before.flatMap((rule) => {
      const made = after.get(rule.id);
      return made && !sameRuleData(made, ruleContent(rule)) ? [{ before: rule, made }] : [];
    });
    const setName = ALERT_SETS.find((s) => s.id === set)?.title ?? set;
    return {
      data: result,
      title: `Used the ${quote(setName)} set for every alert`,
      detail: `${result.changed} alerts changed${result.skipped.length > 0 ? `, ${result.skipped.length} kept their own` : ""}`,
      change: result.changed > 0,
      undo: rules.length > 0 ? { kind: "restore-rules", rules } : null,
    };
  },

  async create_animation_set({ name, colours, headingFont, textFont, start, alerts, portrait }, { call }) {
    const palette = SET_PALETTES.find((p) => p.id === (colours ?? "marquee")) ?? SET_PALETTES[1]!;
    const look = {
      colours: palette.colours ? { ...palette.colours } : null,
      headingFont: headingFont ?? DEFAULT_SET_LOOK.headingFont,
      textFont: textFont ?? DEFAULT_SET_LOOK.textFont,
    };
    const made = await call("animationSets.create", {
      name,
      look,
      ...(start ? { start } : {}),
      ...(alerts ? { alerts } : {}),
      ...(portrait ? { stage: { width: 1080, height: 1920 } as const } : {}),
    });
    const count = Object.keys(made.members).length;
    return {
      data: { id: made.id, name: made.name, animations: made.members },
      title: `Created the set ${quote(made.name)}`,
      detail: `${count} ${count === 1 ? "animation" : "animations"} made, in ${palette.name}`,
      change: true,
      undo: { kind: "remove-set", id: made.id, name: made.name, left: await setLeft(made, call) },
      open: `#animations/set/${made.id}`,
      made: [`set ${made.id}`, ...Object.values(made.members).map((a) => `animation ${a}`)],
    };
  },
  async copy_animation_set({ set, name }, { call }) {
    const list = await call("animations.list", {});
    const sources = list.animations.filter((a) => a.builtIn && a.set === set).map((a) => builtInDocument(a.id));
    if (sources.length === 0 || sources.some((d) => !d)) throw new ToolFailure(`The "${set}" set cannot be copied in this copy of ShowSteward.`);
    let made = await call("animationSets.copyBuiltIn", { set, sources });
    if (name && name.trim() !== made.name) made = await call("animationSets.update", { id: made.id, name });
    return {
      data: { id: made.id, name: made.name, animations: made.members },
      title: `Copied ${quote(ALERT_SETS.find((s) => s.id === set)?.title ?? set)} to Mine as ${quote(made.name)}`,
      change: true,
      undo: { kind: "remove-set", id: made.id, name: made.name, left: await setLeft(made, call) },
      open: `#animations/set/${made.id}`,
      made: [`set ${made.id}`, ...Object.values(made.members).map((a) => `animation ${a}`)],
    };
  },
  async update_animation_set({ set, name, animations }, { call }) {
    if (!name && !animations) throw new ToolFailure("Give a new name, or the animations to change.");
    const before = await call("animationSets.get", { id: set });
    const changed = await call("animationSets.update", { id: set, ...(name ? { name } : {}), ...(animations ? { members: animations } : {}) });
    const members: Record<string, string | null> = {};
    for (const slot of ALERT_SET_SLOTS) members[slot] = before.members[slot] ?? null;
    return {
      data: { id: changed.id, name: changed.name, animations: changed.members },
      title:
        name && before.name !== changed.name ? `Renamed the set ${quote(before.name)} to ${quote(changed.name)}` : `Changed the set ${quote(changed.name)}`,
      change: true,
      undo: { kind: "restore-set", id: set, name: before.name, members, before: setContent(before), made: setContent(changed) },
      open: `#animations/set/${set}`,
      touches: [`set ${set}`],
    };
  },
  async delete_animation_set({ set, withAnimations }, { call }) {
    const before = await call("animationSets.get", { id: set });
    // Read before anything goes (lesson 7): the set's own animations and every rule, to put back.
    const members = [...new Set(Object.values(before.members))].filter((id): id is string => id !== undefined && !builtInDocument(id));
    const documents = withAnimations === true ? await Promise.all(members.map((id) => call("animations.get", { id }).catch(() => null))) : [];
    const rulesBefore = withAnimations === true ? (await call("rules.list", {})).rules.map((r) => r.rule) : [];
    const result = await call("animationSets.remove", { id: set, withAnimations: withAnimations === true });
    const gone = new Set(result.animations.map((a) => a.id));
    const after = new Map(rulesBefore.length > 0 ? (await call("rules.list", {})).rules.map((r) => [r.rule.id, ruleContent(r.rule)] as const) : []);
    const rules = rulesBefore.flatMap((rule) => {
      const made = after.get(rule.id);
      return made && !sameRuleData(made, ruleContent(rule)) ? [{ before: rule, made }] : [];
    });
    return {
      data: result,
      title: `Deleted the set ${quote(before.name)}`,
      ...(gone.size > 0 ? { detail: `and its ${gone.size} ${gone.size === 1 ? "animation" : "animations"}` } : {}),
      change: true,
      undo: {
        kind: "restore-animation-set",
        set: before,
        animations: documents.filter((d): d is AnimationDocument => d !== null && gone.has(d.id)),
        rules,
      },
    };
  },

  async send_test_to_obs({ id, document, variables, lane }, { call }) {
    const doc = id !== undefined ? await documentOf(id, call) : parseDocument(document);
    const sent = await call("animations.test", { document: doc, ...(variables ? { variables } : {}), ...(lane ? { lane } : {}) });
    const where =
      sent.pages === 0
        ? "No overlay page is open, so nothing showed: OBS is not showing the ShowSteward overlay (or OBS is closed)."
        : `It played on ${sent.pages === 1 ? "one overlay page" : `${sent.pages} overlay pages`}.`;
    return {
      data: { ...sent, seconds: sent.lengthMs / 1000 },
      note: `${where}${sent.holds ? " It stays on screen until hidden: call hide_animation with its id when the streamer has seen it." : ""}`,
      title: `Sent a test of ${quote(doc.name)} to OBS`,
      detail: sent.pages === 0 ? "No overlay page was open" : null,
      animation: id ?? null,
    };
  },

  async hide_animation({ id }, { call }) {
    const result = await call("animations.hide", { id });
    return { data: result, title: `Hid "${id}"`, detail: result.hidden === 0 ? "Nothing was showing" : null, animation: id };
  },

  // ---------- Look: status, alerts, commands, rules, OBS ----------

  async get_status(_args, { call }) {
    const health = await call("diagnostics.getHealth", {});
    const obs = await call("obs.getState", {});
    return {
      data: {
        overall: health.overall,
        checks: health.checks.map((c) => ({ name: c.name, state: c.state, reason: c.reason, ...(c.fix ? { canFix: c.fix } : {}) })),
        obs: {
          status: obs.status,
          available: obs.available,
          problem: obs.problem?.message ?? obs.unavailableReason ?? null,
          onAir: obs.currentScene?.name ?? null,
          scenes: obs.scenes.length,
        },
      },
      untrusted: true,
      title: "Read the status and the OBS connection",
    };
  },

  async read_recent_log({ view, limit }, { call }) {
    const log = await call("diagnostics.recentLog", { view: view ?? "warnings", limit: limit ?? 50 });
    return { data: log, untrusted: true, title: view === "everything" ? "Read the log" : "Read the log's warnings" };
  },

  async list_alerts(_args, { call }) {
    const list = await call("alerts.list", {});
    const catalogue = await call("alerts.catalogue", {});
    return {
      data: {
        alerts: list.alerts.map((a) => ({
          id: a.id,
          type: a.type,
          name: a.name,
          on: a.enabled,
          builtIn: a.builtIn,
          editable: a.editable,
          problem: a.problem,
          animation: a.animation,
          sound: a.sound?.name ?? null,
          variations: a.variations.count,
        })),
        set: list.set,
        types: catalogue.types.map((t) => ({ type: t.key, label: t.label, summary: t.summary, variables: t.variables, supported: t.supported })),
        sounds: catalogue.sounds,
      },
      untrusted: true,
      title: "Read the alerts",
    };
  },

  async get_alert({ id }, { call }) {
    const alert = await call("alerts.get", { id });
    return { data: { alert }, untrusted: true, title: `Read the ${quote(alert.name)} alert` };
  },

  async save_alert(input, { call }) {
    const before = input.id ? (await call("rules.get", { id: input.id })).rule : null;
    const alert = await call("alerts.save", { alert: input });
    const changed = Object.keys(input).filter((k) => k !== "id" && k !== "type");
    return {
      data: { alert },
      untrusted: true,
      title: before ? `Changed the ${quote(alert.name)} alert` : `Added the ${quote(alert.name)} alert`,
      detail: before && changed.length > 0 ? `Changed ${changed.join(", ")}` : null,
      change: true,
      undo: await undoRule(before, alert.id, call),
      open: `#alerts/${alert.id}`,
      ...(before ? { touches: [`rule ${alert.id}`] } : { made: [`rule ${alert.id}`] }),
    };
  },

  async list_commands(_args, { call }) {
    const list = await call("commands.list", {});
    return {
      data: { commands: list.commands, groups: list.groups ?? [], timedMessages: list.timedMessages, placeholders: list.placeholders, limits: list.limits },
      untrusted: true,
      title: "Read the commands",
    };
  },

  async save_command(input, { call }) {
    const before = input.id ? (await call("rules.get", { id: input.id })).rule : null;
    let name = input.name;
    if (name === undefined) {
      if (!input.id) throw new ToolFailure('A new command needs a name, such as "discord".');
      name = (await call("commands.list", {})).commands.find((c) => c.id === input.id)?.name;
      if (name === undefined) throw new ToolFailure(`There is no command "${input.id}". See list_commands.`);
    }
    const command = await call("commands.save", { command: { ...input, name } });
    return {
      data: { command },
      untrusted: true,
      title: before ? `Changed the !${command.name} command` : `Added the !${command.name} command`,
      detail: command.reply ? `Replies "${command.reply.slice(0, 120)}"` : null,
      change: true,
      animation: command.animation ?? null,
      undo: await undoRule(before, command.id, call),
      open: `#commands/${command.id}`,
      ...(before ? { touches: [`rule ${command.id}`] } : { made: [`rule ${command.id}`] }),
    };
  },

  // Command groups (S-12 "Commands in groups"): through the Commands page's own methods, so they check what it checks.

  async save_command_group({ commands, ...fields }, { call }) {
    const before = fields.id ? await groupOf(call, fields.id) : null;
    if (!before && fields.name === undefined) throw new ToolFailure('A new group needs a name, such as "Raid tools".');
    const rulesBefore = await commandRules(call);
    const group = await call("commands.saveGroup", { group: fields, ...(commands ? { commands } : {}) });
    const rules = await commandRulesChanged(rulesBefore, call);
    const inIt = (await call("commands.list", {})).commands.filter((c) => c.group === group.id).length;
    return {
      data: { group, commands: inIt },
      untrusted: true,
      title: before ? `Changed the command group ${quote(group.name)}` : `Made the command group ${quote(group.name)}`,
      detail: `${inIt} ${inIt === 1 ? "command" : "commands"} in it`,
      change: true,
      undo: before
        ? { kind: "restore-command-group", before, made: group, rules }
        : { kind: "remove-command-group", id: group.id, name: group.name, made: group, rules },
      open: "#commands",
      ...(before ? { touches: [`command-group ${group.id}`] } : { made: [`command-group ${group.id}`] }),
    };
  },

  async set_command_group_enabled({ id, enabled }, { call }) {
    const before = await groupOf(call, id);
    const group = await call("commands.setGroupEnabled", { id, enabled });
    const changed = before.enabled !== enabled;
    return {
      data: { group },
      untrusted: true,
      title: `Switched the command group ${quote(group.name)} ${enabled ? "on" : "off"}`,
      detail: enabled ? null : "Its commands keep their own switches",
      change: changed,
      undo: changed ? { kind: "set-command-group-enabled", id, name: group.name, enabled: before.enabled, made: group } : null,
      open: "#commands",
      touches: [`command-group ${id}`],
    };
  },

  async delete_command_group({ id }, { call }) {
    const before = await groupOf(call, id);
    const rulesBefore = await commandRules(call);
    await call("commands.removeGroup", { id });
    const rules = await commandRulesChanged(rulesBefore, call);
    return {
      data: { deleted: id },
      untrusted: true,
      title: `Deleted the command group ${quote(before.name)}`,
      detail:
        rules.length > 0
          ? `${rules.length} ${rules.length === 1 ? "command keeps" : "commands keep"} what the group gave ${rules.length === 1 ? "it" : "them"}`
          : null,
      change: true,
      undo: { kind: "bring-back-command-group", group: before, rules },
      open: "#commands",
    };
  },

  async save_timed_message(input, { call }) {
    const before = input.id ? (await call("rules.get", { id: input.id })).rule : null;
    let { name, messages } = input;
    if (name === undefined || messages === undefined) {
      const current = input.id ? (await call("commands.list", {})).timedMessages.find((t) => t.id === input.id) : undefined;
      if (!current) throw new ToolFailure(input.id ? `There is no timed message "${input.id}".` : "A new timed message needs a name and its messages.");
      name ??= current.name;
      messages ??= current.messages;
    }
    const timed = await call("timedMessages.save", { timedMessage: { ...input, name, messages } });
    return {
      data: { timedMessage: timed },
      untrusted: true,
      title: before ? `Changed the timed message ${quote(timed.name)}` : `Added the timed message ${quote(timed.name)}`,
      detail: `Every ${timed.intervalMinutes} ${timed.intervalMinutes === 1 ? "minute" : "minutes"}`,
      change: true,
      undo: await undoRule(before, timed.id, call),
      open: "#commands",
      ...(before ? { touches: [`rule ${timed.id}`] } : { made: [`rule ${timed.id}`] }),
    };
  },

  async list_rules({ kind }, { call }) {
    const { rules } = await call("rules.list", kind ? { kind } : {});
    return { data: { rules: rules.map(ruleSummary) }, untrusted: true, title: kind ? `Read the ${kind} rules` : "Read the rules" };
  },

  async get_rule({ id }, { call }) {
    const view = await call("rules.get", { id });
    return { data: { rule: view.rule, problems: view.problems, stats: view.stats }, untrusted: true, title: `Read the rule ${quote(view.rule.name)}` };
  },

  async get_rule_format(_args, { call }) {
    const catalogue = await call("rules.catalogue", {});
    return {
      data: {
        kinds: catalogue.kinds,
        events: catalogue.events,
        actions: catalogue.actions,
        limits: catalogue.limits,
        examples: RULE_TEMPLATES.map((t) => ({
          name: t.label,
          rule: { name: t.label, kind: "custom", triggers: t.triggers, conditions: t.conditions, actions: t.actions, whileRunning: t.whileRunning },
        })),
      },
      note: RULE_GUIDE,
      title: "Read how rules are written",
    };
  },

  async save_rule({ rule }, { call }) {
    const id = typeof rule.id === "string" && rule.id ? rule.id : null;
    const before = id ? (await call("rules.get", { id })).rule : null;
    const saved = await call("rules.save", { rule });
    return {
      ...(await ruleLinks(saved.rule, before === null, call)),
      data: { rule: saved.rule, problems: saved.problems },
      untrusted: true,
      title: before ? `Changed the rule ${quote(saved.rule.name)}` : `Added the rule ${quote(saved.rule.name)}`,
      open: ruleRoute(saved.rule),
      detail: saved.problems.length > 0 ? `Needs attention: ${saved.problems[0]!.reason}` : null,
      change: true,
      undo: await undoRule(before, saved.rule.id, call),
    };
  },

  async set_rule_enabled({ id, enabled }, { call }) {
    const before = (await call("rules.get", { id })).rule;
    await call("rules.setEnabled", { id, enabled });
    return {
      data: { id, enabled },
      untrusted: true,
      title: `Switched ${kindWords(before)} ${enabled ? "on" : "off"}`,
      change: before.enabled !== enabled,
      undo: before.enabled !== enabled ? { kind: "set-rule-enabled", id, enabled: before.enabled, before: ruleContent(before) } : null,
      open: ruleRoute(before),
      touches: [`rule ${id}`],
    };
  },

  async delete_rule({ id }, { call }) {
    const before = (await call("rules.get", { id })).rule;
    const { text } = await call("rules.export", { ids: [id] });
    if (before.kind === "alert") await call("alerts.remove", { id });
    else if (before.kind === "command") await call("commands.remove", { id });
    else if (before.kind === "timer") await call("timedMessages.remove", { id });
    else await call("rules.remove", { id });
    const words = kindWords(before);
    return {
      data: { deleted: id },
      untrusted: true,
      title: `Deleted ${words}`,
      change: true,
      undo: { kind: "import-rules", text, name: words },
    };
  },

  async create_channel_reward(input, { call }) {
    // Through the Channel rewards page's own save; its first swatch when no colour is given.
    const reward = await call("rewards.save", { reward: { ...input, colour: input.colour ?? DEFAULT_REWARD_COLOUR } });
    return {
      data: { reward },
      untrusted: true,
      title: `Created the channel point reward ${quote(reward.title)} (${reward.cost.toLocaleString("en-GB")} points)`,
      change: true,
      undo: { kind: "remove-reward", id: reward.id, title: reward.title, left: [{ thing: `reward ${reward.id}`, as: [rewardFields(reward)] }] },
      open: `#rewards/${reward.id}`,
      made: [`reward ${reward.id}`],
      parts: ["reward"],
    };
  },

  async update_channel_reward({ id, ...change }, { call }) {
    const before = await rewardMadeHere(call, id, "change");
    const reward = await call("rewards.save", { id, reward: { ...rewardFields(before), ...change } });
    return {
      data: { reward },
      untrusted: true,
      title: `Changed the channel point reward ${quote(reward.title)}`,
      detail: change.paused !== undefined ? (change.paused ? "Paused" : "No longer paused") : null,
      change: true,
      undo: { kind: "restore-reward", id, title: before.title, reward: rewardFields(before), made: rewardFields(reward) },
      open: `#rewards/${id}`,
      touches: [`reward ${id}`],
    };
  },

  async delete_channel_reward({ id }, { call }) {
    const before = await rewardMadeHere(call, id, "delete");
    await call("rewards.remove", { id });
    return { data: { deleted: id }, untrusted: true, title: `Deleted the channel point reward ${quote(before.title)}`, change: true };
  },

  // ---------- OBS ----------

  async list_obs_sources({ scene }, { call }) {
    if (scene === undefined) {
      const { inputs } = await call("obs.getInputs", {});
      return { data: { inputs: inputs.map((i) => ({ name: i.name, kind: i.kind })) }, untrusted: true, title: "Read OBS's sources with sound" };
    }
    const { items } = await call("obs.getSceneItems", { sceneName: scene });
    return {
      data: { scene, sources: items.map((i) => ({ name: i.sourceName, showing: i.enabled, group: i.isGroup })) },
      untrusted: true,
      title: `Read the sources in ${quote(scene)}`,
    };
  },

  // get_obs, add_overlay_to_obs, remove_overlay_from_obs and building: obs-build-tools.ts.

  // ---------- Control the stream ----------

  async switch_obs_scene({ scene }, { call }) {
    const before = (await call("obs.getState", {})).currentScene?.name ?? null;
    await call("obs.switchScene", { sceneName: scene });
    return {
      data: { onAir: scene },
      title: `Switched OBS to ${quote(scene)}`,
      detail: before ? `was ${quote(before)}` : null,
      change: true,
      undo: before && before !== scene ? { kind: "switch-scene", scene: before, made: scene } : null,
    };
  },

  async set_obs_source_visible({ scene, source, visible }, { call }) {
    const item = (await call("obs.getSceneItems", { sceneName: scene })).items.find((i) => i.sourceName === source);
    if (!item) throw new ToolFailure(`The scene ${quote(scene)} has no source called ${quote(source)}. See list_obs_sources.`);
    await call("obs.setSourceVisible", { sceneName: scene, sourceName: source, visible });
    return {
      data: { scene, source, visible },
      title: `${visible ? "Showed" : "Hid"} ${quote(source)} in ${quote(scene)}`,
      change: item.enabled !== visible,
      undo: item.enabled !== visible ? { kind: "set-source-visible", scene, source, visible: item.enabled } : null,
    };
  },

  async set_obs_muted({ input, muted }, { call }) {
    const was = (await call("obs.getInputMuted", { inputName: input })).muted;
    await call("obs.setInputMuted", { inputName: input, muted });
    return {
      data: { input, muted },
      title: `${muted ? "Muted" : "Unmuted"} ${quote(input)} in OBS`,
      change: was !== muted,
      undo: was !== muted ? { kind: "restore-obs-muted", input, muted: was, made: muted } : null,
    };
  },

  async test_alert({ id, sample }, { call }) {
    const result = await call("alerts.test", { id, ...(sample ? { sample } : {}) });
    return {
      data: result,
      note: result.message,
      title: `Sent a test of the alert ${quote(id)} to OBS`,
      detail: result.played.length === 0 ? result.message : null,
    };
  },

  async test_rule({ id, sample }, { call }) {
    const result = await call("rules.test", { id, ...(sample ? { sample } : {}) });
    return { data: result, untrusted: true, note: result.message, title: `Tested the rule ${quote(id)}`, detail: result.fired ? null : result.reason };
  },

  async pause_alerts({ paused, lane }, { call }) {
    await call(paused ? "queues.pause" : "queues.resume", lane ? { lane } : {});
    const where = lane ? `the ${lane} lane` : "alerts";
    return {
      data: { paused, lane: lane ?? "all" },
      title: paused ? `Paused ${where}` : `Let ${where} carry on`,
      change: true,
      undo: { kind: "pause-alerts", paused: !paused, lane: lane ?? null },
    };
  },

  // ---------- Moderate ----------

  async get_chat_modes(_args, { call }) {
    return { data: await chatModes(call), title: "Read the chat modes" };
  },

  async set_chat_modes(change, { call }) {
    const before = await chatModes(call);
    const done = await moderate(call, { action: "modes", modes: change });
    const restore: Partial<ChatModes> = {};
    for (const key of Object.keys(change) as (keyof ChatModes)[]) Object.assign(restore, { [key]: before[key] });
    const after = { ...before, ...change };
    return {
      data: after,
      title: "Changed the chat modes",
      detail: `${done}. Now on: ${chatModeWords(after)}`,
      change: true,
      undo: { kind: "restore-chat-modes", change: restore, made: change },
    };
  },

  async timeout_viewer({ user, seconds, reason }, { call }) {
    const login = loginOf(user);
    const done = await moderate(call, { action: "timeout", user: { login }, seconds, ...(reason ? { reason } : {}) });
    return {
      data: { user: login, seconds },
      untrusted: true,
      title: done,
      detail: reason ? `Reason: ${reason.slice(0, 200)}` : null,
      change: true,
      undo: { kind: "untimeout", user: login },
    };
  },

  async ban_viewer({ user, reason }, { call }) {
    const login = loginOf(user);
    const done = await moderate(call, { action: "ban", user: { login }, ...(reason ? { reason } : {}) });
    return {
      data: { user: login },
      untrusted: true,
      title: done,
      detail: reason ? `Reason: ${reason.slice(0, 200)}` : null,
      change: true,
      undo: { kind: "unban", user: login },
    };
  },

  async unban_viewer({ user }, { call }) {
    const login = loginOf(user);
    return { data: { user: login }, untrusted: true, title: await moderate(call, { action: "unban", user: { login } }), change: true };
  },

  async clear_chat(_args, { call }) {
    return { data: { cleared: true }, title: await moderate(call, { action: "clear" }), change: true };
  },

  async run_ad({ seconds }, { call }) {
    const result = await call("ads.start", { seconds });
    return {
      data: result,
      note: result.message || undefined,
      title: `Ran a ${result.lengthSeconds}-second ad`,
      detail: result.retryAfterSeconds > 0 ? `next one possible in ${durationWords(result.retryAfterSeconds)}` : null,
      change: true,
    };
  },

  async start_raid({ channel }, { call }) {
    const result = await call("raids.start", { channel });
    return {
      data: result,
      untrusted: true,
      note: "Twitch counts down for 90 seconds before the raid goes; cancel_raid stops it until then.",
      title: `Started a raid to ${result.to.name}`,
      change: true,
      undo: { kind: "cancel-raid" },
    };
  },

  async cancel_raid(_args, { call }) {
    await call("raids.cancel", {});
    return { data: { cancelled: true }, title: "Cancelled the raid", change: true };
  },
};

// ---------- Moderation and rewards, through the chat and Channel rewards pages' own methods ----------

/** S-15's first colour swatch, for a reward made without one. */
const DEFAULT_REWARD_COLOUR = "#3BB3E0";

const loginOf = (user: string): string => user.trim().replace(/^@/, "").toLowerCase();

/** One chat.moderate action; Twitch's refusal, in the moderation module's words, fails the tool. */
async function moderate(call: CallCore, params: ChatModerateParams): Promise<string> {
  const result = await call("chat.moderate", params);
  if (!result.ok) throw new ToolFailure(result.reason);
  return result.done;
}

/** The chat modes as the dashboard knows them, or why they are not known. */
async function chatModes(call: CallCore): Promise<ChatModes> {
  const { modes, reason } = await call("chat.getSettings", {});
  if (!modes) throw new ToolFailure(reason ?? "Twitch has not sent the chat modes yet. Try again in a moment.");
  return modes;
}

/** A reward ShowSteward made (only those can be changed or deleted from here). */
async function rewardMadeHere(call: CallCore, id: string, verb: "change" | "delete"): Promise<Reward> {
  const page = await call("rewards.list", {});
  if (page.status !== "ready") throw new ToolFailure(page.message ?? "Twitch's channel point rewards cannot be reached right now.");
  const reward = page.rewards.find((r) => r.id === id);
  if (!reward) throw new ToolFailure(`There is no channel point reward "${id}". See list_channel_rewards.`);
  if (!reward.madeHere)
    throw new ToolFailure(`Only the app that made a reward can ${verb} it. "${reward.title}" was made on Twitch or by another app, so ${verb} it on Twitch.`);
  return reward;
}

/** A reward's fields, as rewards.save takes them. */
function rewardFields(r: Reward): RewardFieldsInput {
  return {
    title: r.title,
    cost: r.cost,
    prompt: r.prompt,
    colour: r.colour,
    userInput: r.userInput,
    enabled: r.enabled,
    paused: r.paused,
    cooldownSeconds: r.cooldownSeconds,
    maxPerStream: r.maxPerStream,
    maxPerUserPerStream: r.maxPerUserPerStream,
    skipQueue: r.skipQueue,
  };
}

// ---------- Words ----------

/** "the !discord command", "the "Cheer alert" alert", "the rule "Hype"". */
export function kindWords(rule: Rule): string {
  switch (rule.kind) {
    case "alert":
      return `the ${quote(rule.name)} alert`;
    case "command":
      return `the !${rule.triggers.find((t) => t.command)?.command?.name ?? rule.name} command`;
    case "timer":
      return `the timed message ${quote(rule.name)}`;
    case "reward":
      return `the reward rule ${quote(rule.name)}`;
    default:
      return `the rule ${quote(rule.name)}`;
  }
}

/** Where a rule is changed in the Studio (S-26 "Open"). */
export function ruleRoute(rule: Pick<Rule, "id" | "kind" | "triggers">): string {
  switch (rule.kind) {
    case "alert":
      return `#alerts/${rule.id}`;
    case "command":
      return `#commands/${rule.id}`;
    case "timer":
      return "#commands";
    case "reward": {
      const reward = rule.triggers.find((t) => t.reward?.id)?.reward?.id;
      return reward ? `#rewards/${reward}` : "#rewards";
    }
    default:
      return `#automation/rule/${rule.id}`;
  }
}

/**
 * What a saved rule made and used, so a rule for a reward the assistant has just made joins that
 * reward's entry on S-26, with words for what it plays ("with the animation "Streamer cannons" and
 * the sound "Whoopee"").
 */
async function ruleLinks(rule: Rule, isNew: boolean, call: CallCore): Promise<Pick<ToolOutput, "made" | "touches" | "parts" | "joinWords">> {
  const rewards = rule.triggers.flatMap((t) => (t.reward?.id ? [t.reward.id] : []));
  const animations: string[] = [];
  const sounds: string[] = [];
  const visit = (node: ActionNode): void => {
    for (const child of actionChildren(node)) visit(child);
    if (node.type !== "action") return;
    const p = node.params;
    if (node.action === "overlay.animation" && typeof p.animation === "string") animations.push(p.animation);
    if (node.action !== "sound.play" && node.action !== "overlay.animation") return;
    const sound = p.sound as { source?: unknown; id?: unknown; asset?: unknown } | undefined;
    if (sound?.source === "library" && typeof sound.id === "string") sounds.push(BUILT_IN_SOUNDS.find((b) => b.id === sound.id)?.name ?? sound.id);
    else if (sound?.source === "file" && typeof sound.asset === "string") sounds.push(sound.asset);
  };
  visit(rule.actions);
  const names = new Map(animations.length > 0 ? (await call("animations.list", {})).animations.map((a) => [a.id, a.name] as const) : []);
  const words = [
    ...[...new Set(animations)].map((id) => `the animation ${quote(names.get(id) ?? id)}`),
    ...[...new Set(sounds)].map((name) => `the sound ${quote(name)}`),
  ];
  return {
    ...(isNew ? { made: [`rule ${rule.id}`] } : {}),
    // A new rule joins what it was made for; a change to an existing one stays its own entry.
    touches: [`rule ${rule.id}`, ...rewards.map((r) => `reward ${r}`), ...(isNew ? animations.map((a) => `animation ${a}`) : [])],
    parts: ["rule", ...(animations.length > 0 ? ["animation"] : []), ...(sounds.length > 0 ? ["sound"] : [])],
    ...(words.length > 0 ? { joinWords: words } : {}),
  };
}

function ruleSummary(view: RuleView) {
  const r = view.rule;
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    on: r.enabled,
    triggers: r.triggers,
    conditions: r.conditions,
    actions: r.actions,
    runs: view.stats.runs,
    lastRunAt: view.stats.lastRunAt,
    ...(view.problems.length > 0 ? { problems: view.problems } : {}),
  };
}

/** "90 seconds", "10 minutes", "2 hours", "1 day". */
export function durationWords(seconds: number): string {
  const unit = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  if (seconds % 86_400 === 0) return unit(seconds / 86_400, "day");
  if (seconds % 3600 === 0) return unit(seconds / 3600, "hour");
  if (seconds % 60 === 0 && seconds >= 120) return unit(seconds / 60, "minute");
  return unit(seconds, "second");
}

function chatModeWords(m: ChatModes): string {
  const on = [
    m.slowSeconds !== null ? `slow mode (${m.slowSeconds} s)` : null,
    m.followersMinutes !== null ? "followers-only" : null,
    m.subscribersOnly ? "subscribers-only" : null,
    m.emotesOnly ? "emote-only" : null,
    m.uniqueChat ? "unique chat" : null,
  ].filter(Boolean);
  return on.length > 0 ? on.join(", ") : "nothing";
}

/**
 * What the question on the PC says the assistant wants to do ("Run a 90-second ad", "Ban
 * mossy_owl"). Names come from ShowSteward's own records where it has them.
 */
export async function describeRequest(name: AssistantToolName, args: Record<string, unknown>, call: CallCore): Promise<string> {
  const text = (key: string): string => (typeof args[key] === "string" ? args[key].replace(/^@/, "") : "");
  try {
    switch (name) {
      case "run_ad":
        return `Run a ${String(args.seconds)}-second ad`;
      case "start_raid":
        return `Raid ${text("channel")}`;
      case "ban_viewer":
        return `Ban ${text("user")}`;
      case "clear_chat":
        return "Clear chat";
      case "delete_rule": {
        const rule = (await call("rules.get", { id: text("id") })).rule;
        const words = kindWords(rule);
        return `Delete ${words}`;
      }
      case "delete_command_group": {
        const group = ((await call("commands.list", {})).groups ?? []).find((g) => g.id === text("id"));
        return `Delete the command group ${quote(group?.name ?? text("id"))}`;
      }
      case "delete_animation_set":
        return `Delete the set ${quote((await call("animationSets.get", { id: text("set") })).name)}`;
      case "delete_channel_reward": {
        const page = await call("rewards.list", {});
        const reward = page.rewards.find((r) => r.id === text("id"));
        return `Delete the channel point reward ${quote(reward?.title ?? text("id"))}`;
      }
      case "change_setup": {
        const words = SETUP_PART_WORDS[args.part as SetupSettingsPart];
        const changed = Object.keys(typeof args.change === "object" && args.change !== null ? args.change : {});
        return `Change ${words ?? "settings"}${changed.length > 0 ? `: ${changed.join(", ").slice(0, 160)}` : ""}`;
      }
      case "add_blocked_word":
        return `Block ${quote(text("text").slice(0, 100))} in your chat`;
      case "run_action":
      case "run_moderation_action":
        return actionRequest(args) ?? ASSISTANT_TOOL_TITLES[name] ?? name;
      case "save_hotkey":
        return args.keys === null ? "Take the keys off a hotkey" : `Set ${text("keys")} as a hotkey`;
      case "add_music_source": {
        const folder = args.folder as { path?: unknown } | undefined;
        const site = args.site as { name?: unknown; url?: unknown } | undefined;
        return folder ? `Add the music folder ${quote(String(folder.path))}` : `Add the music site ${quote(String(site?.name))} (${String(site?.url)})`;
      }
      default: {
        const own =
          (await describeObsRequest(name, args, call)) ?? (await describeOverlayRequest(name, args, call)) ?? (await describeGameRequest(name, args, call));
        if (own) return own;
        break;
      }
    }
  } catch {
    // Unknown target: the tool itself will say so if the streamer allows it.
  }
  return ASSISTANT_TOOL_TITLES[name] ?? name;
}

const ASSISTANT_TOOL_TITLES: Readonly<Record<string, string>> = Object.fromEntries(ASSISTANT_TOOLS.map((t) => [t.name, t.title]));

/** A rule but for its dates. */
type RuleContent = Omit<Rule, "meta"> & { meta: Omit<Rule["meta"], "createdAt" | "updatedAt"> };
function ruleContent({ meta: { createdAt: _createdAt, updatedAt: _updatedAt, ...meta }, ...rule }: Rule): RuleContent {
  return { ...rule, meta };
}

type SetContent = Pick<AnimationSet, "name" | "look" | "members">;
const setContent = ({ name, look, members }: AnimationSet): SetContent => ({ name, look, members });

/** One thing an assistant made, and each way assistants have left it. */
interface Left {
  /** "animation …", "rule …", "set …" or "reward …", with its id. */
  thing: string;
  as: unknown[];
}

async function animationLeft(id: string, call: CallCore): Promise<Left> {
  const found = await call("animations.open", { id });
  return { thing: `animation ${id}`, as: [found && parseDocument(found.document)] };
}

/** A set goes with its animations, so a change to one of them is a change to it. */
async function setLeft(set: AnimationSet, call: CallCore): Promise<Left[]> {
  const members = [...new Set(Object.values(set.members))].filter((id) => id !== undefined);
  return [{ thing: `set ${set.id}`, as: [setContent(set)] }, ...(await Promise.all(members.map((id) => animationLeft(id, call))))];
}

/** What a later change did to which thing, for `noteLater`. */
function changesOf(step: Undo): { thing: string; before: unknown; made: unknown }[] {
  switch (step.kind) {
    case "restore-animation":
      return [{ thing: `animation ${step.document.id}`, before: parseDocument(step.document), made: parseDocument(step.made) }];
    case "restore-rule":
      return [{ thing: `rule ${step.rule.id}`, before: ruleContent(step.rule), made: step.made }];
    case "restore-rules":
      return step.rules.map(({ before, made }) => ({ thing: `rule ${before.id}`, before: ruleContent(before), made }));
    case "set-rule-enabled":
      return [{ thing: `rule ${step.id}`, before: step.before, made: { ...step.before, enabled: !step.enabled } }];
    case "restore-set":
      return [{ thing: `set ${step.id}`, before: step.before, made: step.made }];
    case "restore-reward":
      return [{ thing: `reward ${step.id}`, before: step.reward, made: step.made }];
    default:
      return [];
  }
}

/** An assistant changed what one made before: taking that away later loses nothing of the streamer's. */
export function noteLater(earlier: Iterable<Undo>, step: Undo): void {
  const changes = changesOf(step);
  if (changes.length === 0) return;
  for (const undo of earlier) {
    if (!("left" in undo)) continue;
    for (const { thing, as } of undo.left)
      for (const change of changes) if (change.thing === thing && as.some((was) => sameRuleData(was, change.before))) as.push(change.made);
  }
}

/** Undoes a change to one rule: as it was before, or taken away if the assistant made it. */
async function undoRule(before: Rule | null, id: string, call: CallCore): Promise<ToolUndo> {
  const made = ruleContent((await call("rules.get", { id })).rule);
  return before ? { kind: "restore-rule", rule: before, made } : { kind: "remove-rule", id, left: [{ thing: `rule ${id}`, as: [made] }] };
}

// ---------- Command groups (stage 5 of 2026-12-23) ----------

/** One command group as it is now, or a plain reason there is none. */
async function groupOf(call: CallCore, id: string): Promise<CommandGroupMessage> {
  const group = ((await call("commands.list", {})).groups ?? []).find((g) => g.id === id);
  if (!group) throw new ToolFailure(`There is no command group "${id}". See list_commands.`);
  return group;
}

const commandRules = async (call: CallCore): Promise<Rule[]> => (await call("rules.list", { kind: "command" })).rules.map((r) => r.rule);

/** The commands a group change rewrote: each as it was, and as the change left it. */
async function commandRulesChanged(before: readonly Rule[], call: CallCore): Promise<{ before: Rule; made: RuleContent }[]> {
  const after = new Map((await commandRules(call)).map((rule) => [rule.id, ruleContent(rule)]));
  return before.flatMap((rule) => {
    const made = after.get(rule.id);
    return made && !sameRuleData(made, ruleContent(rule)) ? [{ before: rule, made }] : [];
  });
}

/** Undo's checks, all made before anything is put back (lesson 222): the group, then every command it rewrote. */
async function groupStillAs(id: string, name: string, made: CommandGroupMessage, call: CallCore): Promise<void> {
  const now = ((await call("commands.list", {})).groups ?? []).find((g) => g.id === id);
  if (!now) throw new ToolFailure(`The group ${quote(name)} has been deleted since then, so it was left as it is.`);
  unchanged(now, made, `The group ${quote(name)}`);
}
async function commandsStillAs(rules: readonly { before: Rule; made: RuleContent }[], call: CallCore): Promise<void> {
  if (rules.length === 0) return;
  const now = new Map((await commandRules(call)).map((rule) => [rule.id, rule]));
  for (const { before, made } of rules) {
    const rule = now.get(before.id);
    if (!rule) throw new ToolFailure(`${capital(kindWords(before))} has been deleted since then, so nothing was undone.`);
    unchanged(ruleContent(rule), made, capital(kindWords(rule)));
  }
}
/** The commands as they were, read again first: the group's own change has just rewritten some of them. */
async function commandsBack(rules: readonly { before: Rule; made: RuleContent }[], call: CallCore): Promise<void> {
  if (rules.length === 0) return;
  const now = new Map((await commandRules(call)).map((rule) => [rule.id, rule]));
  const back = rules.flatMap(({ before }) => {
    const rule = now.get(before.id);
    return rule ? [{ rule: before, readAt: rule.meta.updatedAt }] : [];
  });
  if (back.length > 0) await call("rules.putBack", { rules: back });
}

/** Stops an undo when the thing is no longer as the assistant's change left it. */
function unchanged(now: unknown, made: unknown, what: string): void {
  stillAs(now, [made], what);
}
function stillAs(now: unknown, as: readonly unknown[], what: string): void {
  if (!as.some((made) => sameRuleData(now, made))) throw new ToolFailure(`${what} has changed since then, so undoing this would lose that change.`);
}

/** The version to save over, when it is still one of these. */
async function animationUnchanged(id: string, as: readonly unknown[], call: CallCore): Promise<number> {
  const now = await call("animations.open", { id });
  if (!now) throw new ToolFailure("That animation is not in your library any more.");
  stillAs(parseDocument(now.document), as, "This animation");
  return now.updatedAt;
}

/** Puts a change back (S-26 "Undo"), through the same Core methods. Returns the toast's words. */
export async function runUndo(step: ToolUndo, call: CallCore, actions?: AssistantActions, anyway = false): Promise<string> {
  if (OBS_UNDO_KINDS.has(step.kind)) return runObsUndo(step as ObsUndo, call, anyway);
  if (OVERLAY_UNDO_KINDS.has(step.kind)) return runOverlayUndo(step as OverlayUndo, call);
  if (GAME_UNDO_KINDS.has(step.kind)) return runGameUndo(step as GameUndo, call);
  if (THEME_UNDO_KINDS.has(step.kind)) return runThemeUndo(step as ThemeUndo, call);
  if (isAssetsUndo(step)) return runAssetsUndo(step, call);
  if (isMixerUndo(step)) return runMixerUndo(step, call);
  switch (step.kind) {
    case "remove-animation":
      await animationUnchanged(step.id, step.left[0]!.as, call);
      await call("animations.remove", { id: step.id });
      return `"${step.name}" was removed.`;
    case "restore-animation":
      await call("animations.save", { document: step.document, madeFrom: await animationUnchanged(step.document.id, [parseDocument(step.made)], call) });
      break;
    case "restore-rule": {
      const { rule: now } = await call("rules.get", { id: step.rule.id });
      unchanged(ruleContent(now), step.made, capital(kindWords(now)));
      await call("rules.save", { rule: step.rule as unknown as Record<string, unknown>, readAt: now.meta.updatedAt });
      break;
    }
    case "remove-rule": {
      const { rule: now } = await call("rules.get", { id: step.id });
      stillAs(ruleContent(now), step.left[0]!.as, capital(kindWords(now)));
      await call("rules.remove", { id: step.id });
      return "Taken away again.";
    }
    case "restore-rules": {
      const now = new Map((await call("rules.list", {})).rules.map(({ rule }) => [rule.id, rule]));
      const back = step.rules.flatMap(({ before, made }) => {
        const rule = now.get(before.id);
        return rule && sameRuleData(ruleContent(rule), made) ? [{ rule: before, readAt: rule.meta.updatedAt }] : [];
      });
      if (back.length === 0) throw new ToolFailure("All of these have been changed or deleted since then, so they were left as they are.");
      await call("rules.putBack", { rules: back });
      const left = step.rules.length - back.length;
      if (left === 0) break;
      return `${back.length} put back as ${back.length === 1 ? "it was" : "they were"}. ${left} ${left === 1 ? "has" : "have"} been changed or deleted since then, so ${left === 1 ? "it was" : "they were"} left.`;
    }
    case "remove-set": {
      const now = await call("animationSets.get", { id: step.id });
      for (const {
        thing,
        as: [is],
      } of await setLeft(now, call))
        stillAs(is, step.left.find((l) => l.thing === thing)?.as ?? [], `The set ${quote(now.name)}`);
      await call("animationSets.remove", { id: step.id, withAnimations: true });
      return `"${step.name}" was removed.`;
    }
    case "restore-set": {
      const now = await call("animationSets.get", { id: step.id });
      unchanged(setContent(now), step.made, `The set ${quote(now.name)}`);
      await call("animationSets.update", { id: step.id, name: step.name, members: step.members });
      break;
    }
    case "import-rules":
      await call("rules.import", { text: step.text, mode: "add" });
      return `${step.name.charAt(0).toUpperCase()}${step.name.slice(1)} is back.`;
    case "set-rule-enabled":
      unchanged(ruleContent((await call("rules.get", { id: step.id })).rule), { ...step.before, enabled: !step.enabled }, "This rule");
      await call("rules.setEnabled", { id: step.id, enabled: step.enabled });
      break;
    case "remove-reward":
      stillAs(rewardFields(await rewardMadeHere(call, step.id, "delete")), step.left[0]!.as, `The reward ${quote(step.title)}`);
      await call("rewards.remove", { id: step.id });
      return `The reward "${step.title}" was deleted from Twitch.`;
    case "restore-reward":
      unchanged(rewardFields(await rewardMadeHere(call, step.id, "change")), step.made, `The reward ${quote(step.title)}`);
      await call("rewards.save", { id: step.id, reward: step.reward });
      return `The reward "${step.title}" is as it was.`;
    case "untimeout":
    case "unban":
      await moderate(call, { action: step.kind, user: { login: step.user } });
      return `${step.user} can chat again.`;
    case "restore-chat-modes": {
      const now = await chatModes(call);
      if (!sameRuleData({ ...now, ...step.made }, now)) throw new ToolFailure("The chat modes have changed since then, so they were left as they are.");
      await moderate(call, { action: "modes", modes: step.change });
      break;
    }
    case "cancel-raid":
      await call("raids.cancel", {});
      return "The raid was cancelled.";
    case "switch-scene":
      if ((await call("obs.getState", {})).currentScene?.name !== step.made)
        throw new ToolFailure(`OBS isn't on ${quote(step.made)} any more, so it was left where it is.`);
      await call("obs.switchScene", { sceneName: step.scene });
      return `Switched back to "${step.scene}".`;
    case "set-source-visible":
      await call("obs.setSourceVisible", { sceneName: step.scene, sourceName: step.source, visible: step.visible });
      break;
    case "pause-alerts":
      await call(step.paused ? "queues.pause" : "queues.resume", step.lane ? { lane: step.lane } : {});
      break;
    case "restore-obs-muted":
      if ((await call("obs.getInputMuted", { inputName: step.input })).muted !== step.made)
        throw new ToolFailure(`${quote(step.input)} has been ${step.made ? "unmuted" : "muted"} since then, so it was left as it is.`);
      await call("obs.setInputMuted", { inputName: step.input, muted: step.muted });
      return `${quote(step.input)} is ${step.muted ? "muted" : "unmuted"} again.`;
    case "restore-animation-set": {
      const taken = await takenIds(call);
      const back = step.animations.filter((doc) => !taken.has(doc.id));
      if (back.length < step.animations.length) throw new ToolFailure("Some of the set's animations have been made again since then, so it was left as it is.");
      for (const document of back) await call("animations.save", { document });
      await call("animationSets.restore", { set: step.set });
      if (step.rules.length > 0) {
        const now = new Map((await call("rules.list", {})).rules.map(({ rule }) => [rule.id, rule]));
        const rules = step.rules.flatMap(({ before, made }) => {
          const rule = now.get(before.id);
          return rule && sameRuleData(ruleContent(rule), made) ? [{ rule: before, readAt: rule.meta.updatedAt }] : [];
        });
        if (rules.length > 0) await call("rules.putBack", { rules });
      }
      return `The set "${step.set.name}" is back.`;
    }
    case "remove-command-group":
      await groupStillAs(step.id, step.name, step.made, call);
      await commandsStillAs(step.rules, call);
      await call("commands.removeGroup", { id: step.id });
      await commandsBack(step.rules, call);
      return `The group "${step.name}" was deleted.`;
    case "restore-command-group":
      await groupStillAs(step.before.id, step.made.name, step.made, call);
      await commandsStillAs(step.rules, call);
      await call("commands.saveGroup", { group: step.before });
      await commandsBack(step.rules, call);
      break;
    case "set-command-group-enabled":
      await groupStillAs(step.id, step.name, step.made, call);
      await call("commands.setGroupEnabled", { id: step.id, enabled: step.enabled });
      return `The group "${step.name}" is ${step.enabled ? "on" : "off"} again.`;
    case "bring-back-command-group":
      // The Core refuses it, changing nothing, when the id or name is taken or there are 20 groups.
      await commandsStillAs(step.rules, call);
      await call("commands.restoreGroup", { group: step.group });
      await commandsBack(step.rules, call);
      return `The group "${step.group.name}" is back.`;
    default:
      return runSetupUndo(step as SetupUndo, call, actions);
  }
  return "Put back as it was.";
}

/** get_rule_format's guide, before the catalogue and the examples. */
export const RULE_GUIDE = [
  "How a ShowSteward rule works (the events, actions and worked examples follow as JSON):",
  '- A rule is { name, kind, enabled, triggers, conditions, actions, whileRunning, alsoPlayAlert }. kind is "custom" for your own rules; alerts, commands, rewards and timers have their own tools (save_alert, save_command, save_timed_message) and are best changed there.',
  '- triggers: at least one { event } from the events list. chat.command needs { command: { name, aliases } }; twitch.reward.redeemed takes { reward: { id } } (null for any reward, ids from list_channel_rewards); timer.fired needs { timer: { intervalSeconds, atStreamStart } }, or to run at a time of day { timer: { intervalSeconds, mode: "daily", time: "19:30", days: [0-6, 0 is Sunday] } } or once { timer: { intervalSeconds, mode: "once", time: "20:00", date: "2027-01-31" } }, by the PC clock; twitch.reward.builtin takes { builtin: one of single_message_bypass_sub_mode, send_highlighted_message, random_sub_emote_unlock, chosen_sub_emote_unlock, chosen_modified_sub_emote_unlock } (left out for any); twitch.power_up takes { powerUp: message_effect, celebration or gigantify_an_emote } (left out for any); twitch.ad_break.soon takes { before: seconds before the ad, 10 to 600 }. show.started, show.part_started and show.ended (the running order) take { show: a show id from get_setup (running-order) } (left out for any), and show.part_started also { part: one of its part ids }; they give {show} and {part}, and a rule they start cannot move the show. {ad_left} is the seconds until an ad starts (or, once it has, ends); in an animation\'s words it counts down, and the built-in animations ad-starting and ad-playing use it and leave by themselves at zero.',
  '- conditions (all must hold): { kind: "amount", field: "amount" | "bits" | "viewers" | "months" | ..., min, max, currency }, { kind: "role", anyOf: ["subscriber", "vip", "moderator", "follower", "everyone"] }, { kind: "cooldown", per: "rule" | "user", seconds }, { kind: "live", when: "live" | "offline" }, { kind: "text", field: "message", mode: "contains" | "exact" | "startsWith" | "word", value }, { kind: "timeOfDay", from: "18:00", to: "23:00" }, { kind: "obsScene", scenes: [...], is: true }, { kind: "firstTimeChatter" }, and "all", "any", "not" to combine.',
  '- actions is a tree: { type: "sequence", steps: [...] }, { type: "parallel", branches: [...] }, { type: "random", choices: [{ weight, action }] }, { type: "wait", ms }, { type: "first", cases: [{ when: [conditions], action }], otherwise } and { type: "action", action: "<name>", params: { ... } }.',
  '- Main actions: "overlay.animation" { animation: id from list_animations, lane: "alerts" | "effects", sound: { source: "animation" | "library" (id) | "file" (asset) | "none", volume }, wait }; "sound.play" { sound: { source: "library", id } or { source: "file", asset }, volume }; "chat.send" { text }; "obs.switch-scene" { scene }; "obs.set-source-visible" { scene, source, visible, forMs }; "obs.set-muted" { input, muted } (whatever your permissions, the streamer is asked before a rule is saved that unmutes a microphone, or that goes to a scene or shows a source where one is heard that is silent elsewhere); "obs.set-filter" { source, filter, to: "on" | "off" | "toggle", backAfterMs }; "obs.set-text" { source, text }; "obs.set-file" { source, file: a full path }; "obs.media" { source, do: "play" | "pause" | "restart" | "stop" }; "obs.set-volume" { source, percent, overMs }; "obs.recording" { start } (the streamer is asked on the dashboard each time); "obs.chapter" { name }; "obs.replay" { play, sound }; "twitch.shoutout" { who: "viewer" } or { who: "channel", channel }; "twitch.reward-done" { status: "fulfilled" | "canceled" }; "twitch.shield-mode" { to: "on" | "off" | "toggle" }; "counter.add" { counter, amount }; "wheel.spin" { wheel: the wheel name }; "overlay.widget.show" { widget: "*" (the whole overlay), to: "on" | "off" | "toggle", forMs }; "rule.run" { rule, wait }.',
  "- Words in actions may use {variables} from the event: {user}, {amount}, {message}, {bits}, {months}, {viewers}, {reward}, {input}. Donations add {service} and {charity}, memberships {tier} and {joined}, shop orders {items}.",
  '- whileRunning: "queue" (default), "parallel" or "ignore". Test a saved rule with test_rule; nothing reaches Twitch or OBS in a test.',
  "- Rules are settings only: no code runs.",
  '- You may write any rule. If it does something you have no permission to do yourself ("Control the stream" covers OBS, titles, clips, polls and held alerts; "Moderate" covers shield mode, pins and refunds), or uses "obs.set-file", ShowSteward asks the streamer on their PC before it is saved or switched on. Say so before you save one.',
].join("\n");

function parseAnimationDocumentOrReport(raw: unknown): AnimationDocument | { invalid: string } {
  const parsed = parseAnimationDocument(raw);
  return parsed.ok ? parsed.value : { invalid: `The document is not valid: ${parsed.error}` };
}

export function runTool<N extends AssistantToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> {
  // Looked up when called, not when this file loads: run-and-setup.ts, obs-build-tools.ts, overlay-tools.ts, game-layout-tools.ts, theme-tools.ts, asset-tools.ts, widget-look-tools.ts and mixer-tools.ts import from here too.
  if (isObsTool(name)) return runObsTool(name, args as never, deps);
  if (isOverlayTool(name)) return runOverlayTool(name, args as never, deps);
  if (isGameTool(name)) return runGameTool(name, args as never, deps);
  if (isThemeTool(name)) return runThemeTool(name, args as never, deps);
  if (name === "add_assets") return ASSET_RUNNERS.add_assets(args as never, deps);
  if (isLookTool(name)) return runLookTool(name, args as never, deps);
  if (isMixerTool(name)) return runMixerTool(name, args as never, deps);
  const runner = (Object.hasOwn(RUNNERS, name)
    ? RUNNERS[name as keyof typeof RUNNERS]
    : RUN_AND_SETUP_RUNNERS[name as RunAndSetupToolName]) as unknown as Runner<N>;
  return runner(args, deps);
}

/** get_animation_format's guide, before the JSON Schema. */
export const FORMAT_GUIDE = [
  "How a ShowSteward animation document works (the JSON Schema follows):",
  '- format "showsteward-animation", version 2. id: lower-case letters, digits and hyphens. group "mine" for the streamer\'s own.',
  "- stage: 1920 x 1080 (or 1080 x 1920 for vertical). Coordinates are stage pixels from the top left; x and y place a layer's anchor point (0.5, 0.5 is its middle).",
  "- durationMs: 100 to 60000. Times (start, end, keyframes, markers) are milliseconds from the start.",
  '- Put a marker named "exit" where it starts to leave, so an alert can play it for a set time. untilHidden: true holds it at "exit" until hidden.',
  "- Layers draw in order (first is at the back): text, shape, image, animated-image, video, particles, sound and group. Each needs a unique id.",
  "- Text can use {variables}: {user}, {amount}, {message}, {bits}, {months}, {count}, {viewers}, {tier}, {reward}, {input}. Plurals: {count|a sub|# subs}.",
  '- Colours: "#rrggbb" or { "theme": "accent" } to follow the overlay theme. Fonts: { "kind": "built-in", "id": "nunito" } (or "bungee").',
  "- Pictures, videos, sounds and font files are used by asset id from list_assets. add_assets adds new ones.",
  '- presets add movement: { "kind": "entrance" | "emphasis" | "exit", "preset": "pop" | "slide" | "fade" | "bounce" | "shake" | "glow", "at": ms, "durationMs": ms }.',
  "- reduceFlashing stays true. Never make anything flash more than three times a second.",
  "- Documents are media and settings only: no scripts, no web addresses.",
].join("\n");
