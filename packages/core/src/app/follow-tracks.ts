/**
 * Two files turned out to be one song, so one of the two tracks is gone from the library: rules,
 * commands and running orders that play that one play the other from now on. Playlists and the queue
 * follow by themselves, in the player.
 */
import type { ActionNode, Show } from "@showsteward/protocol";
import type { RuleStore } from "../engine/index.js";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { replaceLeaves, showsArea } from "../shows/index.js";

/** The same actions with the tracks that were joined to another one changed, or null when none of them was. `moves` are ids of local tracks. */
export function withTracksMoved(node: ActionNode, moves: ReadonlyMap<string, string>): ActionNode | null {
  let any = false;
  const next = replaceLeaves(node, (leaf) => {
    const track = leaf.params.track;
    if (typeof track !== "object" || track === null || !("provider" in track) || track.provider !== "local" || !("id" in track)) return leaf;
    const to = typeof track.id === "string" ? moves.get(track.id) : undefined;
    if (to === undefined) return leaf;
    any = true;
    return { ...leaf, params: { ...leaf.params, track: { ...track, id: to } } };
  });
  return any ? next : null;
}

export async function followTracks(deps: { rules: RuleStore; settings: Settings; logger: Logger }, moves: ReadonlyMap<string, string>): Promise<void> {
  const changes = deps.rules.list().flatMap((rule) => {
    const actions = withTracksMoved(rule.actions, moves);
    return actions ? [{ id: rule.id, actions }] : [];
  });
  const kept = deps.settings.get(showsArea);
  let any = false;
  const shows: Show[] = kept.shows.map((show) => ({
    ...show,
    parts: show.parts.map((part) => ({
      ...part,
      things: part.things.map((thing) => {
        const action = withTracksMoved(thing.action, moves);
        if (!action) return thing;
        any = true;
        return { ...thing, action };
      }),
    })),
  }));
  const saved = await Promise.allSettled([
    changes.length > 0 ? deps.rules.updateMany(changes) : null,
    any ? deps.settings.set(showsArea, { ...kept, shows }) : null,
  ]);
  for (const one of saved)
    if (one.status === "rejected") deps.logger.warn("a track that was joined to another could not be changed everywhere", { error: String(one.reason) });
}
