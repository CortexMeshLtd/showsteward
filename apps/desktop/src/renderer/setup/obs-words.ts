/** What the wizard's OBS pages show for what is true now (W-04 to W-07). Pure. */
import { hiddenWords, layoutSourceName, sceneList, SHARED_OVERLAY_SOURCE } from "@showsteward/protocol";
import type {
  AppContract,
  MethodResult,
  MusicRouting,
  ObsInstall,
  ObsServerSwitch,
  ObsSourceCheck,
  ObsWindowState,
  OverlayLayoutsState,
} from "@showsteward/protocol";

// ------------------------------------------------------------ W-04 and W-05

export type ObsStepView =
  | "looking"
  | "unavailable"
  | "off"
  | "connected"
  /** OBS is open with its server on: ShowSteward is connecting. */
  | "found"
  | "switching"
  | "not-installed"
  | "not-open"
  | "server-off"
  /** Something else between ShowSteward and OBS: a password, the port, an OBS that is too old. */
  | "problem";

const UNDER_WAY: ReadonlySet<ObsServerSwitch["stage"]> = new Set(["closing", "waiting", "changing", "opening"]);
export const switchUnderWay = (sw: ObsServerSwitch | null): boolean => sw !== null && UNDER_WAY.has(sw.stage);

/** `waitedLong`: OBS has been open for a while and ShowSteward is still not connected. */
export function obsStepView(obs: ObsWindowState | null, install: ObsInstall | null, sw: ObsServerSwitch | null, waitedLong: boolean): ObsStepView {
  if (!obs) return "looking";
  if (!obs.available) return "unavailable";
  if (obs.status === "connected") return "connected";
  if (switchUnderWay(sw)) return "switching";
  if (obs.status === "off") return "off";
  const code = obs.problem?.code;
  if (code === "too-old" || code === "password-needed" || code === "wrong-password" || code === "port-in-use") return "problem";
  // It stays until something else is true: the switch did its work and OBS only needs opening, say.
  if (sw?.stage === "failed") return install?.serverOn && install.running === false ? "not-open" : "server-off";
  if (install?.running) {
    if (install.serverOn === false) return "server-off";
    // OBS closes a connection now and then while it starts.
    if (code === "unexpected") return waitedLong ? "problem" : "found";
    // Switched on by its settings, but an OBS opened before that is still without it.
    if (install.serverOn) return waitedLong ? "server-off" : "found";
    return code ? "server-off" : "looking";
  }
  if (install?.running === false) {
    if (install.installed === false) return "not-installed";
    return install.serverOn === false ? "server-off" : "not-open";
  }
  // ShowSteward could not see whether OBS is open: what the connection says is all there is.
  if (!install) return "looking";
  if (code === "server-off" || code === "not-reachable") return "server-off";
  if (code === "not-running") return "not-open";
  return code ? "problem" : "looking";
}

const many = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;

/** `Scene collection "Main" · 5 scenes · current scene: Gameplay`, without what OBS did not say. */
export function connectedLine(obs: Pick<ObsWindowState, "scenes" | "currentScene" | "sceneCollection">): string {
  return [
    obs.sceneCollection ? `Scene collection "${obs.sceneCollection}"` : null,
    many(obs.scenes.length, "scene"),
    obs.currentScene ? `current scene: ${obs.currentScene.name}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export interface SwitchStep {
  label: string;
  state: "done" | "now" | "todo";
}

/** The three things W-05's switch does, with how far it has got. */
export function switchSteps(stage: ObsServerSwitch["stage"]): SwitchStep[] {
  const at = stage === "closing" || stage === "waiting" ? 0 : stage === "changing" ? 1 : stage === "opening" ? 2 : 3;
  return ["OBS closes", "Its remote control is switched on", "OBS opens again and ShowSteward connects"].map((label, i) => ({
    label,
    state: i < at ? "done" : i === at ? "now" : "todo",
  }));
}

export interface SwitchWords {
  /** The button that starts it, and the yes of S-04's question. */
  action: string;
  /** S-04's question. */
  question: string;
  /** Everything the yes does (lesson 99). */
  told: string;
  /** W-05's line under its button. */
  small: string;
}

/**
 * What W-05's switch and S-04's "Run the OBS helper" say they will do, from how OBS is now: open with its remote
 * control switched off, closed, or open with it switched on in its settings but not yet taken up.
 */
export function switchWords(install: Pick<ObsInstall, "running" | "serverOn"> | null): SwitchWords {
  const closed = install?.running === false;
  if (install?.serverOn === true && !closed)
    return {
      action: "Close OBS and open it again",
      question: "Close OBS and open it again?",
      told: "OBS closes and opens again. Its remote control is switched on in its settings already, and OBS takes that up when it opens.",
      small: "Do not do this while you are live.",
    };
  if (closed)
    return {
      action: "Switch it on and open OBS",
      question: "Switch on OBS's remote control and open OBS?",
      told: "ShowSteward switches on the WebSocket server in OBS's own settings, with a password only this computer knows, and opens OBS.",
      small: "The setting is switched on with a password only this computer knows, and OBS opens.",
    };
  return {
    action: "Close OBS and we will switch it on",
    question: "Close OBS and switch its remote control on?",
    told: "OBS closes, ShowSteward switches on the WebSocket server in OBS's own settings, with a password only this computer knows, and OBS opens again.",
    small: "OBS closes, the setting is switched on with a password only this computer knows, and OBS opens again. Do not do this while you are live.",
  };
}

// ------------------------------------------------------------ W-06 and W-07: the overlay's source

/** What every new install calls its first overlay layout (the Core's overlay area). */
const FIRST_LAYOUT = "Main";

/**
 * The overlay source the wizard adds, and its layout (decision record 61): the default layout's own,
 * "ShowSteward Overlay: Main". Before the one-time swap, the one shared "ShowSteward Overlay". Until the
 * layouts are read, the name a new install's first layout has.
 */
export function wizardOverlay(layouts: Pick<OverlayLayoutsState, "layouts" | "defaultLayout" | "perLayout"> | null): { source: string; layout: string } {
  const first = layouts?.layouts.find((l) => l.id === layouts.defaultLayout);
  const layout = first?.name ?? FIRST_LAYOUT;
  if (layouts && !layouts.perLayout) return { source: SHARED_OVERLAY_SOURCE, layout };
  return { source: first?.obs?.source ?? layoutSourceName(layout), layout };
}

// ------------------------------------------------------------ W-06

export type ScenePlan = MethodResult<AppContract, "obs.planSources">["scenes"][number];

export interface SceneRow {
  sceneName: string;
  sceneUuid: string;
  /** A layout's source is in it: it is listed under "Already have your overlay", not ticked (UX-054). */
  overlay: boolean;
  music: boolean;
  /** Has both, so there is nothing to add. */
  here: boolean;
  /** On air now. */
  current: boolean;
  /** The layout it shows, by name; null when it has no overlay or it isn't known. */
  layout: string | null;
  /** V1's import placed its layout here. */
  fromV1: boolean;
  /** Ticked to get the overlay and the music. Always false for a scene that has the overlay. */
  ticked: boolean;
  /** "Layout Gameplay · music not yet", "ShowSteward Music is here already". */
  note: string | null;
}

/** Scenes shown before and after the stream: the drawing starts with these not ticked. */
const START_OR_END = /\b(start|starting|soon|intro|end|ending|ended|outro|credits)\b/i;

/** Each scene's layout by name, from the layouts' state: its own, else the first it holds, else (before the swap) the default. */
export function sceneLayouts(state: Pick<OverlayLayoutsState, "layouts" | "defaultLayout" | "perLayout" | "scenes"> | null): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const scene of state?.scenes ?? []) {
    if (!scene.uuid) continue;
    const id = scene.layout ?? scene.holds[0] ?? (state!.perLayout ? null : state!.defaultLayout);
    const name = id ? state!.layouts.find((l) => l.id === id)?.name : undefined;
    if (name) names.set(scene.uuid, name);
  }
  return names;
}

/**
 * The scenes with their ticks (W-06). A scene that already has the overlay (a layout's source) is not ticked again: it is
 * listed with its layout and whether it has the music, which is added to it with the rest (UX-054). The others start
 * ticked as the drawing has them: once ShowSteward is in some scenes, those with its music; before that, every scene but
 * those for before and after the stream, and always the scene on air. `chosen` is what the streamer changed.
 */
export function sceneRows(
  scenes: readonly ScenePlan[],
  currentUuid: string | null,
  routing: Pick<MusicRouting, "scenes" | "leftOut"> | null,
  chosen: ReadonlyMap<string, boolean>,
  more: { layouts?: ReadonlyMap<string, string>; fromV1?: ReadonlySet<string> } = {},
): SceneRow[] {
  const withMusic = new Set(routing?.scenes ?? []);
  const leftOut = new Set(routing?.leftOut ?? []);
  const any = scenes.some((s) => s.contains || withMusic.has(s.sceneName));
  return scenes.map(({ sceneName, sceneUuid, contains, hidden }) => {
    const current = sceneUuid === currentUuid;
    // One with the overlay that the music was left out of on purpose lacks nothing.
    const without = contains && leftOut.has(sceneName);
    const music = withMusic.has(sceneName) || without;
    const layout = contains ? (more.layouts?.get(sceneUuid) ?? null) : null;
    const usual = any ? music : current || !START_OR_END.test(sceneName);
    const notes = contains
      ? [
          layout ? `Layout ${layout}` : "Has the overlay",
          without ? "you left the music out" : music ? "with music" : "music not yet",
          hidden ? "the overlay is hidden in OBS" : null,
        ]
      : [music ? "ShowSteward Music is here already" : null];
    const note = notes.filter((n) => n !== null).join(" · ");
    return {
      sceneName,
      sceneUuid,
      overlay: contains,
      music,
      here: contains && music,
      current,
      layout,
      fromV1: contains && (more.fromV1?.has(sceneName) ?? false),
      ticked: !contains && (chosen.get(sceneUuid) ?? usual),
      note: note || null,
    };
  });
}

/** What W-06's button says it adds (UX-054): the overlay and music to the ticked scenes, the music to those with only the overlay. */
export function scenesButton(rows: readonly SceneRow[]): { label: string; add: number; musicOnly: number } {
  const add = rows.filter((r) => r.ticked).length;
  const musicOnly = rows.filter((r) => r.overlay && !r.music).length;
  const scenes = (n: number): string => `${n} ${n === 1 ? "scene" : "scenes"}`;
  if (add > 0) return { label: `Add to ${scenes(add + musicOnly)}`, add, musicOnly };
  if (musicOnly > 0) return { label: `Add music to ${scenes(musicOnly)}`, add, musicOnly };
  return { label: rows.some((r) => r.overlay) ? "Continue" : "Add to your scenes", add, musicOnly };
}

/** W-06's lead: what is already there first. */
export function scenesLead(rows: readonly SceneRow[]): string {
  const have = rows.filter((r) => r.overlay);
  if (have.length === 0) return "Tick the scenes where you want alerts and music. ShowSteward adds two sources to each one. You do not need to copy any links.";
  const where = have.every((r) => r.fromV1)
    ? `the ${have.length === 1 ? "scene" : `${have.length} scenes`} where V1's pages were`
    : have.length === 1
      ? "1 scene"
      : `${have.length} scenes`;
  return `Your overlay is already in ${where}. Tick any other scene where you want alerts, and ShowSteward adds its music to the scenes that don't have it yet.`;
}

// ------------------------------------------------------------ W-07

export interface SourcesLook {
  kind: "checking" | "none" | "good" | "loading" | "attention";
  title: string;
  text: string;
}

const MUSIC = "ShowSteward Music";

/** What became of the two sources. `waitedLong`: OBS has had time to load them. `overlay`: the overlay source's name (wizardOverlay). */
export function sourcesLook(
  check: ObsSourceCheck | null,
  routing: MusicRouting | null,
  waitedLong: boolean,
  overlay: string = SHARED_OVERLAY_SOURCE,
): SourcesLook {
  if (check?.error) return { kind: "attention", title: "ShowSteward could not check OBS", text: check.error };
  if (!check?.overlay || !routing || routing.source === "unknown") {
    if (check?.overlay && routing?.problem) return { kind: "attention", title: "ShowSteward could not check its music source", text: routing.problem };
    return { kind: "checking", title: "Looking at your scenes in OBS…", text: "" };
  }
  const overlayIn = check.inScenes.map((s) => s.sceneName);
  const musicIn = routing.source === "missing" ? [] : routing.scenes;
  if (overlayIn.length === 0 && musicIn.length === 0)
    return {
      kind: "none",
      title: "ShowSteward is not in any of your scenes yet",
      text: check.overlay.message ?? "Until it is, viewers don't see your alerts or hear your music.",
    };
  const both = overlayIn.filter((name) => musicIn.includes(name));
  const title =
    both.length > 0
      ? `Added to ${sceneList(both)}`
      : overlayIn.length > 0
        ? `${overlay} is in ${sceneList(overlayIn)}`
        : `${MUSIC} is in ${sceneList(musicIn)}`;
  const attention = (text: string): SourcesLook => ({ kind: "attention", title, text });
  const noOverlay = musicIn.filter((name) => !overlayIn.includes(name));
  const noMusic = overlayIn.filter((name) => !musicIn.includes(name) && !routing.leftOut?.includes(name));
  // "Not in this scene": the streamer's choice, so it is said, and nothing is wrong.
  const leftOut = overlayIn.filter((name) => !musicIn.includes(name) && routing.leftOut?.includes(name));
  if (noMusic.length > 0) return attention(routing.problem ?? `${MUSIC} is not in ${sceneList(noMusic)}. Press Repair the sources to add it.`);
  if (noOverlay.length > 0) return attention(check.overlay.message ?? `${overlay} is not in ${sceneList(noOverlay)}. Press Repair the sources to add it.`);
  if (check.overlay.status !== "ok") return attention(check.overlay.message ?? `${overlay} needs to be put right. Press Repair the sources.`);
  if (check.hidden?.length) return attention(hiddenWords(check.hidden));
  // Left out of every one of them, OBS has no reason to load it.
  const music = musicIn.length > 0;
  const away = [check.pageLoaded ? null : overlay, !music || routing.source === "connected" ? null : MUSIC].filter((s) => s !== null);
  if (away.length === 0) {
    const works = music ? `${overlay} and ${MUSIC} are` : `${overlay} is`;
    const but = leftOut.length > 0 ? ` You left the music out of ${sceneList(leftOut)}.` : "";
    return { kind: "good", title, text: `${works} connected and responding.${but}` };
  }
  return waitedLong
    ? attention(`OBS has not loaded ${away.join(" or ")}. Press Repair the sources, or close OBS and open it again.`)
    : { kind: "loading", title, text: `Waiting for OBS to load ${away.join(" and ")}…` };
}

/**
 * What Repair puts back: each source in every scene that has the other, and the overlay in those it went missing from.
 * Never the music in a scene it was left out of on purpose.
 */
export function repairScenes(check: ObsSourceCheck | null, routing: Pick<MusicRouting, "scenes" | "leftOut"> | null): { overlay: string[]; music: string[] } {
  const overlayIn = (check?.inScenes ?? []).map((s) => s.sceneName);
  const musicIn = routing?.scenes ?? [];
  const missing = (check?.missing ?? []).map((s) => s.sceneName);
  const all = [...new Set([...overlayIn, ...musicIn, ...missing])];
  return {
    overlay: all.filter((name) => !overlayIn.includes(name)),
    music: all.filter((name) => !musicIn.includes(name) && !routing?.leftOut?.includes(name)),
  };
}
