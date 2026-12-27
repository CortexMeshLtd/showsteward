/**
 * OBS actions for rules (task 3.6 with 5.3): switch the scene, show or hide a source (optionally
 * for a time), mute or unmute an input.
 *
 * Rules name scenes, sources and inputs as the streamer sees them in OBS. Names are looked up when
 * the action runs, against OBS's live lists, so a scene renamed or removed since the rule was made
 * is a plain failure in the activity list, never a crash.
 *
 * Test runs (ctx.test) leave OBS alone: a test has no outside effects (roadmap 5.5; S-17 "Test
 * this rule ... plays on your overlay and posts the chat line to Activity only"). The step says
 * what it would have done instead.
 */
import { MAX_WAIT_MS, type ActionDefinition, type ActionRegistry } from "../engine/index.js";
import type { Obs, ObsScene } from "../obs/index.js";
import { silentLogger, type Schedule } from "../ports/index.js";
import type { RunWords } from "../on-stream/index.js";
import type { PretendObs } from "./pretend.js";
import { createObsRestores, itemKey, type ObsRestores } from "./restores.js";
import { obsSourceActionDefinitions } from "./source-actions.js";
import { OBS_OFF_REASON } from "./state-feed.js";

const MAX_NAME = 256;

export interface SwitchSceneParams {
  scene: string;
}

export interface SetSourceVisibleParams {
  scene: string;
  source: string;
  visible: boolean;
  /** Show (or hide) for this long, then put it back as it was before. */
  forMs?: number;
}

export interface SetMutedParams {
  input: string;
  muted: boolean;
}

function name(params: Record<string, unknown>, key: string, what: string): string {
  const value = params[key];
  if (typeof value !== "string" || value.trim() === "" || value.length > MAX_NAME)
    throw new Error(`${key} must be the name of ${what}, up to ${MAX_NAME} characters`);
  return value;
}

function flag(params: Record<string, unknown>, key: string): boolean {
  const value = params[key];
  if (typeof value !== "boolean") throw new Error(`${key} must be true or false`);
  return value;
}

/** The scene named `sceneName` in OBS's live list, or a plain reason why it cannot be used. */
function liveScene(obs: Obs, sceneName: string, doing: string): ObsScene {
  const state = obs.state();
  if (state.status !== "connected") {
    const why = state.problem?.message ?? (state.status === "off" ? "The OBS connection is switched off in ShowSteward." : "OBS is not connected yet.");
    throw new Error(`ShowSteward could not ${doing}. ${why}`);
  }
  const scene = state.scenes.find((s) => s.name === sceneName);
  if (!scene)
    throw new Error(
      `ShowSteward could not ${doing}. OBS has no scene called "${sceneName}"; it may have been renamed or removed. Choose the scene again in this rule.`,
    );
  return scene;
}

export interface ObsActionDefinitions {
  switchScene: ActionDefinition<SwitchSceneParams>;
  setSourceVisible: ActionDefinition<SetSourceVisibleParams>;
  setMuted: ActionDefinition<SetMutedParams>;
}

/**
 * The OBS actions. `obs` is null when this copy runs without OBS: each action then fails with OBS_OFF_REASON.
 * `restores`: what timed runs still have to put back, shared with the other OBS actions.
 * `pretend`: told of what a rehearsal's run asks OBS for.
 */
export function obsActionDefinitions(
  obs: Obs | null,
  restores: ObsRestores = createObsRestores(obs, silentLogger),
  pretend?: Pick<PretendObs, "expect">,
): ObsActionDefinitions {
  const need = (): Obs => {
    if (!obs) throw new Error(OBS_OFF_REASON);
    return obs;
  };

  const switchScene: ActionDefinition<SwitchSceneParams> = {
    name: "obs.switch-scene",
    label: "Switch the OBS scene",
    outsideEffects: true,
    parse: (p) => ({ scene: name(p, "scene", "an OBS scene") }),
    causes: (p) => ({ type: "obs.scene.changed", matches: (event) => event.scene === p.scene }),
    async run(p, ctx) {
      if (ctx.test) return ctx.note(`Test run: would switch OBS to the scene "${p.scene}".`);
      const live = need();
      const scene = liveScene(live, p.scene, "switch the scene");
      // On air already: OBS may say so again, or say nothing. The streamer's own switch back to it later is neither.
      const already = live.state().currentScene?.name === scene.name;
      const notAfterAll =
        ctx.rehearsal === true
          ? pretend?.expect("obs.scene.changed", (event) => event.scene === scene.name && (event.previousScene === scene.name) === already)
          : undefined;
      try {
        await live.switchScene({ sceneUuid: scene.uuid });
      } catch (err) {
        notAfterAll?.();
        throw err;
      }
    },
  };

  const setSourceVisible: ActionDefinition<SetSourceVisibleParams> = {
    name: "obs.set-source-visible",
    label: "Show or hide an OBS source",
    outsideEffects: true,
    // Room for the longest wait a rule may hold, plus its requests.
    timeoutMs: MAX_WAIT_MS + 60_000,
    parse(p) {
      const parsed: SetSourceVisibleParams = {
        scene: name(p, "scene", "an OBS scene"),
        source: name(p, "source", "a source in that scene"),
        visible: flag(p, "visible"),
      };
      if (p.forMs !== undefined) {
        const ms = p.forMs;
        if (typeof ms !== "number" || !Number.isInteger(ms) || ms < 1 || ms > MAX_WAIT_MS)
          throw new Error(`forMs must be a whole number of milliseconds from 1 to ${MAX_WAIT_MS}`);
        parsed.forMs = ms;
      }
      return parsed;
    },
    async run(p, ctx) {
      if (ctx.test) {
        const time = p.forMs === undefined ? "" : ` for ${Math.max(1, Math.round(p.forMs / 1000))} s`;
        return ctx.note(`Test run: would ${p.visible ? "show" : "hide"} "${p.source}" in "${p.scene}"${time}.`);
      }
      const live = need();
      const doing = p.visible ? "show the source" : "hide the source";
      const scene = liveScene(live, p.scene, doing);
      if (p.forMs === undefined) {
        const named = { sceneUuid: scene.uuid, sourceName: p.source };
        await restores.keepItem(live, named, () => live.setSourceVisible(named, p.visible));
        return;
      }
      // For a time: read how it is now, so it goes back to that, not simply the other way.
      const item = (await live.getSceneItems({ sceneUuid: scene.uuid })).find((i) => i.sourceName === p.source);
      if (!item) throw new Error(`ShowSteward could not ${doing}. There is no source called "${p.source}" in the scene "${p.scene}".`);
      const target = { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId };
      const key = itemKey(scene.uuid, item.sceneItemId);
      // A timed run still going on this item: this one takes over its restore, to the state before
      // both. Otherwise, already as asked means there is nothing to put back afterwards.
      const restore = restores.begin(key, item.enabled, p.visible, (visible) => live.setSourceVisible(target, visible));
      try {
        await live.setSourceVisible(target, p.visible);
      } catch (err) {
        restores.undo(key, restore);
        throw err;
      }
      // Put it back even when the run is cancelled or stopped early: a source left showing on
      // stream is the worse outcome. A failure to put it back is reported unless the run was
      // cancelled (then there is no report to put it in, so it is logged).
      const finished = await ctx.sleep(p.forMs);
      // Only the latest timed run on an item puts it back.
      if (!restore) return;
      try {
        if ((await restores.finish(key, restore)) === "later") ctx.note(`OBS is not connected, so "${p.source}" goes back when it is.`);
      } catch (err) {
        if (finished) throw err;
        ctx.logger.warn("could not put an OBS source back after a cancelled run", { rule: ctx.rule.id, run: ctx.runId, error: err });
      }
    },
  };

  const setMuted: ActionDefinition<SetMutedParams> = {
    name: "obs.set-muted",
    label: "Mute or unmute an OBS audio source",
    outsideEffects: true,
    parse: (p) => ({ input: name(p, "input", "an OBS audio source"), muted: flag(p, "muted") }),
    async run(p, ctx) {
      if (ctx.test) return ctx.note(`Test run: would ${p.muted ? "mute" : "unmute"} "${p.input}" in OBS.`);
      // OBS looks the name up itself; an unknown name comes back as "OBS has no audio source called ...".
      await need().setInputMuted({ inputName: p.input }, p.muted);
    },
  };

  return { switchScene, setSourceVisible, setMuted };
}

/** Registers the OBS actions. Returns a function that removes them. */
export function registerObsActions(registry: ActionRegistry, obs: Obs | null, restores?: ObsRestores, pretend?: Pick<PretendObs, "expect">): () => void {
  const actions = obsActionDefinitions(obs, restores, pretend);
  const removers = [registry.register(actions.switchScene), registry.register(actions.setSourceVisible), registry.register(actions.setMuted)];
  return () => {
    for (const remove of removers) remove();
  };
}

/** Registers decision record 38's OBS source actions (filters, text, files, media, volume). Returns a function that removes them. */
export function registerObsSourceActions(registry: ActionRegistry, obs: Obs | null, schedule?: Schedule, restores?: ObsRestores, words?: RunWords): () => void {
  const more = obsSourceActionDefinitions(obs, schedule, restores, words);
  const removers = [
    registry.register(more.setFilter),
    registry.register(more.setText),
    registry.register(more.setFile),
    registry.register(more.media),
    registry.register(more.setVolume),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
