/**
 * The assistants' OBS tools (decision record 20, "Build in OBS"): reading OBS, the overlay's layout
 * in each scene (decision 61: each layout has its own source), and building scenes and sources through
 * the Core's `obsBuild.*` and `obsBuilt.*` methods. Kept apart from tools.ts, which looks these runners
 * up by name (OBS_RUNNERS) and their undo steps (runObsUndo).
 *
 * The streamer's own scenes, files and web addresses put on stream, and building while live, are
 * asked about on their PC first: the question names everything (lesson 99).
 */
import {
  layoutOfScene,
  OBS_KIND_WORDS,
  OBS_LIVE_WHY,
  type AssistantToolInfo,
  type AssistantToolInput,
  type ObsArrangement,
  type ObsBuildCheck,
  type ObsBuildResult,
  type OverlayLayoutsState,
} from "@showsteward/protocol";
import { ToolFailure, type CallCore, type ToolDeps, type ToolOutput } from "./tools.js";

/** Undo steps of the OBS tools. `made` is what the change left: when OBS shows something else by now, Undo leaves it. */
export type ObsUndo =
  /** S-26's one Undo for a build: removes what was made, asking first when it has changed since. */
  | { kind: "remove-obs-build"; build: string; title: string }
  | { kind: "obs-device"; source: string; device: string | number | null; made: string | number | null }
  | { kind: "obs-arrange"; scene: string; source: string; to: ObsArrangement; made: ObsArrangement; own: boolean }
  | { kind: "obs-transition"; to: { name: string; durationMs: number | null }; made: { name: string; durationMs: number | null } }
  /** Each scene's overlay as it was (`to`: a layout id, or null for none) and as the change left it. */
  | {
      kind: "overlay-scenes";
      /** The layout group they were changed in; null for Default. */
      group?: string | null;
      scenes: { name: string; uuid: string; to: string | null; made: string | null; madeHas: boolean }[];
    };

export const OBS_UNDO_KINDS: ReadonlySet<string> = new Set(["remove-obs-build", "obs-device", "obs-arrange", "obs-transition", "overlay-scenes"]);

/**
 * Not undone because it has changed since, in these ways; S-26 asks the streamer and undoes again with `anyway`.
 * An Error, not a ToolFailure: tools.ts and this file import each other, so nothing here may use tools.ts while it loads.
 */
export class ChangedSince extends Error {
  constructor(
    message: string,
    readonly changed: string[],
  ) {
    super(message);
    this.name = "ChangedSince";
  }
}

const quote = (name: string): string => `"${name}"`;
const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const list = (names: readonly string[]): string => names.map(quote).join(", ");
/** Decision record 20: building in OBS while live asks first, whatever "Ask me first" says. */
export function liveWhy(tool: Pick<AssistantToolInfo, "group" | "readOnly">, live: boolean): string | null {
  return live && tool.group === "obs" && !tool.readOnly ? OBS_LIVE_WHY : null;
}

const NOT_CONNECTED = "OBS is not connected. Ask the streamer to open OBS, then try again.";

type Runner<N extends keyof typeof OBS_RUNNERS> = (args: AssistantToolInput<N>, deps: ToolDeps) => Promise<ToolOutput>;

/**
 * A layout of any group (decision 77), with the state of its own group. A name means the one in the group in use; else the
 * only one of that name in the others.
 */
export async function findLayout(call: CallCore, ref: string): Promise<{ layout: { id: string; name: string }; state: OverlayLayoutsState }> {
  const state = await call("overlayLayouts.get", {});
  const wanted = ref.trim().toLowerCase();
  const here = state.layouts.find((l) => l.id === ref) ?? state.layouts.find((l) => l.name.trim().toLowerCase() === wanted);
  if (here) return { layout: here, state };
  const { groups } = await call("gameLayouts.get", {});
  const others = groups.filter((g) => !g.inUse).flatMap((g) => g.layouts.map((l) => ({ group: g.id, id: l.id, name: l.name })));
  const byId = others.find((l) => l.id === ref);
  const named = byId ? [byId] : others.filter((l) => l.name.trim().toLowerCase() === wanted);
  if (named.length > 1) throw new ToolFailure(`More than one overlay layout is called ${quote(ref)}. Use its id: list_overlay_layouts lists them.`);
  const found = named[0];
  if (!found) throw new ToolFailure(`There is no overlay layout called ${quote(ref)}. list_overlay_layouts lists them.`);
  return { layout: { id: found.id, name: found.name }, state: await call("overlayLayouts.get", { group: found.group }) };
}

/** Gives a scene a layout and makes sure its source is there (one taken out by hand goes back). */
async function showLayout(call: CallCore, scene: { name: string; uuid: string }, layout: string): Promise<string | null> {
  const set = await call("overlayLayouts.setSceneLayout", { scene, layout });
  const row = set.state.scenes.find((s) => s.uuid === scene.uuid);
  if (row?.hasOverlay === true && (!set.state.perLayout || row.holds.includes(layout))) return set.problem;
  const fixed = await call("overlayLayouts.fix", { layout, scene, fix: "put-back" });
  return fixed.problem ?? set.problem;
}

/** The question on the PC for a build: every scene of the streamer's it adds to, and every file and web address it shows. */
export function buildQuestion(scenes: readonly { name: string }[], check: Pick<ObsBuildCheck, "ownScenes" | "shows">): string {
  const made = scenes.map((s) => s.name).filter((n) => !check.ownScenes.includes(n));
  const parts = [
    made.length > 0 ? `Build ${plural(made.length, "scene")} in OBS: ${list(made)}` : "Build in OBS",
    check.ownScenes.length > 0 ? `adding to your own ${check.ownScenes.length === 1 ? "scene" : "scenes"} ${list(check.ownScenes)}` : null,
    check.shows.length > 0 ? `showing ${check.shows.join(", ")}` : null,
  ].filter(Boolean);
  return parts.join("; ");
}
const BUILD_WHY = "It changes scenes of yours in OBS, or puts files or web pages on your stream.";

function buildWords(result: ObsBuildResult): { title: string; detail: string } {
  const made = result.scenes.filter((s) => s.made).map((s) => s.name);
  const others = result.scenes.filter((s) => !s.made).map((s) => s.name);
  const title =
    made.length > 0
      ? `Built ${plural(made.length, "scene")} in OBS: ${made.join(", ")}`
      : others.length > 0
        ? `Added ${plural(result.counts.sources, "source")} to ${others.join(", ")} in OBS`
        : result.transition
          ? `Set the OBS transition to ${quote(result.transition.name)}`
          : "Built nothing in OBS";
  const sources = result.scenes.flatMap((s) => s.sources);
  const chose = [...new Set(sources.filter((s) => s.chose).map((s) => OBS_KIND_WORDS[s.kind]))];
  const waiting = [...new Set(sources.filter((s) => s.devices && s.devices.length > 0).map((s) => OBS_KIND_WORDS[s.kind]))];
  const detail = [
    `${plural(result.counts.scenes, "scene")}, ${plural(result.counts.sources, "source")}`,
    chose.length > 0 ? `asked which ${chose.join(" and ")} to use` : null,
    waiting.length > 0 ? `${waiting.join(" and ")} still to choose` : null,
    result.transition && made.length + others.length > 0 ? `transition ${quote(result.transition.name)}` : null,
    result.problems.length > 0 ? `${plural(result.problems.length, "thing")} OBS would not do` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return { title, detail };
}

export const OBS_RUNNERS = {
  async get_obs(_args: AssistantToolInput<"get_obs">, { call }: ToolDeps): Promise<ToolOutput> {
    const state = await call("obs.getState", {});
    const connected = state.status === "connected";
    const [layouts, info, built] = await Promise.all([
      call("overlayLayouts.get", {}),
      connected ? call("obsBuild.info", {}) : Promise.resolve(null),
      call("obsBuilt.get", {}),
    ]);
    const nameOf = (id: string | null): string | null => (id === null ? null : (layouts.layouts.find((l) => l.id === id)?.name ?? null));
    return {
      data: {
        status: state.status,
        problem: state.problem?.message ?? state.unavailableReason ?? null,
        onAir: state.currentScene?.name ?? null,
        scenes: state.scenes.map((s) => {
          const row = layouts.scenes.find((r) => r.uuid === s.uuid);
          return {
            name: s.name,
            hasOverlay: row?.hasOverlay ?? null,
            overlayLayout: row ? nameOf(layoutOfScene(layouts, row)) : null,
            madeByShowSteward: built.rows.some((r) => r.kind === "scene" && r.scene === s.name),
          };
        }),
        overlayLayouts: layouts.layouts.map((l) => ({ id: l.id, name: l.name, default: l.id === layouts.defaultLayout, source: l.obs?.source ?? null })),
        eachLayoutHasItsOwnSource: layouts.perLayout,
        canvas: info?.canvas ?? null,
        transitions: info?.transitions.map((t) => ({ name: t.name, fixedLength: t.fixed })) ?? [],
        transition: info?.transition ?? null,
        canMake: info?.kinds ?? [],
        madeByShowSteward: built.rows.map((r) => ({
          scene: r.scene,
          what: r.kind === "scene" ? "a scene ShowSteward made" : "sources ShowSteward added to this scene",
          sources: r.sources,
          by: r.by,
        })),
      },
      untrusted: true,
      title: "Read OBS: its scenes, overlay layouts and transitions",
    };
  },

  async add_overlay_to_obs({ scenes, layout }: AssistantToolInput<"add_overlay_to_obs">, { call }: ToolDeps): Promise<ToolOutput> {
    const found = layout === undefined ? null : await findLayout(call, layout);
    const target = found?.layout ?? null;
    const state = found?.state ?? (await call("overlayLayouts.get", {}));
    if (!state.obsOpen) throw new ToolFailure(NOT_CONNECTED);
    const group = state.group ?? null;
    const changed: Extract<ObsUndo, { kind: "overlay-scenes" }>["scenes"] = [];
    const missing: string[] = [];
    const problems: string[] = [];
    let hadNone = false;
    for (const name of [...new Set(scenes)]) {
      const row = state.scenes.find((s) => s.name === name && s.inObs && s.uuid !== null);
      if (!row?.uuid) {
        missing.push(name);
        continue;
      }
      const want = target?.id ?? layoutOfScene(state, row) ?? state.defaultLayout;
      if (row.hasOverlay === true && row.layout === want && (!state.perLayout || row.holds.includes(want))) continue;
      const scene = { name: row.name, uuid: row.uuid };
      const problem = await showLayout(call, scene, want);
      if (problem) problems.push(problem);
      if (row.hasOverlay !== true) hadNone = true;
      changed.push({ name: row.name, uuid: row.uuid, to: row.hasOverlay === true ? layoutOfScene(state, row) : null, made: want, madeHas: true });
    }
    const after = await call("overlayLayouts.get", { group });
    for (const c of changed) c.madeHas = after.scenes.find((s) => s.uuid === c.uuid)?.hasOverlay === true;
    const names = after.layouts.filter((l) => changed.some((c) => c.made === l.id)).map((l) => l.name);
    // Before the one-time swap (S-O22) there is one source for every scene, which can't be taken out of one scene alone.
    const undoable = changed.length > 0 && (state.perLayout || !hadNone);
    return {
      data: { added: changed.map((c) => c.name), layouts: names, notInObs: missing, problems },
      untrusted: true,
      title:
        changed.length > 0
          ? `Put the overlay${names.length === 1 ? ` layout ${quote(names[0]!)}` : ""} in ${list(changed.map((c) => c.name))} in OBS`
          : "Checked the ShowSteward overlay in OBS",
      detail: [missing.length > 0 ? `not in OBS: ${list(missing)}` : null, problems.length > 0 ? problems.join(" ") : null].filter(Boolean).join("; ") || null,
      change: changed.length > 0,
      undo: undoable ? { kind: "overlay-scenes", group, scenes: changed } : null,
    };
  },

  async remove_overlay_from_obs({ scenes }: AssistantToolInput<"remove_overlay_from_obs">, { call }: ToolDeps): Promise<ToolOutput> {
    const state = await call("overlayLayouts.get", {});
    if (!state.obsOpen) throw new ToolFailure(NOT_CONNECTED);
    const showing = state.scenes.filter((s) => s.inObs && s.uuid !== null && s.hasOverlay === true);
    if (scenes === undefined) {
      const result = await call("obs.removeSources", {});
      if (!result.ok) throw new ToolFailure(result.message ?? "OBS did not remove the overlay.");
      const had = showing.map((s) => ({ name: s.name, uuid: s.uuid!, to: layoutOfScene(state, s), made: s.layout, madeHas: false }));
      return {
        data: result,
        title: result.outcome === "removed" ? "Removed the ShowSteward overlay from OBS" : "There was no ShowSteward overlay in OBS to remove",
        detail: had.length > 0 ? `It was in ${list(had.map((s) => s.name))}` : null,
        change: result.outcome === "removed",
        undo: result.outcome === "removed" && had.length > 0 ? { kind: "overlay-scenes", group: state.group ?? null, scenes: had } : null,
      };
    }
    if (!state.perLayout)
      throw new ToolFailure(
        "Until the streamer swaps the old overlay source for one per layout (Overlay layouts in ShowSteward), the overlay can only be taken out of every scene at once: call this again without scenes.",
      );
    const taken: Extract<ObsUndo, { kind: "overlay-scenes" }>["scenes"] = [];
    const problems: string[] = [];
    const missing: string[] = [];
    for (const name of [...new Set(scenes)]) {
      const row = state.scenes.find((s) => s.name === name && s.inObs && s.uuid !== null);
      if (!row?.uuid) {
        missing.push(name);
        continue;
      }
      if (row.hasOverlay !== true && row.layout === null) continue;
      const done = await call("overlayLayouts.setSceneLayout", { scene: { name: row.name, uuid: row.uuid }, layout: null });
      if (done.problem) problems.push(done.problem);
      taken.push({ name: row.name, uuid: row.uuid, to: layoutOfScene(state, row), made: null, madeHas: false });
    }
    return {
      data: { takenOutOf: taken.map((t) => t.name), notInObs: missing, problems },
      untrusted: true,
      title: taken.length > 0 ? `Took the overlay out of ${list(taken.map((t) => t.name))} in OBS` : "The overlay was not in those scenes",
      detail: [missing.length > 0 ? `not in OBS: ${list(missing)}` : null, problems.length > 0 ? problems.join(" ") : null].filter(Boolean).join("; ") || null,
      change: taken.length > 0,
      undo: taken.length > 0 ? { kind: "overlay-scenes", group: state.group ?? null, scenes: taken } : null,
    };
  },

  async list_obs_devices({ kind }: AssistantToolInput<"list_obs_devices">, { call }: ToolDeps): Promise<ToolOutput> {
    const found = await call("obsBuild.devices", { kind });
    return {
      data: found,
      untrusted: true,
      title: `Read OBS's ${kind === "game" ? "windows for game capture" : `${OBS_KIND_WORDS[kind]}s`}`,
      detail: found.from ? `${plural(found.devices.length, "choice")}` : null,
    };
  },

  async build_in_obs({ scenes, transition }: AssistantToolInput<"build_in_obs">, { call, ask, caller }: ToolDeps): Promise<ToolOutput> {
    const params = { by: (caller?.name ?? "An assistant").slice(0, 80), scenes, ...(transition ? { transition } : {}) };
    const check = await call("obsBuild.check", params);
    if (check.problems.length > 0) throw new ToolFailure(`Nothing was changed in OBS. ${check.problems.join(" ")}`);
    if (check.ownScenes.length > 0 || check.shows.length > 0) {
      if (!ask) throw new ToolFailure(`The streamer has to allow this on their PC: ${buildQuestion(scenes, check)}.`);
      await ask({ title: buildQuestion(scenes, check), why: BUILD_WHY }, { method: "obsBuild.build", params });
    }
    const result = await call("obsBuild.build", { ...params, ownScenes: check.ownScenes.length > 0 });
    const { title, detail } = buildWords(result);
    const waiting = result.scenes.flatMap((s) => s.sources.filter((x) => x.devices && x.devices.length > 0).map((x) => x.name));
    return {
      data: result,
      note:
        waiting.length > 0
          ? `Left hidden until its device is chosen: ${list(waiting)}. Ask the streamer which one to use (the choices are in the result), then call choose_obs_device.`
          : undefined,
      untrusted: true,
      title,
      detail,
      change: result.build !== null,
      undo: result.build ? { kind: "remove-obs-build", build: result.build, title } : null,
    };
  },

  async choose_obs_device({ source, device }: AssistantToolInput<"choose_obs_device">, { call }: ToolDeps): Promise<ToolOutput> {
    const done = await call("obsBuild.chooseDevice", { source, device });
    return {
      data: done,
      untrusted: true,
      title: `Chose ${quote(done.device?.name ?? device)} for ${quote(done.source)} in OBS`,
      detail: done.shown ? "now showing" : null,
      change: true,
      undo: { kind: "obs-device", source: done.source, device: done.before, made: done.device?.value ?? null },
    };
  },

  async arrange_in_obs({ scene, source, place, order, visible }: AssistantToolInput<"arrange_in_obs">, { call, ask }: ToolDeps): Promise<ToolOutput> {
    if (place === undefined && order === undefined && visible === undefined) throw new ToolFailure("Say what to change: place, order or visible.");
    const built = await call("obsBuilt.get", {});
    const ours = built.rows.some((r) => r.scene === scene && (r.kind === "scene" || r.sources.includes(source)));
    if (!ours) {
      const title = `Change ${quote(source)} in your scene ${quote(scene)} in OBS`;
      if (!ask) throw new ToolFailure(`The streamer has to allow this on their PC: ${title}.`);
      await ask(
        { title, why: "It is one of your own scenes in OBS." },
        { method: "obsBuild.arrange", params: { scene, source, ...(visible !== undefined ? { visible } : {}) } },
      );
    }
    const done = await call("obsBuild.arrange", {
      scene,
      source,
      ...(place ? { place } : {}),
      ...(order !== undefined ? { order } : {}),
      ...(visible !== undefined ? { visible } : {}),
      ownScenes: !ours,
    });
    const what = [place ? "moved" : null, order !== undefined ? "reordered" : null, visible !== undefined ? (visible ? "shown" : "hidden") : null].filter(
      Boolean,
    );
    return {
      data: done,
      untrusted: true,
      title: `Arranged ${quote(done.source)} in ${quote(done.scene)} in OBS`,
      detail: what.join(", "),
      change: true,
      undo: { kind: "obs-arrange", scene: done.scene, source: done.source, to: done.before, made: done.after, own: !ours },
    };
  },

  async set_obs_transition({ name, durationMs }: AssistantToolInput<"set_obs_transition">, { call }: ToolDeps): Promise<ToolOutput> {
    const done = await call("obsBuild.setTransition", { name, ...(durationMs !== undefined ? { durationMs } : {}) });
    return {
      data: done,
      untrusted: true,
      title: `Set the OBS transition to ${quote(done.after.name)}`,
      detail: done.after.durationMs !== null ? `${done.after.durationMs} ms` : null,
      change: true,
      undo: { kind: "obs-transition", to: done.before, made: done.after },
    };
  },

  async remove_made_in_obs({ scene }: AssistantToolInput<"remove_made_in_obs">, { call }: ToolDeps): Promise<ToolOutput> {
    const built = await call("obsBuilt.get", {});
    const rows = built.rows.filter((r) => r.scene === scene);
    if (rows.length === 0) throw new ToolFailure(`ShowSteward made nothing in a scene called ${quote(scene)}. get_obs lists what it made.`);
    for (const row of rows) {
      const done = await call("obsBuilt.remove", { row: row.id });
      if (!done.ok)
        throw new ToolFailure(
          `${done.message}${done.changed.length > 0 ? ` ${done.changed.join(" ")} The streamer can still remove it in ShowSteward: Studio, Connections, OBS, Made by ShowSteward.` : ""}`,
        );
    }
    return {
      data: { removed: scene },
      untrusted: true,
      title: rows.some((r) => r.kind === "scene") ? `Removed the scene ${quote(scene)} from OBS` : `Removed what ShowSteward added to ${quote(scene)} in OBS`,
      change: true,
    };
  },
} satisfies Record<string, (args: never, deps: ToolDeps) => Promise<ToolOutput>>;

export type ObsToolName = keyof typeof OBS_RUNNERS;
export const isObsTool = (name: string): name is ObsToolName => Object.hasOwn(OBS_RUNNERS, name);
export const runObsTool = <N extends ObsToolName>(name: N, args: AssistantToolInput<N>, deps: ToolDeps): Promise<ToolOutput> =>
  (OBS_RUNNERS[name] as Runner<N>)(args, deps);

/** The question on the PC for these tools, naming what they would change. Null: tools.ts's own words. */
export async function describeObsRequest(name: string, args: Record<string, unknown>, call: CallCore): Promise<string | null> {
  const text = (key: string): string => (typeof args[key] === "string" ? args[key] : "");
  const names = (key: string): string[] => (Array.isArray(args[key]) ? (args[key] as unknown[]).map(String) : []);
  switch (name) {
    case "remove_overlay_from_obs":
      return names("scenes").length > 0
        ? `Take the ShowSteward overlay out of ${list(names("scenes"))} in OBS`
        : "Remove the ShowSteward overlay from every scene in OBS";
    case "add_overlay_to_obs":
      return `Put the ShowSteward overlay${text("layout") ? ` layout ${quote(text("layout"))}` : ""} in ${list(names("scenes"))} in OBS`;
    case "build_in_obs": {
      const scenes = Array.isArray(args.scenes) ? (args.scenes as { name?: unknown }[]).map((s) => ({ name: typeof s.name === "string" ? s.name : "" })) : [];
      try {
        const check = await call("obsBuild.check", {
          by: "An assistant",
          scenes: args.scenes as never,
          ...(args.transition ? { transition: args.transition as never } : {}),
        });
        return buildQuestion(scenes, check);
      } catch {
        return `Build ${plural(scenes.length, "scene")} in OBS: ${list(scenes.map((s) => s.name))}`;
      }
    }
    case "choose_obs_device":
      return `Use ${quote(text("device"))} for ${quote(text("source"))} in OBS`;
    case "arrange_in_obs":
      return `Change ${quote(text("source"))} in the scene ${quote(text("scene"))} in OBS`;
    case "set_obs_transition":
      return `Set the OBS transition to ${quote(text("name"))}`;
    case "remove_made_in_obs":
      return `Remove what ShowSteward made in ${quote(text("scene"))} from OBS`;
    default:
      return null;
  }
}

/** Puts an OBS change back (S-26 "Undo"). Returns the toast's words. */
export async function runObsUndo(step: ObsUndo, call: CallCore, anyway: boolean): Promise<string> {
  switch (step.kind) {
    case "remove-obs-build": {
      const done = await call("obsBuilt.undo", { build: step.build, ...(anyway ? { anyway: true } : {}) });
      if (done.ok) return done.message;
      if (done.changed.length > 0) throw new ChangedSince(done.message, done.changed);
      throw new ToolFailure(done.message);
    }
    case "obs-device":
      await call("obsBuild.chooseDevice", { source: step.source, device: step.device, expect: step.made });
      return step.device === null ? `${quote(step.source)} is hidden again.` : "Put back as it was.";
    case "obs-arrange":
      await call("obsBuild.arrange", { scene: step.scene, source: step.source, ownScenes: step.own, restore: { to: step.to, expect: step.made } });
      return `${quote(step.source)} is back where it was.`;
    case "obs-transition":
      await call("obsBuild.setTransition", {
        name: step.to.name,
        ...(step.to.durationMs !== null ? { durationMs: step.to.durationMs } : {}),
        expect: step.made,
      });
      return `The transition is ${quote(step.to.name)} again.`;
    case "overlay-scenes": {
      // In the layout group it was done in, whichever is in use now (decision 77). One from before there were groups says none.
      const group = step.group === undefined ? {} : { group: step.group };
      const state = await call("overlayLayouts.get", group);
      if (!state.obsOpen) throw new ToolFailure("OBS is not connected. Open OBS, then try again.");
      const back: string[] = [];
      const left: string[] = [];
      for (const s of step.scenes) {
        const row = state.scenes.find((r) => r.uuid === s.uuid);
        if (!row || row.layout !== s.made || (row.hasOverlay === true) !== s.madeHas) {
          left.push(s.name);
          continue;
        }
        const scene = { name: row.name, uuid: s.uuid };
        if (s.to === null) await call("overlayLayouts.setSceneLayout", { scene, layout: null, ...group });
        else await showLayout(call, scene, s.to);
        back.push(row.name);
      }
      if (back.length === 0) throw new ToolFailure("The overlay has been changed in those scenes since then, so they were left as they are.");
      return left.length > 0
        ? `${list(back)} put back. ${list(left)} changed since, so left as ${left.length === 1 ? "it is" : "they are"}.`
        : "Put back as it was.";
    }
  }
}
